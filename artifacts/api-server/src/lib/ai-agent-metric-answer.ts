import { executeCountRecords, executeListRecords, executeQueryMetric } from "./ai-agent-data-tools.js";
import type { AgentAuthContext } from "./agent-rbac.js";
import { todaySingaporeIso } from "../services/metrics.js";
import { entityPage } from "./ai-agent-show.js";

const monthNames = ["january","february","march","april","may","june","july","august","september","october","november","december"];
export const unavailable = "I couldn't fetch that right now";
const names = [
  [/\b(?:income|revenue)\b/i, "total_income"],
  [/\bexpenses?\b/i, "total_expenses"],
  [/\b(?:profit|loss)\b/i, "profit_loss"],
  [/\breceivables?\b/i, "receivables_outstanding"],
  [/\bpayables?\b/i, "payables_outstanding"],
  [/\bcash balance\b/i, "cash_balance"],
  [/\b(?:payroll|total salar(?:y|ies)|salaries|wages)\b/i, "payroll_total"],
  [/\bgst\b/i, "gst_payable"],
] as const;

/** First card metric a question asks about, e.g. "payroll_total". */
export function cardMetricKey(text:string) {
  return names.find(([re])=>re.test(text))?.[1];
}
type Range = {from:string;to:string};
const fmt = new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"});
export function metricAnswer(r: any) {
  if (!r || r.error || !Number.isFinite(r.value) || !r.currency || !r.from || !r.to) return unavailable;
  const label = r.metric==="profit_loss" ? "Net profit" : r.label[0].toUpperCase()+r.label.slice(1);
  const amount = r.value.toLocaleString("en-SG",{minimumFractionDigits:2,maximumFractionDigits:2});
  const period = fmt.formatRange(new Date(r.from),new Date(r.to));
  return label+" for "+period+" is "+r.currency+" "+amount+" ("+r.definition+").";
}

// Handle card questions before either model can supply a number or pick another period.
export async function answerCardQuestion(text:string, auth:AgentAuthContext, range?:Range) {
  const q = text.split("\n")[0].trim();
  // Counts ("how many payrolls") are answered by answerRecordQuestion, not as money totals.
  if (/\b(how many|number of|count|headcount|total number)\b/i.test(q)) return null;
  if (!/\b(what|how much|total|net profit|outstanding|balance|show me|give me|tell me|here|this month|this range|dashboard)\b/i.test(q)
      || /\b(create|add|edit|update|save|open|delete|navigate|list|record|enter|send)\b/i.test(q)) return null;
  const matches = names.filter(([re])=>re.test(q));
  if (!matches.length) return null;
  const here = /\b(here|dashboard|this range|selected range)\b/i.test(q);
  if (here && !range) return unavailable;
  const named = q.match(/\b(last month|this quarter|this year|this financial year|this fy|this month)\b/i)?.[0].toLowerCase();
  const month = monthNames.findIndex(m=>new RegExp(m==="may"
    ? "\\b(?:in|of|for|during)\\s+may\\b|\\bmay\\s+(?:month|20\\d\\d)\\b" : "\\b"+m+"\\b","i").test(q));
  const year = q.match(/\b(20\d\d)\b/)?.[1];
  let explicit: Range | undefined;
  if (!here && month >= 0) {
    const y = Number(year || todaySingaporeIso().slice(0,4));
    const last = new Date(Date.UTC(y,month+1,0)).getUTCDate();
    const mm = String(month+1).padStart(2,"0");
    explicit = {from:`${y}-${mm}-01`,to:`${y}-${mm}-${last}`};
  } else if (!here && year) explicit = {from:`${year}-01-01`,to:`${year}-12-31`};
  if (!here && /\b(today|yesterday|week|last year|last quarter|all time)\b/i.test(q)) return unavailable;
  const span = explicit ?? (range && (here || !named || named==="this month") ? range : undefined);
  const period = span ? "custom" : named==="this financial year" ? "this_fy" : named?.replace(" ","_") || "this_month";
  try {
    const answers = await Promise.all(matches.map(async ([,key]) => {
      const result = await executeQueryMetric(key,period,span ? {custom:span} : undefined,auth.companyId,auth);
      return metricAnswer(result);
    }));
    return answers.join(" ");
  } catch { return unavailable; }
}

const recordEntities = [
  [/\b(?:employees?|staff)\b/i, "employees", "employee", "employees"],
  [/\b(?:customers?|clients?|costumers?)\b/i, "customers", "customer", "customers"],
  [/\b(?:vendors?|suppliers?|venders?)\b/i, "vendors", "vendor", "vendors"],
  [/\binvoices?\b/i, "invoices", "invoice", "invoices"],
  [/\b(?:quotations?|quotes?)\b/i, "quotations", "quotation", "quotations"],
  [/\b(?:sales?\s*orders?|so)\b/i, "sales_orders", "sales order", "sales orders"],
  [/\bpurchase\s*orders?\b/i, "purchase_orders", "purchase order", "purchase orders"],
  [/\bdeliv(?:ery|ary)\s*orders?\b/i, "delivery_orders", "delivery order", "delivery orders"],
  [/\bprojects?\b/i, "projects", "project", "projects"],
  [/\b(?:fixed\s+)?assets?\b/i, "assets", "asset", "assets"],
  [/\blicen[cs]es?\b/i, "licenses", "license", "licenses"],
  [/\b(?:stock\s*items?|products?|catalogue|catalog)\b/i, "stock_items", "stock item", "stock items"],
  [/\bitems?\s+in\s+the\s+(?:catalogue|catalog)\b/i, "stock_items", "stock item", "stock items"],
  [/\bpayrolls?(?:\s+records?)?\b/i, "payroll_records", "payroll record", "payroll records"],
] as const;

// Answer "how many employees" / "what assets do we have" from count/list tools — never invent from chat memory.
export async function answerRecordQuestion(text:string, auth:AgentAuthContext) {
  const q = text.split("\n")[0].trim()
    .replace(/^(?:ok|okay|alright|sure|yes|yeah)[,.]?\s+/i, "")
    .replace(/\b(?:in|at|for) (?:the|this|our|my) (?:company|system|organi[sz]ation|business)\b/gi, "");
  // Navigate / search / mutate leave this shortcut (show alone is navigate, not a count).
  if (/\b(create|add|new|edit|update|delete|remove|save|open|go to|navigate|fill|send|email|search|find|show)\b/i.test(q)) return null;
  // A form answer ("asset name is Dell laptop", "customer name = Acme") is never a list question.
  if (/\b(?:name|tag|number|code|id)\s+(?:is|as|to|=|:)\s+\S/i.test(q)) return null;
  // Qualified questions need filters this shortcut doesn't apply.
  // Allow "we have" / "do we have" inventory phrasing ("what assets do we have").
  if (/\b(with|from|by|where|whose|joined|salary|department|designation|than|above|below|between|last|this|before|after|since)\b/i.test(q)
    && !/\b(?:do\s+we\s+have|we\s+have|have\s+we)\b/i.test(q)) {
    return null;
  }
  if (/\bin\b/i.test(q) && !/\b(?:do\s+we\s+have|we\s+have|have\s+we|what are|list|show)\b/i.test(q)) return null;
  const hit = recordEntities.find(([re])=>re.test(q));
  if (!hit) return null;
  const [, entity, singular, plural] = hit;
  const wantsCount = /\b(how many|number of|count|total number|headcount)\b/i.test(q);
  const wantsNames =
    /\b(read|list|names|who are|tell me (?:the|all)|all the)\b/i.test(q)
    || /\b(?:their|the|all)\s+name\b/i.test(q)
    || /\bwhat are\b/i.test(q)
    || /\b(?:which|what)\b.+\b(?:do we have|have we|are there|we have)\b/i.test(q)
    || /\bshow(?:\s+me)?\b/i.test(q)
    || /\b(?:do we have|we have|have we got)\b/i.test(q);
  if (!wantsCount && !wantsNames) return null;
  const status = q.match(/\b(active|inactive|resigned|paid|pending|draft|confirmed|void|available)\b/i)?.[1].toLowerCase();
  const filters = status ? {status} : {};
  try {
    const c: any = await executeCountRecords(entity, filters, auth.companyId, auth);
    if (c.error) return {text: String(c.error), show: null};
    const n = Number(c.count);
    const breakdown = c.breakdown ? Object.entries(c.breakdown).map(([k,v])=>`${v} ${k}`).join(", ") : "";
    let answer = `There ${n===1?"is":"are"} ${n} ${status ? status+" " : ""}${n===1 ? singular : plural}${breakdown ? ` (${breakdown})` : ""}.`;
    if (wantsNames && n > 0 && entity !== "payroll_records") {
      const l: any = await executeListRecords(entity, filters, undefined, 50, auth.companyId, auth);
      const names = (l.rows || []).map((r:any)=>String(r.name ?? r.type ?? r.customer_name ?? r.vendor_name ?? r.tag ?? "").trim()).filter(Boolean);
      if (names.length) answer += ` ${names.length < n ? `The ${names.length} most recent are` : "They are"}: ${names.join(", ")}.`;
    }
    return {text: answer, show: entityPage(entity)};
  } catch { return {text: unavailable, show: null}; }
}

const numbersIn = (s:string) => (s.match(/\d[\d,]*(?:\.\d+)?/g) || []).map(n=>Number(n.replace(/,/g,"")));

/** Replace model text that states a money amount unless every number in it appears in `grounding` (tool results, conversation, today). Plain counts are left alone. */
export function guardModelText(text:string, grounding = "") {
  if (!/(?:\b(?:SGD|USD|INR|MYR|EUR|GBP)|[$€£₹])\s*[-\d]|[\d,.]+\s*(?:dollars?|SGD|USD)\b|\b(?:income|expenses?|revenue|profit|loss|balance|receivables?|payables?|salary|salaries|wages|gross pay|net pay|payroll total)\b[^.!?\n]{0,90}\d/i.test(text)) return text;
  const known = new Set(numbersIn(grounding));
  return numbersIn(text).every(n=>known.has(n)) ? text : unavailable;
}
