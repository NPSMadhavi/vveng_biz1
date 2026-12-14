/**
 * Half-duplex echo guard — drop STT that is the assistant hearing itself.
 * Used by the voice runtime and every STT handler (final + interim).
 */
import { matchAssistantWake } from "./assistant-identity";

/** Quiet time after she stops before the mic is trusted again (room echo dies down). */
export const ECHO_TAIL_MS = 500;
/** How long after speech that overlap with lastSpoken still counts as echo. */
export const ECHO_OVERLAP_WINDOW_MS = 15_000;
/** Echo can only arrive just after she stops talking. Past this the user is speaking. */
export const ECHO_AFTER_END_MS = 4_000;

export type EchoDropReason = "speaking" | "tail" | "overlap";

export function normalizeEchoText(raw: string): string {
  const plain = String(raw || "")
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return joinSpokenDigits(plain.split(" ").filter(Boolean)).join(" ");
}

const DIGIT_WORDS: Record<string, string> = {
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
};

/**
 * An id read digit by digit comes back from recognition as words or digits, joined or not:
 * "JE 0 0 0 1" (what she said) and "j oh oh oh one" or "je 0001" (what the mic wrote) are the same
 * number. Digit words become digits ("oh"/"o" only next to another digit) and a run of digits
 * becomes one token, on both sides of the comparison.
 */
function joinSpokenDigits(words: string[]): string[] {
  const isDigitish = (w: string | undefined) => Boolean(w && (/^\d+$/.test(w) || w in DIGIT_WORDS));
  const isOh = (w: string | undefined) => w === "oh" || w === "o";
  const mapped = words.map((w) => (/^\d+$/.test(w) ? w : w in DIGIT_WORDS ? DIGIT_WORDS[w] : w));
  // A run of "oh"s is zeros when the run touches a digit ("oh oh oh one").
  for (let i = 0; i < words.length; i++) {
    if (!isOh(words[i])) continue;
    let end = i;
    while (end + 1 < words.length && isOh(words[end + 1])) end++;
    if (isDigitish(words[i - 1]) || isDigitish(words[end + 1])) for (let k = i; k <= end; k++) mapped[k] = "0";
    i = end;
  }
  const out: string[] = [];
  for (const w of mapped) {
    if (/^\d+$/.test(w) && out.length && /^\d+$/.test(out[out.length - 1])) out[out.length - 1] += w;
    else out.push(w);
  }
  return out;
}

/** Her last few spoken lines, so a late echo of any of them is recognised. */
const RECENT_LINES: Array<{ words: string[]; at: number }> = [];
const RECENT_LINES_MAX = 6;
/** Room echo / a late final result of her own sentence can arrive well after the 4 s tail. */
export const RECENT_LINE_WINDOW_MS = 60_000;

function echoWords(raw: string): string[] {
  return normalizeEchoText(
    String(raw || "")
      .replace(/\b(i|you|we|they|it|that|there|what|let)['’](m|re|ve|ll|d|s)\b/gi, "$1 $2")
      .replace(/\b(\w+)n['’]t\b/gi, "$1 not"),
  )
    .replace(/\bi m\b/g, "i am")
    .split(" ")
    .filter(Boolean);
}

/** Called for every line she speaks. */
export function rememberSpokenLine(text: string, now = Date.now()): void {
  const words = echoWords(text);
  if (words.length < 2) return;
  RECENT_LINES.push({ words, at: now });
  while (RECENT_LINES.length > RECENT_LINES_MAX) RECENT_LINES.shift();
}

export function clearSpokenLines(): void {
  RECENT_LINES.length = 0;
}

function longestRun(a: string[], b: string[]): number {
  let best = 0;
  const prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const keep = prev[j];
      prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0;
      if (prev[j] > best) best = prev[j];
      diag = keep;
    }
  }
  return best;
}

/**
 * True when what was heard is (almost all) one continuous piece of something she said in the last
 * minute: "I'm here, what should I do?" right after she said "I'm here. What should I do?".
 * Three words at least, so short real answers ("yes", "open invoices") are never dropped.
 */
export function isRepeatOfRecentSpeech(transcript: string, now = Date.now()): boolean {
  const t = echoWords(transcript);
  if (t.length < 3) return false;
  for (const line of RECENT_LINES) {
    if (now - line.at > RECENT_LINE_WINDOW_MS) continue;
    const run = longestRun(t, line.words);
    // Nearly all of what was heard AND nearly all of her line: her whole sentence came back.
    // Part of her offer said back ("create a new invoice for Acme" after "Shall I create a new
    // invoice for Acme?") is the user answering, and is kept.
    if (run >= Math.max(3, Math.ceil(t.length * 0.8)) && run >= Math.ceil(line.words.length * 0.85)) return true;
    // The opening of her line, cut off and misheard ("Opened Projects — you're on the
    // Organizations…" → "open projects you re on the ork"): the mic caught her as she began.
    if (soundsLikeStartOf(t, line.words)) return true;
  }
  return false;
}

/**
 * True when what was heard starts where her line starts and at least 4 words and 75% of it sound
 * like her opening words in order. Someone answering her does not repeat her first words.
 */
function soundsLikeStartOf(heard: string[], line: string[]): boolean {
  const t = joinContractions(heard);
  const r = joinContractions(line).slice(0, t.length + 3);
  if (t.length < 4 || !r.length || !wordsSound(t[0], r[0])) return false;
  const prev = new Array(r.length + 1).fill(0);
  for (let i = 1; i <= t.length; i++) {
    let diag = 0;
    for (let j = 1; j <= r.length; j++) {
      const tmp = prev[j];
      prev[j] = wordsSound(t[i - 1], r[j - 1]) ? diag + 1 : Math.max(prev[j], prev[j - 1]);
      diag = tmp;
    }
  }
  return prev[r.length] >= 4 && prev[r.length] / t.length >= 0.75;
}

/**
 * What was heard is, letter for letter, a piece of her line once spaces and punctuation are gone:
 * recognition splits words its own way ("FY 2026-2028, showing" → "fy20 262028 showing").
 */
function sameCharsInside(heard: string, spoken: string): boolean {
  const a = heard.toLowerCase().replace(/[^a-z0-9]/g, "");
  const b = spoken.toLowerCase().replace(/[^a-z0-9]/g, "");
  return a.length >= 12 && heard.trim().split(/\s+/).length >= 3 && b.includes(a);
}

/**
 * For what the mic caught WHILE she was speaking (a barge-in): any piece of a line she said in the
 * last 30 s, from her first word or from the middle, is her own voice. After she has finished, part
 * of her offer said back is an answer, so this is only for barge-ins.
 */
export function isPieceOfRecentSpeech(transcript: string, now = Date.now()): boolean {
  if (echoWords(transcript).length < 3) return false;
  for (const line of RECENT_LINES) {
    if (now - line.at > 30_000) continue;
    const said = line.words.join(" ");
    if (sameCharsInside(transcript, said) || soundsLikeHerWords(transcript, said)) return true;
  }
  return false;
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
  if (sameCharsInside(t, r)) return true;
  if (longestSharedRun(t, r) >= Math.max(3, Math.ceil(tWords.length * 0.7))) return true;
  // Her own sentence heard back through the speakers and mis-recognised: "Madhu, your BizOne
  // assistant" → "matthew you re biz". Same sounds, same order, most of the transcript.
  return soundsLikeHerWords(t, r);
}

/** Rough sound key of a word (Soundex): "matthew" and "madhu" → M300, "youre" and "your" → Y600. */
export function soundKey(word: string): string {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return "";
  const code = (c: string) =>
    "bfpv".includes(c) ? "1" : "cgjkqsxz".includes(c) ? "2" : "dt".includes(c) ? "3"
      : c === "l" ? "4" : "mn".includes(c) ? "5" : c === "r" ? "6" : "";
  let out = w[0].toUpperCase();
  let last = code(w[0]);
  for (const c of w.slice(1)) {
    const k = code(c);
    if (k && k !== last) out += k;
    if (c !== "h" && c !== "w") last = k;
    if (out.length === 4) break;
  }
  return out.padEnd(4, "0");
}

/** "you re" → "youre", "i m" → "im": STT and the spoken text split contractions differently. */
function joinContractions(words: string[]): string[] {
  const out: string[] = [];
  for (const w of words) {
    if (out.length && /^(?:re|m|s|ll|ve|d|t)$/.test(w)) out[out.length - 1] += w;
    else out.push(w);
  }
  return out;
}

function wordsSound(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))) return true; // "biz" / "bizone"
  return a.length >= 3 && b.length >= 3 && soundKey(a) === soundKey(b);
}

/**
 * True when at least 3 words and 75% of the transcript sound like her words in the same order.
 * A user's reply that only reuses some of her words ("how many employees are active" after
 * "There are 3 employees, 2 active") stays well below that.
 */
export function soundsLikeHerWords(transcript: string, spoken: string): boolean {
  const t = joinContractions(normalizeEchoText(transcript).split(" ").filter(Boolean));
  const r = joinContractions(normalizeEchoText(spoken).split(" ").filter(Boolean));
  if (t.length < 3 || !r.length) return false;
  // Longest in-order match (LCS) with sound-alike words.
  const prev = new Array(r.length + 1).fill(0);
  for (let i = 1; i <= t.length; i++) {
    let diag = 0;
    for (let j = 1; j <= r.length; j++) {
      const tmp = prev[j];
      prev[j] = wordsSound(t[i - 1], r[j - 1]) ? diag + 1 : Math.max(prev[j], prev[j - 1]);
      diag = tmp;
    }
  }
  const matched = prev[r.length];
  return matched >= 3 && matched / t.length >= 0.75;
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
  let rest = String(raw || "").trim();
  if (!rest) return false;
  // Repeats ("Nova Nova", "veda veda veda") are still only a wake.
  for (let i = 0; i < 4; i++) {
    const matched = matchAssistantWake(rest);
    if (!matched.hit) return false;
    if (!matched.followOn) return true;
    rest = matched.followOn;
  }
  return false;
}
