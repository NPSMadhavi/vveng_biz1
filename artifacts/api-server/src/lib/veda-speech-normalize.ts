/**
 * Normalize assistant text for TTS (Piper today; Kokoro / Indic when available).
 */

const ONES = [
  "", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
  "seventeen", "eighteen", "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function underThousand(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const o = n % 10;
    return o ? `${TENS[t]}-${ONES[o]}` : TENS[t];
  }
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return rest ? `${ONES[h]} hundred ${underThousand(rest)}` : `${ONES[h]} hundred`;
}

/** Speak integers (and large ERP amounts) in plain English. */
export function numberToEnglish(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (n < 0) return `minus ${numberToEnglish(-n)}`;
  if (n < 1000) return underThousand(Math.floor(n)) || "zero";
  if (n < 1_000_000) {
    const k = Math.floor(n / 1000);
    const rest = Math.floor(n % 1000);
    return rest ? `${underThousand(k)} thousand ${underThousand(rest)}` : `${underThousand(k)} thousand`;
  }
  if (n < 1_000_000_000) {
    const m = Math.floor(n / 1_000_000);
    const rest = Math.floor(n % 1_000_000);
    return rest ? `${underThousand(m)} million ${numberToEnglish(rest)}` : `${underThousand(m)} million`;
  }
  const b = Math.floor(n / 1_000_000_000);
  const rest = Math.floor(n % 1_000_000_000);
  return rest ? `${underThousand(b)} billion ${numberToEnglish(rest)}` : `${underThousand(b)} billion`;
}

/** Map Unicode digits (Arabic-Indic, Devanagari, circled, fullwidth, etc.) → ASCII. */
export function unicodeDigitsToAscii(input: string): string {
  return String(input || "").replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0B66-\u0B6F\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F\u0E50-\u0E59\u0ED0-\u0ED9\uFF10-\uFF19\u24EA\u2460-\u2473\u3251-\u325F\u32B1-\u32BF]/g, (ch) => {
    const cp = ch.codePointAt(0)!;
    // Arabic-Indic ٠-٩
    if (cp >= 0x0660 && cp <= 0x0669) return String(cp - 0x0660);
    // Extended Arabic-Indic ۰-۹
    if (cp >= 0x06F0 && cp <= 0x06F9) return String(cp - 0x06F0);
    // Devanagari ०-९
    if (cp >= 0x0966 && cp <= 0x096F) return String(cp - 0x0966);
    // Bengali
    if (cp >= 0x09E6 && cp <= 0x09EF) return String(cp - 0x09E6);
    // Telugu
    if (cp >= 0x0C66 && cp <= 0x0C6F) return String(cp - 0x0C66);
    // Tamil
    if (cp >= 0x0BE6 && cp <= 0x0BEF) return String(cp - 0x0BE6);
    // Fullwidth ０-９
    if (cp >= 0xFF10 && cp <= 0xFF19) return String(cp - 0xFF10);
    // Circled ①-⑳ → 1-20; ⓪ → 0
    if (cp === 0x24EA) return "0";
    if (cp >= 0x2460 && cp <= 0x2473) return String(cp - 0x2460 + 1);
    return ch;
  });
}

/** Strip thousands separators (Western + Indian lakh grouping) and parse a number. */
export function parseGroupedNumber(raw: string): number | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  // Keep leading minus and decimal point; drop all commas/spaces used as grouping
  const cleaned = s.replace(/,/g, "").replace(/\s/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function moneyToSpeech(raw: string): string {
  let s = unicodeDigitsToAscii(raw).trim();
  const neg = /^-/.test(s);
  if (neg) s = s.replace(/^-/, "");
  const m = s.match(/^([A-Z]{1,3}\$?|S\$|\$|£|€)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)$/i);
  if (!m) return raw;
  const cur = (m[1] || "").toUpperCase();
  const num = parseGroupedNumber(m[2]);
  if (num == null) return raw;
  const whole = Math.floor(Math.abs(num));
  const cents = Math.round((Math.abs(num) - whole) * 100);
  let out = numberToEnglish(whole);
  if (/SGD|S\$/i.test(cur) || cur === "S$") out += " Singapore dollars";
  else if (/USD/i.test(cur) || cur === "$") out += " dollars";
  else if (/EUR|€/i.test(cur)) out += " euros";
  else if (/GBP|£/i.test(cur)) out += " pounds";
  else if (cur) out += ` ${cur.replace(/\$/g, "")}`;
  if (cents > 0) out += ` and ${numberToEnglish(cents)} cents`;
  if (neg || num < 0) out = `minus ${out}`;
  // SGD 0 / S$0
  if (whole === 0 && cents === 0) {
    if (/SGD|S\$/i.test(cur) || cur === "S$") return neg ? "minus zero Singapore dollars" : "zero Singapore dollars";
    if (cur === "$" || /USD/i.test(cur)) return neg ? "minus zero dollars" : "zero dollars";
  }
  return out;
}

function dateToSpeech(y: number, mo: number, d: number): string {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return "";
  return `${MONTHS[mo - 1]} ${numberToEnglish(d)}, ${numberToEnglish(y)}`;
}

/** Map BCP-47 / locale tags → base language codes the TTS service expects. */
export function mapLanguageCode(tag: string): string {
  const raw = String(tag || "en").trim().toLowerCase().replace(/_/g, "-");
  if (!raw) return "en";
  const base = raw.split("-")[0];
  if (raw.startsWith("en")) return "en";
  if (raw.startsWith("hi")) return "hi";
  if (raw.startsWith("te")) return "te";
  if (raw.startsWith("ta")) return "ta";
  if (raw.startsWith("bn") || raw.startsWith("be")) return "bn";
  if (raw.startsWith("zh") || raw.startsWith("cmn")) return "zh";
  if (["en", "hi", "te", "ta", "bn", "zh"].includes(base)) return base;
  return base || "en";
}

/** Detect dominant script → language for a chunk. */
export function detectScriptLanguage(text: string): string {
  const t = String(text || "");
  let hi = 0, te = 0, ta = 0, bn = 0, zh = 0, latin = 0;
  for (const ch of t) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x0900 && cp <= 0x097F) hi++;       // Devanagari
    else if (cp >= 0x0C00 && cp <= 0x0C7F) te++;  // Telugu
    else if (cp >= 0x0B80 && cp <= 0x0BFF) ta++;  // Tamil
    else if (cp >= 0x0980 && cp <= 0x09FF) bn++;  // Bengali
    else if (
      (cp >= 0x4E00 && cp <= 0x9FFF) ||
      (cp >= 0x3400 && cp <= 0x4DBF) ||
      (cp >= 0xF900 && cp <= 0xFAFF)
    ) zh++;
    else if ((cp >= 0x41 && cp <= 0x5A) || (cp >= 0x61 && cp <= 0x7A)) latin++;
  }
  const scores: Array<[string, number]> = [
    ["hi", hi], ["te", te], ["ta", ta], ["bn", bn], ["zh", zh],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  if (scores[0][1] > 0 && scores[0][1] >= latin) return scores[0][0];
  return "en";
}

export function hasLetterOrDigit(text: string): boolean {
  try {
    return /[\p{L}\p{N}]/u.test(String(text || ""));
  } catch {
    return /[A-Za-z0-9\u0900-\u097F\u0C00-\u0C7F\u0B80-\u0BFF\u0980-\u09FF\u4E00-\u9FFF]/.test(String(text || ""));
  }
}

/** Strip markdown / controls and expand currency, numbers, dates, percents for speech. */
export function normalizeForSpeech(input: string): string {
  let t = unicodeDigitsToAscii(String(input || ""));
  // Control chars + zero-width
  t = t.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202F\uFEFF]/g, "");
  // Emoji / pictographs (drop — not speakable by Piper)
  t = t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ");
  t = t
    .replace(/\*\*/g, "")
    .replace(/\*/g, "")
    .replace(/#{1,6}\s/g, "")
    .replace(/`+/g, "")
    .replace(/•\s*/g, "")
    .replace(/\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[—–]/g, " - ")
    .replace(/\s+/g, " ")
    .trim();

  // ISO / common dates: 2024-03-15, 15/03/2024, 15-03-2024
  t = t.replace(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, (_, y, mo, d) => {
    const spoken = dateToSpeech(Number(y), Number(mo), Number(d));
    return spoken || `${y}-${mo}-${d}`;
  });
  t = t.replace(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\b/g, (_, d, mo, y) => {
    const spoken = dateToSpeech(Number(y), Number(mo), Number(d));
    return spoken || `${d}/${mo}/${y}`;
  });

  // Currency: SGD 120,045.00 / S$788 / S$0 / -$45.50 / £12
  t = t.replace(/-?\b(?:SGD|USD|EUR|GBP)\s*\$?\s*[0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]+)?\b/gi, (m) => moneyToSpeech(m));
  t = t.replace(/-?\bS\$\s*[0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]+)?\b/gi, (m) =>
    moneyToSpeech(m.replace(/S\$/i, "SGD")));
  t = t.replace(/-?\$\s*[0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]+)?\b/g, (m) => moneyToSpeech(m));
  t = t.replace(/-?£\s*[0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]+)?\b/g, (m) => moneyToSpeech(m.replace("£", "GBP")));
  t = t.replace(/-?€\s*[0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]+)?\b/g, (m) => moneyToSpeech(m.replace("€", "EUR")));

  // Grouped numbers (Western 186,000.00 and Indian lakh 1,86,000.00) + plain decimals with commas
  t = t.replace(/-?\b[0-9]{1,3}(?:,[0-9]{2,3})+(?:\.[0-9]+)?\b/g, (m) => {
    const n = parseGroupedNumber(m);
    if (n == null) return m;
    const whole = Math.trunc(n);
    const frac = Math.round((Math.abs(n) - Math.abs(whole)) * 100);
    let out = numberToEnglish(whole);
    if (frac > 0) out += ` point ${numberToEnglish(frac)}`;
    return out;
  });

  // Bare negatives like -42
  t = t.replace(/(?<![A-Za-z0-9])-([0-9]+(?:\.[0-9]+)?)\b/g, (_, n) => `minus ${numberToEnglish(Number(n))}`);

  // Percents
  t = t.replace(/\b([0-9]+(?:\.[0-9]+)?)\s*%/g, (_, n) => `${n} percent`);

  t = t.replace(/\s+/g, " ").trim();
  return t;
}

/** Sentence-ish chunks ≤ maxLen; drop any chunk with no letter/digit. */
export function chunkForSpeech(text: string, maxLen = 300): string[] {
  const clean = normalizeForSpeech(text);
  if (!clean) return [];
  const parts = clean.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const raw: string[] = [];
  let cur = "";
  const pushPieces = (p: string) => {
    if (p.length <= maxLen) {
      raw.push(p);
      return;
    }
    for (let i = 0; i < p.length; i += maxLen) raw.push(p.slice(i, i + maxLen));
  };
  for (const p of parts.length ? parts : [clean]) {
    if (!cur) {
      if (p.length <= maxLen) cur = p;
      else {
        pushPieces(p);
        cur = "";
      }
      continue;
    }
    if (cur.length + 1 + p.length <= maxLen) cur = `${cur} ${p}`;
    else {
      raw.push(cur);
      if (p.length <= maxLen) cur = p;
      else {
        pushPieces(p);
        cur = "";
      }
    }
  }
  if (cur) raw.push(cur);
  return raw.filter((s) => hasLetterOrDigit(s));
}

export function isSpeakableText(text: string): boolean {
  const t = normalizeForSpeech(text);
  return Boolean(t) && hasLetterOrDigit(t);
}

export type SpeechChunk = { text: string; language: string };

/** Chunk + detect language per chunk (script wins over hint). */
export function prepareSpeechChunks(
  text: string,
  langHint?: string,
  maxLen = 300,
): { chunks: SpeechChunk[]; dropped: number; normalized: string } {
  const normalized = normalizeForSpeech(text);
  const before = normalized
    ? normalized.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean)
    : [];
  // Rough dropped count: punctuation-only pieces after normalize
  const allPieces = before.length ? before : normalized ? [normalized] : [];
  const speakable = chunkForSpeech(normalized, maxLen);
  const dropped = Math.max(0, allPieces.filter((p) => !hasLetterOrDigit(p)).length);
  const hint = mapLanguageCode(langHint || "en");
  const chunks = speakable.map((c) => {
    const script = detectScriptLanguage(c);
    return { text: c, language: script !== "en" ? script : hint };
  });
  return { chunks, dropped, normalized };
}
