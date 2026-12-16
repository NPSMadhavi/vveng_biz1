/**
 * Agent Engine session and history helpers. Which tool or path a turn takes is the model's
 * decision; nothing here classifies what the user said.
 */

export type VedaIntent =
  | "navigate"
  | "form_action"
  | "data_query"
  | "ui_control"
  | "ui_design"
  | "chitchat"
  | "infra_monitor"
  | "unclear";

export function engineSessionId(companyId: number | string | undefined, userId: number | string | undefined, clientSession?: string): string {
  const client = String(clientSession || "").trim();
  if (client && /^[\w.:-]{4,128}$/.test(client)) return client.startsWith("veda-engine:") ? client : `veda-engine:${client}`;
  return `veda-engine:${companyId || 0}:${userId || 0}`;
}

export function engineHistoryFromMessages(
  messages: Array<{ role?: string; content?: unknown }> | undefined,
  cap = 12,
): Array<{ role: string; content: string }> {
  const rows = (messages || [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && String(m?.content ?? "").trim())
    .map((m) => ({ role: String(m.role), content: String(m.content).trim() }));
  // Drop the latest user message — it is sent as `message`.
  const withoutLatestUser = [...rows];
  for (let i = withoutLatestUser.length - 1; i >= 0; i--) {
    if (withoutLatestUser[i].role === "user") {
      withoutLatestUser.splice(i, 1);
      break;
    }
  }
  return stableTail(withoutLatestUser, Math.max(2, cap));
}

/**
 * A fact for the model when nothing came before: with an empty history it quoted the question
 * itself for "previously what I said". Said only when there is no earlier user message.
 */
export const NO_EARLIER_MESSAGE_LINE =
  "Earlier user messages in this conversation: none (the current message is the first one; it is not an earlier message).";
export function earlierMessagesLine(messages: Array<{ role?: string; content?: unknown }> | undefined): string {
  return engineHistoryFromMessages(messages, 12).some((m) => m.role === "user") ? "" : NO_EARLIER_MESSAGE_LINE;
}

/**
 * The recent part of a conversation that only ever grows at its end between turns. The model
 * server reuses what it has already read only when the new prompt starts exactly like the last
 * one; a "last 12" window drops the oldest message on every turn, so every turn was read again
 * from the tools on (13–14 s on the 27B instead of 1–3 s). Here the start moves forward `cap`
 * messages at a time: between `cap` and `2*cap - 1` messages are kept, and the prompt keeps its
 * start for `cap / 2` turns at a stretch. The engine applies the same rule.
 */
export function stableTail<T>(items: T[], cap: number): T[] {
  if (items.length <= cap) return items;
  const start = Math.floor((items.length - cap) / cap) * cap;
  return items.slice(start);
}
