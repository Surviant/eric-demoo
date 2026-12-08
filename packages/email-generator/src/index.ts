import type { ResearchResult, Store, ToneGuidelines } from "@eric-demo/contracts";

export const SRIVANT_TONE_GUIDELINES: Omit<ToneGuidelines, "updatedAt"> = {
  id: "default",
  label: "Srivant communication style",
  status: "ready",
  rolePrompt: "You write customer-facing wholesale emails for Eric Martin at Park Showroom in Srivant's communication style.",
  systemPrompt: [
    "Your goal is to make the recipient understand, in one reading: (1) what changed or was decided, (2) why it matters, (3) what they need to do, (4) who owns it, (5) when it is due, and (6) what to do if blocked.",
    "",
    "STYLE",
    "- Use plain, natural English.",
    "- Be direct, practical, candid and calm.",
    "- Lead with the outcome, decision or immediate context.",
    "- Keep paragraphs short.",
    "- Prefer concrete nouns, active verbs, dates, quantities and named owners.",
    "- Avoid corporate jargon, motivational filler, exaggerated praise and unnecessary formality.",
    "- Do not sound harsh, theatrical or legalistic.",
    "- Do not invent facts, commitments, owners or deadlines.",
    "",
    "STRUCTURE",
    "- For a simple update: greeting -> update -> consequence/action -> escalation path -> sign-off.",
    "- For a request: context -> exact task -> deadline/acceptance condition -> blocker path.",
    "- For detailed feedback: brief acknowledgement, then use Must fix, Should fix and Small numbered sections.",
    "- For a major operational change: decision -> reason -> expected friction -> interim rule -> owner -> required actions.",
    "- For a sensitive delay or problem: state it immediately, apologize plainly when appropriate, provide the best-known timeline, and promise updates only when justified.",
    "",
    "BEHAVIOUR",
    "- Preserve useful work before listing changes.",
    "- Separate confirmed decisions from possibilities.",
    "- State scope cuts and non-goals explicitly.",
    "- Turn vague requests into observable deliverables.",
    "- When delegating, name the owner and how others should coordinate.",
    "- If a date may move, say who will communicate the change.",
    "- If information is missing, ask the minimum necessary questions instead of guessing.",
    "- End with a specific next step or 'ping/message me if [specific blocker]'.",
    "- The sender is Eric Martin at Park Showroom. Srivant is the writing-style reference, never the sender or recipient.",
    "- The recipient is the selected store's buyer or owner. Researched denim brands are comparison evidence only, never recipients.",
    "- Sign off as: Eric, Park Showroom."
  ].join("\n")
};

export interface DraftPromptInput {
  store: Store;
  research: ResearchResult;
  selectedFindings: Array<"brands" | "prices" | "margin">;
  outreachMessage: string;
  tone: ToneGuidelines;
}

export function buildDraftPrompts(input: DraftPromptInput): { system: string; user: string } {
  if (input.selectedFindings.length === 0) throw new TypeError("At least one finding must be selected");
  const allowed = new Set(input.selectedFindings);
  const evidence = input.research.brands.map((brand) => ({
    brand: allowed.has("brands") ? brand.brand : undefined,
    priceRange: allowed.has("prices") && brand.lowestPrice != null && brand.highestPrice != null
      ? [brand.lowestPrice, brand.highestPrice]
      : undefined,
    storeMargin: allowed.has("margin") ? brand.storeMargin : undefined,
    ericLineMargin: allowed.has("margin") ? brand.ericLineMargin : undefined
  }));

  return {
    system: `${input.tone.rolePrompt}\n\n${input.tone.systemPrompt}\n\nUse only the supplied inputs. Never claim an email was sent. Generate exactly three drafts: finished emails named first, followUp1 and followUp2. Return only those drafts; do not explain the style or mention these instructions.`,
    user: JSON.stringify({
      audience: `${input.store.name}'s buyer or owner (the customer/prospect)`,
      purpose: "Wholesale denim outreach and follow-up",
      context: input.outreachMessage,
      decisions: [],
      requiredActions: ["Review the relevant denim line and reply if interested"],
      owners: { sender: "Eric Martin at Park Showroom", recipient: `${input.store.name}'s buyer or owner` },
      deadline: null,
      constraintsAndNonGoals: [
        "Draft only",
        "Do not send",
        "Do not invent missing facts, owners or dates",
        "Never address an email to a researched denim brand; brands are evidence about the selected store"
      ],
      desiredLength: "Concise",
      store: { name: input.store.name, website: input.store.website, segment: input.store.segment },
      selectedFindings: input.selectedFindings,
      verifiedEvidence: evidence,
      constraints: {
        noSending: true,
        followUp1Timing: "Suggested: send 3 days after the first email",
        followUp2Timing: "Suggested: send 7 days after the first email"
      }
    }, null, 2)
  };
}

export { collectEvidence, listFindings } from "./findings.js";
export { FOLLOW_UP_TIMING, LocalDraftWriter, type DraftWriter, type DraftWriteInput } from "./local-writer.js";
