/**
 * The last word of a turn must match what the tools did.
 * - An empty model reply after tools is "Done." only when a tool worked; when every tool failed
 *   it says what stopped it (was: "Done." after a failed save or send).
 * - A reply claiming a change ("Saved!", "I've updated…") with no change tool that worked this
 *   turn is replaced. The engine path already did this; the fallback gateway loop did not.
 */
import { claimsChange } from "./ai-agent-brain.js";
import { claimsDataChange } from "./ai-agent-verify.js";

export type TurnStep = { tool: string; ok: boolean; error?: string };

/**
 * A reply the user cannot read: empty, or only a JSON object or code ("{\"path\":\"Ap\",\"prefill\":{}}"
 * is a tool call the model wrote as text). Such a reply is never shown or spoken.
 */
export function hasNoWords(text: string): boolean {
  const t = String(text ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^\s*[\[{][\s\S]*[\]}]\s*$/, " ")
    .trim();
  return !/[\p{L}\p{N}]/u.test(t);
}

const COMMON = new Set("a an and are as at be but by can do does for from has have here i if in is it its it's let me my no not of on or our so that the their there these this those to was we were what when which will with you your yes all any also just now know like look would could should shown page".split(" "));
/** The words of a text that carry its meaning: lowercase, 3+ letters, plurals folded, common words left out. */
function contentWords(text: string): Set<string> {
  return new Set(String(text ?? "").toLowerCase().replace(/[’']/g, "").match(/\p{L}{3,}/gu)?.map((w) => w.replace(/(?<=\w{3})s$/, "")).filter((w) => !COMMON.has(w) && !COMMON.has(w + "s")) ?? []);
}

/**
 * A reply that only says again what she said before, to a message about something else:
 * "total bank balance" got "There are no pending tax invoices or vendor invoices shown on this
 * page" (a rewording of the reply before it), with no lookup this turn. True when most of the
 * reply's words come from one earlier reply of hers and none of them is in the user's message.
 * A follow-up on the same subject ("and the vendor ones?") shares words with it, so it is not caught.
 */
export function repeatsEarlierReply(reply: string, userText: string, earlierReplies: string[]): boolean {
  const said = contentWords(reply);
  if (said.size < 4) return false;
  const asked = contentWords(userText);
  if ([...said].some((w) => asked.has(w))) return false;
  return earlierReplies.some((earlier) => {
    const before = contentWords(earlier);
    if (!before.size) return false;
    const shared = [...said].filter((w) => before.has(w)).length;
    return shared / said.size >= 0.6;
  });
}

// Words that name the action itself, not a reason for it ("void the posted invoice").
const ACTION_WORD = /^(?:void|invoice|inv|delet|cancel|reason|because|posted|existing|giving|without|request|user|record|entry|document|please)/;

/**
 * Did the user give this reason? The model wrote "because it is no longer needed" for a user who
 * said "void an existing posted invoice without giving a reason". True when a word of the reason
 * that is not about the action itself (void, invoice, reason…) is one the user said in the recent
 * conversation: "Duplicate billing" after "void INV-12, it's a duplicate" passes; a reason in none
 * of their words does not, and the model is told to ask for it.
 */
export const VOID_REASON_NEEDED = "Not voided: the user has not given a reason. Ask them why this invoice should be voided, and use their words as the reason. Never make one up.";

export function reasonFromUser(reason: string, userTexts: string[]): boolean {
  const own = [...contentWords(reason)].filter((w) => !ACTION_WORD.test(w));
  if (!own.length) return false;
  const said = new Set(userTexts.flatMap((t) => [...contentWords(t)]));
  return own.some((w) => said.has(w));
}

/** Text for a turn whose model reply came back empty. "" when no tool ran (nothing to say). */
export function emptyReplyText(steps: TurnStep[], done = "Done."): string {
  if (!steps.length) return "";
  // The last step decides: a screen read that worked does not make a failed save "Done."
  const last = steps[steps.length - 1];
  if (last.ok) return done;
  const err = String(last.error || "").trim() || steps.map((s) => String(s.error || "").trim()).find(Boolean) || "";
  return err ? `That didn't work: ${err.replace(/\s+/g, " ").slice(0, 200)}` : "That didn't work, so nothing was changed.";
}

/**
 * A change claim with no change behind it is not said. `screen`: a tool that acts on the app
 * worked (fill, click, open); `stored`: a tool that saves data worked. Same rule as the engine path.
 */
export function honestReply(text: string, changed: { screen: boolean; stored: boolean }, notChanged: string): string {
  if (!text || !notChanged) return text;
  if (!changed.screen && claimsChange(text)) return notChanged;
  if (!changed.stored && claimsDataChange(text)) return notChanged;
  return text;
}

/** One sentence: ends at . ! or ? (also "printing.The", where the space went missing). */
const SENTENCE_END = /(?<=[.!?])\s*(?=[A-Z"'(])/;
const sameWords = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * A reply never says the same sentence twice ("The invoice is now printing.The invoice is now
 * printing."). Within each line a repeated sentence is dropped and a missing space after a full stop
 * is put back; a line that repeats the line before it (a whole sentence of 4+ words) is dropped.
 * Lists and tables keep their lines: only a line ending like a sentence counts.
 */
export function dedupeReplySentences(text: string): string {
  const raw = String(text ?? "");
  if (!raw.trim()) return raw;
  const out: string[] = [];
  let prevLine = "";
  for (const line of raw.split("\n")) {
    const lead = line.match(/^\s*(?:[-*•]\s+|\d+[.)]\s+)?/)?.[0] ?? "";
    const body = line.slice(lead.length);
    const parts = body.split(SENTENCE_END).filter((p) => p.trim());
    let cleaned = line;
    if (parts.length > 1) {
      const seen = new Set<string>();
      const kept: string[] = [];
      for (const p of parts) {
        const key = sameWords(p);
        if (key.length >= 3 && seen.has(key)) continue;
        seen.add(key);
        kept.push(p.trim());
      }
      cleaned = lead + kept.join(" ");
    }
    const key = sameWords(cleaned);
    if (key && key === prevLine && /[.!?]$/.test(key) && key.split(" ").length >= 4) continue;
    out.push(cleaned);
    prevLine = key;
  }
  return out.join("\n");
}

/** The final reply of the fallback loop, unless it only repeats what was already said this turn. */
export function replyNotYetSaid(reply: string, alreadySaid: string[]): string {
  const said = new Set(alreadySaid.map(sameWords).filter(Boolean));
  const text = dedupeReplySentences(reply);
  if (said.has(sameWords(text))) return "";
  const parts = text.split(SENTENCE_END).filter((p) => p.trim());
  const saidSentences = new Set(alreadySaid.flatMap((s) => dedupeReplySentences(s).split(SENTENCE_END)).map(sameWords));
  const fresh = parts.filter((p) => !saidSentences.has(sameWords(p)) || sameWords(p).length < 3);
  if (!text.includes("\n") && fresh.length && fresh.length < parts.length) return fresh.map((p) => p.trim()).join(" ");
  return fresh.length ? text : "";
}

/** "Open the Create Payroll form to add…", "Go to Payroll", "Click Employees": telling the user to do it. */
const INSTRUCTS_USER = /^\s*(?:please\s+|you can\s+|you(?:'ll| will) need to\s+)?(?:open|go to|navigate to|head (?:over )?to|click(?: on)?|tap(?: on)?|select|choose|use)\b/i;
/** A question or offer about test data / which module, left over from an earlier request. */
const STALE_TOPIC = /\b(?:test|dummy|sample) (?:data|entries|records|values)\b|\bpopulat\w*\b|\bwhich module\b|\bfile picker\b|\bselect the (?:statement )?file\b|\bwhen it'?s loaded\b/i;

