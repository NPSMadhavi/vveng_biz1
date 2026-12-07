/**
 * Typed validators for ERP tool results before observe/verify.
 */
export type ValidatedToolResult = {
  ok: boolean;
  error?: string;
  count?: number;
  rowCount?: number;
  createdId?: number;
  needsConfirmation?: boolean;
};

const LIST_LIKE = /^(search|list|count)/i;
const CREATE_LIKE = /^(create)/i;
const CONSEQUENTIAL = /^(void|knockOff|sendDocument|submitCurrent|confirmDocument)/i;

export function validateErpToolResult(tool: string, result: unknown): ValidatedToolResult {
  const r = result && typeof result === "object" ? (result as Record<string, any>) : null;
  if (!r) return { ok: true };

  if (r.needsConfirmation || r.needsConfirmation === true) {
    return { ok: false, needsConfirmation: true, error: String(r.message || r.error || "Confirmation required") };
  }
  if (r.denied || r.error) {
    return { ok: false, error: String(r.error || "denied") };
  }

  if (LIST_LIKE.test(tool) || tool === "listRecords" || tool === "countRecords" || tool === "searchRecords") {
    if (typeof r.count === "number") return { ok: true, count: r.count };
    if (Array.isArray(r)) return { ok: true, rowCount: r.length };
    if (Array.isArray(r.rows)) return { ok: true, rowCount: r.rows.length };
    if (Array.isArray(r.matches)) return { ok: true, rowCount: r.matches.length };
    if (typeof r.message === "string" && /no .+ found/i.test(r.message)) return { ok: true, rowCount: 0 };
    // Soft-ok: message-only search results
    if (typeof r.message === "string") return { ok: true, rowCount: 0 };
  }

  if (CREATE_LIKE.test(tool)) {
    const id = Number(r.id ?? r.createdId ?? r.assetId ?? r.employeeId);
    if (Number.isFinite(id) && id > 0) return { ok: true, createdId: id };
    if (r.success || r._navigate) return { ok: true };
    if (r.message && !r.error) return { ok: true };
  }

  if (CONSEQUENTIAL.test(tool)) {
    if (r.success || r.voided || r.confirmed || r.sent || r.triggered) return { ok: true };
  }

  return { ok: true };
}
