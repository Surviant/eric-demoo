import type { ReplyCategory, SortedReply } from "@eric-demo/contracts";

export interface RawReply { id: string; from: string; subject: string; body: string }
interface Rule { category: ReplyCategory; needsEric: boolean; stops?: boolean; match: RegExp; reason: string }

// Order matters: automatic messages and opt-outs are checked before anything that reads like a question.
const RULES: Rule[] = [
  { category: "bounce", needsEric: false, match: /delivery status notification|could not be delivered|undeliverable|address was not found|mailer-daemon/i, reason: "The email never arrived. The address needs checking." },
  { category: "out_of_office", needsEric: false, match: /out of (the )?office|automatic reply|auto-?reply|on vacation/i, reason: "An automatic reply. No person has answered yet." },
  { category: "unsubscribe", needsEric: false, stops: true, match: /unsubscribe|(take|remove) (us|me) (off|from)|stop (emailing|contacting)|do not contact/i, reason: "They asked not to be contacted again." },
  { category: "wrong_contact", needsEric: false, stops: true, match: /wrong (person|contact|address)|(don't|do not) handle (the )?buying|no longer work/i, reason: "This person doesn't do the buying." },
  { category: "margin_objection", needsEric: true, match: /\bmargins?\b|\bmark-?up\b|too expensive/i, reason: "They question the margin. Eric should answer this one." },
  { category: "other_brands", needsEric: true, match: /brands? we (already )?(carry|have|stock)|happy with (our|the) (current )?brands|denim wall is full/i, reason: "They're comparing with brands they already carry." },
  { category: "terms", needsEric: true, match: /\bminimums?\b|\bsamples?\b|\bterms\b|\bnet ?\d+|opening order|appointment|\bvisit\b/i, reason: "A question about minimums, samples, terms or a visit." },
  { category: "pricing", needsEric: true, match: /line ?sheet|wholesale price|price list|pricing|how much/i, reason: "They want prices or a line sheet. A good sign." },
  { category: "not_now", needsEric: false, stops: true, match: /not (right )?now|next season|buying is done|try (us )?again|not (buying|looking) (at the moment|right now)/i, reason: "Not now. They may be open to it later." }
];

/** Plain keyword rules. Anything they don't recognise goes to Eric rather than being guessed at. */
export function sortReply(reply: RawReply): SortedReply {
  const rule = RULES.find((item) => item.match.test(`${reply.subject}\n${reply.body}`));
  return {
    ...reply,
    category: rule?.category ?? "unclear",
    needsEric: rule?.needsEric ?? true,
    reason: rule?.reason ?? "It isn't clear what they want, so a person should read it.",
    followUpsStopped: rule?.stops ?? false
  };
}
