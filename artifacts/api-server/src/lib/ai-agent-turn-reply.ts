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

/**
 * The reply to a plain "open <page>" says what was done ("Opening Payroll Processing.").
 * - The page opened but the model told the user to open something, or went back to an earlier
 *   topic (test data, which module): "Opening <page>." instead.
 * - Nothing opened but the reply is about that earlier topic: say the page was not opened.
 * Any other reply (the page was not found, the discard question on an unsaved form) is kept.
 */
export function navigationReply(text: string, nav: { target: string; openedLabel: string | null }): string {
  if (!nav.target) return text;
  const reply = String(text ?? "").trim();
  if (nav.openedLabel) {
    if (!reply || INSTRUCTS_USER.test(reply) || STALE_TOPIC.test(reply)) return `Opening ${nav.openedLabel}.`;
    return text;
  }
  if (reply && STALE_TOPIC.test(reply)) return `I couldn't find a page called "${nav.target}". Which page did you mean?`;
  return text;
}

/**
 * "why did you open …", "how come you opened that", "what did you just do": a question about her
 * last action, not a command. It is answered from the conversation; nothing is opened or changed.
 * (It used to get "Sorry, I didn't actually do that yet" (the honesty check saw "I opened…" with no
 * tool this turn) and a fresh navigateTo, whose step card was left spinning.)
 * "why don't you open payroll" is a suggestion to act, so it is not one of these.
 */
export function asksAboutLastAction(text: string): boolean {
  const t = String(text ?? "").toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
  if (!t || t.length > 160) return false;
  if (/^(?:but |so |and |hey |ok(?:ay)? )?(?:why (?:don'?t|do not|not|can'?t|won'?t)|how about)\b/.test(t)) return false;
  if (/^(?:but |so |and |hey |ok(?:ay)? )?(?:why|how come)\b.*\b(?:you|u|she)\b/.test(t)) return true;
  if (/^(?:but |so |and )?(?:why|how come) (?:is|are|was|were|did) (?:it|this|that|the|we)\b/.test(t)) return true;
  if (/^(?:why|how come) (?:this|that|the) (?:page|one|screen|module|form)\b/.test(t)) return true;
  return /\bwhat (?:did|have) you (?:just )?(?:do|done|open|opened)\b|\bwhat happened\b|\bwhy (?:this|that) (?:page|one)\b/.test(t);
}

/** The result a tool that acts gets on such a turn (the model then answers instead). */
export const ABOUT_LAST_ACTION_BLOCKED = "Not run: the user asked about your last action. Answer the question from the conversation; do not open, fill or change anything in this turn.";

/** The note sent with a question about her last action. */
export function aboutLastActionMessage(userText: string): string {
  return `${userText}\n\n(The user is asking about what you did on your last turn. Answer in one or two sentences from the conversation: what they asked for, what you opened or did, and why. If it was not what they asked for, say so plainly and name the page that matches what they asked, then ask whether to open it. Do not call tools that act; do not open, fill or change anything in this turn.)`;
}

/** The reply when the model said nothing usable to such a question. */
export function lastActionFallback(previousRequest: string): string {
  const asked = String(previousRequest || "").replace(/\s+/g, " ").trim().slice(0, 120);
  return asked
    ? `That was for your last request, "${asked.replace(/"/g, "'")}". If it isn't the page you wanted, tell me which one and I'll open it.`
    : "That was for your last request. If it isn't the page you wanted, tell me which one and I'll open it.";
}
