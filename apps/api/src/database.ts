import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RESEARCH_STEPS, type ResearchResult } from "@eric-demo/contracts";
import { SRIVANT_TONE_GUIDELINES } from "@eric-demo/email-generator";

export function openDatabase(databasePath: string): DatabaseSync {
  mkdirSync(dirname(databasePath), { recursive: true });
  const database = new DatabaseSync(databasePath);
  database.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;");
  migrate(database);
  seedConfiguration(database);
  return database;
}

function migrate(database: DatabaseSync): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS stores (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      website TEXT NOT NULL,
      research_url TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      segment TEXT NOT NULL CHECK(segment IN ('womens_mid', 'premium', 'mens')),
      status TEXT NOT NULL DEFAULT 'not_started',
      status_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
      ,verified_on TEXT NOT NULL DEFAULT ''
      ,verification_url TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS tone_guidelines (
      id TEXT PRIMARY KEY CHECK(id = 'default'),
      label TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('placeholder', 'ready')),
      role_prompt TEXT NOT NULL,
      system_prompt TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS outreach_message (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      text TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS research_runs (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL REFERENCES stores(id),
      state TEXT NOT NULL,
      step TEXT,
      steps_done TEXT NOT NULL DEFAULT '[]',
      started_at TEXT NOT NULL,
      finished_at TEXT,
      error_code TEXT,
      result_json TEXT,
      is_saved INTEGER NOT NULL DEFAULT 0
    );

    CREATE UNIQUE INDEX IF NOT EXISTS one_running_research_per_store
      ON research_runs(store_id) WHERE state = 'running';

    CREATE TABLE IF NOT EXISTS research_shown (
      store_id TEXT PRIMARY KEY REFERENCES stores(id),
      run_id TEXT NOT NULL REFERENCES research_runs(id),
      shown_is_saved INTEGER NOT NULL DEFAULT 0,
      shown_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pricing_config (
      segment TEXT PRIMARY KEY,
      eric_wholesale REAL NOT NULL,
      eric_retail REAL NOT NULL,
      note TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS draft_versions (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL REFERENCES stores(id),
      version_number INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      selected_findings_json TEXT NOT NULL,
      emails_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      approved_at TEXT,
      UNIQUE(store_id, version_number)
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  ensureColumn(database, "research_runs", "steps_done", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(database, "research_runs", "detail", "TEXT");
  ensureColumn(database, "outreach_message", "is_sample", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn(database, "draft_versions", "origin", "TEXT NOT NULL DEFAULT 'written'");
  ensureColumn(database, "draft_versions", "tone_style", "TEXT NOT NULL DEFAULT 'direct'");
  ensureColumn(database, "stores", "research_url", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(database, "stores", "city", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(database, "stores", "verified_on", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(database, "stores", "verification_url", "TEXT NOT NULL DEFAULT ''");
}

function seedConfiguration(database: DatabaseSync): void {
  const now = new Date().toISOString();
  database.prepare(`
    INSERT INTO tone_guidelines(id, label, status, role_prompt, system_prompt, updated_at)
    VALUES ('default', ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      label = excluded.label,
      status = excluded.status,
      role_prompt = excluded.role_prompt,
      system_prompt = excluded.system_prompt,
      updated_at = excluded.updated_at
  `).run(
    SRIVANT_TONE_GUIDELINES.label,
    SRIVANT_TONE_GUIDELINES.status,
    SRIVANT_TONE_GUIDELINES.rolePrompt,
    SRIVANT_TONE_GUIDELINES.systemPrompt,
    now
  );
  const sample = readFileSync(new URL("../../../data/seeds/outreach-message.txt", import.meta.url), "utf8").replaceAll("\r\n", "\n").trim();
  database.prepare(`INSERT INTO outreach_message(id, text, is_sample, updated_at) VALUES (1, ?, 1, ?)
    ON CONFLICT(id) DO UPDATE SET text=excluded.text, updated_at=excluded.updated_at WHERE outreach_message.is_sample=1`).run(sample, now);
  const insertPricing = database.prepare(`
    INSERT OR IGNORE INTO pricing_config(segment, eric_wholesale, eric_retail, note)
    VALUES (?, ?, ?, 'Demo placeholder; Srivant must confirm')
  `);
  insertPricing.run("womens_mid", 55, 138);
  insertPricing.run("premium", 82, 205);
  insertPricing.run("mens", 64, 160);
  seedStores(database, now);
  seedResearch(database);
}

interface SeedStore {
  id: string; name: string; website: string; researchUrl: string; city: string;
  segment: string; verifiedOn: string; verificationUrl: string;
}

function seedStores(database: DatabaseSync, now: string): void {
  const file = new URL("../../../data/seeds/stores.json", import.meta.url);
  const stores = JSON.parse(readFileSync(file, "utf8")) as SeedStore[];
  const upsert = database.prepare(`
    INSERT INTO stores(id, name, website, research_url, city, segment, status, created_at, updated_at, verified_on, verification_url)
    VALUES (?, ?, ?, ?, ?, ?, 'not_started', ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, website=excluded.website, research_url=excluded.research_url,
      city=excluded.city, segment=excluded.segment, verified_on=excluded.verified_on, verification_url=excluded.verification_url,
      updated_at=excluded.updated_at
  `);
  for (const store of stores) upsert.run(store.id, store.name, store.website, store.researchUrl, store.city, store.segment, now, now, store.verifiedOn, store.verificationUrl);
}

/** Results saved earlier by the scanner, so a fresh install has real research to show. They keep their original date. */
function seedResearch(database: DatabaseSync): void {
  const file = new URL("../../../data/seeds/research.json", import.meta.url);
  if (!existsSync(file)) return;
  const results = JSON.parse(readFileSync(file, "utf8")) as ResearchResult[];
  for (const result of results) {
    if (database.prepare("SELECT 1 FROM research_shown WHERE store_id=?").get(result.storeId)) continue;
    const id = `seed_${result.storeId}`;
    database.prepare(`INSERT OR IGNORE INTO research_runs(id, store_id, state, steps_done, started_at, finished_at, result_json, is_saved)
      VALUES (?, ?, 'completed', ?, ?, ?, ?, 1)`).run(id, result.storeId, JSON.stringify(RESEARCH_STEPS), result.savedOn, result.savedOn, JSON.stringify(result));
    database.prepare("INSERT INTO research_shown(store_id, run_id, shown_is_saved, shown_at) VALUES (?, ?, 1, ?)").run(result.storeId, id, result.savedOn);
    database.prepare("UPDATE stores SET status='research_ready' WHERE id=? AND status='not_started'").run(result.storeId);
  }
}

function ensureColumn(database: DatabaseSync, table: string, column: string, definition: string): void {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all() as Array<Record<string, unknown>>;
  if (!columns.some((item) => item.name === column)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
