import type { ToolObservation } from "./ai-agent-observe.js";

export interface StructuredEvidenceItem {
  tool: string;
  args: Record<string, any>;
  status: "ok" | "error" | "denied" | "pending_approval";
  companyId?: number;
  metric?: string;
  entity?: string;
  recordIds: Array<string | number>;
  currency?: string;
  dateRange?: { from?: string; to?: string };
  numericValues: Record<string, number>;
}

export interface VerifyResult {
  verified: boolean;
  claim: string;
  reasons: string[];
  evidence: StructuredEvidenceItem[];
  needsSemanticCheck?: boolean;
}

function num(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

/**
 * Extract structured tool evidence directly from executed tool results and arguments.
 * Never parses natural-language reply formatting, wording, or date strings via regex.
 */
export function extractStructuredEvidence(
  observations: ToolObservation[],
  expectedCompanyId?: number,
): StructuredEvidenceItem[] {
  const items: StructuredEvidenceItem[] = [];

  for (const obs of observations) {
    const raw = (obs.data ?? {}) as Record<string, any>;
    const args = (obs.args ?? {}) as Record<string, any>;
    const status: StructuredEvidenceItem["status"] = raw.pendingApproval
      ? "pending_approval"
      : raw.denied
        ? "denied"
        : obs.ok
          ? "ok"
          : "error";

    const companyId =
      num(raw.companyId) ??
      num(raw.filtersApplied?.companyId) ??
      num(obs.companyId) ??
      expectedCompanyId;

    const recordIds: Array<string | number> = [];
    if (raw.id != null) recordIds.push(raw.id);
    if (raw.record?.id != null) recordIds.push(raw.record.id);
    if (Array.isArray(raw.matches)) {
      for (const m of raw.matches.slice(0, 25)) {
        if (m?.id != null) recordIds.push(m.id);
      }
    }
    if (Array.isArray(raw.rows)) {
      for (const r of raw.rows.slice(0, 50)) {
        if (r?.id != null) recordIds.push(r.id);
      }
    }

    const numericValues: Record<string, number> = {};
    for (const k of [
      "value",
      "count",
      "total",
      "subtotal",
      "tax",
      "totalAmount",
      "balance",
      "income",
      "expenses",
      "opening",
      "totalIncome",
      "totalExpenses",
      "netProfit",
      "receivables",
      "payables",
    ]) {
      const n = num(raw[k]);
      if (n !== undefined) numericValues[k] = n;
    }

    const currency =
      typeof raw.currency === "string" && raw.currency
        ? raw.currency
        : typeof raw.unit === "string" && /^[A-Z]{3}$/.test(raw.unit)
          ? raw.unit
          : undefined;

    const from = typeof raw.from === "string" ? raw.from : undefined;
    const to = typeof raw.to === "string" ? raw.to : undefined;

    items.push({
      tool: obs.tool,
      args,
      status,
      companyId,
      metric: typeof raw.metric === "string" ? raw.metric : typeof args.metric === "string" ? args.metric : undefined,
      entity: typeof raw.entity === "string" ? raw.entity : typeof args.entity === "string" ? args.entity : undefined,
      recordIds: [...new Set(recordIds)],
      currency,
      dateRange: from || to ? { from, to } : undefined,
      numericValues,
    });
  }

  return items;
}

const DATA_AND_FINANCE_TOOLS = new Set([
  "queryMetric",
  "query_metric",
  "getFinancialStats",
  "countRecords",
  "listRecords",
  "getRecord",
  "searchRecords",
  "search_records",
  "searchEmployees",
  "getEmployee",
  "searchCustomers",
  "searchVendors",
  "searchInvoices",
  "searchQuotations",
  "searchPurchaseOrders",
  "searchDeliveryOrders",
  "searchStockItems",
  "searchAssets",
  "getAsset",
  "getAssetPayments",
  "searchProjects",
  "getCustomerOutstanding",
  "getCompanyDefaults",
  "getTimesheets",
]);

/**
 * Validate executed turn integrity purely from structured tool evidence, tenant scope,
 * arithmetic consistency, and optional model-based semantic review.
 */
export function verifyStructuredOutcome(input: {
  observations: ToolObservation[];
  spoken: string;
  companyId?: number;
  semanticRelevance?: boolean | null;
}): VerifyResult {
  const { observations, spoken, companyId, semanticRelevance } = input;
  const evidence = extractStructuredEvidence(observations, companyId);
  const reasons: string[] = [];

  // 1. Strict tenant isolation check on every tool observation
  if (companyId != null) {
    for (const item of evidence) {
      if (item.companyId != null && item.companyId !== companyId) {
        return {
          verified: false,
          claim: "Tenant scope mismatch detected in tool result",
          reasons: ["company_mismatch"],
          evidence,
        };
      }
    }
  }

  // 2. Profit & Loss mathematical consistency check when present
  for (const item of evidence) {
    if (
      item.status === "ok" &&
      item.metric === "profit_loss" &&
      item.numericValues.income != null &&
      item.numericValues.expenses != null &&
      item.numericValues.value != null
    ) {
      const expectedNet = item.numericValues.income - item.numericValues.expenses;
      if (Math.abs(expectedNet - item.numericValues.value) > 0.05) {
        return {
          verified: false,
          claim: "Financial calculation mismatch between income, expenses, and net profit",
          reasons: ["profit_loss_math_mismatch"],
          evidence,
        };
      }
    }
  }

  const okObs = evidence.filter((e) => e.status === "ok");
  const pendingObs = evidence.filter((e) => e.status === "pending_approval");
  const deniedObs = evidence.filter((e) => e.status === "denied");
  const failedObs = evidence.filter((e) => e.status === "error");

  if (semanticRelevance === false) {
    return {
      verified: false,
      claim: "Model output failed semantic relevance check against tool evidence",
      reasons: ["semantic_relevance_mismatch"],
      evidence,
    };
  }

  if (deniedObs.length > 0) reasons.push("permission_enforced");
  if (pendingObs.length > 0) reasons.push("awaiting_user_approval");
  if (failedObs.length > 0) reasons.push("tool_error_reported");

  const hasDataOk = okObs.some((e) => DATA_AND_FINANCE_TOOLS.has(e.tool));
  if (hasDataOk) reasons.push("structured_data_grounded");

  const hasText = Boolean(String(spoken || "").trim());
  if (!hasText) {
    return {
      verified: false,
      claim: "Empty response",
      reasons: ["empty_response", ...reasons],
      evidence,
    };
  }

  // If tools failed with no successful fallback and nothing pending approval,
  // mark verified=false ONLY as structured telemetry so callers know an error occurred
  // (never discard the model's helpful error explanation!).
  if (okObs.length === 0 && pendingObs.length === 0 && (failedObs.length > 0 || deniedObs.length > 0)) {
    return {
      verified: false,
      claim: deniedObs.length > 0 ? "Operation blocked by access control" : "Operation returned a structured error",
      reasons,
      evidence,
    };
  }

  // Multi-tool / complex finance answers benefit from optional semantic relevance check if caller hasn't run it
  const financialObsCount = okObs.filter((e) => e.tool === "queryMetric" || e.tool === "getFinancialStats").length;
  const needsSemanticCheck = financialObsCount > 1 && semanticRelevance == null;

  return {
    verified: true,
    claim: pendingObs.length > 0 ? "Pending user confirmation" : okObs.length > 0 ? "Grounded in structured tool results" : "Conversational response",
    reasons,
    evidence,
    needsSemanticCheck,
  };
}
