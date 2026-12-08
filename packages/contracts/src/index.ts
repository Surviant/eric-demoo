export const STORE_SEGMENTS = ["womens_mid", "premium", "mens"] as const;
export type StoreSegment = (typeof STORE_SEGMENTS)[number];

export const STORE_STATUSES = ["not_started", "researching", "research_ready", "drafts_ready", "approved", "rejected"] as const;
export type StoreStatus = (typeof STORE_STATUSES)[number];

export interface Store {
  id: string;
  name: string;
  website: string;
  researchUrl: string;
  city: string;
  segment: StoreSegment;
  status: StoreStatus;
  statusNote: string | null;
  createdAt: string;
  updatedAt: string;
  verifiedOn: string;
  verificationUrl: string;
}

export interface MarginRange {
  dollarsPerPair: readonly [number, number];
  percent: readonly [number, number];
}

export interface BrandResearch {
  brand: string;
  lowestPrice: number | null;
  highestPrice: number | null;
  typicalPrice: number | null;
  stylesSeen: number;
  storeCostRange: readonly [number, number] | null;
  storeMargin: MarginRange | null;
  ericLineMargin: MarginRange | null;
  evidenceUrls: string[];
  marginNote: string | null;
}

export interface ResearchResult {
  storeId: string;
  summary: string[];
  contactEmail: string | null;
  brands: BrandResearch[];
  savedOn: string;
}

export interface ToneGuidelines {
  id: "default";
  label: string;
  status: "placeholder" | "ready";
  rolePrompt: string;
  systemPrompt: string;
  updatedAt: string;
}

export const TONE_STYLES = ["direct", "warm", "brief"] as const;
export type ToneStyle = (typeof TONE_STYLES)[number];

export const FINDING_KEYS = ["brands", "prices", "margin"] as const;
export type FindingKey = (typeof FINDING_KEYS)[number];

/** One thing a draft may mention. `text` is the sentence the research supports; `reason` says why it can't be used. */
export interface Finding {
  key: FindingKey;
  available: boolean;
  text: string | null;
  reason: string | null;
}

export interface DraftEmail {
  subject: string;
  body: string;
  timingLabel?: string;
}

export interface DraftSet {
  first: DraftEmail;
  followUp1: DraftEmail;
  followUp2: DraftEmail;
}

export interface CreateDraftRequest {
  storeId: string;
  selectedFindings: FindingKey[];
}

export interface DraftVersion {
  id: string;
  storeId: string;
  versionNumber: number;
  status: "draft" | "approved" | "rejected";
  origin: "written" | "edited";
  toneStyle: ToneStyle;
  selectedFindings: FindingKey[];
  emails: DraftSet;
  createdAt: string;
  approvedAt: string | null;
}

export const STORE_NAME_PLACEHOLDER = "{Store name}";
export const OUTREACH_MESSAGE_MAX = 4000;

export interface OutreachMessage {
  text: string;
  /** True until someone saves their own message. */
  isSample: boolean;
  updatedAt: string;
}

export const REPLY_CATEGORIES = [
  "pricing", "terms", "margin_objection", "other_brands", "unclear",
  "out_of_office", "unsubscribe", "not_now", "bounce", "wrong_contact"
] as const;
export type ReplyCategory = (typeof REPLY_CATEGORIES)[number];

export interface SortedReply {
  id: string;
  from: string;
  subject: string;
  body: string;
  category: ReplyCategory;
  needsEric: boolean;
  reason: string;
  followUpsStopped: boolean;
}

export const RESEARCH_STEPS = ["reading_site", "finding_brands", "checking_prices", "comparing_margin"] as const;
export type ResearchStep = (typeof RESEARCH_STEPS)[number];

export interface ResearchRun {
  runId: string;
  storeId: string;
  state: "running" | "completed" | "failed";
  step: ResearchStep | null;
  /** What the scanner is doing right now, such as the page it is reading. */
  detail: string | null;
  stepsDone: ResearchStep[];
  startedAt: string;
  finishedAt: string | null;
  result: ResearchResult | null;
  error: string | null;
}

export function isStoreSegment(value: unknown): value is StoreSegment {
  return typeof value === "string" && STORE_SEGMENTS.includes(value as StoreSegment);
}

export function assertNonEmptyText(value: unknown, field: string): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new TypeError(`${field} must be a non-empty string`);
  }
}
