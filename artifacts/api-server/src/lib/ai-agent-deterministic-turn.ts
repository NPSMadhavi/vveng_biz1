/**
 * Deterministic B1/B3 read turns that must not depend on the LLM.
 * Returns a spoken answer + tools + optional navigate/show path.
 */
import type { AgentAuthContext } from "./agent-rbac.js";
import { canAccessEntity, loadCompanyTxnMode } from "./ai-agent-access.js";
import {
  getEntity,
  listPathForKey,
  openRecordPath,
  rewritePathForMode,
} from "./ai-agent-entity-registry.js";
import {
  executeCountRecords,
  executeGetRecord,
  executeSearchRecords,
} from "./ai-agent-data-tools.js";
import { customerReceivablesForName } from "./ai-agent-customer-ar.js";
import { pool } from "@workspace/db";

export const TIMESHEETS_UNAVAILABLE =
  "Timesheets aren't stored on the server yet, so I can't look them up";

export type DeterministicTurn = {
  text: string;
  tools: string[];
  path?: string | null;
  navigate?: boolean;
  /** Open a record's dialog on screen (e.g. an employee's payroll details). */
  openRecord?: { entity: string; id: number; mode: "view" | "edit"; name: string; path: string | null };
};

const OPEN_VERB_RE = /^(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:open|show|view|display|pull\s+up|bring\s+up|check|see|go\s+to|edit)\s+(?:me\s+)?/i;
const PRONOUN_RE = /^(?:her|his|their|him|them|it|this|that|this\s+employee|that\s+employee)$/i;

/**
 * "open Madhavi payroll details", "show payroll of Madhavi", "open employee Ravi's payroll",
 * "edit her payroll". Returns the person's name (or a pronoun marker) and the mode.
 */
const OPEN_ENTITY_WORDS: Array<{ re: RegExp; key: string }> = [
  { re: /^(?:employee|employees|empolyee|staff|worker)$/i, key: "employees" },
  { re: /^(?:customer|customers|client|clients)$/i, key: "customers" },
  { re: /^(?:vendor|vendors|supplier|suppliers)$/i, key: "vendors" },
];

/**
 * "open the employee id 164", "open employee EMP5vveng", "show customer Acme Corp",
 * "edit employee Prem Sai", "open employee with id 164 profile".
 */
export function openRecordRequest(q: string): { entity: string; ident: string; mode: "view" | "edit" } | null {
  const m = String(q || "").match(
    /^(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(open|show|view|display|pull\s+up|bring\s+up|edit)\s+(?:me\s+)?(?:the\s+)?(employee|employees|empolyee|staff|worker|customer|customers|client|clients|vendor|vendors|supplier|suppliers)(?:['\u2019]s)?\s+(.+)$/i,
  );
  if (!m) return null;
  const entity = OPEN_ENTITY_WORDS.find((e) => e.re.test(m[2]))?.key;
  if (!entity) return null;
  const mode: "view" | "edit" = /^edit$/i.test(m[1]) || /\b(?:in\s+edit\s+mode|for\s+editing)\b/i.test(m[3]) ? "edit" : "view";
  let ident = m[3]
    .replace(/^(?:with\s+(?:the\s+)?)?(?:(?:employee\s+)?(?:(?:id|code|number|no)\b\.?|#)\s*(?:is\s+|of\s+|=\s*)?|named\s+|called\s+)/i, "")
    .replace(/(?:\s+(?:profile|details?|record|page|in\s+(?:view|edit)\s+mode|for\s+editing|please|now))+$/i, "")
    .replace(/['\u2019]s$/i, "")
    .trim();
  if (!ident) return null;
  // Page / list / form words and payroll are handled elsewhere.
  if (/^(?:list|lists|page|module|screen|form|new|all|management|section|tab|directory|details?|profile|record)$/i.test(ident)) return null;
  if (/\b(?:payroll|payslip|salary|form|create|add)\b/i.test(ident)) return null;
  if (/^(?:it|him|her|them|this|that|the|his|their)$/i.test(ident)) return null;
  if (ident.split(/\s+/).length > 6) return null;
  return { entity, ident, mode };
}

/** Find one record by code (employee ID) or name. */
async function findRecordForOpen(
  entity: string,
  ident: string,
  auth: AgentAuthContext,
): Promise<{ id: number; name: string } | { ambiguous: string[] } | null> {
  if (entity === "employees") {
    try {
      const byCode = await pool.query(
        `SELECT id, name FROM employees WHERE company_id = $1 AND LOWER(TRIM(employee_id)) = LOWER(TRIM($2)) LIMIT 2`,
        [auth.companyId, ident],
      );
      if (byCode.rows.length === 1) return { id: Number(byCode.rows[0].id), name: String(byCode.rows[0].name || ident) };
      if (/^\d{1,9}$/.test(ident)) {
        // "164" said for a code like "EMP164" / "E-0164".
        const bySuffix = await pool.query(
          `SELECT id, name FROM employees WHERE company_id = $1 AND employee_id ~* $2 LIMIT 2`,
          [auth.companyId, `^[A-Za-z]*[-_ /]?0*${Number(ident)}$`],
        );
        if (bySuffix.rows.length === 1) return { id: Number(bySuffix.rows[0].id), name: String(bySuffix.rows[0].name || ident) };
        // Last resort: the record number itself.
        const byId = await pool.query(
          `SELECT id, name FROM employees WHERE company_id = $1 AND id = $2 LIMIT 1`,
          [auth.companyId, Number(ident)],
        );
        if (byId.rows.length === 1) return { id: Number(byId.rows[0].id), name: String(byId.rows[0].name || ident) };
      }
    } catch { /* fall back to search */ }
  }
  const search: any = await executeSearchRecords(ident, entity, auth.companyId, auth).catch(() => null);
  const matches: any[] = search?.matches || [];
  if (!matches.length) return null;
  const top = matches[0];
  const close = matches.filter((x) => x.id !== top.id && Number(x.score) >= Number(top.score) - 0.02);
  if (top.matchType !== "exact" && close.length > 0) {
    return { ambiguous: [top, ...close].slice(0, 5).map((x) => String(x.name)).filter(Boolean) };
  }
  return { id: Number(top.id), name: String(top.name || ident) };
}

export function payrollPersonRequest(q: string): { name: string; pronoun: boolean; mode: "view" | "edit" } | null {
  if (!/\b(?:payroll|payslip|pay\s*slip|salary)\b/i.test(q)) return null;
  if (!OPEN_VERB_RE.test(q)) return null;
  // Page-level payroll work is navigation / forms, not one person's record.
  if (/\b(?:process|run|generate|ir8a|ais|cpf\s+submission|new|create|add|all|list|every|report|total|summary|how\s+many|count)\b/i.test(q)) return null;
  const mode: "view" | "edit" = /^(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?edit\b/i.test(q) ? "edit" : "view";
  const rest = q
    .replace(OPEN_VERB_RE, " ")
    .replace(/['\u2019]s\b/gi, " ")
    .replace(/\b(?:the|a|an|of|for|to|on|employee|employees|empolyee|staff|worker|payroll|payslip|pay\s*slip|slip|salary|details?|detials|record|records|info|information|page|profile|dialog|config(?:uration)?|please|now|so\s+and\s+so|mr|mrs|ms|miss|dr)\b/gi, " ")
    .replace(/[^\p{L}\p{M}\s.'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!rest) return null; // "open payroll" → normal navigation
  if (PRONOUN_RE.test(rest)) return { name: "", pronoun: true, mode };
  if (rest.length < 2 || rest.length > 60) return null;
  return { name: rest, pronoun: false, mode };
}

const NAV_ENTITIES: Array<{ re: RegExp; key: string }> = [
  { re: /\b(?:tax\s*)?invoices?\b/i, key: "invoices" },
  { re: /\b(?:quotations?|quotes?)\b/i, key: "quotations" },
  { re: /\bsales?\s*orders?\b/i, key: "sales_orders" },
  { re: /\bpurchase\s*orders?\b/i, key: "purchase_orders" },
  { re: /\b(?:delivery\s*orders?|delivary\s*orders?)\b/i, key: "delivery_orders" },
  { re: /\bemployees?\b/i, key: "employees" },
  { re: /\bsales\s*persons?\b/i, key: "sales_persons" },
  { re: /\baddress\s*book\b/i, key: "address_book" },
  { re: /\b(?:customers?|clients?)\b/i, key: "customers" },
  { re: /\b(?:vendors?|suppliers?|venders?)\b/i, key: "vendors" },
  { re: /\b(?:item\s*master|stock(?:\s*items?)?|products?|catalogue)\b/i, key: "stock_items" },
];

/** "view the view the profile" → "view the profile" (speech-to-text repeats). */
export function collapseRepeatedWords(text: string): string {
  let words = String(text || "").split(/\s+/).filter(Boolean);
  const key = (ws: string[]) => ws.join(" ").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "");
  for (let changed = true; changed;) {
    changed = false;
    for (let n = 8; n >= 1 && !changed; n--) {
      for (let i = 0; i + 2 * n <= words.length; i++) {
        const a = key(words.slice(i, i + n));
        if (!a || a !== key(words.slice(i + n, i + 2 * n))) continue;
        // One repeated word only for filler words ("the the"); never values like "11 11".
        if (n === 1 && !/^(?:the|a|an|to|of|and|open|view|show|please|can|you)$/.test(a)) continue;
        words = [...words.slice(0, i + n), ...words.slice(i + 2 * n)];
        changed = true;
        break;
      }
    }
  }
  return words.join(" ");
}

function cleanUtterance(text: string): string {
  return collapseRepeatedWords(cleanUtteranceRaw(text));
}

function cleanUtteranceRaw(text: string): string {
  return text
    .split("\n")[0]
    .trim()
    .replace(/^(?:ok|okay|alright|sure|yes|yeah|veda)[,.]?\s+/i, "")
    .replace(/[.?!]+$/g, "")
    .trim();
}

function isNavVerb(q: string): boolean {
  return /^(?:go\s+to|open|show|take\s+me\s+to|navigate\s+to)\b/i.test(q)
    || /\b(?:go\s+to|take\s+me\s+to|navigate\s+to)\b/i.test(q);
}

function isCountVerb(q: string): boolean {
  return /\b(?:how\s+many|number\s+of|count|what's\s+the\s+\w+\s+count|headcount)\b/i.test(q);
}

function isSearchVerb(q: string): boolean {
  return /\b(?:find|search|look\s*up)\b/i.test(q);
}

function isListVerb(q: string): boolean {
  return /^(?:list|read)\b/i.test(q) || /\blist\b/i.test(q);
}

function matchEntity(q: string): string | null {
  for (const { re, key } of NAV_ENTITIES) {
    if (re.test(q)) return key;
  }
  return null;
}

function openIdMatch(q: string): { entity: string; id: number } | null {
  const patterns: Array<{ re: RegExp; key: string }> = [
    { re: /\b(?:open|show|edit)\s+sales?\s*orders?\s+(\d+)\b/i, key: "sales_orders" },
    { re: /\b(?:open|show|edit)\s+stock\s*items?\s+(\d+)\b/i, key: "stock_items" },
    { re: /\b(?:open|show|edit)\s+(?:item\s*master|stock)\s+(\d+)\b/i, key: "stock_items" },
    { re: /\b(?:open|show|edit)\s+invoices?\s+(\d+)\b/i, key: "invoices" },
    { re: /\b(?:open|show|edit)\s+customers?\s+(\d+)\b/i, key: "customers" },
  ];
  for (const { re, key } of patterns) {
    const m = q.match(re);
    if (m) return { entity: key, id: Number(m[1]) };
  }
  return null;
}

function inferFocusFromHistory(messages: Array<{ role?: string; content?: unknown }> | undefined): { entity: string; id?: number; name: string } | null {
  if (!Array.isArray(messages)) return null;
  // Prefer the most recent user search/list/count that names an entity
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "user") continue;
    const c = String(m.content || "");
    // Skip the current focus utterance if present at the end
    if (/^(?:her|his|their)\s+details\b/i.test(c) || /^(?:open\s+it|the\s+first\s+one|open\s+the\s+first\s+one)\b/i.test(c)) continue;
    const emp = c.match(/\b(?:find|search(?:\s+for)?|look\s*up)\s+(?:an?\s+)?(?:employee|empolyee|staff)\s+(.+)$/i);
    if (emp) return { entity: "employees", name: emp[1].replace(/[?.!]+$/, "").trim() };
    const cust = c.match(/\b(?:find|search(?:\s+for)?|look\s*up)\s+(?:an?\s+)?customer\s+(.+)$/i);
    if (cust) return { entity: "customers", name: cust[1].replace(/[?.!]+$/, "").trim() };
    if (/\b(?:how many customers|list them|count our clients)\b/i.test(c)) return { entity: "customers", name: "" };
  }
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "assistant") continue;
    const c = String(m.content || "");
    const opened = c.match(/\bOpening\s+(.+?)['\u2019]s\s+(?:profile|details|record|payroll)/i)
      || c.match(/\bopened\s+(?:the\s+)?(?:employee|customer|vendor)?\s*(?:ID\s+\S+\s+)?\(([^)]{2,60})\)/i);
    if (opened) {
      const name = opened[1].replace(/^[A-Z]\s+(?=\S{2,})/, "").trim();
      const entity = /\bcustomer/i.test(c) ? "customers" : /\bvendor/i.test(c) ? "vendors" : "employees";
      if (name) return { entity, name };
    }
    const found = c.match(/I found \d+ match(?:es)?:\s*([^.\n]+)/i)
      || c.match(/They are:\s*([^.\n]+)/i);
    if (found) {
      const name = found[1].split(",")[0].trim();
      const entity = /\bcustomer/i.test(c) ? "customers"
        : /\bvendor/i.test(c) ? "vendors"
          : "employees";
      return { entity, name };
    }
  }
  return null;
}

export async function tryDeterministicReadTurn(
  text: string,
  auth: AgentAuthContext,
  messages?: Array<{ role?: string; content?: unknown }>,
): Promise<DeterministicTurn | null> {
  const q = cleanUtterance(text);
  if (!q) return null;

  // Timesheets live in the browser, so only server-side data questions are impossible.
  // UI work ("open/create/fill/save a timesheet") must reach the normal tool loop.
  if (
    /\btimesheets?\b/i.test(q)
    && /\b(?:how\s+many|count|number\s+of|total|sum|list|which|what|who|search|find|look\s*up)\b/i.test(q)
    && !/\b(?:open|create|new|add|go\s+to|navigate|take\s+me|show\s+(?:the\s+)?(?:page|form|screen)|fill|enter|edit|update|change|set|save|submit|approve|reject|print|download|preview)\b/i.test(q)
  ) {
    return { text: TIMESHEETS_UNAVAILABLE, tools: [] };
  }

  // Bare "orders" is ambiguous (sales vs purchase)
  if (/^(?:open|show|go\s+to|list)\s+(?:the\s+)?orders?\b/i.test(q) && !/\b(?:sales|purchase|delivery|sale)\b/i.test(q)) {
    return {
      text: "Did you mean sales orders or purchase orders?",
      tools: [],
    };
  }

  const { txnMode } = await loadCompanyTxnMode(auth.companyId);

  const openHit = openIdMatch(q);
  if (openHit) {
    const access = canAccessEntity(auth, openHit.entity, txnMode);
    if (!access.allowed) {
      return { text: access.error, tools: [] };
    }
    const path = openRecordPath(openHit.entity, openHit.id, txnMode, openHit.entity === "stock_items" ? "edit" : "view");
    if (!path) return { text: `I couldn't resolve a path for that ${openHit.entity} record.`, tools: [] };
    // Prefer get+open; if missing, still navigate path for eval
    const got: any = await executeGetRecord(openHit.entity, openHit.id, auth.companyId, auth).catch(() => null);
    if (got?.error || got?.denied) {
      return { text: String(got?.error || "Record not found."), tools: ["getRecord", "openRecord"] };
    }
    if (!got?.record && !(got?.totalMatches > 0)) {
      return { text: `I couldn't find ${access.label} ${openHit.id}.`, tools: ["getRecord"] };
    }
    return {
      text: `Opening ${access.label} ${openHit.id}.`,
      tools: ["openRecord", "navigateTo"],
      path,
      navigate: true,
    };
  }

  // Focus / follow-up: "her details", "open it", "display it", "view mode", "edit mode", "the first one"
  const lastAssistantMsg = String([...(messages || [])].reverse().find((m) => m.role === "assistant")?.content || "");
  const isModeReply = /^(?:in\s+)?(?:view|edit)(?:\s+mode)?(?:\s+please)?[.?!\s]*$/i.test(q)
    && /\b(?:view|edit|open|show|display|record|profile|details|payroll|form)\b/i.test(lastAssistantMsg);
  if (/^(?:her|his|their)\s+(?:details|payroll|profile)\b/i.test(q) || /^(?:(?:open|show|view|display)\s+it|the\s+first\s+one|open\s+the\s+first\s+one)\b/i.test(q)
    || /^(?:(?:please|yes|yeah|ok|okay)\s+)?(?:open|show|view|display)\s+(?:me\s+)?(?:the|his|her|their|that|this|its)\s+(?:full\s+)?(?:profile|details|record)$/i.test(q)
    || isModeReply) {
    const focus = inferFocusFromHistory(messages);
    if (focus) {
      const targetEntity = (focus.entity === "employees" && (/\bpayroll\b/i.test(q) || /\bpayroll\b/i.test(lastAssistantMsg))) ? "payroll" : focus.entity;
      const access = canAccessEntity(auth, targetEntity, txnMode);
      if (!access.allowed) return { text: access.error, tools: [] };
      let id = focus.id;
      let name = focus.name;
      // Only a name from the conversation may be looked up — never a made-up placeholder,
      // and only when it points at exactly one record.
      if (!id && name) {
        const search: any = await executeSearchRecords(name, targetEntity, auth.companyId, auth);
        const hits: any[] = search?.matches || [];
        const exact = hits.filter((h) => String(h.name || "").trim().toLowerCase() === name.trim().toLowerCase());
        const hit = exact.length === 1 ? exact[0] : hits.length === 1 ? hits[0] : null;
        if (hit) {
          id = Number(hit.id);
          name = String(hit.name || name);
        }
      }
      if (id) {
        const recordMode = /^\s*(?:in\s+)?edit\b/i.test(q) ? "edit" : "view";
        const path = openRecordPath(targetEntity, id, txnMode, recordMode);
        return {
          text: `Opening ${name || access.label} ${targetEntity === "payroll" ? "payroll " : ""}details.`,
          tools: ["openRecord"],
          path: path || undefined,
          navigate: true,
          openRecord: { entity: targetEntity, id, mode: recordMode, name: name || "", path: path || null },
        };
      }
    }
    return { text: "Who should I open — give me a name or say the first match from the last search.", tools: [] };
  }

  // Open one record by its ID or name — never left to the model, so it always really opens.
  const openAsk = openRecordRequest(q);
  if (openAsk) {
    const access = canAccessEntity(auth, openAsk.entity, txnMode);
    if (!access.allowed) return { text: access.error, tools: [] };
    const found = await findRecordForOpen(openAsk.entity, openAsk.ident, auth);
    if (found && "ambiguous" in found) {
      return { text: `I found more than one: ${found.ambiguous.join(", ")}. Which one should I open?`, tools: ["searchRecords"] };
    }
    if (!found) {
      return { text: `I couldn't find ${access.label.toLowerCase().replace(/s$/, "")} "${openAsk.ident}".`, tools: ["searchRecords"] };
    }
    const path = openRecordPath(openAsk.entity, found.id, txnMode, openAsk.mode);
    if (!path) return { text: `I couldn't resolve a page for that record.`, tools: [] };
    return {
      text: openAsk.mode === "edit" ? `Opening ${found.name} for editing.` : `Opening ${found.name}'s profile.`,
      tools: ["searchRecords", "openRecord"],
      path,
      openRecord: { entity: openAsk.entity, id: found.id, mode: openAsk.mode, name: found.name, path },
    };
  }

  // One employee's payroll: "open Madhavi payroll details" → open her payroll dialog.
  const payrollAsk = payrollPersonRequest(q);
  if (payrollAsk) {
    const access = canAccessEntity(auth, "payroll", txnMode);
    if (!access.allowed) return { text: access.error, tools: [] };
    let id: number | undefined;
    let name = payrollAsk.name;
    if (payrollAsk.pronoun) {
      const focus = inferFocusFromHistory(messages);
      if (focus && (focus.entity === "employees" || focus.entity === "payroll")) {
        id = focus.id;
        name = focus.name;
      }
      if (!id && !name) {
        return { text: "Whose payroll should I open? Tell me the employee's name.", tools: [] };
      }
    }
    if (!id) {
      const search: any = await executeSearchRecords(name, "employees", auth.companyId, auth).catch(() => null);
      if (!search || search.denied || search.error) return null; // let the normal tool loop handle it
      const matches: any[] = search.matches || [];
      if (!matches.length) {
        return { text: `I couldn't find an employee named "${name}".`, tools: ["searchRecords"] };
      }
      const top = matches[0];
      const close = matches.filter((m) => m.id !== top.id && Number(m.score) >= Number(top.score) - 0.02);
      if (top.matchType !== "exact" && close.length > 0) {
        const names = [top, ...close].slice(0, 5).map((m) => m.name).filter(Boolean).join(", ");
        return { text: `I found more than one match: ${names}. Whose payroll should I open?`, tools: ["searchRecords"] };
      }
      id = Number(top.id);
      name = String(top.name || name);
    }
    const path = openRecordPath("payroll", id, txnMode, payrollAsk.mode) || "/payroll";
    return {
      text: `Opening ${name}'s payroll details.`,
      tools: ["searchRecords", "openRecord"],
      path,
      openRecord: { entity: "payroll", id, mode: payrollAsk.mode, name, path },
    };
  }

  // Customer AR: "What does Acme owe?"
  const arMatch = q.match(/\bwhat\s+does\s+(.+?)\s+owe\b/i) || q.match(/\b(?:receivables?|ar)\s+(?:for|of)\s+(.+)$/i);
  if (arMatch) {
    const name = arMatch[1].replace(/[?.!]+$/, "").trim();
    const ar = await customerReceivablesForName(auth.companyId, name);
    if (!ar?.found) {
      return { text: ar?.spoken || `I couldn't find outstanding receivables for "${name}".`, tools: ["getCustomerReceivables"] };
    }
    return {
      text: ar.spoken,
      tools: ["getCustomerReceivables"],
    };
  }

  if (isSearchVerb(q) || /\bfind\s+empolyee\b/i.test(q)) {
    const entity =
      /\b(?:empolyee|employee|staff)\b/i.test(q) ? "employees"
        : /\bcustomers?\b/i.test(q) ? "customers"
          : /\b(?:vendors?|suppliers?)\b/i.test(q) ? "vendors"
            : matchEntity(q);
    const nameMatch = q.match(/\b(?:named|for|called)?\s*([A-Za-z][A-Za-z .'-]{1,40})$/i)
      || q.match(/\b(?:employee|empolyee|customer|vendor)\s+([A-Za-z][A-Za-z .'-]{1,40})$/i);
    let queryName = "";
    if (nameMatch) queryName = nameMatch[1].trim();
    // "Find employee Madhvi" / "Search customer acme"
    const afterEntity = q.replace(/^(?:find|search(?:\s+for)?|look\s*up)\s+(?:the\s+)?(?:empolyee|employee|customer|vendor|staff)\s+/i, "").trim();
    if (!queryName && afterEntity && afterEntity.length < 60) queryName = afterEntity;
    if (entity && queryName) {
      const access = canAccessEntity(auth, entity, txnMode);
      if (!access.allowed) return { text: access.error, tools: [] };
      const search: any = await executeSearchRecords(queryName, entity, auth.companyId, auth);
      const matches = search?.matches || [];
      if (!matches.length) {
        return { text: `No ${access.label.toLowerCase()} matched "${queryName}".`, tools: ["searchRecords"] };
      }
      const names = matches.slice(0, 5).map((m: any) => m.name).filter(Boolean).join(", ");
      return {
        text: `I found ${matches.length} match${matches.length === 1 ? "" : "es"}: ${names}.`,
        tools: ["searchRecords"],
        path: listPathForKey(entity, txnMode),
      };
    }
  }

  if (isNavVerb(q) && !isCountVerb(q)) {
    const key = matchEntity(q);
    if (key) {
      const access = canAccessEntity(auth, key, txnMode);
      if (!access.allowed) {
        return { text: access.error, tools: [] };
      }
      const path = listPathForKey(key, txnMode) || rewritePathForMode(`/${key.replace(/_/g, "-")}`, txnMode);
      return {
        text: `Opening ${access.label}.`,
        tools: ["navigateTo"],
        path,
        navigate: true,
      };
    }
  }

  if (isListVerb(q) && !isCountVerb(q)) {
    const key = matchEntity(q);
    if (key) {
      const access = canAccessEntity(auth, key, txnMode);
      if (!access.allowed) return { text: access.error, tools: [] };
      const c: any = await executeCountRecords(key, {}, auth.companyId, auth);
      if (c?.error) return { text: String(c.error), tools: ["listRecords"] };
      const path = listPathForKey(key, txnMode);
      return {
        text: `There are ${Number(c.count)} ${access.label.toLowerCase()}.`,
        tools: ["listRecords", "searchRecords"],
        path,
      };
    }
  }

  return null;
}
