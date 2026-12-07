/**
 * Record focus: the one customer / vendor / employee the conversation is about.
 *
 * "Can you view Global Connectiation?" → search, offer the best match.
 * "Yes, open."                         → open that record by its verified ID.
 * "Show me the details."               → read the record and say its real fields.
 * "Can you show the currency?"         → answer from the same record.
 * "Show me that customer again."       → reuse the focus (re-verified).
 *
 * The panel sends the record it has in focus; that is only a hint. Every turn
 * re-reads the record with executeGetRecord, which checks company and access.
 * No ID is ever guessed: without a verified record Veda asks which one.
 */
import type { AgentAuthContext } from "./agent-rbac.js";
import { canAccessEntity, loadCompanyTxnMode } from "./ai-agent-access.js";
import { getEntity, openRecordPath } from "./ai-agent-entity-registry.js";
import { executeGetRecord, executeSearchRecords } from "./ai-agent-data-tools.js";

export type FocusHint = { entity: string; id: number; name?: string };

export type VerifiedFocus = {
  entity: string;
  id: number;
  name: string;
  record: Record<string, any>;
};

export type RecordFocusTurn = {
  text: string;
  tools: string[];
  /** Search hits for the panel (sets its focus when there is one). */
  recordResults?: { entity: string; matches: any[]; record: any | null };
  /** Open this verified record on screen. */
  openRecord?: { entity: string; id: number; mode: "view" | "edit"; name: string; path: string | null };
};

type ChatMsg = { role?: string; content?: unknown };

/** Entities a name lookup may land on: records with their own page. */
const LOOKUP_ENTITIES = ["customers", "vendors", "employees"];

const ENTITY_WORD: Record<string, string> = {
  customer: "customers", customers: "customers", client: "customers", clients: "customers",
  vendor: "vendors", vendors: "vendors", supplier: "vendors", suppliers: "vendors",
  employee: "employees", employees: "employees", staff: "employees", worker: "employees",
};

const SINGULAR: Record<string, string> = { customers: "customer", vendors: "vendor", employees: "employee" };

function noun(entity: string): string {
  return SINGULAR[entity] || String(getEntity(entity)?.label || entity).toLowerCase().replace(/s$/, "");
}

/** "Pte. Ltd." already ends the sentence. */
function endSentence(name: string): string {
  return /[.!?]$/.test(name) ? name : `${name}.`;
}

function recordName(rec: Record<string, any> | null | undefined, fallback = ""): string {
  if (!rec) return fallback;
  return String(rec.name ?? rec.full_name ?? rec.fullName ?? rec.employee_name ?? rec.employeeName ?? fallback ?? "").trim();
}

function clean(text: string): string {
  return String(text || "")
    .replace(/^\s*(?:hey\s+|hi\s+|ok(?:ay)?\s+)?(?:veda|vida|veeda)\b[,\s]*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ── Utterance shapes ──────────────────────────────────────────────────────────

const PRONOUN_TARGET = String.raw`(?:it|that|this|him|her|them|(?:that|this|the\s+same|same)\s+(?:customer|client|vendor|supplier|employee|record|one|company))`;

const LOOKUP_RE = /^(?:please\s+)?(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?)?(view|open|show(?:\s+me)?|find|look\s*up|search(?:\s+for)?|pull\s+up|bring\s+up|check|see)\s+(?:the\s+)?(?:(customer|client|vendor|supplier|employee|staff)\s+(?:named\s+|called\s+)?)?(.+?)(?:['’]s)?(?:\s+(?:record|profile|details|account|page))?(?:\s+(?:for\s+me|please|now))*[\s?.!]*$/i;

/** Words that make "show X" a page, list, report or follow-up, not a name. */
const NOT_A_NAME_RE = /\b(?:invoices?|orders?|quotations?|quotes?|bills?|payments?|receipts?|vouchers?|expenses?|income|reports?|dashboard|page|pages|form|forms|list|settings|menu|module|customers|clients|vendors|suppliers|employees|payroll|stock|inventory|ledger|journal|balance|profit|loss|gst|timesheets?|projects?|assets?|leave|sales|purchases?|delivery|credit\s+notes?|debit\s+notes?|details|detail|profile|record|records|it|that|this|them|him|her|again|currency|email|phone|address|total|how|many|all|my|new|create|first|second|third|last|next|previous|one|same|chart|accounts?|warehouses?|transfers?|aging|statement|summary|help|everything|more|less|me|you|veda)\b/i;

const CONFIRM_RE = /^(?:(?:yes|yeah|yep|ya|yup|ok(?:ay)?|sure|please|go\s+ahead|do\s+it|alright)[,.!\s]*)+(?:(?:please\s+)?(?:open|view|show)(?:\s+(?:it|that|this|that\s+one|the\s+record|him|her|them|(?:the|that)\s+(?:customer|client|vendor|supplier|employee)))?)?(?:\s+please)?[.!\s]*$/i;
const OPEN_IT_RE = new RegExp(String.raw`^(?:(?:can|could)\s+you\s+)?(?:please\s+)?(?:open|view)\s+${PRONOUN_TARGET}(?:\s+again)?(?:\s+please)?[?.!\s]*$`, "i");
const OFFER_RE = /\b(?:would\s+you\s+like\s+me\s+to\s+open|shall\s+i\s+open|want\s+me\s+to\s+open|should\s+i\s+open)\b/i;

const DETAILS_RE = new RegExp(
  String.raw`^(?:(?:yes|yeah|ok(?:ay)?)[,\s]+)?(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:(?:show|give|tell|display|get|read|view|open)(?:\s+me)?\s+)?(?:all\s+)?(?:the\s+|its\s+|his\s+|her\s+|their\s+|this\s+|that\s+)?(?:full\s+|complete\s+|customer\s+|client\s+|vendor\s+|supplier\s+|employee\s+|record\s+)?(?:details|detail|info|information|record|profile)(?:\s+(?:of|for|about)\s+${PRONOUN_TARGET})?(?:\s+again)?(?:\s+please)?[?.!\s]*$`,
  "i",
);
const AGAIN_RE = new RegExp(
  String.raw`^(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:show|open|view|display|bring\s+up|pull\s+up|give)(?:\s+me)?\s+(?:that|this|the\s+same|same)\s+(?:customer|client|vendor|supplier|employee|record|one|company)(?:['’]s\s+(?:details|record|profile))?(?:\s+again)?(?:\s+please)?[?.!\s]*$|^(?:show|open)(?:\s+me)?\s+it\s+again[?.!\s]*$|^(?:the\s+)?same\s+(?:record|customer|vendor|employee|one)(?:\s+(?:again|please))?[?.!\s]*$`,
  "i",
);

/** Spoken field → record columns (first non-empty wins). */
const FIELDS: Array<{ re: RegExp; label: string; cols: string[] }> = [
  { re: /^(?:currency|currencies|billing\s+currency)$/i, label: "currency", cols: ["currency"] },
  { re: /^(?:contact\s+email|contact\s+e-?mail)$/i, label: "contact email", cols: ["contact_email", "contactEmail", "email"] },
  { re: /^(?:e-?mail(?:\s+address|\s+id)?|mail(?:\s+id)?)$/i, label: "email", cols: ["email", "contact_email", "contactEmail"] },
  { re: /^(?:phone(?:\s+number)?|contact\s+number|mobile(?:\s+number)?|telephone|number)$/i, label: "phone number", cols: ["phone", "mobile", "contact_number"] },
  { re: /^(?:shipping\s+address|ship\s+to(?:\s+address)?|delivery\s+address)$/i, label: "shipping address", cols: ["ship_to_address", "shipToAddress"] },
  { re: /^(?:address|billing\s+address)$/i, label: "address", cols: ["address", "billing_address"] },
  { re: /^(?:postal\s+code|post\s+code|postcode|zip(?:\s+code)?|pin\s*code)$/i, label: "postal code", cols: ["postal_code", "postalCode"] },
  { re: /^(?:country)$/i, label: "country", cols: ["country"] },
  { re: /^(?:contact(?:\s+person)?|contact\s+name|person\s+in\s+charge)$/i, label: "contact person", cols: ["contact_person", "contactPerson"] },
  { re: /^(?:gst(?:\s+(?:no|number|registration(?:\s+number)?|reg(?:istration)?\s+no))?|tax\s+(?:id|number))$/i, label: "GST number", cols: ["gst_no", "gstNo", "gst_number"] },
  { re: /^(?:credit\s+limit)$/i, label: "credit limit", cols: ["credit_limit", "creditLimit"] },
  { re: /^(?:payment\s+terms|invoice\s+terms|terms)$/i, label: "invoice terms", cols: ["invoice_terms", "payment_terms"] },
  { re: /^(?:department)$/i, label: "department", cols: ["department"] },
  { re: /^(?:designation|job\s+title|position|role)$/i, label: "designation", cols: ["designation"] },
  { re: /^(?:status)$/i, label: "status", cols: ["status", "is_active"] },
  { re: /^(?:employee\s+(?:id|code|number))$/i, label: "employee ID", cols: ["employee_id", "employeeId"] },
  { re: /^(?:join(?:ing)?\s+date|date\s+of\s+joining|start\s+date)$/i, label: "join date", cols: ["join_date", "joinDate", "joiningDate"] },
  { re: /^(?:nationality)$/i, label: "nationality", cols: ["nationality"] },
  // Salary is not part of the record read; asking says so plainly instead of guessing.
  { re: /^(?:salary|basic\s+salary|pay|monthly\s+pay)$/i, label: "salary", cols: ["salary"] },
];

const FIELD_ASK_RE = new RegExp(
  String.raw`^(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:(?:show|tell|give|read|get|say)(?:\s+me)?\s+|what(?:['’]s|\s+is|\s+are)\s+|which\s+)?(?:the\s+|its\s+|his\s+|her\s+|their\s+|that\s+)?(?:(?:customer|client|vendor|supplier|employee)(?:['’]s)?\s+)?(.+?)(?:\s+(?:of|for)\s+${PRONOUN_TARGET})?(?:\s+(?:do\s+they|does\s+it|does\s+(?:he|she))\s+(?:use|have))?(?:\s+again)?(?:\s+please)?[?.!\s]*$`,
  "i",
);

function fieldAsked(q: string): (typeof FIELDS)[number] | null {
  if (/^when\s+did\s+(?:she|he|they|it)\s+(?:join|start)\b[?.!\s]*$/i.test(q)) {
    return FIELDS.find((f) => f.label === "join date") || null;
  }
  const m = q.match(FIELD_ASK_RE);
  if (!m) return null;
  // A bare field word with no verb ("currency?") still counts; a sentence with other words does not.
  const phrase = m[1].trim().replace(/['’]s$/i, "");
  return FIELDS.find((f) => f.re.test(phrase)) || null;
}

// ── Focus resolution ──────────────────────────────────────────────────────────

/** Re-read a record by ID with company + access checks. Null if it is not there or not allowed. */
export async function verifyRecord(entity: string, id: number, auth: AgentAuthContext): Promise<VerifiedFocus | { denied: string } | null> {
  if (!entity || !Number.isInteger(Number(id)) || Number(id) <= 0) return null;
  const got: any = await executeGetRecord(entity, Number(id), auth.companyId, auth).catch(() => null);
  if (got?.denied) return { denied: String(got.error || "You don't have access to that record.") };
  if (!got?.record) return null;
  return { entity: String(got.entity || entity), id: Number(id), name: recordName(got.record), record: got.record };
}

const HISTORY_FOCUS_RE = /\bthe\s+(customer|client|vendor|supplier|employee)\s+(.{2,80}?)(?:\.?\s+Would\s+you\s+like|\s+now\.|:|,\s+the\s)/i;
/** Older replies: "Opening Acme Corp's profile." (no entity word). */
const HISTORY_OPENING_RE = /\bOpening\s+(.{2,80}?)['’]s\s+(?:profile|details|record)\b/i;

const sameName = (a: unknown, b: unknown) =>
  String(a || "").toLowerCase().replace(/[^a-z0-9]+/g, "") === String(b || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** The record Veda last named in one of its own record replies, verified by an exact-name search. */
async function focusFromHistory(messages: ChatMsg[] | undefined, auth: AgentAuthContext): Promise<VerifiedFocus | null> {
  if (!Array.isArray(messages)) return null;
  let seen = 0;
  for (let i = messages.length - 1; i >= 0 && seen < 6; i--) {
    const m = messages[i];
    if (m?.role !== "assistant") continue;
    seen++;
    const content = String(m.content || "");
    const tagged = content.match(HISTORY_FOCUS_RE);
    const opening = tagged ? null : content.match(HISTORY_OPENING_RE);
    if (!tagged && !opening) continue;
    const name = (tagged ? tagged[2] : opening![1]).trim();
    const entities = tagged ? [ENTITY_WORD[tagged[1].toLowerCase()]] : LOOKUP_ENTITIES;
    const exact: Array<{ entity: string; id: number }> = [];
    for (const entity of entities) {
      const search: any = await executeSearchRecords(name, entity, auth.companyId, auth).catch(() => null);
      for (const r of search?.matches || []) {
        if (sameName(r.name, name)) exact.push({ entity, id: Number(r.id) });
      }
    }
    // Exactly one record by that name, or nothing: never pick between namesakes.
    if (exact.length !== 1) return null;
    const v = await verifyRecord(exact[0].entity, exact[0].id, auth);
    return v && !("denied" in v) ? v : null;
  }
  return null;
}

/** Client hint first (re-verified), then Veda's own last record reply. */
export async function resolveFocus(
  hint: FocusHint | null | undefined,
  messages: ChatMsg[] | undefined,
  auth: AgentAuthContext,
): Promise<VerifiedFocus | { denied: string } | null> {
  if (hint && hint.entity && Number.isInteger(Number(hint.id))) {
    const v = await verifyRecord(String(hint.entity), Number(hint.id), auth);
    if (v) return v;
  }
  return focusFromHistory(messages, auth);
}

/** Body field `focusRecord` → a hint, or null when malformed. */
export function parseFocusHint(raw: unknown): FocusHint | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as any;
  const id = Number(r.id);
  const entity = String(r.entity || "").trim();
  if (!entity || !Number.isInteger(id) || id <= 0 || !/^[a-z_]{2,40}$/.test(entity)) return null;
  return { entity, id, name: typeof r.name === "string" ? r.name.slice(0, 120) : undefined };
}

/** One line for the model's system prompt: the conversation's verified record. */
export function focusPromptLine(f: VerifiedFocus | null): string {
  if (!f) return "";
  return `\n\n## Record in focus (verified this turn)\n${noun(f.entity)} id=${f.id}, name="${f.name}". "It", "that ${noun(f.entity)}", "the same record" and "the details" mean this record. Read it with getRecord(entity="${f.entity}", id=${f.id}) and open it with openRecord(entity="${f.entity}", id=${f.id}). Never use any other ID for it, and never say you retrieved or opened a record unless the tool result shows it.`;
}

// ── Replies ───────────────────────────────────────────────────────────────────

function fieldValue(rec: Record<string, any>, cols: string[]): string {
  for (const c of cols) {
    const v = rec[c];
    if (v === null || v === undefined || v === "") continue;
    if (c === "is_active") return v ? "active" : "inactive";
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return String(v).trim();
  }
  return "";
}

function detailsText(f: VerifiedFocus): string {
  const r = f.record;
  const parts: string[] = [];
  const add = (label: string, cols: string[]) => {
    const v = fieldValue(r, cols);
    if (v) parts.push(`${label} ${v}`);
  };
  if (f.entity === "employees") {
    add("employee ID", ["employee_id", "employeeId"]);
    add("designation", ["designation"]);
    add("department", ["department"]);
    add("email", ["email"]);
    add("phone", ["phone", "mobile"]);
    add("joined", ["join_date", "joinDate", "joiningDate"]);
    add("nationality", ["nationality"]);
    add("status", ["status"]);
  } else {
    add("contact person", ["contact_person", "contactPerson"]);
    add("email", ["email"]);
    add("contact email", ["contact_email", "contactEmail"]);
    add("phone", ["phone"]);
    add("address", ["address"]);
    add("postal code", ["postal_code", "postalCode"]);
    add("country", ["country"]);
    add("currency", ["currency"]);
    if (r.gst_registered === true || r.gst_registered === 1) add("GST number", ["gst_no", "gstNo"]);
    if (r.credit_limit_enabled === true || r.credit_limit_enabled === 1) add("credit limit", ["credit_limit", "creditLimit"]);
  }
  // Contact email equal to email says nothing new.
  const uniq = parts.filter((p) => !(p.startsWith("contact email ") && parts.includes(`email ${p.slice(14)}`)));
  if (!uniq.length) return `Details for the ${noun(f.entity)} ${f.name}: no contact details are filled in yet.`;
  return `Details for the ${noun(f.entity)} ${f.name}: ${uniq.join(", ")}.`;
}

async function openTurn(f: VerifiedFocus, auth: AgentAuthContext, text: string, tools: string[]): Promise<RecordFocusTurn> {
  const { txnMode } = await loadCompanyTxnMode(auth.companyId);
  const path = openRecordPath(f.entity, f.id, txnMode, f.entity === "stock_items" ? "edit" : "view");
  return {
    text,
    tools,
    openRecord: { entity: f.entity, id: f.id, mode: "view", name: f.name, path: path || null },
  };
}

function askWhich(entity?: string): RecordFocusTurn {
  const what = entity ? noun(entity) : "record";
  return { text: `Which ${what} do you mean? Tell me the name and I'll look it up.`, tools: [] };
}

/** "view X" / "find X" / "open X" where X is a name, not a page. */
async function lookupTurn(q: string, auth: AgentAuthContext): Promise<RecordFocusTurn | null> {
  const m = q.match(LOOKUP_RE);
  if (!m) return null;
  const verb = m[1].toLowerCase();
  const entityWord = m[2] ? ENTITY_WORD[m[2].toLowerCase()] : undefined;
  const ident = m[3].replace(/^(?:named|called)\s+/i, "").trim();
  // "open customer Acme" keeps its existing direct-open path.
  if (entityWord && verb === "open") return null;
  if (!/[a-z]{3}/i.test(ident) || ident.length > 60 || ident.split(/\s+/).length > 6) return null;
  if (/^\d+$/.test(ident)) return null;
  if (!entityWord && NOT_A_NAME_RE.test(ident)) return null;
  if (entityWord && /^(?:it|that|this|them|him|her|details|profile|record)$/i.test(ident)) return null;

  const { txnMode } = await loadCompanyTxnMode(auth.companyId);
  const targets = entityWord ? [entityWord] : LOOKUP_ENTITIES;
  const hits: any[] = [];
  for (const ent of targets) {
    if (!canAccessEntity(auth, ent, txnMode).allowed) continue;
    const res: any = await executeSearchRecords(ident, ent, auth.companyId, auth).catch(() => null);
    if (!res || res.error || res.denied) continue;
    for (const h of res.matches || []) hits.push({ ...h, entity: ent });
  }
  const strong = hits
    .filter((h) => Number.isInteger(Number(h.id)) && h.name && (h.matchType !== "fuzzy" || Number(h.score) >= 0.7))
    .sort((a, b) => Number(b.score) - Number(a.score));
  if (!strong.length) {
    // An explicit "customer X" with no hit is a real answer; a bare name may be a page — let the next handler try.
    if (!entityWord) return null;
    return { text: `I couldn't find a ${noun(entityWord)} named "${ident}". Could you say the name again?`, tools: ["searchRecords"] };
  }
  const top = strong[0];
  const rivals = strong.filter((h) => h !== top && Number(top.score) - Number(h.score) < 0.08
    && String(h.name).toLowerCase() !== String(top.name).toLowerCase());
  if (rivals.length) {
    const opts = [top, ...rivals].slice(0, 4);
    const entity = top.entity;
    return {
      text: `I found ${opts.length} close matches: ${opts.map((o) => `${o.name} (${noun(o.entity)})`).join(", ")}. Which one do you mean?`,
      tools: ["searchRecords"],
      recordResults: { entity, matches: opts.filter((o) => o.entity === entity), record: null },
    };
  }
  // Verify the hit before naming it.
  const v = await verifyRecord(top.entity, Number(top.id), auth);
  if (!v) return null;
  if ("denied" in v) return { text: v.denied, tools: ["searchRecords"] };
  const recordResults = { entity: v.entity, matches: [{ id: v.id, name: v.name, entity: v.entity }], record: null };
  if (verb === "open" || verb === "pull up" || verb === "bring up") {
    const t = await openTurn(v, auth, `Opening the ${noun(v.entity)} ${v.name} now.`, ["searchRecords", "getRecord", "openRecord"]);
    return { ...t, recordResults };
  }
  return {
    text: `I found the ${noun(v.entity)} ${endSentence(v.name)} Would you like me to open ${v.entity === "employees" ? "the profile" : "it"}?`,
    tools: ["searchRecords", "getRecord"],
    recordResults,
  };
}

/**
 * Record turns answered from verified data, before the model runs.
 * Returns null to let the existing handlers take the turn.
 */
export async function tryRecordFocusTurn(
  text: string,
  auth: AgentAuthContext,
  messages: ChatMsg[] | undefined,
  focus: VerifiedFocus | { denied: string } | null,
): Promise<RecordFocusTurn | null> {
  const q = clean(text);
  if (!q || q.length > 140) return null;
  const lastAssistant = String([...(messages || [])].reverse().find((m) => m?.role === "assistant")?.content || "");
  const denied = focus && "denied" in focus ? focus.denied : "";
  const f = focus && !("denied" in focus) ? focus : null;

  // "Yes, open." after "Would you like me to open it?" / "open it".
  const isConfirm = CONFIRM_RE.test(q) && OFFER_RE.test(lastAssistant);
  if (isConfirm || OPEN_IT_RE.test(q)) {
    if (denied) return { text: denied, tools: [] };
    if (!f) return isConfirm || /\bagain\b/i.test(q) ? askWhich() : null;
    return openTurn(f, auth, `Opening the ${noun(f.entity)} ${f.name} now.`, ["getRecord", "openRecord"]);
  }

  // "Show me the details" / "Show me that customer again" / "same record".
  const isAgain = AGAIN_RE.test(q);
  if (isAgain || DETAILS_RE.test(q)) {
    if (denied) return { text: denied, tools: [] };
    if (!f) return isAgain ? askWhich(ENTITY_WORD[(q.match(/\b(customer|client|vendor|supplier|employee)\b/i)?.[1] || "").toLowerCase()]) : null;
    return openTurn(f, auth, detailsText(f), ["getRecord", "openRecord"]);
  }

  // "Can you show the currency?" about the record in focus.
  if (f) {
    const field = fieldAsked(q);
    if (field) {
      const subject = `For the ${noun(f.entity)} ${f.name}, the ${field.label}`;
      // A field the record read doesn't carry (hidden or not on this record type) is not "empty".
      if (!field.cols.some((c) => Object.prototype.hasOwnProperty.call(f.record, c))) {
        return { text: `I can't see the ${field.label} on the ${noun(f.entity)} ${f.name}'s record.`, tools: ["getRecord"] };
      }
      const value = fieldValue(f.record, field.cols);
      return {
        text: value ? `${subject} is ${value}.` : `${subject} isn't filled in.`,
        tools: ["getRecord"],
      };
    }
  }

  return lookupTurn(q, auth);
}
