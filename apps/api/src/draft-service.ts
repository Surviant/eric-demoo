import { randomUUID } from "node:crypto";
import {
  FINDING_KEYS, OUTREACH_MESSAGE_MAX, STORE_NAME_PLACEHOLDER, TONE_STYLES,
  type DraftEmail, type DraftSet, type DraftVersion, type FindingKey, type OutreachMessage, type ToneStyle
} from "@eric-demo/contracts";
import { FOLLOW_UP_TIMING, listFindings, type DraftWriter } from "@eric-demo/email-generator";
import { ApiError } from "./api-error.js";
import { Repository } from "./repository.js";

/** Creates, edits and approves drafts. There is deliberately no way to send one. */
export class DraftService {
  private readonly runningWrites = new Map<string, Promise<DraftVersion>>();

  constructor(
    private readonly repository: Repository,
    private readonly writer: DraftWriter,
    private readonly options: { forceFail?: boolean } = {}
  ) {}

  write(storeId: string, body: unknown): Promise<DraftVersion> {
    const running = this.runningWrites.get(storeId);
    if (running) return running;
    const task = this.writeOnce(storeId, body).finally(() => {
      if (this.runningWrites.get(storeId) === task) this.runningWrites.delete(storeId);
    });
    this.runningWrites.set(storeId, task);
    return task;
  }

  private async writeOnce(storeId: string, body: unknown): Promise<DraftVersion> {
    const store = this.repository.getStore(storeId);
    if (!store) throw new ApiError("STORE_NOT_FOUND", 404);
    if (this.repository.getRunningResearch(storeId)) throw new ApiError("RESEARCH_IN_PROGRESS", 409);
    const research = this.repository.getShownResearch(storeId)?.result;
    if (!research) throw new ApiError("RESEARCH_REQUIRED", 409);
    const asked = field(body, "selectedFindings");
    const selectedFindings = FINDING_KEYS.filter((key) => Array.isArray(asked) && asked.includes(key));
    if (selectedFindings.length === 0) throw new ApiError("FINDING_REQUIRED", 400);
    const available = new Set(listFindings(research).filter((item) => item.available).map((item) => item.key));
    if (selectedFindings.some((key) => !available.has(key))) throw new ApiError("FINDING_NOT_AVAILABLE", 422);

    const toneStyle = this.repository.getToneStyle();
    let emails: DraftSet;
    try {
      if (this.options.forceFail) throw new Error("Forced draft failure");
      emails = validateGeneratedEmails(await this.writer.write({
        store, research, selectedFindings, style: toneStyle, outreachMessage: this.repository.getMessage().text,
        tone: this.repository.getTone(),
        variation: this.repository.listDrafts(storeId).filter((draft) => draft.origin === "written").length
      }));
      rejectUntickedBrands(emails, research.brands.map((item) => item.brand), selectedFindings);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError("DRAFT_WRITE_FAILED", 502);
    }
    return this.add(storeId, "written", toneStyle, selectedFindings, emails);
  }

  edit(storeId: string, body: unknown): DraftVersion {
    const drafts = this.repository.listDrafts(storeId);
    const base = drafts.find((draft) => draft.id === field(body, "baseVersionId"));
    if (!base) throw new ApiError("VERSION_NOT_FOUND", 404);
    const emails = field(body, "emails");
    return this.add(storeId, "edited", base.toneStyle, base.selectedFindings, {
      first: readEmail(field(emails, "first")),
      followUp1: { ...readEmail(field(emails, "followUp1")), timingLabel: FOLLOW_UP_TIMING[0] },
      followUp2: { ...readEmail(field(emails, "followUp2")), timingLabel: FOLLOW_UP_TIMING[1] }
    });
  }

  approve(storeId: string, versionId: string): DraftVersion {
    const drafts = this.repository.listDrafts(storeId);
    const draft = drafts.find((item) => item.id === versionId);
    if (!draft) throw new ApiError("VERSION_NOT_FOUND", 404);
    if (draft !== drafts[0]) throw new ApiError("NEWER_VERSION_EXISTS", 409);
    if (draft.status === "rejected") throw new ApiError("UNDO_REQUIRED", 409);
    return draft.status === "approved" ? draft : this.repository.setDraftStatus(draft, "approved", new Date().toISOString());
  }

  reject(storeId: string): DraftVersion {
    return this.repository.setDraftStatus(this.latest(storeId), "rejected", new Date().toISOString());
  }

  undo(storeId: string): DraftVersion {
    return this.repository.setDraftStatus(this.latest(storeId), "draft", new Date().toISOString());
  }

  saveMessage(body: unknown): OutreachMessage {
    const text = field(body, "text");
    if (typeof text !== "string" || !text.trim() || text.length > OUTREACH_MESSAGE_MAX) throw new ApiError("MESSAGE_LENGTH", 400);
    if (!text.includes(STORE_NAME_PLACEHOLDER) && field(body, "allowMissingName") !== true) throw new ApiError("STORE_NAME_MISSING", 422);
    return this.repository.saveMessage(text.trim(), new Date().toISOString());
  }

  saveToneStyle(body: unknown): ToneStyle {
    const style = TONE_STYLES.find((item) => item === field(body, "style"));
    if (!style) throw new ApiError("UNKNOWN_TONE", 400);
    this.repository.saveToneStyle(style);
    return style;
  }

  private latest(storeId: string): DraftVersion {
    const draft = this.repository.listDrafts(storeId)[0];
    if (!draft) throw new ApiError("NO_DRAFTS", 409);
    return draft;
  }

  private add(storeId: string, origin: DraftVersion["origin"], toneStyle: ToneStyle, selectedFindings: FindingKey[], emails: DraftSet): DraftVersion {
    return this.repository.addDraft({ id: `dv_${randomUUID()}`, storeId, origin, toneStyle, selectedFindings, emails, createdAt: new Date().toISOString() });
  }
}

function readEmail(value: unknown): DraftEmail {
  const subject = field(value, "subject");
  const body = field(value, "body");
  if (typeof subject !== "string" || !subject.trim() || subject.length > 200) throw new ApiError("SUBJECT_LENGTH", 400);
  if (typeof body !== "string" || !body.trim() || body.length > 6000) throw new ApiError("BODY_LENGTH", 400);
  return { subject: subject.replace(/\s+/g, " ").trim(), body: body.trim() };
}

function validateGeneratedEmails(value: unknown): DraftSet {
  return {
    first: readEmail(field(value, "first")),
    followUp1: { ...readEmail(field(value, "followUp1")), timingLabel: FOLLOW_UP_TIMING[0] },
    followUp2: { ...readEmail(field(value, "followUp2")), timingLabel: FOLLOW_UP_TIMING[1] }
  };
}

function rejectUntickedBrands(emails: DraftSet, brands: string[], selected: FindingKey[]): void {
  if (selected.includes("brands")) return;
  const text = Object.values(emails).map((email) => `${email.subject}\n${email.body}`).join("\n").toLocaleLowerCase();
  const forbidden = brands.find((brand) => brand !== "Couldn't determine" && text.includes(brand.toLocaleLowerCase()));
  if (forbidden) throw new ApiError("UNTICKED_BRAND_IN_DRAFT", 422);
}

const field = (value: unknown, key: string): unknown =>
  value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
