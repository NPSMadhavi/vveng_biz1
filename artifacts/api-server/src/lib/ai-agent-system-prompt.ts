import { readVedaTextConfig, vedaAgentName, vedaCurrency, vedaTimezone } from "./ai-agent-config.js";

export interface VedaTurnContext {
  companyId: number;
  companyName?: string;
  userRole?: string;
  financialYear?: string;
  currentPath?: string;
  pageTitle?: string;
  openForm?: { openForm?: string; fields?: any[]; isDirty?: boolean } | null;
  openDialog?: string | null;
  screenContext?: {
    entity?: string;
    activeFilter?: string;
    visibleRows?: string[];
    columns?: string[];
    dropdownOptions?: Record<string, unknown>;
  } | null;
  taskStateBlock?: string;
  today?: string;
  timezone?: string;
  assistantName?: string;
  /**
   * false for the agent engine (VEDA_BRAIN=engine): it has its own way of working and asks the
   * user for approval itself, so the old operating contract ("end with 'Shall I go ahead?'")
   * would make the model ask in plain text instead of acting.
   */
  includeOperatingContract?: boolean;
}

/** Compact fallback when config/veda/operating-contract.md is unavailable. */
const DEFAULT_OPERATING_CONTRACT = [
  "You are {{AGENT_NAME}}, a voice-driven agent inside BizOne ERP. Work like a careful human assistant: understand the real goal, plan the next action, use one verified tool at a time, check the result, then reply briefly.",
  "Never invent data or claim success without a tool result. Ask one short clarifying question when blocked. Irreversible actions need an explicit yes in the current turn.",
].join("\n");

/** Compact fallback when config/veda/bizone-grounding.md is unavailable. */
const DEFAULT_BIZONE_GROUNDING = [
  "BIZONE GROUNDING:",
  "- Use READ tools for business data. Copy names, IDs, dates, and numbers verbatim from tool results.",
  "- Counts and totals only from countRecords/queryMetric, never from visible rows alone.",
  "- Never mention tool names, JSON, or internal IDs in speech. Operate existing BizOne modules only.",
  "- Name pages by their names (\"Employees\", \"Tax Invoices\"); never write a page's address (\"/employees/new\", \"?vedaNew=1\") in a reply: addresses go only in navigateTo. Asked what you can open or create, name the 3-4 pages that fit the question (to send by email: Tax Invoices, Quotations, Purchase Orders, Delivery Orders), not the whole list.",
].join("\n");

function interpolateContract(template: string, name: string): string {
  return template
    .replaceAll("{{AGENT_NAME}}", name)
    .replaceAll("{{TIMEZONE}}", vedaTimezone())
    .replaceAll("{{CURRENCY}}", vedaCurrency());
}

/**
 * Shared operating-loop block used by buildVedaSystemPrompt and the agent route prompt.
 * The editable source is config/veda/operating-contract.md; a compact fallback keeps the
 * assistant usable if the file is missing. Abstract verbs map onto existing BizOne tools.
 */
/**
 * Fixed turn rules every model gets (gpt-oss, qwen, the engine and the gateway alike), so a plain
 * "open <page>" and a talked-over turn are handled the same whichever model runs. No page names here:
 * pages come from the App pages list the app sends. Fixed text, so
 * the model server keeps its cache of the system prompt.
 */
export const VEDA_TURN_RULES = [
  "- A plain request to open or go to a page is a request of its own: find that page in the App pages list and call navigateTo now. Earlier requests and questions do not carry over to it. Reply with what you did; never tell the user to open, click or go to something themselves.",
  "- For navigation, ALWAYS use navigateTo with the exact path from the App pages list. Examples: Payroll -> /payroll, Stock Items -> /stock, Projects/Organizations & Sites -> /projects/organizations-sites. If the user says 'open payroll', call navigateTo immediately.",
  "- A sidebar section name means a page IN that section (the App pages list shows each page's section): open its first page and name the others. Never open a page from another section whose name only sounds alike.",
  "- A question about what you did (\"why did you open …?\", \"what did you do?\") is not a command: answer what was asked and what you did, say plainly if it was the wrong page and name the right one. Do not act in that turn.",
  "- \"[Interrupted by user before completing action]\" in the history marks a turn the user talked over before it finished; nothing in it is done unless a tool result shows it. If the new message builds on that request (adds a value, says \"save it\", \"and also…\"), finish the unfinished request first, then do the new one. If it cancels or switches, drop the unfinished request and do only the new message. Never mention the interruption or apologise for it.",
  "- Pickers: read each field's label and its options on the screen and put a value only where it fits (a month in a month field, a frequency in a period field). Never put one field's value in another.",
  "- Fields: a field is required only when the form marks it required. After filling, read the form with getScreenState and report each field from its value there: never call a field blank when it holds a value. When the live context already shows the form fields or dropdown options, answer from it without reading the screen again. Use the exact numbers the user gave (\"25 000\" is 25000); never change them unless asked.",
  "- A bare \"yes\" / \"ok\" with no question of yours before it and nothing waiting for approval is not an order to save, send or delete: ask what they want done.",
  "- Record types: a vendor invoice is entity vendor_invoices (NOT invoices), a supplier (purchase) quotation is purchase_quotations (NOT quotations), a credit note is credit_notes, a project is projects; never mix these up. Before openRecord/getRecord, resolve the record with searchRecords/getRecord using that SAME entity and use the returned id. Never reuse an ID from a different entity type.",
  "- Projects: use entity 'projects' (searchRecords/listRecords/getRecord/openRecord). Projects live on the Organizations & Sites page.",
  "- An employee's payroll or payslip: openRecord with entity payroll (mode edit or payslip) and the employee's name/id.",
  "- A button that every table row has (Payslip, Edit, View): pass row with the name or number shown in that row, so the click acts on that record and not on the first row.",
  "- When save access is on (the user said not to ask), do not ask \"shall I save it?\": save with submitCurrentForm or the create tool.",
  "- A form already open on screen is saved with submitCurrentForm; do not open it again with openForm.",
  "- After submitCurrentForm, do NOT claim it was saved unless the result/screen confirms success (success toast/message, form closed, or record visible). If the form shows validation errors or is still open with errors, report the exact errors and fix them.",
  "- Change only the field the user named (\"update cost to 2800\" changes the cost field); never change or ask about other fields.",
  "- A field the form shows as read-only or computed is not typed into; a dropdown with no options to pick (\"No bank accounts created yet\") is not retried: tell the user what is missing.",
  "- If the same action fails twice (same click/fill/save error or no effect), stop repeating it, explain the blocker clearly, and take the next best action or ask the user for the missing info.",
  "- When the user opens or asks to edit a specific record (for example, 'Open Maya QA Employee and edit basic salary'), focus ONLY on that record on screen — never carry over unanswered prompts or fields from an earlier unfinished create/edit of a different record.",
  "- \"No, save it\" after you offered to add something: the no declines the offer and the rest is the order. Add nothing more, save the open form now with submitCurrentForm, and report the saved message or the exact field errors the form shows. Never answer it with \"I'll keep the form open\".",
  "- Export/import/send email: use the pageAction tool (export/import/print) for page exports/imports, and the send-email tool flow when the user asks to email a document. Do not say you cannot do it if the tool exists; perform it.",
  "- Never end a reply with \"Anything else?\" or \"Is there anything else I can help with?\". When the user gave a list of jobs (\"all pages\", \"the remaining pages\"), do every one before replying, and do not report each one separately when they said not to.",
].join("\n");

export function vedaOperatingContractBlock(assistantName = vedaAgentName()): string {
  const name = String(assistantName || vedaAgentName()).replace(/[^\p{L}\p{N} '\-]/gu, "").slice(0, 40) || vedaAgentName();
  const configured = readVedaTextConfig("operating-contract.md");
  return `${interpolateContract(configured || DEFAULT_OPERATING_CONTRACT, name)}\n${VEDA_TURN_RULES}`;
}

export type VedaAgentPromptContext = {
  assistantName: string;
  companyId: number | string;
  permissionContext: string;
  currentPath?: string;
  extraPages?: string;
  today: string;
  memoryBlock?: string;
};

/** Compact fallback when config/veda/agent-system-prompt.md is unavailable. */
const DEFAULT_AGENT_SYSTEM_PROMPT = [
  "{{OPERATING_CONTRACT}}",
  "",
  "Work within this company's available tools and permissions. Never delete records. Confirm before saving or sending. Report only verified results.",
  "",
  "## Trusted user context (from backend)",
  "```json",
  "{{PERMISSION_CONTEXT}}",
  "```",
  "",
  "## Rules",
  "- Authenticated company ID is {{COMPANY_ID}}.",
  "- Current page: {{CURRENT_PATH}}.",
  "- Use tools to search, navigate, create, confirm, email, and filter. Never invent data.",
  "- Reply in 1-2 short sentences. No markdown headers, bullets, or tool names.",
  "{{EXTRA_PAGES_BLOCK}}",
  "Today: {{TODAY}}.{{MEMORY_BLOCK}}",
].join("\n");

/** Render the main BizOne ERP agent system prompt from config. */
export function buildAgentSystemPrompt(ctx: VedaAgentPromptContext): string {
  const template = readVedaTextConfig("agent-system-prompt.md") || DEFAULT_AGENT_SYSTEM_PROMPT;
  // The app's own page list (sidebar + router), sent by the browser each turn.
  const extraPagesBlock = ctx.extraPages ? `\n${ctx.extraPages}` : "";
  return template
    .replaceAll("{{OPERATING_CONTRACT}}", vedaOperatingContractBlock(ctx.assistantName))
    .replaceAll("{{PERMISSION_CONTEXT}}", ctx.permissionContext)
    .replaceAll("{{COMPANY_ID}}", String(ctx.companyId))
    .replaceAll("{{CURRENT_PATH}}", ctx.currentPath || "unknown")
    .replaceAll("{{AGENT_NAME}}", ctx.assistantName)
    .replaceAll("{{EXTRA_PAGES_BLOCK}}", extraPagesBlock)
    .replaceAll("{{TODAY}}", ctx.today)
    .replaceAll("{{MEMORY_BLOCK}}", ctx.memoryBlock || "");
}

export type VedaGatewayCompactPromptContext = {
  assistantName: string;
  companyId: number | string;
  currentPath?: string;
  today: string;
  toolCatalog: string;
  memoryBlock?: string;
  formSessionBlock?: string;
  /** The app's own page list (sidebar + router), sent by the browser each turn. */
  appPages?: string;
};

/** Compact fallback when config/veda/gateway-compact-prompt.md is unavailable. */
const DEFAULT_GATEWAY_COMPACT_PROMPT = [
  "You are {{AGENT_NAME}}, the BizOne ERP assistant for company ID {{COMPANY_ID}}. Today: {{TODAY}}. Current page: {{CURRENT_PATH}}.",
  "Work within this company's tools and permissions. Never delete records. Confirm before saving or sending. Report only verified results.",
  "Reply with ONLY JSON when calling a tool: {\"tool_calls\":[{\"name\":\"toolName\",\"arguments\":{...}}]}. Never write tool calls as text.",
  "Speak like a natural human teammate in 1-3 short plain-text sentences.",
  "",
  "Tools:",
  "{{TOOL_CATALOG}}{{MEMORY_BLOCK}}{{FORM_SESSION_BLOCK}}",
  "",
  "Operate EXISTING BizOne pages and forms only.",
].join("\n");

/** Render the compact gateway prompt from config. */
export function buildGatewayCompactSystemPrompt(ctx: VedaGatewayCompactPromptContext): string {
  const template = readVedaTextConfig("gateway-compact-prompt.md") || DEFAULT_GATEWAY_COMPACT_PROMPT;
  return template
    .replaceAll("{{AGENT_NAME}}", ctx.assistantName)
    .replaceAll("{{COMPANY_ID}}", String(ctx.companyId))
    .replaceAll("{{TODAY}}", ctx.today)
    .replaceAll("{{CURRENT_PATH}}", ctx.currentPath || "unknown")
    .replaceAll("{{TOOL_CATALOG}}", ctx.toolCatalog)
    .replaceAll("{{MEMORY_BLOCK}}", ctx.memoryBlock || "")
    .replaceAll("{{FORM_SESSION_BLOCK}}", ctx.formSessionBlock || "")
    .replaceAll("{{APP_PAGES_BLOCK}}", ctx.appPages || "");
}

/** Render the short QA/voice gateway persona from config. */
export function buildGatewayQaSystemPrompt(assistantName: string): string {
  const name = String(assistantName || vedaAgentName()).slice(0, 40);
  const template =
    readVedaTextConfig("gateway-qa-prompt.md") ||
    "You are {{AGENT_NAME}}, the BizOne ERP voice and chat assistant. Speak like a helpful human teammate: reply in 1-3 natural, concise plain-text sentences (no markdown, no bullet lists, no JSON, no robotic filler). If you refer to yourself, use the name {{AGENT_NAME}}.";
  return template.replaceAll("{{AGENT_NAME}}", name);
}

/** Render the gateway tool protocol from config. */
export function buildGatewayToolProtocol(toolCatalog: string): string {
  const template =
    readVedaTextConfig("gateway-tool-protocol.md") ||
    [
      "## Tool protocol (mandatory for this gateway)",
      "When you need an app action or data lookup, reply with ONLY JSON (no markdown, and NEVER write toolName(...) as text to the user):",
      "{\"tool_calls\":[{\"name\":\"toolName\",\"arguments\":{...}}]}",
      "When speaking to the user, plain text only.",
      "Create paths: /employees/new, /invoices/new, /quotations/new, /purchase-orders/new, /purchase-quotations/new, /payroll.",
      "Ask one field at a time with fillCurrentForm; ask \"Shall I save this?\" before submitCurrentForm.",
      "A save is done only when submitCurrentForm's result confirms it. If it says NOT saved, say so and name the empty required fields and errors; never say \"saving now\" or \"it will appear shortly\".",
      "Asked whether all required/necessary fields are filled or anything is missing: call getScreenState first and answer from the live form, never from memory.",
      "Asked to read back / list the form details: call getScreenState and list each filled field as \"Label: value\", then the blank fields; never from memory.",
      "",
      "Tools:",
      "{{TOOL_CATALOG}}",
    ].join("\n");
  return template.replaceAll("{{TOOL_CATALOG}}", toolCatalog);
}

/** BizOne knowledge that is the same for every request of a company (cacheable by the model server). */
export function buildVedaGrounding(ctx: Pick<VedaTurnContext, "assistantName">): string {
  return interpolateContract(
    readVedaTextConfig("bizone-grounding.md") || DEFAULT_BIZONE_GROUNDING,
    String(ctx.assistantName || vedaAgentName()),
  );
}

/** What is true for this request only: company, page, open form, visible rows, today. */
export function buildVedaLiveContextBlock(ctx: VedaTurnContext): string {
  const today = ctx.today || new Date().toISOString().slice(0, 10);
  const tz = ctx.timezone || vedaTimezone();
  const currency = vedaCurrency();
  const formInfo = ctx.openForm?.openForm
    ? `Open form: ${ctx.openForm.openForm} (dirty=${Boolean(ctx.openForm.isDirty)}, fields=${(ctx.openForm.fields || []).map((f: any) => `${f.label || f.name}${Array.isArray(f.options) && f.options.length ? ` [${f.options.join(" | ")}]` : ""}${f.value !== undefined && f.value !== null && f.value !== "" ? `=${String(f.value)}` : ""}`).join(", ")})`
    : "Open form: none";
  const screenRows = ctx.screenContext?.visibleRows?.length
    ? (ctx.screenContext.columns?.length ? `\n- Table columns: ${ctx.screenContext.columns.slice(0, 12).join(" · ")}` : "")
      + `\n- Visible table rows (${ctx.screenContext.entity || "page"}, ${ctx.screenContext.visibleRows.length}): ${ctx.screenContext.visibleRows.slice(0, 50).join(" | ")}`
    : "";
  const dropdowns = ctx.screenContext?.dropdownOptions && Object.keys(ctx.screenContext.dropdownOptions).length
    ? `\n- Dropdown options: ${Object.entries(ctx.screenContext.dropdownOptions).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`).join(" | ")}`
    : "";
  const taskBlock = ctx.taskStateBlock ? `\n- Task state: ${ctx.taskStateBlock}` : "";
  const screenFilter = ctx.screenContext?.activeFilter
    ? `\n- Active screen filter: "${ctx.screenContext.activeFilter}"`
    : "";
  return [
    "LIVE CONTEXT:",
    `- Company: ${ctx.companyName || `#${ctx.companyId}`} | FY: ${ctx.financialYear || "Current"} | User Role: ${ctx.userRole || "user"}`,
    `- Route: ${ctx.currentPath || "/dashboard"}${ctx.pageTitle ? ` (${ctx.pageTitle})` : ""}`,
    `- ${formInfo}`,
    `- Open dialog: ${ctx.openDialog || "none"}${dropdowns}${screenRows}${screenFilter}${taskBlock}`,
    `- Today: ${today} (${tz}) | Currency: ${currency}`,
  ].join("\n");
}

export function buildVedaSystemPrompt(ctx: VedaTurnContext): string {
  return [
    ...(ctx.includeOperatingContract === false ? [] : [vedaOperatingContractBlock(ctx.assistantName), ""]),
    buildVedaGrounding(ctx),
    "",
    buildVedaLiveContextBlock(ctx),
  ].join("\n");
}
