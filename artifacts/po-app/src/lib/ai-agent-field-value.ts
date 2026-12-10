/**
 * Structured field validation for form writes (no spoken-language parsing or canned prose).
 * Accepts typed values or structured strings matching the target field's schema and returns
 * machine-readable validation errors so the AI model can respond naturally.
 */

export type FieldKind = "date" | "number" | "email" | "phone" | "select" | "text";
export type FieldCheck =
  | { ok: true; value: unknown }
  | {
      ok: false;
      reason: string;
      expectedType: FieldKind;
      validOptions?: string[];
    };

/** Determine structured field kind from declared inputType/schema first, then column key. */
export function fieldKind(key: string, label = "", inputType = ""): FieldKind {
  const t = String(inputType || "").toLowerCase();
  if (t === "date" || t === "datetime-local") return "date";
  if (t === "email") return "email";
  if (t === "tel") return "phone";
  if (t === "number") return "number";
  if (t === "select" || t === "radio") return "select";

  const k = `${key} ${label}`.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  const isLabelish = /\b(?:code|type|name|id|category|status|mode|method|terms?|account|group|reference|ref|description|remarks?|notes?|level|class)\b/.test(k);
  if (/\b(?:date|dob|birthday|expiry|expires|valid\s*until|due)\b/.test(k) && !/\b(?:days?|months?|terms?)\b/.test(k)) return "date";
  if (/\be-?mail\b/.test(k)) return "email";
  if (/\b(?:phone|mobile|tel|whatsapp|contact\s*(?:no|number))\b/.test(k)) return "phone";
  if (!isLabelish && /\b(?:salary|amount|price|cost|qty|quantity|rate|budget|total|charge|fee|discount|tax|percent|percentage|hours|days|balance|wage|allowance|deduction|bonus|cpf|levy|stock|limit)\b/.test(k)) {
    return "number";
  }
  return "text";
}

function validCalendarDate(y: number, m: number, d: number): string | null {
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Validate a structured value supplied by an LLM tool call against the field schema.
 * Never attempts to extract numbers, dates, or intent from free-form sentences.
 */
export function validateFieldValue(
  key: string,
  value: unknown,
  label = "",
  inputType = "",
  options?: Array<string | { value: string; label?: string }>,
): FieldCheck {
  if (value == null || value === "" || typeof value === "boolean" || Array.isArray(value) || (typeof value === "object" && !(value instanceof Date))) {
    return { ok: true, value };
  }

  const kind = options && options.length > 0 ? "select" : fieldKind(key, label, inputType);

  if (value instanceof Date) {
    return kind === "date" || kind === "text"
      ? (Number.isNaN(value.getTime())
          ? { ok: false, reason: "invalid_date", expectedType: "date" }
          : { ok: true, value })
      : { ok: false, reason: `expected_${kind}`, expectedType: kind };
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { ok: false, reason: "expected_number", expectedType: "number" };
    return kind === "date"
      ? { ok: false, reason: "expected_date", expectedType: "date" }
      : { ok: true, value };
  }

  const v = String(value).trim();
  if (!v) return { ok: false, reason: "empty_value", expectedType: kind };

  if (options && options.length > 0) {
    const normalizedOpts = options.map((o) =>
      typeof o === "string" ? { value: o, label: o } : { value: o.value, label: o.label || o.value },
    );
    const vLower = v.toLowerCase();
    const match = normalizedOpts.find(
      (o) =>
        o.value.toLowerCase() === vLower ||
        o.label.toLowerCase() === vLower ||
        o.value.toLowerCase().replace(/[\s_-]+/g, "") === vLower.replace(/[\s_-]+/g, "") ||
        o.label.toLowerCase().replace(/[\s_-]+/g, "") === vLower.replace(/[\s_-]+/g, ""),
    );
    if (!match) {
      return {
        ok: false,
        reason: "invalid_option",
        expectedType: "select",
        validOptions: normalizedOpts.map((o) => o.value),
      };
    }
    return { ok: true, value: match.value };
  }

  switch (kind) {
    case "date": {
      const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const iso = m ? validCalendarDate(+m[1], +m[2], +m[3]) : null;
      return iso ? { ok: true, value: iso } : { ok: false, reason: "expected_date_iso_yyyy_mm_dd", expectedType: "date" };
    }
    case "number": {
      const cleaned = v.replace(/,/g, "");
      if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
        return { ok: false, reason: "expected_number", expectedType: "number" };
      }
      const n = Number(cleaned);
      return Number.isFinite(n) ? { ok: true, value: String(n) } : { ok: false, reason: "expected_number", expectedType: "number" };
    }
    case "email": {
      return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v)
        ? { ok: true, value: v.toLowerCase() }
        : { ok: false, reason: "expected_email", expectedType: "email" };
    }
    case "phone": {
      const digits = v.replace(/[\s\-()+]/g, "");
      return /^\d{6,15}$/.test(digits)
        ? { ok: true, value: v }
        : { ok: false, reason: "expected_phone", expectedType: "phone" };
    }
    default:
      return { ok: true, value: v };
  }
}

export const checkFieldValue = validateFieldValue;
