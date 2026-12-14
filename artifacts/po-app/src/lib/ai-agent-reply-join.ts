/**
 * Joins the text pieces of one reply as they stream in. A piece that only repeats the sentence(s)
 * the reply already ends with is dropped (shown and spoken once), and a piece that starts a new
 * sentence right after a full stop gets its space ("printing.The" read as one word).
 */
const sameWords = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

export function joinReplyChunk(full: string, chunk: string): { full: string; added: string } {
  const piece = String(chunk ?? "");
  if (!piece) return { full, added: "" };
  if (!full) return { full: piece, added: piece };
  const said = sameWords(full);
  const next = sameWords(piece);
  // A whole sentence (or more) the reply already ends with: a repeat.
  if (next.length >= 12 && /[.!?]$/.test(next) && said.endsWith(next)) {
    const before = said.slice(0, said.length - next.length);
    if (!before || /[.!?]\s*$/.test(before)) return { full, added: "" };
  }
  const added = /[.!?]$/.test(full) && /^[A-Z"'(]/.test(piece) ? ` ${piece}` : piece;
  return { full: full + added, added };
}
