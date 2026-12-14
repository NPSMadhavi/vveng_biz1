/**
 * Dates in form tool arguments (fillCurrentForm): any written or spoken date the model passes
 * ("20 July 2026", "20-07-2026", "twentieth July") goes to the browser as YYYY-MM-DD. The browser
 * then writes it in the field's own format and reports back when a field did not keep it.
 * ai-agent-date-value.ts is the same file as po-app/src/lib/ai-agent-date-value.ts (a test keeps them equal).
 */
import { parseDateText } from "./ai-agent-date-value.js";

/** A field that takes a date, from its name ("purchaseDate", "joining_date", "dob", "validUntil"). */
export function isDateFieldName(key: string): boolean {
  const k = String(key || "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();
  if (/\b(?:days?|months?|terms?|format|type|range)\b/.test(k)) return false;
  return /\b(?:date|dob|birthday|expiry|expires|until|due|joined|joining|purchased?)\b/.test(k)
    && !/\b(?:purchase (?:price|cost|amount|order|qty|quantity))\b/.test(k);
}

/** Date fields as YYYY-MM-DD; everything else unchanged (and a value that is not a date stays as said). */
export function normalizeDateArgs(fields: Record<string, unknown>, now: Date = new Date()): Record<string, unknown> {
  const out: Record<string, unknown> = { ...fields };
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v !== "string" || !v.trim() || !isDateFieldName(k)) continue;
    const iso = parseDateText(v, now);
    if (iso) out[k] = iso;
  }
  return out;
}
