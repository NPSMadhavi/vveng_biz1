import { parseSingaporePhoneDigits, validateSingaporePhoneDigits } from "@/lib/singapore-phone";
import { resolveChoice } from "@/lib/ai-agent-choice-resolve";

const DIGIT_WORDS: Record<string, string> = {
  zero: "0", oh: "0", o: "0",
  one: "1", two: "2", three: "3", four: "4", five: "5",
  six: "6", seven: "7", eight: "8", nine: "9",
};

const SMALL_NUMBERS: Record<string, number> = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const MONTHS: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

export function normalizeEmailSpeech(raw: string): { value: string | null; valid: boolean; reason?: string } {
  let t = String(raw || "").trim().toLowerCase();
  if (!t) return { value: null, valid: false, reason: "Email cannot be empty." };
  t = t
    .replace(/\bat\s+the\s+rate(?:\s+of)?\b/g, "@")
    .replace(/\s+at\s+/g, "@")
    .replace(/\bat\b(?=[a-z0-9])/g, "@")
    .replace(/\s*\bdot\b\s*/g, ".")
    .replace(/\s*\bunderscore\b\s*/g, "_")
    .replace(/\s*\b(?:dash|hyphen)\b\s*/g, "-")
    .replace(/\s+/g, "")
    .replace(/[,;!?]+$/g, "");

  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t);
  return valid
    ? { value: t, valid: true }
    : { value: t, valid: false, reason: "That email isn't valid. Say it again, like name at gmail dot com." };
}

export function normalizeSgPhoneSpeech(raw: string): {
  value: string | null;
  digits: string;
  valid: boolean;
  reason?: string;
} {
  let s = String(raw || "").toLowerCase().trim();
  // Handle "double nine" / "triple zero"
  s = s.replace(/\bdouble\s+(zero|oh|o|one|two|three|four|five|six|seven|eight|nine|\d)\b/g, (_, d) => {
    const ch = DIGIT_WORDS[d] ?? d;
    return `${ch}${ch}`;
  });
  s = s.replace(/\btriple\s+(zero|oh|o|one|two|three|four|five|six|seven|eight|nine|\d)\b/g, (_, d) => {
    const ch = DIGIT_WORDS[d] ?? d;
    return `${ch}${ch}${ch}`;
  });
  s = s.replace(/\b(zero|oh|o|one|two|three|four|five|six|seven|eight|nine)\b/g, (m) => DIGIT_WORDS[m] ?? m);

  let digits = parseSingaporePhoneDigits(s);
  if (!digits) {
    digits = s.replace(/\D/g, "");
    if (digits.startsWith("65") && digits.length > 8) digits = digits.slice(2);
  }

  const err = validateSingaporePhoneDigits(digits);
  if (!err && digits.length === 8) {
    return { value: digits, digits, valid: true };
  }
  const hyphenated = digits ? digits.split("").join("-") : "none";
  if (digits.length > 0 && digits.length < 8) {
    return {
      value: null,
      digits,
      valid: false,
      reason: `I got ${digits.length} digit${digits.length === 1 ? "" : "s"}: ${hyphenated}. Please say the full 8-digit Singapore number.`,
    };
  }
  return {
    value: null,
    digits,
    valid: false,
    reason: "Please say a valid 8-digit Singapore phone number starting with 6, 8, or 9.",
  };
}

function wordsToNumber(text: string): number | null {
  const cleaned = text
    .toLowerCase()
    .replace(/\b(?:dollars?|sgd|per\s+month|monthly|annually|a\s+month|per\s+hour|hourly|bucks)\b/g, " ")
    .replace(/[,$]/g, " ")
    .replace(/\band\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return null;
  if (/^\d+(?:\.\d+)?$/.test(cleaned)) return Number(cleaned);

  // Check for "5.2k" or "5k"
  const kMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*k$/);
  if (kMatch) return Number(kMatch[1]) * 1000;

  const tokens = cleaned.split(" ");
  let total = 0;
  let current = 0;
  let sawAny = false;

  for (const tok of tokens) {
    if (/^\d+(?:\.\d+)?$/.test(tok)) {
      current += Number(tok);
      sawAny = true;
    } else if (tok in SMALL_NUMBERS) {
      current += SMALL_NUMBERS[tok];
      sawAny = true;
    } else if (tok === "hundred") {
      current = (current || 1) * 100;
      sawAny = true;
    } else if (tok === "thousand") {
      total += (current || 1) * 1000;
      current = 0;
      sawAny = true;
    } else if (tok === "million") {
      total += (current || 1) * 1_000_000;
      current = 0;
      sawAny = true;
    } else {
      return null;
    }
  }
  if (!sawAny) return null;
  return total + current;
}

export function normalizeNumberSpeech(raw: string): { value: string | null; numeric: number | null; valid: boolean } {
  const t = String(raw || "").trim();
  const num = wordsToNumber(t);
  if (num !== null && Number.isFinite(num)) {
    return { value: String(num), numeric: num, valid: true };
  }
  const stripped = t.replace(/[^\d.]/g, "");
  if (stripped && Number.isFinite(Number(stripped))) {
    return { value: stripped, numeric: Number(stripped), valid: true };
  }
  return { value: null, numeric: null, valid: false };
}

function replaceSpokenNumberTokensForDate(input: string): string {
  const ordinals: Record<string, string> = {
    first: "1", second: "2", third: "3", fourth: "4", fifth: "5",
    sixth: "6", seventh: "7", eighth: "8", ninth: "9", tenth: "10",
    eleventh: "11", twelfth: "12", thirteenth: 13 + "", fourteenth: "14", fifteenth: "15",
    sixteenth: "16", seventeenth: "17", eighteenth: "18", nineteenth: "19", twentieth: "20",
    "twenty first": "21", "twenty second": "22", "twenty third": "23", "twenty fourth": "24",
    "twenty fifth": "25", "twenty sixth": "26", "twenty seventh": "27", "twenty eighth": "28",
    "twenty ninth": "29", thirtieth: "30", "thirty first": "31",
  };
  let out = input.toLowerCase();
  for (const [k, v] of Object.entries(ordinals)) {
    out = out.replace(new RegExp(`\\b${k}\\b`, "g"), v);
  }
  out = out.replace(/\b(\d+)(?:st|nd|rd|th)\b/g, "$1");
  out = out.replace(/\btwenty\s+twenty\s+(four|five|six|seven|eight|nine)\b/g, (_, d) => `202${SMALL_NUMBERS[d]}`);
  out = out.replace(/\btwenty\s+(ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty)\b/g, (_, d) => `20${SMALL_NUMBERS[d]}`);
  out = out.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g, (m) => String(SMALL_NUMBERS[m]));
  return out;
}

export function normalizeDateSpeech(
  raw: string,
  asDateObject = true,
): { value: Date | string | null; display: string | null; ambiguous?: boolean; reason?: string } {
  const orig = String(raw || "").trim();
  if (!orig) return { value: null, display: null, reason: "Please say a valid date." };
  const lower = orig.toLowerCase();

  const makeResult = (d: Date) => {
    const clean = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const dd = String(clean.getDate()).padStart(2, "0");
    const mm = String(clean.getMonth() + 1).padStart(2, "0");
    const yyyy = clean.getFullYear();
    const iso = `${yyyy}-${mm}-${dd}`;
    return {
      value: asDateObject ? clean : iso,
      display: `${dd}/${mm}/${yyyy}`,
    };
  };

  const now = new Date();
  if (/^today$/i.test(lower)) return makeResult(now);
  if (/^yesterday$/i.test(lower)) {
    const d = new Date(now);
    d.setDate(d.getDate() - 1);
    return makeResult(d);
  }
  if (/^tomorrow$/i.test(lower)) {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    return makeResult(d);
  }

  const nextDayMatch = lower.match(/^(?:next|this)\s+(sunday|sun|monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thur|thurs|friday|fri|saturday|sat)$/);
  if (nextDayMatch) {
    const targetDay = WEEKDAYS[nextDayMatch[1]];
    const d = new Date(now);
    const diff = (targetDay - d.getDay() + 7) % 7 || 7;
    d.setDate(d.getDate() + diff);
    return makeResult(d);
  }

  // ISO YYYY-MM-DD
  const isoMatch = orig.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    return makeResult(new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3])));
  }

  const norm = replaceSpokenNumberTokensForDate(orig).replace(/[,]/g, " ").replace(/\s+/g, " ").trim();

  // "4 december 2026" or "4 of december 2026"
  const dmyText = norm.match(/^(\d{1,2})\s+(?:of\s+)?([a-z]+)\s+(\d{2,4})$/);
  if (dmyText && dmyText[2] in MONTHS) {
    const day = Number(dmyText[1]);
    const month = MONTHS[dmyText[2]];
    let year = Number(dmyText[3]);
    if (year < 100) year += year >= 50 ? 1900 : 2000;
    const d = new Date(year, month, day);
    if (d.getMonth() === month && d.getDate() === day) return makeResult(d);
  }

  // "december 4 2026"
  const mdyText = norm.match(/^([a-z]+)\s+(\d{1,2})\s+(\d{2,4})$/);
  if (mdyText && mdyText[1] in MONTHS) {
    const month = MONTHS[mdyText[1]];
    const day = Number(mdyText[2]);
    let year = Number(mdyText[3]);
    if (year < 100) year += year >= 50 ? 1900 : 2000;
    const d = new Date(year, month, day);
    if (d.getMonth() === month && d.getDate() === day) return makeResult(d);
  }

  // DD/MM/YYYY or DD-MM-YYYY or "4 12 2026" (SG/DD-MM-YYYY locale)
  const numericDmy = norm.match(/^(\d{1,2})[\/\-\s.](\d{1,2})[\/\-\s.](\d{2,4})$/);
  if (numericDmy) {
    const day = Number(numericDmy[1]);
    const month = Number(numericDmy[2]) - 1;
    let year = Number(numericDmy[3]);
    if (year < 100) year += year >= 50 ? 1900 : 2000;
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      const d = new Date(year, month, day);
      if (d.getMonth() === month && d.getDate() === day) return makeResult(d);
    }
  }

  const parsed = new Date(orig);
  if (!Number.isNaN(parsed.getTime())) {
    return makeResult(parsed);
  }

  return {
    value: null,
    display: null,
    reason: "I couldn't parse that date. Please say it like 4th December 2026 or 04/12/2026.",
  };
}

export function normalizeSelectSpeech(
  raw: string,
  options: { value: string; label: string }[],
): {
  value: string | null;
  label?: string;
  close?: { value: string; label: string }[];
  valid: boolean;
  confidence?: number;
  candidates?: Array<{ value: string; label: string; score: number; via: string }>;
  needsConfirm?: boolean;
} {
  const resolved = resolveChoice(raw, options);
  const candidates = resolved.candidates.map((c) => ({
    value: c.option.value,
    label: c.option.label,
    score: c.score,
    via: c.via,
  }));
  if (resolved.option && resolved.confidence >= 0.8) {
    return {
      value: resolved.option.value,
      label: resolved.option.label,
      valid: true,
      confidence: resolved.confidence,
      candidates,
    };
  }
  if (resolved.option && resolved.confidence >= 0.5) {
    return {
      value: resolved.option.value,
      label: resolved.option.label,
      valid: false,
      needsConfirm: true,
      confidence: resolved.confidence,
      candidates,
      close: [{ value: resolved.option.value, label: resolved.option.label }],
    };
  }
  return {
    value: null,
    valid: false,
    confidence: resolved.confidence,
    candidates,
    close: candidates.slice(0, 3).map((c) => ({ value: c.value, label: c.label })),
  };
}

export function normalizeNameSpeech(raw: string): string {
  const cleaned = String(raw || "")
    .trim()
    .replace(/^(?:(?:his|her|the|my|employee'?s?)\s+name\s+is|this\s+is|it\s+is|it's|that's|this|name\s+is|i\s+am|i'm)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned
    .split(" ")
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : ""))
    .join(" ");
}

export function normalizeIdSpeech(raw: string): { value: string; noisy: boolean } {
  const tokens = String(raw || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  // Detect spelled tokens like "E M P zero zero one"
  const allShortOrDigitWord =
    tokens.length >= 2 &&
    tokens.every((tok) => tok.length <= 2 || tok.toLowerCase() in DIGIT_WORDS || /^[a-z0-9-]+$/i.test(tok) && tok.length === 1);

  let value = String(raw || "").trim();
  if (allShortOrDigitWord) {
    value = tokens
      .map((tok) => {
        const l = tok.toLowerCase();
        if (l in DIGIT_WORDS) return DIGIT_WORDS[l];
        return tok.toUpperCase();
      })
      .join("");
  } else {
    value = value.replace(/\s+/g, "").toUpperCase();
  }

  const stripped = value.replace(/[^A-Z0-9]/g, "");
  const isRepeatedChar = stripped.length >= 2 && /^(.)\1+$/.test(stripped);
  const noisy = stripped.length <= 2 || isRepeatedChar;
  return { value, noisy };
}
