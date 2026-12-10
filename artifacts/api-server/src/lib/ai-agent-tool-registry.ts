/**
 * Structured tool registry and validation metadata.
 * Tracks entity mapping, permissions, supported operations, risk classification,
 * confirmation requirements, parameter/result/error schemas, and bounded execution guards.
 */
import type { AgentAuthContext } from "./agent-rbac.js";
import { authorizeTool } from "./agent-rbac.js";
import { canonicalizeArgs } from "./ai-agent-approvals.js";

export type OpenAiTool = {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: {
      type?: string;
      properties?: Record<string, any>;
      required?: string[];
      additionalProperties?: boolean;
    };
  };
};

export type ToolHandler = (
  args: Record<string, any>,
  ctx: { companyId: number; userId: number; auth: AgentAuthContext; currentPath?: string },
) => Promise<any>;

export type ToolRisk = "low" | "medium" | "high";
export type ToolOperation = "create" | "read" | "update" | "delete" | "navigate" | "ui" | "action";

export type ToolSpec = {
  id: string;
  name: string;
  description: string;
  parameterSchema: Record<string, any>;
  schema: OpenAiTool;
  entity: string;
  requiredPermissions: string[];
  supportedOperations: ToolOperation[];
  risk: ToolRisk;
  requiresConfirmation: boolean;
  consequential: boolean;
  resultSchema: Record<string, string>;
  errorSchema: Record<string, string>;
  timeoutMs: number;
  skill: "erp" | "ui_dom" | "ui_code" | "infra" | "memory" | "verify" | "general";
};

export type RegisteredTool = ToolSpec;

const DEFAULT_TIMEOUT_MS = 45_000;
const MAX_TOOL_CALLS_PER_TURN = 16;

const CONSEQUENTIAL = new Set([
  "submitCurrentForm",
  "save_form",
  "confirmDocument",
  "voidInvoice",
  "knockOffInvoice",
  "sendDocumentEmail",
  "deleteRecord",
  "updateDocumentStatus",
  "createInvoice",
  "createQuotation",
  "createSalesOrder",
  "createPurchaseOrder",
  "createDeliveryOrder",
  "createCreditNote",
  "createDebitNote",
  "createExpense",
  "createIncome",
  "createJournalEntry",
  "createCustomer",
  "createVendor",
  "createProject",
  "createEmployee",
  "createAsset",
  "createStockItem",
  "createRecord",
  "updateRecord",
  "applyPreviewToApp",
]);

const UI_DOM = new Set([
  "navigateTo",
  "navigate",
  "goBack",
  "go_back",
  "scrollPage",
  "clickUiControl",
  "clickControl",
  "click_control",
  "get_screen_state",
  "getScreenState",
  "readScreen",
  "selectTab",
  "applyFilter",
  "selectDropdownValue",
  "selectOption",
  "refreshData",
  "closeDialog",
  "fillCurrentForm",
  "set_field",
  "setField",
  "addFormLineItem",
  "removeFormLineItem",
  "submitCurrentForm",
  "save_form",
  "previewCurrentDocument",
  "downloadCurrentDocument",
  "openForm",
  "openDirectoryForm",
  "openRecord",
  "open_record",
  "cancelForm",
  "cancel_form",
  "closePanel",
  "waitForPath",
  "assertVisible",
]);

export function skillForTool(name: string): ToolSpec["skill"] {
  if (UI_DOM.has(name)) return "ui_dom";
  if (name.startsWith("ui") || name.includes("Preview") || name.includes("Sandbox")) return "ui_code";
  if (name.includes("Screenshot") || name.includes("assert")) return "verify";
  return "erp";
}

function metadataForTool(name: string): {
  entity: string;
  requiredPermissions: string[];
  supportedOperations: ToolOperation[];
  risk: ToolRisk;
} {
  if (UI_DOM.has(name)) {
    const isSubmit = name === "submitCurrentForm" || name === "save_form";
    return {
      entity: "ui",
      requiredPermissions: isSubmit ? ["active_module:edit"] : [],
      supportedOperations:
        name === "navigateTo" || name === "navigate" || name === "goBack" || name === "go_back"
          ? ["navigate"]
          : name === "get_screen_state" || name === "getScreenState" || name === "readScreen"
            ? ["read"]
            : ["ui"],
      risk: isSubmit ? "high" : "low",
    };
  }
  if (name === "deleteRecord") {
    return { entity: "dynamic", requiredPermissions: ["entity:delete"], supportedOperations: ["delete"], risk: "high" };
  }
  if (name.startsWith("create") || name === "updateRecord" || name === "updateDocumentStatus" || name === "confirmDocument" || name === "voidInvoice" || name === "knockOffInvoice" || name === "sendDocumentEmail") {
    return {
      entity: name.replace(/^(create|update|confirm|void|knockOff|send)/, "").toLowerCase() || "dynamic",
      requiredPermissions: ["entity:edit"],
      supportedOperations: name.startsWith("create") ? ["create"] : ["update", "action"],
      risk: CONSEQUENTIAL.has(name) ? "high" : "medium",
    };
  }
  if (name === "queryMetric" || name === "getFinancialStats" || name === "getCustomerOutstanding" || name === "getCompanyDefaults" || name === "getTimesheets") {
    return {
      entity: name === "getTimesheets" ? "timesheets" : "analytics",
      requiredPermissions: ["module:view"],
      supportedOperations: ["read"],
      risk: "low",
    };
  }
  return {
    entity: "dynamic",
    requiredPermissions: ["entity:view"],
    supportedOperations: ["read"],
    risk: "low",
  };
}

export function buildRegistry(tools: readonly OpenAiTool[]): Map<string, ToolSpec> {
  const map = new Map<string, ToolSpec>();
  for (const t of tools) {
    const name = t.function?.name;
    if (!name) continue;
    const meta = metadataForTool(name);
    const consequential = CONSEQUENTIAL.has(name);
    map.set(name, {
      id: name,
      name,
      description: String(t.function.description || ""),
      parameterSchema: t.function.parameters || { type: "object", properties: {} },
      schema: t,
      entity: meta.entity,
      requiredPermissions: meta.requiredPermissions,
      supportedOperations: meta.supportedOperations,
      risk: consequential ? "high" : meta.risk,
      requiresConfirmation: consequential,
      consequential,
      resultSchema: { status: "string", data: "object|array", companyId: "number" },
      errorSchema: { error: "string", denied: "boolean?", pendingApproval: "boolean?" },
      timeoutMs: DEFAULT_TIMEOUT_MS,
      skill: skillForTool(name),
    });
  }
  return map;
}

export const buildToolRegistry = buildRegistry;

export function findTool(registry: Map<string, ToolSpec>, name: string): ToolSpec | undefined {
  return registry.get(name);
}

export function timeoutForTool(registry: Map<string, ToolSpec>, name: string): number {
  return registry.get(name)?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
}

export function checkTurnLimit(executedCount: number): string | null {
  if (executedCount >= MAX_TOOL_CALLS_PER_TURN) {
    return `Tool call limit (${MAX_TOOL_CALLS_PER_TURN}) reached for this turn. Summarize progress so far or ask the user how to proceed.`;
  }
  return null;
}

const READ_ONLY_DEDUP = new Set([
  "queryMetric",
  "query_metric",
  "getFinancialStats",
  "countRecords",
  "listRecords",
  "getRecord",
  "searchRecords",
  "search_records",
  "searchEmployees",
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
  "getEmployee",
  "searchProjects",
  "getCustomerOutstanding",
  "getCompanyDefaults",
  "getTimesheets",
  "get_screen_state",
  "getScreenState",
  "readScreen",
  "navigateTo",
  "navigate",
  "goBack",
  "go_back",
  "openForm",
  "openRecord",
  "open_record",
  "set_field",
  "setField",
  "clickControl",
  "click_control",
  "clickUiControl",
]);

export function duplicateCallResult(
  seenCalls: Set<string>,
  name: string,
  args: Record<string, any>,
): { duplicateSkipped: true; error: string } | null {
  if (!READ_ONLY_DEDUP.has(name)) return null;
  const sig = `${name}:${canonicalizeArgs(args)}`;
  if (seenCalls.has(sig)) {
    return {
      duplicateSkipped: true,
      error: `Duplicate identical read call skipped for ${name}; reuse the previous tool result.`,
    };
  }
  seenCalls.add(sig);
  return null;
}

export function validateToolArgs(
  registryOrTool: Map<string, ToolSpec> | ToolSpec,
  nameOrArgs: string | Record<string, any>,
  maybeArgs?: Record<string, any>,
): { ok: true; args: Record<string, any> } | { ok: false; error: string } {
  const tool = registryOrTool instanceof Map
    ? registryOrTool.get(String(nameOrArgs))
    : registryOrTool;
  const args = registryOrTool instanceof Map ? (maybeArgs || {}) : (nameOrArgs as Record<string, any>);
  if (!tool) {
    return { ok: false, error: `Unknown tool: ${String(nameOrArgs)}` };
  }
  const required = tool.schema.function.parameters?.required || [];
  const props = tool.schema.function.parameters?.properties || {};
  const cleaned: Record<string, any> = { ...(args || {}) };
  for (const key of required) {
    if (cleaned[key] === undefined || cleaned[key] === null || cleaned[key] === "") {
      return { ok: false, error: `Missing required argument: ${key}` };
    }
  }
  for (const [key, spec] of Object.entries(props)) {
    if (cleaned[key] === undefined) continue;
    const enumVals = Array.isArray((spec as any)?.enum) ? (spec as any).enum : null;
    if (enumVals && !enumVals.includes(cleaned[key])) {
      return { ok: false, error: `Invalid ${key}: expected one of ${enumVals.join(", ")}` };
    }
    const typ = String((spec as any)?.type || "");
    if (typ === "integer" || typ === "number") {
      const n = Number(cleaned[key]);
      if (!Number.isFinite(n)) return { ok: false, error: `Invalid ${key}: expected a number` };
      if (typ === "integer") cleaned[key] = Math.trunc(n);
      else cleaned[key] = n;
    }
    if (typ === "boolean" && typeof cleaned[key] !== "boolean") {
      if (cleaned[key] === "true" || cleaned[key] === 1) cleaned[key] = true;
      else if (cleaned[key] === "false" || cleaned[key] === 0) cleaned[key] = false;
      else return { ok: false, error: `Invalid ${key}: expected boolean` };
    }
  }
  return { ok: true, args: cleaned };
}

export function authorizeRegisteredTool(
  auth: AgentAuthContext,
  tool: ToolSpec,
  args: Record<string, any>,
  currentPath?: string,
) {
  return authorizeTool(auth, tool.name, args, currentPath);
}

export async function withToolTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Tool timeout: ${label}`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function listRegistryCatalog(registry: Map<string, ToolSpec>) {
  return [...registry.values()].map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    entity: t.entity,
    requiredPermissions: t.requiredPermissions,
    supportedOperations: t.supportedOperations,
    risk: t.risk,
    requiresConfirmation: t.requiresConfirmation,
    consequential: t.consequential,
    parameterSchema: t.parameterSchema,
    resultSchema: t.resultSchema,
    errorSchema: t.errorSchema,
  }));
}
