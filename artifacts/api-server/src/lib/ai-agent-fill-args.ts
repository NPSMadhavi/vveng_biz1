/**
 * fillCurrentForm's fields, in whatever shape the model sent them. Models differ: one sends
 * {fields: {name: "Alex"}}, another the fields as a JSON string, a list of {key, value}, values
 * wrapped as {value: "Alex"}, or the fields flat beside "summary". Each of these used to arrive
 * as nothing at all, so the form stayed empty while the reply said it was filled.
 */
export type FillArgs = Record<string, unknown> | null | undefined;

const KEY_NAMES = ["key", "name", "field", "label", "fieldName", "field_name", "id"] as const;
const VALUE_NAMES = ["value", "val", "text", "content"] as const;

function parseJsonObject(text: string): unknown {
  const t = text.trim();
  if (!/^[[{]/.test(t)) return undefined;
  try { return JSON.parse(t); } catch { return undefined; }
}

/** {value: "Alex"} -> "Alex"; a list of plain values -> "a, b"; anything else stays as it is. */
function plainValue(v: unknown): unknown {
  if (Array.isArray(v)) {
    return v.every((x) => x === null || ["string", "number", "boolean"].includes(typeof x)) ? v.join(", ") : v;
  }
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    for (const k of VALUE_NAMES) if (k in o && (o[k] === null || typeof o[k] !== "object")) return o[k];
  }
  return v;
}

/** [{key: "name", value: "Alex"}, …] -> {name: "Alex"}; not that shape -> null. */
function fromPairs(list: unknown[]): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const o = item as Record<string, unknown>;
    const keyName = KEY_NAMES.find((k) => typeof o[k] === "string" && String(o[k]).trim());
    const valueName = VALUE_NAMES.find((k) => k in o);
    if (!keyName || !valueName) return null;
    out[String(o[keyName]).trim()] = o[valueName];
  }
  return out;
}

function asFields(raw: unknown): Record<string, unknown> | null {
  const value = typeof raw === "string" ? parseJsonObject(raw) : raw;
  if (Array.isArray(value)) return fromPairs(value);
  if (value && typeof value === "object") return { ...(value as Record<string, unknown>) };
  return null;
}

export function normalizeFillFields(args: FillArgs): Record<string, unknown> {
  const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  let fields = asFields(a.fields) || asFields(a.values) || asFields(a.data) || {};
  if (Object.keys(fields).length === 0) {
    // Flat: {name: "Alex", email: "…", summary: "…"}.
    for (const [k, v] of Object.entries(a)) {
      if (["fields", "values", "data", "summary"].includes(k) || v === undefined) continue;
      fields[k] = v;
    }
  }
  fields = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, plainValue(v)]));
  return fields;
}

/** Said back to the model when a fill carried no fields at all, so it retries in the right shape. */
export const NO_FIELDS_ERROR =
  'No fields were given, so nothing was filled. Call fillCurrentForm again with fields as an object of field key to value, e.g. {"fields": {"name": "Alex Tan", "email": "alex@example.com"}}, using the field keys getScreenState shows for the open form.';
