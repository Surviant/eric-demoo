import { STORE_NAME_PLACEHOLDER, type DraftSet, type ToneStyle } from "@eric-demo/contracts";
import type { DraftPromptInput } from "./index.js";
import { collectEvidence, dollars, joinWords, priceWords, type Evidence } from "./findings.js";

export interface DraftWriteInput extends DraftPromptInput {
  style: ToneStyle;
  /** Changes the wording when the same request is written again. */
  variation: number;
}

/** Anything that can turn research into three drafts. Swap the implementation to use an AI provider later. */
export interface DraftWriter {
  write(input: DraftWriteInput): Promise<DraftSet>;
}

export const FOLLOW_UP_TIMING = ["Suggested: send 3 days after the first email", "Suggested: send 7 days after the first email"] as const;
const SIGN_OFF = "Eric\nPark Showroom";
const GREETING = /^(hi|hello|hey|dear|good (morning|afternoon))\b/i;
const CLOSING = /^(thanks|thank you|best|regards|kind regards|warm regards|cheers|sincerely|talk soon|eric)\b.{0,40}$/im;

type Lines = readonly [string, string];
interface Voice {
  subject: Lines; ask: Lines; askAgain: Lines; opener2: Lines; opener3: Lines; close3: Lines;
  seen: (what: string) => Lines;
}

const VOICES: Record<ToneStyle, Voice> = {
  direct: {
    subject: ["Denim for {store}", "A denim line for {store}"],
    seen: (what) => [`I looked through the denim on your site and saw ${what}.`, `Before writing, I checked your site. I saw ${what}.`],
    ask: ["Would you like to see the line? Reply here and I'll set up a time that suits you.", "If it's worth a look, reply with a day that works and I'll arrange it."],
    opener2: ["Following up on my note about denim.", "Coming back to my email about the denim line."],
    askAgain: ["Is this something you'd look at for the store? A yes or no is fine.", "Should I set up a time to show you the line, or is now not right?"],
    opener3: ["This is my last note about the denim line.", "I'll keep this short, and it's the last one from me."],
    close3: ["If you'd like to see it, reply any time. If not, no action needed.", "If the timing is better later, tell me when and I'll come back to you then."]
  },
  warm: {
    subject: ["Hello from Park Showroom", "A hello, and some denim for {store}"],
    seen: (what) => [`I spent some time on your site and noticed ${what}.`, `I had a look around your online store and saw ${what}.`],
    ask: ["I'd be glad to show you the line. Is there a day that suits you?", "If you're open to it, I'd love to walk you through the line. What day is easiest?"],
    opener2: ["I hope your week is going well. I wanted to come back to my note about denim.", "Just checking in on the denim line I wrote to you about."],
    askAgain: ["Would it help to see a few pieces? I'm happy to work around your schedule.", "If you have any questions about the line, I'm glad to answer them."],
    opener3: ["I know how busy a store gets, so this will be my last note for now.", "One last hello from me about the denim line."],
    close3: ["If you'd ever like to see it, my door is open. Thank you for reading.", "Whenever the time is right, just reply here. Thank you for your time."]
  },
  brief: {
    subject: ["Denim for {store}?", "{store} + our denim line"],
    seen: (what) => [`On your site: ${what}.`, `I saw ${what} on your site.`],
    ask: ["Worth a look?", "Want to see the line?"],
    opener2: ["Quick follow-up on the denim line.", "Checking back on denim."],
    askAgain: ["Yes, no or later?", "Open to a quick look?"],
    opener3: ["Last note from me on this.", "Closing the loop on denim."],
    close3: ["Reply any time if you want to see it.", "If later is better, tell me when."]
  }
};

/**
 * Deterministic demo implementation of the stored Srivant-style rules.
 * Eric is always the sender, the selected store's buying team is always the recipient,
 * and researched brands can only appear as evidence in the body.
 */
export class LocalDraftWriter implements DraftWriter {
  async write(input: DraftWriteInput): Promise<DraftSet> {
    if (input.selectedFindings.length === 0) throw new TypeError("At least one finding must be selected");
    const pick = (lines: Lines): string => lines[Math.abs(input.variation) % 2]!.replaceAll("{store}", input.store.name);
    const voice = VOICES[input.style];
    const evidence = collectEvidence(input.research, input.selectedFindings);
    const message = splitMessage(input.outreachMessage.replaceAll(STORE_NAME_PLACEHOLDER, input.store.name));
    const greeting = customerGreeting(message.greeting, input.store.name);
    const signOff = message.signOff ?? SIGN_OFF;
    const subject = pick(voice.subject);
    const what = seenWords(evidence);
    const margin = marginWords(evidence);
    const join = (...parts: Array<string | null>): string => parts.filter(Boolean).join("\n\n");

    return {
      first: { subject, body: join(greeting, ...message.paragraphs, what && pick(voice.seen(what)), margin, pick(voice.ask), signOff) },
      followUp1: { subject: `Re: ${subject}`, body: join(greeting, pick(voice.opener2), reminder(evidence), pick(voice.askAgain), signOff), timingLabel: FOLLOW_UP_TIMING[0] },
      followUp2: { subject: `Re: ${subject}`, body: join(greeting, pick(voice.opener3), pick(voice.close3), signOff), timingLabel: FOLLOW_UP_TIMING[1] }
    };
  }
}

/** A saved generic greeting is replaced so a brand or stale store can never become the addressee. */
function customerGreeting(savedGreeting: string | null, storeName: string): string {
  if (!savedGreeting || !savedGreeting.toLocaleLowerCase().includes(storeName.toLocaleLowerCase())) {
    return `Hi ${storeName} team,`;
  }
  return savedGreeting;
}

function seenWords({ brands, priceRange }: Evidence): string | null {
  if (brands.length > 0) return joinWords(brands) + (priceRange ? `, with full-price jeans ${priceWords(priceRange)}` : "");
  return priceRange ? `full-price jeans ${priceWords(priceRange)}` : null;
}

/** Dollar figures reveal a shelf price, so they appear only when prices were ticked too. */
function marginWords({ margin, priceRange }: Evidence): string | null {
  if (!margin) return null;
  return priceRange
    ? `My estimate is that a ${dollars(margin.shelfPrice)} pair leaves you about ${dollars(margin.storeDollars[0])} to ${dollars(margin.storeDollars[1])} today. Our line at the same shelf price would leave about ${dollars(margin.ericDollars)}.`
    : `My estimate is that you keep about ${margin.storePercent[0]} to ${margin.storePercent[1]} percent on a typical pair today. Our line at the same shelf price would leave about ${margin.ericPercent} percent.`;
}

function reminder(evidence: Evidence): string | null {
  const { margin, priceRange, brands } = evidence;
  if (margin) {
    return priceRange
      ? `The main point: at a ${dollars(margin.shelfPrice)} shelf price, I estimate our line would leave you about ${dollars(margin.ericDollars)} a pair.`
      : `The main point: I estimate our line would leave you about ${margin.ericPercent} percent of the shelf price.`;
  }
  if (brands.length > 0) return `I think it could sit well next to ${joinWords(brands)}.`;
  return priceRange ? `I had your current denim prices in mind, ${priceWords(priceRange)}.` : null;
}

/** People paste whole emails as their message, so keep their greeting and sign-off instead of adding a second one. */
function splitMessage(text: string): { greeting: string | null; paragraphs: string[]; signOff: string | null } {
  const paragraphs = text.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  let greeting: string | null = null;
  const first = paragraphs[0];
  if (first && GREETING.test(first)) {
    const [line = "", ...rest] = first.split("\n");
    if (line.length <= 80) {
      greeting = line;
      if (rest.length > 0) paragraphs[0] = rest.join("\n").trim(); else paragraphs.shift();
    }
  }
  const last = paragraphs.at(-1);
  const signOff = paragraphs.length > 1 && last && last.length <= 160 && CLOSING.test(last.split("\n")[0]!) ? paragraphs.pop()! : null;
  return { greeting, paragraphs, signOff };
}
