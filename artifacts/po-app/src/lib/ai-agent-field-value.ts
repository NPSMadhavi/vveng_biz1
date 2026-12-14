/**
 * Schema check for every value the assistant writes into a form field (the model's fillCurrentForm,
 * DOM typing). Values come from the model, mostly in the field's format: this checks the type and
 * returns a structured error. Dates are the exception: any written or spoken date ("20 July 2026",
 * "20-07-2026", "twentieth July") becomes YYYY-MM-DD (veda-date-value). It never writes a sentence
 * for the user: the model reads the error and decides what to say.
 */
import { parseDateText } from "./ai-agent-date-value";

export type FieldKind = "date" | "number" | "email" | "phone" | "text";
export type FieldCheck =
  | { ok: true; value: unknown }
  | { ok: false; reason: "wrong_type"; expected_type: FieldKind; value: string };

/** A value the browser could not put into the open form, reported to the model as data. */
export type FillProblem = {
  field: string;
  reason: "wrong_type" | "no_option" | "no_such_field" | "did_not_open" | "not_taken" | "could_not_set";
  value?: string;
  expected_type?: FieldKind;
  /** For a dropdown: the options it offers. */
  options?: string[];
  /** For an unknown field: the fields the form has. */
  valid_fields?: string[];
  /** For a dropdown: what was done before giving up (opened, read, searched, scrolled…). */
  tried?: string[];
};

/**
 * What kind of value a field takes, from the field's own metadata (input type first, then its key and
 * label). Describes the form, not what the user said.
 */
export function fieldKind(key: string, label = "", inputType = ""): FieldKind {
  const k = `${key} ${label}`.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  const t = inputType.toLowerCase();
  if (t === "date" || t === "datetime-local") return "date";
  if (t === "email") return "email";
  if (t === "tel") return "phone";
  if (t === "number") return "number";
  if (t) return "text";
  const isLabelish = /\b(?:code|type|name|id|category|status|mode|method|terms?|account|group|reference|ref|description|remarks?|notes?|level|class)\b/.test(k);
  if (/\b(?:date|dob|birthday|expiry|expires|valid\s*until|due)\b/.test(k) && !/\b(?:days?|months?|terms?)\b/.test(k)) return "date";
  if (/\be-?mail\b/.test(k)) return "email";
  // A pay item named after a phone is money: "Mobile Allowance" / "Phone Allowance" take 25000, not a number to dial.
  if (/\b(?:allowance|deduction|reimbursement|bonus|claim)s?\b/.test(k)) return "number";
  if (/\b(?:phone|mobile|tel|whatsapp|contact\s*(?:no|number))\b/.test(k)) return "phone";
  if (!isLabelish && /\b(?:salary|amount|price|cost|qty|quantity|rate|budget|total|charge|fee|discount|tax|percent|percentage|hours|days|balance|wage|allowance|deduction|bonus|cpf|levy|stock|limit)\b/.test(k)) return "number";
  return "text";
}

/** Any written or spoken date as YYYY-MM-DD (null when it is not a date). */
function asDate(v: string): string | null {
  return parseDateText(v);
}

/**
 * "5000", "5,000.50", "S$ 5,000", "25 000" (speech-to-text groups thousands with a space): digits
 * with grouping and currency signs. Formats only: the number itself is never changed.
 */
export function asNumber(v: string): string | null {
  const s = v.replace(/,/g, "").replace(/^(?:S\$|SGD|USD|\$)\s*/i, "").trim()
    .replace(/(\d)[\s\u00a0\u202f']+(?=\d{3}(?:\D|$))/g, "$1");
  return /^-?\d+(?:\.\d+)?$/.test(s) ? s : null;
}

/** Check one value against the field's type. Typed values (numbers, dates, booleans) pass through. */
export function checkFieldValue(key: string, value: unknown, label = "", inputType = ""): FieldCheck {
  if (value == null || value === "" || typeof value === "boolean" || Array.isArray(value) || (typeof value === "object" && !(value instanceof Date))) {
    return { ok: true, value };
  }
  const kind = fieldKind(key, label, inputType);
  const fail = (v: unknown): FieldCheck => ({ ok: false, reason: "wrong_type", expected_type: kind, value: String(v) });
  if (value instanceof Date) return kind === "date" || kind === "text" ? (Number.isNaN(value.getTime()) ? fail(value) : { ok: true, value }) : fail(value);
  if (typeof value === "number") return kind === "date" ? fail(value) : { ok: true, value };
  const v = String(value).trim();
  switch (kind) {
    case "date": { const d = asDate(v); return d ? { ok: true, value: d } : fail(v); }
    case "number": { const n = asNumber(v); return n != null ? { ok: true, value: n } : fail(v); }
    case "email": return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v) ? { ok: true, value: v } : fail(v);
    case "phone": return v.replace(/\D/g, "").length >= 6 ? { ok: true, value: v } : fail(v);
    default: return { ok: true, value: v };
  }
}

/* Problems from the latest fills, read by the panel's screen report for the model. */
let problems: Array<FillProblem & { at: number }> = [];

export function recordFillProblem(p: FillProblem): void {
  problems = [...problems.filter((x) => Date.now() - x.at < 60_000), { ...p, at: Date.now() }].slice(-20);
}

/** Problems recorded since `sinceMs` (without their timestamps). */
export function fillProblemsSince(sinceMs: number): FillProblem[] {
  return problems.filter((p) => p.at >= sinceMs).map(({ at: _at, ...p }) => p);
}
