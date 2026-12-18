/**
 * Picks the tools to send to the model for one turn.
 *
 * The model reads every tool definition at the start of each turn, and the full
 * catalog is about 13k tokens (about 11 s on the 27B). Most turns need only the
 * screen and form tools plus one module, so we send:
 *   - the core tools (screen, forms, navigation, generic record search) always;
 *   - a module group when the request, the recent conversation or the page
 *     points at that module.
 * The core tools can still reach every module (navigateTo + fillCurrentForm,
 * searchRecords/openRecord), so a missed group slows a turn, it does not block it.
 *
 * The choice is made once per turn and kept for every step of that run, so each
 * model call continues the previous prompt exactly (the server's prompt cache
 * depends on it). Tools keep their catalog order.
 *
 * Auto keeps the full catalog when the text doesn't identify a group. Explicit
 * "on" also narrows by page alone, and "off" always sends every allowed tool.
 */

type NamedTool = { function?: { name?: string } };

type Group = {
  tools: string[];
  words: RegExp;
  paths: RegExp;
};

const STOCK_LOOKUP = ["searchStockItems", "getStockItem"];

export const TOOL_GROUPS: Record<string, Group> = {
  sales: {
    tools: [
      "searchCustomers", "createCustomer", "updateCustomer", "getCustomerReceivables",
      "searchQuotations", "getQuotation", "createQuotation", "getSalesHistory",
      "searchInvoices", "getInvoice", "createInvoice", "voidInvoice", "knockOffInvoice",
      "searchDeliveryOrders", "getDeliveryOrder", "createDeliveryOrder",
      "confirmDocument", "sendDocumentEmail", ...STOCK_LOOKUP,
    ],
    words: /\b(customers?|clients?|quot(e|es|ation|ations)|invoices?|invoic(e|ing)|deliver(y|ies)|d\.o\.?s?|receivables?|outstanding|owes?|owing|sales?|sold|sell|proforma|credit notes?|debit notes?|payments?|receipts?|knock|void|confirm|email|mail|send)\b/i,
    paths: /^\/(sales|quotations|invoices|delivery-orders|proforma-invoices|credit-notes|debit-notes|customers?|sales-orders|sales-persons?|point-of-sale)\b/i,
  },
  purchase: {
    tools: [
      "searchVendors", "createVendor", "updateVendor",
      "searchPurchaseOrders", "getPurchaseOrder", "createPurchaseOrder",
      "searchVendorInvoices", "searchGRN",
      "confirmDocument", "sendDocumentEmail", ...STOCK_LOOKUP,
    ],
    words: /\b(vendors?|suppliers?|purchas(e|es|ed|ing)|p\.?o\.?s?|grns?|goods receipts?|received|bills?|buy|bought|confirm|email|mail|send)\b/i,
    paths: /^\/(purchase|purchase-orders|purchase-quotations|vendors?|vendor-invoices|vendor-proforma-invoices|vendor-statement|grn)\b/i,
  },
  inventory: {
    tools: ["searchStockItems", "getStockItem", "createStockItem", "updateStockItem"],
    words: /\b(stocks?|items?|products?|inventory|skus?|warehouses?|qty|quantity|quantities|uom|price levels?|reorder)\b/i,
    paths: /^\/(inventory|stock|stock-transfers?|stock-reports|warehouses?|multi-price-level)\b/i,
  },
  hr: {
    tools: ["searchEmployees", "createEmployee", "updateEmployee"],
    words: /\b(employees?|staff|workers?|hire|hired|manpower|payroll|salar(y|ies)|leaves?|timesheets?|attendance|nric|fin|designation|department)\b/i,
    paths: /^\/(manpower|payroll|employees|hr)\b/i,
  },
  assets: {
    tools: ["searchAssets", "getAsset", "createAsset", "updateAsset"],
    words: /\b(assets?|equipment|machines?|vehicles?|depreciat\w*)\b/i,
    paths: /^\/assets\b/i,
  },
  numbers: {
    tools: ["queryMetric", "getFinancialStats", "getCustomerReceivables", "getCompanySettings"],
    words: /\b(how (much|many)|totals?|sum|revenue|turnover|profit|loss|expenses?|income|metrics?|stats|statistics|balance|cash|summary|average|top|best|highest|lowest|month|year|quarter|week|today|yesterday|gst|tax|currency|company settings?|business)\b/i,
    paths: /^\/(dashboard|accounting|bank|trial-balance|report|reports|wht)\b/i,
  },
  organization: {
    tools: [
      "findOrganizations", "listOrganizationSites", "listSiteLevels",
      "updateOrganization", "updateSite", "updateSiteLevel",
    ],
    words: /\b(organi[sz]ations?|sites?|site levels?|levels?|branch(es)?|locations?)\b/i,
    paths: /^\/(settings|admin)\b.*organi[sz]ation/i,
  },
  verify: {
    tools: ["waitForPath", "assertVisible", "capturePageScreenshot", "assertSelector"],
    words: /\b(screenshot|assert|verify|selector)\b/i,
    paths: /^\/ai-agent-preview\b/i,
  },
};

const GROUPED = new Set(Object.values(TOOL_GROUPS).flatMap((g) => g.tools));

export function toolSelectionEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return /^(auto|on|1|true|yes)$/i.test(String(env.VEDA_TOOL_SELECTION || "auto").trim());
}

/** Which module groups this turn needs. */
export function groupsForTurn(input: { text: string; paths: string[] }): string[] {
  const text = String(input.text || "");
  const paths = (input.paths || []).map((p) => String(p || "").trim()).filter(Boolean);
  return Object.entries(TOOL_GROUPS)
    .filter(([name, g]) => g.words.test(text) || (name === "sales" && /\bDOs?\b/.test(text)) ||
      paths.some((p) => g.paths.test(p)))
    .map(([name]) => name);
}

/**
 * Keep the core tools (any tool that is not in a group, which also covers new
 * tools nobody has grouped yet) and the tools of the groups this turn needs.
 */
export function selectToolsForTurn<T extends NamedTool>(
  tools: readonly T[],
  input: { text: string; paths: string[]; currentText?: string },
  env: Record<string, string | undefined> = process.env,
): { tools: T[]; groups: string[] } {
  const auto = String(env.VEDA_TOOL_SELECTION || "auto").trim().toLowerCase() === "auto";
  if (!toolSelectionEnabled(env) || (auto && !groupsForTurn({ text: input.currentText ?? input.text, paths: [] }).length)) {
    return { tools: [...tools], groups: ["all"] };
  }
  const groups = groupsForTurn(input);
  const wanted = new Set(groups.flatMap((g) => TOOL_GROUPS[g].tools));
  return {
    tools: tools.filter((t) => {
      const name = t.function?.name || "";
      return !GROUPED.has(name) || wanted.has(name);
    }),
    groups,
  };
}

/** Text to match: the last few user messages and the last assistant reply (follow-ups like "yes, save it"). */
export function turnTextForToolSelection(messages: Array<{ role?: string; content?: unknown }>, userTurns = 3): string {
  const out: string[] = [];
  let users = 0;
  let sawAssistant = false;
  for (let i = (messages || []).length - 1; i >= 0 && users < userTurns; i--) {
    const m = messages[i];
    const content = typeof m?.content === "string" ? m.content : "";
    if (m?.role === "user") { out.push(content); users++; }
    else if (m?.role === "assistant" && !sawAssistant) { out.push(content.slice(0, 600)); sawAssistant = true; }
  }
  return out.join("\n");
}
