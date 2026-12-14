/**
 * Dates for form fields: any way a date is written or spoken ("20 July 2026", "20-07-2026",
 * "20/07/2026", "2026-07-20", "July 20th, 2026", "twentieth July twenty twenty six", "tomorrow")
 * becomes YYYY-MM-DD, in local time (never toISOString(), which moves Singapore dates a day back).
 * Then it is written in the field's own format: YYYY-MM-DD for <input type="date">, or the text
 * field's placeholder format (DD-MM-YYYY, DD/MM/YYYY …).
 */

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9,
  tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15,
  sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19,
};
const TENS: Record<string, number> = { twenty: 20, twentieth: 20, thirty: 30, thirtieth: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/** "twenty six" → 26, "thirty first" → 31; numbers 0–99 said as words. */
function wordsUnder100(words: string[]): number | null {
  if (!words.length) return null;
  if (words.length === 1) return UNITS[words[0]] ?? TENS[words[0]] ?? null;
  if (words.length === 2 && TENS[words[0]] != null && UNITS[words[1]] != null && UNITS[words[1]] < 10) return TENS[words[0]] + UNITS[words[1]];
  return null;
}

/** Spoken numbers inside a date ("twenty twenty six", "two thousand and twenty six", "twentieth") as digits. */
function digitsFromWords(text: string): string {
  let t = ` ${text.replace(/\s+/g, " ").trim()} `;
  // Years: "two thousand (and) twenty six" / "twenty twenty six" / "nineteen ninety"
  t = t.replace(/\btwo thousand(?: and)?((?: [a-z]+){0,2})\b/g, (_m, rest: string) => {
    const n = wordsUnder100(rest.trim().split(" ").filter(Boolean));
    return n != null ? ` ${2000 + n} ` : " 2000 " + rest;
  });
  t = t.replace(/\b(twenty|nineteen) ((?:[a-z]+ ?){1,2})\b/g, (m, century: string, rest: string) => {
    const n = wordsUnder100(rest.trim().split(" ").filter(Boolean));
    if (n == null || n < 10) return m;
    return ` ${(century === "twenty" ? 20 : 19) * 100 + n} `;
  });
  // Days and other small numbers: "twenty first", "thirtieth", "fifth"
  t = t.replace(/\b(twenty|thirty)[ -](first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|one|two|three|four|five|six|seven|eight|nine)\b/g,
    (_m, a: string, b: string) => ` ${TENS[a] + UNITS[b]} `);
  t = t.replace(/\b([a-z]+)\b/g, (w) => {
    if (MONTHS[w] != null) return w;
    const n = UNITS[w] ?? TENS[w];
    return n != null ? String(n) : w;
  });
  return t.replace(/\s+/g, " ").trim();
}

function ymd(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1900 || y > 2200) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const fullYear = (y: string): number => (y.length === 2 ? 2000 + Number(y) : Number(y));

function localYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * A date in any written or spoken form as YYYY-MM-DD, or null when it is not a date.
 * Numbers in DD/MM order (Singapore), never MM/DD. A day and month without a year take this year.
 */
export function parseDateText(raw: unknown, now: Date = new Date()): string | null {
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : localYmd(raw);
  let s = String(raw ?? "").trim().toLowerCase();
  if (!s) return null;
  // ISO, with or without a time.
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t ].*)?$/);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  // DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY (and two-digit years).
  m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})$/);
  if (m) return ymd(fullYear(m[3]), +m[2], +m[1]);

  // Words: lead-ins and fillers out, spoken numbers to digits, ordinals to plain numbers.
  s = s.replace(/\b(?:on|the|of|date|is|it'?s|set|to|for|as|and)\b/g, " ");
  if (/^\s*today\s*$/.test(s)) return localYmd(now);
  if (/^\s*tomorrow\s*$/.test(s)) return localYmd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  if (/^\s*yesterday\s*$/.test(s)) return localYmd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  // A comma separates the day from a spoken year ("July twenty, twenty twenty six"): keep it as a
  // stop so the two numbers are not read as one.
  s = digitsFromWords(s.replace(/,/g, " | "));
  s = s.replace(/\|/g, " ").replace(/(\d+)(?:st|nd|rd|th)\b/g, "$1").replace(/[-/.]/g, " ").replace(/\s+/g, " ").trim();
  const month = (w: string) => MONTHS[w] ?? MONTHS[w.slice(0, 3)];
  // 20 July 2026 / 20 Jul 26 / 20 July
  m = s.match(/^(\d{1,2}) ([a-z]+)(?: (\d{4}|\d{2}))?$/);
  if (m && month(m[2])) return ymd(m[3] ? fullYear(m[3]) : now.getFullYear(), month(m[2]), +m[1]);
  // July 20 2026 / July 20
  m = s.match(/^([a-z]+) (\d{1,2})(?: (\d{4}|\d{2}))?$/);
  if (m && month(m[1])) return ymd(m[3] ? fullYear(m[3]) : now.getFullYear(), month(m[1]), +m[2]);
  // 2026 July 20
  m = s.match(/^(\d{4}) ([a-z]+) (\d{1,2})$/);
  if (m && month(m[2])) return ymd(+m[1], month(m[2]), +m[3]);
  // Spoken digits after the words became numbers: "20 7 2026"
  m = s.match(/^(\d{1,2}) (\d{1,2}) (\d{4})$/);
  if (m) return ymd(+m[3], +m[2], +m[1]);
  return null;
}

export type DateFieldFormat = "iso" | "dd-mm-yyyy" | "dd/mm/yyyy" | "dd.mm.yyyy" | "mm/dd/yyyy";

/** The format a date field expects: native date inputs take ISO; text inputs follow their placeholder. */
export function dateFieldFormat(field: { type?: string; placeholder?: string | null; format?: string | null }): DateFieldFormat {
  const type = String(field.type || "").toLowerCase();
  if (type === "date" || type === "datetime-local") return "iso";
  const hint = String(field.format || field.placeholder || "").toLowerCase().replace(/\s+/g, "");
  if (/^yyyy[-/.]mm[-/.]dd/.test(hint)) return "iso";
  if (/^mm\/dd\/yyyy/.test(hint)) return "mm/dd/yyyy";
  if (/^dd-mm-yyyy/.test(hint)) return "dd-mm-yyyy";
  if (/^dd\.mm\.yyyy/.test(hint)) return "dd.mm.yyyy";
  if (/^dd\/mm\/yyyy/.test(hint)) return "dd/mm/yyyy";
  return "iso";
}

/** YYYY-MM-DD written in the field's format. */
export function formatDateForField(iso: string, format: DateFieldFormat): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const [, y, mo, d] = m;
  switch (format) {
    case "dd-mm-yyyy": return `${d}-${mo}-${y}`;
    case "dd/mm/yyyy": return `${d}/${mo}/${y}`;
    case "dd.mm.yyyy": return `${d}.${mo}.${y}`;
    case "mm/dd/yyyy": return `${mo}/${d}/${y}`;
    default: return iso;
  }
}

/** A text input that holds a date: its placeholder (or data-date-format) is a date format. */
export function isDateFormatHint(hint: string | null | undefined): boolean {
  return /\b(?:dd|mm)[-/.](?:mm|dd)[-/.]yyyy\b|\byyyy[-/.]mm[-/.]dd\b/i.test(String(hint || ""));
}

/**
 * What to write into an input for a date the user gave: YYYY-MM-DD for <input type="date">,
 * YYYY-MM-DDT00:00 for datetime-local, the placeholder's format for a text date field. Anything
 * else (not a date field, or not a date) is returned unchanged.
 */
export function dateValueForInput(
  field: { type?: string; placeholder?: string | null; format?: string | null },
  raw: string,
  now: Date = new Date(),
): string {
  const type = String(field.type || "text").toLowerCase();
  const textDate = type === "text" && isDateFormatHint(field.format || field.placeholder);
  if (type !== "date" && type !== "datetime-local" && !textDate) return raw;
  const iso = parseDateText(raw, now);
  if (!iso) return raw;
  if (type === "datetime-local") return `${iso}T00:00`;
  return formatDateForField(iso, dateFieldFormat(field));
}

/**
 * Did the field keep what was typed? A date input the browser refused stays empty; a text date is
 * compared as a date (any format); other fields only need to hold something (masks may reformat).
 */
export function fieldValueKept(
  field: { type?: string; placeholder?: string | null; dateField?: boolean },
  typed: string,
  actual: string,
): boolean {
  if (!String(typed ?? "").trim()) return true;
  const got = String(actual ?? "").trim();
  if (!got) return false;
  const type = String(field.type || "").toLowerCase();
  if (type === "date") return got === typed;
  if (type === "datetime-local") return got.slice(0, 10) === typed.slice(0, 10);
  if (field.dateField) {
    const fmt = dateFieldFormat(field);
    return readDateField(got, fmt) != null && readDateField(got, fmt) === readDateField(typed, fmt);
  }
  return true;
}

/** The value a date field shows, read back as YYYY-MM-DD (to check the value stuck). */
export function readDateField(value: string, format: DateFieldFormat): string | null {
  const v = String(value || "").trim();
  if (!v) return null;
  if (format === "mm/dd/yyyy") {
    const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return m ? ymd(+m[3], +m[1], +m[2]) : null;
  }
  return parseDateText(v);
}
