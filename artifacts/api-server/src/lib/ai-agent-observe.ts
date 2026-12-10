/**
 * Normalize tool results into observations the evaluate/verify steps can score.
 */
import { validateErpToolResult } from "./ai-agent-tool-result.js";

export type ToolObservation = {
  tool: string;
  ok: boolean;
  args?: Record<string, unknown>;
  companyId?: number;
  denied?: boolean;
  error?: string;
  summary: string;
  data?: unknown;
  navigatedPath?: string;
  count?: number;
  rowCount?: number;
  needsConfirmation?: boolean;
  acked?: boolean;
};

export function observeToolResult(
  tool: string,
  result: unknown,
  args?: Record<string, unknown>,
  companyId?: number,
): ToolObservation {
  const r = result && typeof result === "object" ? (result as Record<string, any>) : null;
  if (!r) {
    return { tool, ok: true, args, companyId, summary: String(result ?? ""), data: result };
  }
  if (r.denied || (r.error && /permission|don't have permission/i.test(String(r.error)))) {
    return {
      tool,
      ok: false,
      args,
      companyId,
      denied: true,
      error: String(r.error || "Permission denied"),
      summary: String(r.error || "Permission denied"),
    };
  }
  if (r.needsConfirmation) {
    return {
      tool,
      ok: false,
      args,
      companyId,
      needsConfirmation: true,
      error: String(r.message || r.error || "Confirmation required"),
      summary: String(r.message || "Confirmation required"),
      data: r,
    };
  }
  if (r.error) {
    return { tool, ok: false, args, companyId, error: String(r.error), summary: String(r.error), data: r };
  }
  const validated = validateErpToolResult(tool, r);
  if (!validated.ok) {
    return {
      tool,
      ok: false,
      args,
      companyId,
      needsConfirmation: validated.needsConfirmation,
      error: validated.error,
      summary: validated.error || "invalid tool result",
      data: r,
    };
  }
  const count = validated.count ?? (typeof r.count === "number" ? r.count : undefined);
  const rowCount =
    validated.rowCount
    ?? (Array.isArray(r) ? r.length : Array.isArray(r.rows) ? r.rows.length : Array.isArray(r.matches) ? r.matches.length : undefined);
  const navigatedPath = r.path || r.navigatePath || r._navigate?.path;
  let summary = "";
  if (typeof r.message === "string") summary = r.message;
  else if (count !== undefined) summary = `count=${count}`;
  else if (rowCount !== undefined) summary = `rows=${rowCount}`;
  else if (navigatedPath) summary = `navigated:${navigatedPath}`;
  else if (r.acked === false) summary = "awaiting client ACK";
  else if (r.acked === true) summary = "client ACK ok";
  else if (r.triggered || r.navigated || r.success) summary = "triggered";
  else summary = JSON.stringify(r).slice(0, 180);
  return {
    tool,
    ok: r.acked === false ? false : true,
    args,
    companyId,
    summary,
    data: r,
    navigatedPath: navigatedPath ? String(navigatedPath) : undefined,
    count,
    rowCount,
    acked: typeof r.acked === "boolean" ? r.acked : undefined,
  };
}
