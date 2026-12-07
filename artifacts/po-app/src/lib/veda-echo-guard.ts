/**
 * Half-duplex echo guard — drop STT that is the assistant hearing itself.
 * Used by the voice runtime and every STT handler (final + interim).
 */

export const ECHO_TAIL_MS = 250;
/** How long after speech that overlap with lastSpoken still counts as echo. */
export const ECHO_OVERLAP_WINDOW_MS = 15_000;
/** Echo can only arrive just after she stops talking. Past this the user is speaking. */
export const ECHO_AFTER_END_MS = 4_000;

export type EchoDropReason = "speaking" | "tail" | "overlap";

export function normalizeEchoText(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function wordOverlapRatio(transcript: string, spoken: string): number {
  const tw = normalizeEchoText(transcript).split(" ").filter((w) => w.length >= 2);
  const rw = normalizeEchoText(spoken).split(" ").filter((w) => w.length >= 2);
  if (!tw.length || !rw.length) return 0;
  const set = new Set(rw);
  const hit = tw.filter((w) => set.has(w)).length;
  return hit / tw.length;
}

export function overlapsSpokenText(transcript: string, spoken: string): boolean {
  const t = normalizeEchoText(transcript);
  const r = normalizeEchoText(spoken);
  if (!t || !r) return false;
  if (t === r) return true;

  const tWords = t.split(" ").filter(Boolean);

  // Short answers (1–2 words): only treat as echo when they are a *prefix* of the
  // spoken phrase (e.g. "sorr…", "please ch…"). Do NOT drop option tokens like
  // "male"/"female"/"yes" merely because they appear mid-question.
  if (tWords.length <= 2 && t.length <= 18) {
    // Interim cutoffs of the opening words ("Sorr…", "Please ch…")
    if (t.length >= 3 && r.startsWith(t)) return true;
    const first = r.split(" ")[0] || "";
    if (tWords.length === 1 && tWords[0].length >= 3 && first.startsWith(tWords[0])) return true;
    if (tWords.length === 2 && t.length >= 6 && r.startsWith(tWords.slice(0, 2).join(" "))) return true;
    return false;
  }

  // Longer transcripts: prefix / substring, or a long continuous run of her words.
  // Shared words alone are not echo: "how many employees are active" after
  // "There are 3 employees (1 inactive, 2 active)" is the user asking.
  if (t.length >= 6 && (r.startsWith(t) || t.startsWith(r) || r.includes(t) || t.includes(r))) {
    return true;
  }
  return longestSharedRun(t, r) >= Math.max(3, Math.ceil(tWords.length * 0.7));
}

/** Longest run of consecutive words both normalized texts share. */
export function longestSharedRun(a: string, b: string): number {
  const x = a.split(" ").filter(Boolean);
  const y = b.split(" ").filter(Boolean);
  let best = 0;
  const prev = new Array(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    let diag = 0;
    for (let j = 1; j <= y.length; j++) {
      const tmp = prev[j];
      prev[j] = x[i - 1] === y[j - 1] ? diag + 1 : 0;
      if (prev[j] > best) best = prev[j];
      diag = tmp;
    }
  }
  return best;
}

export type EchoClassifyInput = {
  transcript: string;
  isSpeaking: boolean;
  ttsFinishedAt: number;
  lastSpokenText: string;
  lastSpokenAt: number;
  now?: number;
};

/** Return drop reason, or null if the transcript should be kept. */
export function classifyEchoDrop(input: EchoClassifyInput): EchoDropReason | null {
  const now = input.now ?? Date.now();
  const t = String(input.transcript || "").trim();
  if (!t) return null;

  // Never drop bare wake ("veda" / "hey veda") — short wakes often land in the echo tail.
  if (isWakeOnlyUtterance(t)) return null;

  if (input.isSpeaking) return "speaking";

  if (input.ttsFinishedAt > 0 && now - input.ttsFinishedAt < ECHO_TAIL_MS) {
    return "tail";
  }

  if (
    input.lastSpokenText
    && input.lastSpokenAt > 0
    && now - input.lastSpokenAt <= ECHO_OVERLAP_WINDOW_MS
    && (input.ttsFinishedAt <= 0 || now - input.ttsFinishedAt <= ECHO_AFTER_END_MS)
    && overlapsSpokenText(t, input.lastSpokenText)
  ) {
    return "overlap";
  }

  return null;
}

export function shouldDropAsEcho(input: EchoClassifyInput): boolean {
  return classifyEchoDrop(input) != null;
}

/** Bare wake / wake+filler only — must never be treated as TTS echo. */
export function isWakeOnlyUtterance(raw: string): boolean {
  const t = normalizeEchoText(raw);
  if (!t) return false;
  // Repeats ("veda veda veda") and common mishearings of a single "Veda" count too.
  const W = "(?:veda|veeda|vida|vada|weda|wada|vedaa|vedha|veyda|veida|beda|beeda|bheda|veta|vetta|weather|whether|wait\\s+a|wayda|agent)";
  return new RegExp(`^(?:(?:hey|hi|hello|ok|okay|yo|oye|please|say|call|wake(?:\\s+up)?)\\s+)*${W}(?:\\s+ji)?(?:\\s+${W}){0,3}$`, "i").test(t);
}
