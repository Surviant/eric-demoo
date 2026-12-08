import {
  TONE_STYLES, type DraftSet, type DraftVersion, type FindingKey, type OutreachMessage, type ResearchRun,
  type ResearchStep, type Store, type StoreStatus, type ToneGuidelines, type ToneStyle
} from "@eric-demo/contracts";
import type { DatabaseSync } from "node:sqlite";

type Row = Record<string, unknown>;

export class Repository {
  constructor(private readonly database: DatabaseSync) {}

  listStores(): Store[] {
    return (this.database.prepare("SELECT * FROM stores ORDER BY name").all() as Row[]).map(mapStore);
  }

  getStore(id: string): Store | null {
    const row = this.database.prepare("SELECT * FROM stores WHERE id=?").get(id) as Row | undefined;
    return row ? mapStore(row) : null;
  }

  /** Refreshes store metadata from the repository-owned seed file without touching research or drafts. */
  refreshStores(stores: Array<Pick<Store, "id" | "name" | "website" | "researchUrl" | "city" | "segment" | "verifiedOn" | "verificationUrl">>, at: string): number {
    const statement = this.database.prepare(`
      INSERT INTO stores(id, name, website, research_url, city, segment, status, created_at, updated_at, verified_on, verification_url)
      VALUES (?, ?, ?, ?, ?, ?, 'not_started', ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name=excluded.name, website=excluded.website, research_url=excluded.research_url,
        city=excluded.city, segment=excluded.segment, updated_at=excluded.updated_at,
        verified_on=excluded.verified_on, verification_url=excluded.verification_url
    `);
    let changed = 0;
    this.database.exec("BEGIN IMMEDIATE");
    try {
      for (const store of stores) {
        changed += Number(statement.run(
          store.id, store.name, store.website, store.researchUrl, store.city, store.segment,
          at, at, store.verifiedOn, store.verificationUrl
        ).changes);
      }
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
    return changed;
  }

  /** Rebuilding from persisted facts is safe to repeat and repairs a damaged display status. */
  resyncStatuses(at: string): number {
    const stores = this.listStores();
    for (const store of stores) this.settleStatus(store.id, null, at);
    return stores.length;
  }

  getWholesale(segment: Store["segment"]): number {
    const row = this.database.prepare("SELECT eric_wholesale FROM pricing_config WHERE segment=?").get(segment) as Row | undefined;
    if (!row) throw new Error(`No pricing configured for ${segment}`);
    return Number(row.eric_wholesale);
  }

  getPricing(segment: Store["segment"]): { wholesale: number; retail: number; note: string } {
    const row = this.database.prepare("SELECT * FROM pricing_config WHERE segment=?").get(segment) as Row | undefined;
    if (!row) throw new Error(`No pricing configured for ${segment}`);
    return { wholesale: Number(row.eric_wholesale), retail: Number(row.eric_retail), note: String(row.note) };
  }

  getRunningResearch(storeId: string): ResearchRun | null {
    const row = this.database.prepare("SELECT * FROM research_runs WHERE store_id=? AND state='running'").get(storeId) as Row | undefined;
    return row ? mapRun(row) : null;
  }

  createResearchRun(runId: string, storeId: string, startedAt: string): ResearchRun {
    this.database.prepare(`INSERT INTO research_runs(id, store_id, state, step, steps_done, started_at)
      VALUES (?, ?, 'running', 'reading_site', '[]', ?)`
    ).run(runId, storeId, startedAt);
    this.setStoreStatus(storeId, "researching", "Reading website", startedAt);
    return this.getResearchRun(runId)!;
  }

  updateResearchStep(runId: string, step: ResearchStep, stepsDone: ResearchStep[], detail: string, updatedAt: string): void {
    const run = this.getResearchRun(runId);
    if (!run || run.state !== "running") return;
    this.database.prepare("UPDATE research_runs SET step=?, steps_done=?, detail=? WHERE id=?").run(step, JSON.stringify(stepsDone), detail, runId);
    this.setStoreStatus(run.storeId, "researching", detail, updatedAt);
  }

  completeResearch(runId: string, result: ResearchRun["result"], finishedAt: string): void {
    const run = this.getResearchRun(runId);
    if (!run || run.state !== "running" || !result) return;
    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.database.prepare(`UPDATE research_runs SET state='completed', step=NULL, steps_done=?, finished_at=?, result_json=?, is_saved=1 WHERE id=?`)
        .run(JSON.stringify(["reading_site", "finding_brands", "checking_prices", "comparing_margin"]), finishedAt, JSON.stringify(result), runId);
      this.database.prepare(`INSERT INTO research_shown(store_id, run_id, shown_is_saved, shown_at) VALUES (?, ?, 0, ?)
        ON CONFLICT(store_id) DO UPDATE SET run_id=excluded.run_id, shown_is_saved=0, shown_at=excluded.shown_at`).run(run.storeId, runId, finishedAt);
      this.settleStatus(run.storeId, null, finishedAt);
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  failResearch(runId: string, errorCode: string, finishedAt: string): void {
    const run = this.getResearchRun(runId);
    if (!run || run.state !== "running") return;
    this.database.prepare("UPDATE research_runs SET state='failed', step=NULL, finished_at=?, error_code=? WHERE id=?").run(finishedAt, errorCode, runId);
    this.settleStatus(run.storeId, "Last research attempt failed", finishedAt);
  }

  /** Runs cut off by a restart can never finish, so close them before anyone polls for them. */
  failInterruptedResearch(finishedAt: string): number {
    const rows = this.database.prepare("SELECT id FROM research_runs WHERE state='running'").all() as Row[];
    for (const row of rows) this.failResearch(String(row.id), "INTERRUPTED", finishedAt);
    return rows.length;
  }

  getLatestResearch(storeId: string): ResearchRun | null {
    const row = this.database.prepare("SELECT * FROM research_runs WHERE store_id=? ORDER BY started_at DESC, rowid DESC LIMIT 1").get(storeId) as Row | undefined;
    return row ? mapRun(row) : null;
  }

  getShownInfo(storeId: string): { isSaved: boolean; shownAt: string } | null {
    const row = this.database.prepare("SELECT shown_is_saved, shown_at FROM research_shown WHERE store_id=?").get(storeId) as Row | undefined;
    return row ? { isSaved: Number(row.shown_is_saved) === 1, shownAt: String(row.shown_at) } : null;
  }

  useSavedResearch(storeId: string, at: string): boolean {
    const { changes } = this.database.prepare("UPDATE research_shown SET shown_is_saved=1, shown_at=? WHERE store_id=?").run(at, storeId);
    if (changes) this.settleStatus(storeId, null, at);
    return Number(changes) > 0;
  }

  listDrafts(storeId: string): DraftVersion[] {
    return (this.database.prepare("SELECT * FROM draft_versions WHERE store_id=? ORDER BY version_number DESC").all(storeId) as Row[]).map(mapDraft);
  }

  addDraft(draft: Pick<DraftVersion, "id" | "storeId" | "origin" | "toneStyle" | "selectedFindings" | "emails" | "createdAt">): DraftVersion {
    const number = (this.listDrafts(draft.storeId)[0]?.versionNumber ?? 0) + 1;
    this.database.prepare(`INSERT INTO draft_versions(id, store_id, version_number, status, origin, tone_style, selected_findings_json, emails_json, created_at)
      VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?)`
    ).run(draft.id, draft.storeId, number, draft.origin, draft.toneStyle, JSON.stringify(draft.selectedFindings), JSON.stringify(draft.emails), draft.createdAt);
    this.settleStatus(draft.storeId, null, draft.createdAt);
    return this.listDrafts(draft.storeId)[0]!;
  }

  setDraftStatus(draft: DraftVersion, status: DraftVersion["status"], at: string): DraftVersion {
    this.database.prepare("UPDATE draft_versions SET status=?, approved_at=? WHERE id=?").run(status, status === "approved" ? at : null, draft.id);
    this.settleStatus(draft.storeId, null, at);
    return this.listDrafts(draft.storeId).find((item) => item.id === draft.id)!;
  }

  getMessage(): OutreachMessage {
    const row = this.database.prepare("SELECT * FROM outreach_message WHERE id=1").get() as Row;
    return { text: String(row.text), isSample: Number(row.is_sample) === 1, updatedAt: String(row.updated_at) };
  }

  saveMessage(text: string, at: string): OutreachMessage {
    this.database.prepare("UPDATE outreach_message SET text=?, is_sample=0, updated_at=? WHERE id=1").run(text, at);
    return this.getMessage();
  }

  getTone(): ToneGuidelines {
    const row = this.database.prepare("SELECT * FROM tone_guidelines WHERE id='default'").get() as Row;
    return { id: "default", label: String(row.label), status: row.status as ToneGuidelines["status"], rolePrompt: String(row.role_prompt), systemPrompt: String(row.system_prompt), updatedAt: String(row.updated_at) };
  }

  getToneStyle(): ToneStyle {
    const row = this.database.prepare("SELECT value FROM app_settings WHERE key='tone_style'").get() as Row | undefined;
    return TONE_STYLES.find((style) => style === row?.value) ?? "direct";
  }

  saveToneStyle(style: ToneStyle): void {
    this.database.prepare("INSERT INTO app_settings(key, value) VALUES ('tone_style', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(style);
  }

  /** A store's status always follows what it actually has: its newest drafts, then its research, then nothing. */
  private settleStatus(storeId: string, note: string | null, at: string): void {
    if (this.getRunningResearch(storeId)) return;
    const draft = this.listDrafts(storeId)[0];
    const status: StoreStatus = draft
      ? draft.status === "draft" ? "drafts_ready" : draft.status
      : this.getShownInfo(storeId) ? "research_ready" : "not_started";
    this.setStoreStatus(storeId, status, note, at);
  }

  getResearchRun(runId: string): ResearchRun | null {
    const row = this.database.prepare("SELECT * FROM research_runs WHERE id=?").get(runId) as Row | undefined;
    return row ? mapRun(row) : null;
  }

  getShownResearch(storeId: string): ResearchRun | null {
    const row = this.database.prepare(`SELECT r.* FROM research_shown s JOIN research_runs r ON r.id=s.run_id WHERE s.store_id=?`).get(storeId) as Row | undefined;
    return row ? mapRun(row) : null;
  }

  private setStoreStatus(storeId: string, status: StoreStatus, note: string | null, updatedAt: string): void {
    this.database.prepare("UPDATE stores SET status=?, status_note=?, updated_at=? WHERE id=?").run(status, note, updatedAt, storeId);
  }
}

function mapStore(row: Row): Store {
  return {
    id: String(row.id), name: String(row.name), website: String(row.website), researchUrl: String(row.research_url), city: String(row.city), segment: row.segment as Store["segment"],
    status: row.status as StoreStatus, statusNote: row.status_note == null ? null : String(row.status_note),
    createdAt: String(row.created_at), updatedAt: String(row.updated_at), verifiedOn: String(row.verified_on), verificationUrl: String(row.verification_url)
  };
}

function mapRun(row: Row): ResearchRun {
  return {
    runId: String(row.id), storeId: String(row.store_id), state: row.state as ResearchRun["state"],
    step: row.step == null ? null : row.step as ResearchStep,
    detail: row.detail == null ? null : String(row.detail),
    stepsDone: JSON.parse(String(row.steps_done ?? "[]")) as ResearchStep[],
    startedAt: String(row.started_at), finishedAt: row.finished_at == null ? null : String(row.finished_at),
    result: row.result_json == null ? null : JSON.parse(String(row.result_json)),
    error: row.error_code == null ? null : String(row.error_code)
  };
}

function mapDraft(row: Row): DraftVersion {
  return {
    id: String(row.id), storeId: String(row.store_id), versionNumber: Number(row.version_number), status: row.status as DraftVersion["status"],
    origin: row.origin as DraftVersion["origin"], toneStyle: row.tone_style as ToneStyle,
    selectedFindings: JSON.parse(String(row.selected_findings_json)) as FindingKey[], emails: JSON.parse(String(row.emails_json)) as DraftSet,
    createdAt: String(row.created_at), approvedAt: row.approved_at == null ? null : String(row.approved_at)
  };
}
