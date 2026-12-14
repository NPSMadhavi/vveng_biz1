/**
 * Late events of a turn that was stopped. Once a turn is interrupted, aborted or replaced by a
 * newer one, anything still arriving for it (a navigate to a page that does not exist, an error,
 * a repeated final chunk) is dropped, so no error bubbles appear after "Interrupted".
 */
export function lateTurnEventAllowed(turn: { current: boolean; aborted: boolean }): boolean {
  return turn.current && !turn.aborted;
}

type NoticeMessage = { role: string; content?: string };

const norm = (s: string) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * The same notice already stands since the user's last message ("I couldn't find that page in
 * BizOne." twice in a row). Shown once per request.
 */
export function isDuplicateNotice(messages: NoticeMessage[], text: string): boolean {
  const t = norm(text);
  if (!t) return true;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "user") return false;
    if (m.role === "assistant" && norm(m.content || "") === t) return true;
  }
  return false;
}
