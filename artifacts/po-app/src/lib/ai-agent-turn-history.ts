/**
 * What the panel sends the server as the conversation so far.
 *
 * A reply the user cut off (barge-in while Veda was thinking or speaking) stays in the history
 * as INTERRUPTED_TURN_MARKER (after any words she had already said), never as an empty "…" and
 * never dropped. The model then sees both the unfinished request ("joining date 20 July 2016")
 * and the new message ("save this form"), and the server tells it to finish the first before
 * the second, or drop it when the new message cancels or switches (api-server veda-interrupt.ts,
 * which uses the same marker text).
 */
export const INTERRUPTED_TURN_MARKER = "[Interrupted by user before completing action]";

export type PanelTurn = {
  role: "user" | "assistant";
  content: string;
  /** A quiet status line in the log; never sent to the model. */
  notice?: boolean;
  /** The user cut this reply off before it finished. */
  interrupted?: boolean;
};

/** The history text for a cut-off reply: its words so far, then the marker. */
export function interruptedContent(content: string | undefined): string {
  const said = String(content || "").trim();
  // Once: a reply already carrying the marker keeps it as it is.
  if (said.includes(INTERRUPTED_TURN_MARKER)) return said;
  return !said || said === "…" || said === "..." ? INTERRUPTED_TURN_MARKER : `${said} ${INTERRUPTED_TURN_MARKER}`;
}

export function historyForServer(messages: readonly PanelTurn[]): Array<{ role: "user" | "assistant"; content: string }> {
  return messages
    .filter((m) => !m.notice && (m.content || m.interrupted))
    .map((m) => ({ role: m.role, content: m.role === "assistant" && m.interrupted ? interruptedContent(m.content) : m.content }));
}
