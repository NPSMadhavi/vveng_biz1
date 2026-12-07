/**
 * One check for every value Veda writes into any form field (guided questions, the model's
 * fillCurrentForm, DOM typing): strip the spoken lead-in and refuse values of the wrong kind.
 *
 *   "basic salary is 5000"         → 5000            (amount field)
 *   "date of birth is 12 March 90" → 1990-03-12      (date field)
 *   "John Tan" into Date of Birth  → refused, Veda asks for a date
 *   "email is john at gmail dot com" → john@gmail.com
 */

export type FieldKind = "date" | "number" | "email" | "phone" | "text";
export type FieldCheck = { ok: true; value: unknown } | { ok: false; reason: string };

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
  nov: 11, november: 11, dec: 12, december: 12,
};

/** What kind of value a field takes, from its key, label and (if known) input type. */
export function fieldKind(key: string, label = "", inputType = ""): FieldKind {
  const k = `${key} ${label}`.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  const t = inputType.toLowerCase();
  const isLabelish = /\b(?:code|type|name|id|category|status|mode|method|terms?|account|group|reference|ref|description|remarks?|notes?|level|class)\b/.test(k);
  if (t === "date" || t === "datetime-local" || (/\b(?:date|dob|birthday|expiry|expires|valid\s*until|due)\b/.test(k) && !/\b(?:days?|months?|terms?)\b/.test(k))) return "date";
  if (t === "email" || /\be-?mail\b/.test(k)) return "email";
  if (t === "tel" || /\b(?:phone|mobile|tel|whatsapp|contact\s*(?:no|number))\b/.test(k)) return "phone";
  if (t === "number" || (!isLabelish && /\b(?:salary|amount|price|cost|qty|quantity|rate|budget|total|charge|fee|discount|tax|percent|percentage|hours|days|balance|wage|allowance|deduction|bonus|cpf|levy|stock|limit)\b/.test(k))) return "number";
  return "text";
}

function words(s: string): string[] {
  return s.toLowerCase().replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
}

const FIELD_NOUNS = /^(?:name|id|code|number|no|salary|amount|price|cost|date|email|mail|phone|mobile|address|title|description|type|status|value|rate|qty|quantity|budget|total|basic|monthly|annual|designation|department|nationality|gender|remarks?|notes?|reference|ref|terms?)$/;

/** "basic salary is 5000" → "5000"; "the customer name should be Acme" → "Acme"; "it's 12" → "12". */
export function stripSpokenLeadIn(raw: string, key = "", label = ""): string {
  let v = String(raw ?? "").replace(/\s+/g, " ").trim();
  v = v.replace(/^(?:it'?s|it\s+is|that'?s|that\s+is|make\s+it|put|set\s+it\s+to|use)\s+/i, "");
  const m = v.match(/^(?:the\s+|my\s+|his\s+|her\s+|their\s+)?((?:[a-z]+\s+){0,3}[a-z]+)\s+(?:is|are|was|=|:|should\s+be|will\s+be|would\s+be|as|to\s+be|equals?)\s+(.+)$/i);
  if (m) {
    const lead = words(m[1]);
    const fieldWords = new Set([...words(key), ...words(label)]);
    if (lead.some((w) => fieldWords.has(w) || FIELD_NOUNS.test(w))) v = m[2].trim();
  }
  return v.replace(/[.!?]+$/, "").trim();
}

const SMALL: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const SCALE: Record<string, number> = { hundred: 100, thousand: 1000, k: 1000, lakh: 100000, lakhs: 100000, million: 1_000_000, m: 1_000_000 };

/** "5000", "5,000.50", "$5k", "five thousand", "2.5 million" → number; null when there is none. */
export function parseSpokenNumber(raw: string): number | null {
  const s = String(raw ?? "").toLowerCase().replace(/,/g, "").replace(/\bdollars?\b|\bsgd\b|\bs\$|\$|\binr\b|\busd\b|\brs\.?\b/g, " ").trim();
  const num = s.match(/-?\d+(?:\.\d+)?/);
  if (num) {
    let n = Number(num[0]);
    const after = s.slice((num.index || 0) + num[0].length).trim().split(/\s+/)[0] || "";
    if (SCALE[after]) n *= SCALE[after];
    return Number.isFinite(n) ? n : null;
  }
  let total = 0, cur = 0, seen = false;
  for (const w of s.split(/[\s-]+/)) {
    if (w in SMALL) { cur += SMALL[w]; seen = true; }
    else if (w === "hundred") { cur = (cur || 1) * 100; seen = true; }
    else if (SCALE[w]) { total += (cur || 1) * SCALE[w]; cur = 0; seen = true; }
    else if (w === "and" || w === "point") continue;
  }
  return seen ? total + cur : null;
}

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += y > 50 ? 1900 : 2000;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Spoken or typed date → YYYY-MM-DD (Singapore day-first), or null when it is not a date. */
export function parseSpokenDate(raw: string): string | null {
  const s = String(raw ?? "").toLowerCase().replace(/(\d)(?:st|nd|rd|th)\b/g, "$1").replace(/\bof\b|,/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  const today = new Date();
  const shift = (days: number) => { const d = new Date(today); d.setDate(d.getDate() + days); return iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
  if (/^today$/.test(s)) return shift(0);
  if (/^tomorrow$/.test(s)) return shift(1);
  if (/^yesterday$/.test(s)) return shift(-1);
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})$/); // DD/MM/YYYY
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2}) ([a-z]+) (\d{2,4})$/); // 12 march 1990
  if (m && MONTHS[m[2]]) return iso(+m[3], MONTHS[m[2]], +m[1]);
  m = s.match(/^([a-z]+) (\d{1,2}) (\d{2,4})$/); // march 12 1990
  if (m && MONTHS[m[1]]) return iso(+m[3], MONTHS[m[1]], +m[2]);
  m = s.match(/^(\d{1,2}) ([a-z]+)$/); // 12 march (this year)
  if (m && MONTHS[m[2]]) return iso(today.getFullYear(), MONTHS[m[2]], +m[1]);
  return null;
}

const KIND_HINT: Record<FieldKind, string> = {
  date: "a date, like 12 March 1990",
  number: "a number, like 5000",
  email: "an email address, like name@company.com",
  phone: "a phone number",
  text: "a value",
};

/**
 * Clean and check one value for one field. Dates, booleans and numbers that are already typed pass
 * through; spoken strings are converted or refused.
 */
export function checkFieldValue(key: string, value: unknown, label = "", inputType = ""): FieldCheck {
  if (value == null || value === "" || typeof value === "boolean" || Array.isArray(value) || (typeof value === "object" && !(value instanceof Date))) {
    return { ok: true, value };
  }
  const kind = fieldKind(key, label, inputType);
  const rawLabel = (label || key.replace(/([a-z])([A-Z])/g, "$1 $2")).replace(/\s*\*\s*$/, "").trim();
  const niceLabel = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
  if (value instanceof Date) {
    return kind === "date" || kind === "text"
      ? { ok: !Number.isNaN(value.getTime()), value } as FieldCheck
      : { ok: false, reason: `${niceLabel} needs ${KIND_HINT[kind]}.` };
  }
  if (typeof value === "number") {
    return kind === "date" ? { ok: false, reason: `${niceLabel} needs ${KIND_HINT.date}.` } : { ok: true, value };
  }
  const v = stripSpokenLeadIn(String(value), key, label);
  if (!v) return { ok: false, reason: `${niceLabel} needs ${KIND_HINT[kind]}.` };
  switch (kind) {
    case "date": {
      const d = parseSpokenDate(v);
      return d ? { ok: true, value: d } : { ok: false, reason: `"${v}" is not a date. ${niceLabel} needs ${KIND_HINT.date}.` };
    }
    case "number": {
      const n = parseSpokenNumber(v);
      return n == null ? { ok: false, reason: `"${v}" is not a number. ${niceLabel} needs ${KIND_HINT.number}.` } : { ok: true, value: String(n) };
    }
    case "email": {
      const e = v.toLowerCase().replace(/\s+at\s+/g, "@").replace(/\s+dot\s+/g, ".").replace(/\s+/g, "");
      return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e) ? { ok: true, value: e } : { ok: false, reason: `"${v}" is not an email. ${niceLabel} needs ${KIND_HINT.email}.` };
    }
    case "phone": {
      const digits = v.replace(/[^\d+]/g, "");
      return digits.replace(/\D/g, "").length >= 6 ? { ok: true, value: v } : { ok: false, reason: `"${v}" is not a phone number. ${niceLabel} needs ${KIND_HINT.phone}.` };
    }
    default:
      return { ok: true, value: v };
  }
}

/** Tell Veda's panel a value was refused, so she says what she needs instead of filling junk. */
export function reportRejectedValue(reason: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("veda:fill-rejected", { detail: { reason } }));
}
