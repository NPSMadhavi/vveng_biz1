/**
 * The user talked over Veda and the browser cancelled that turn (barge-in). Like a person, she
 * keeps what they were asking: the panel sends the cut-off request in the history, followed by
 * an assistant message holding INTERRUPTED_TURN_MARKER instead of an empty "…", and the next
 * request says so (body.previousInterrupted). The model then finishes the unfinished request
 * first when the new message carries on with it ("joining date 20 July 2016" → cut off →
 * "save this form": set the date, then save), or drops it when the new message cancels or
 * switches ("stop", "never mind", "open payroll instead").
 *
 * This goes in the request's context, not the system prompt: the system prompt stays the same
 * from one request to the next, so the model server can reuse its cache of it.
 */
export const INTERRUPTED_MARKER = "[Previous response interrupted by user]";

/** What the panel puts in the history for a reply the user cut off (same text in po-app). */
export const INTERRUPTED_TURN_MARKER = "[Interrupted by user before completing action]";

type Msg = { role?: string; content?: unknown };

const text = (m: Msg | undefined) => String(m?.content ?? "").trim();

/** An assistant reply the user cut off: the marker, or the bare "…" older panels left behind. */
export function isInterruptedReply(m: Msg | undefined): boolean {
  if (m?.role !== "assistant") return false;
  const t = text(m);
  return t.includes(INTERRUPTED_TURN_MARKER) || /^(?:\.\.\.|…)$/.test(t);
}

/**
 * The request the user was making when they cut the last turn off, or "" when the last turn
 * was not cut off. `messages` ends with the new user message.
 */
export function interruptedRequest(messages: Msg[] | undefined): string {
  const rows = (messages || []).filter((m) => m?.role === "user" || m?.role === "assistant");
  let i = rows.length - 1;
  if (i < 0 || rows[i].role !== "user") return "";
  i--; // before the new message
  if (i >= 0 && isInterruptedReply(rows[i])) i--;
  else if (!(i >= 0 && rows[i].role === "user")) return ""; // a finished reply: nothing pending
  return i >= 0 && rows[i].role === "user" ? text(rows[i]).slice(0, 500) : "";
}

/**
 * Context line for the turn after an interruption, or "" when there was none. The history alone
 * is enough (an interrupted reply in it); previousInterrupted covers a cut-off reply that had
 * already finished its work.
 */
export function interruptedContextLine(previousInterrupted: unknown, messages?: Msg[]): string {
  const flagged = previousInterrupted === true || previousInterrupted === "true";
  const pending = interruptedRequest(messages);
  if (!flagged && !pending) return "";
  if (!pending) {
    return `${INTERRUPTED_MARKER} The user cut off your last reply to say this. Answer this new message directly. Do not mention the interruption, apologise for it, or repeat what was cut off; anything not finished before is not done unless a tool result shows it.`;
  }
  return [
    `${INTERRUPTED_MARKER} The user cut off your previous turn before it finished. Their unfinished request was: "${pending.replace(/"/g, "'")}".`,
    "Nothing from it is done unless a tool result in this conversation shows it.",
    "If the new message carries on with that task or completes it (for example \"save this form\", \"and set department to IT\", \"make it July 20\"), first do the unfinished request (for example set the field), then do the new message (for example save).",
    "If the new message cancels it or asks for something else (for example \"stop\", \"never mind\", \"open payroll instead\"), drop the unfinished request and do only the new message.",
    "Do not mention the interruption or apologise for it.",
  ].join(" ");
}
