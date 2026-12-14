/**
 * The user leaves a choice to the assistant ("upto u", "you choose", "fill it yourself"). Two places
 * this went wrong in the stress test:
 * - "Which module do you want to import into?" → "upto u" → the same question again, three times.
 *   Now the assistant picks Employees (it has a built-in sample) and opens its import.
 * - A form with fields left blank → "upto u" / "fill everything yourself" → it asked field by field.
 *   Now it makes up test values for every required and conditional field in one pass.
 * Both are a bracketed note added to the user's words for the agent; the user's words are unchanged.
 */

const norm = (s: string) => String(s ?? "").replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();

/** A reply that hands the choice over. Whole-reply match: "anything" alone, not "anything else?". */
const DELEGATE = new RegExp(
  "^(?:ok(?:ay)?[,.!\\s]+|well[,.!\\s]+|hmm+[,.!\\s]+)?(?:" + [
    "(?:it'?s\\s+|its\\s+)?(?:up\\s*to|upto)\\s+(?:u|you|yu)(?:rself)?",
    "(?:you|u)\\s+(?:choose|pick|decide|select|can\\s+(?:choose|pick|decide))(?:\\s+(?:one|it|any|anything))?",
    "your\\s+(?:choice|call|wish)",
    "(?:you|u)\\s+do\\s+it|do\\s+it\\s+(?:yourself|your\\s+way)",
    "any(?:thing|one|\\s+one|\\s+module|\\s+of\\s+them)?",
    "whatever(?:\\s+you\\s+(?:like|want|think))?",
    "random(?:ly)?(?:\\s+(?:one|module|data|values?))?",
    "(?:it\\s+)?doesn'?t\\s+matter",
    "no\\s+preference",
    "surprise\\s+me",
    "(?:just\\s+)?pick\\s+(?:one|any|something)",
    "(?:just\\s+)?(?:fill|do)\\s+(?:it|them|everything|all(?:\\s+of\\s+it|\\s+the\\s+fields)?|the\\s+rest)\\s+(?:yourself|by\\s+yourself|on\\s+your\\s+own)",
  ].join("|") + ")(?:\\s+(?:please|pls|bro|yaar))?[.!]*$",
  "i",
);

/** Words that ask for made-up values outright ("with test data", "make them up"). */
const MAKE_UP_VALUES = /\b(?:(?:dummy|test|sample|fake|example|random|demo)\s+(?:data|values?|details|info(?:rmation)?|entries)|make\s+(?:it|them|something|the\s+rest)\s+up|fill\s+(?:it|them|everything|all(?:\s+(?:of\s+it|the\s+fields|fields))?|the\s+rest)\s+(?:yourself|by\s+yourself|on\s+your\s+own|with\s+(?:anything|whatever|any\s+values?)))\b/i;

/** The user gave the choice back to the assistant. */
export function isDelegation(text: string): boolean {
  return DELEGATE.test(norm(text));
}

/** The assistant's last message asked which module (page, list) to import into. */
export function asksImportModule(lastAssistant: string): boolean {
  const t = norm(lastAssistant);
  return /\b(?:which|what)\s+(?:module|page|list|section|screen|data|kind\s+of\s+data)\b[^?]*\bimport/i.test(t)
    || /\bimport\b[^?]*\b(?:which|what)\s+(?:module|page|list|section|screen)\b/i.test(t)
    || /\bimport\b[^?]*\binto\s+(?:which|what)\b/i.test(t)
    || /\b(?:which|what)\b[^?.]*\bimport\s+(?:it\s+|them\s+|the\s+data\s+)?into\s*\?/i.test(t)
    || /\bwhere\s+(?:do|would|should)\s+you\s+(?:like|want)\s+to\s+import\b/i.test(t);
}

/**
 * The pages with an Import button, with what users call them (most specific first). Employees has a
 * built-in sample. Document forms import line items ("Import from PDF/Excel", "Import from PO").
 * Fixed Assets and Payroll offer Export only.
 */
export const IMPORT_MODULES = [
  { label: "Multi Price Level", path: "/multi-price-level", sample: false, words: /\bprice\s*levels?\b|\bmulti\s*price\b/i },
  { label: "Bank Reconciliation", path: "/accounting/bank-reconciliation", sample: false, words: /\bbank(?:\s+(?:statement|recon(?:ciliation)?))?\b/i },
  { label: "Purchase Quotations", path: "/purchase-quotations/new", sample: false, words: /\bpurchase\s+quot(?:ation|e)s?\b/i },
  { label: "Vendor Proforma Invoices", path: "/vendor-proforma-invoices/new", sample: false, words: /\bvendor\s+proforma/i },
  { label: "Proforma Invoices", path: "/proforma-invoices/new", sample: false, words: /\bproforma/i },
  { label: "Purchase Orders", path: "/purchase-orders/new", sample: false, words: /\b(?:purchase\s+orders?|p\.?o\.?s?)\b/i },
  { label: "Sales Orders", path: "/sales-orders/new", sample: false, words: /\bsales\s+orders?\b/i },
  { label: "Delivery Orders", path: "/delivery-orders/new", sample: false, words: /\bdelivery\s+orders?\b/i },
  { label: "Credit Notes", path: "/credit-notes/new", sample: false, words: /\bcredit\s+notes?\b/i },
  { label: "Debit Notes", path: "/debit-notes/new", sample: false, words: /\bdebit\s+notes?\b/i },
  { label: "Quotations", path: "/quotations/new", sample: false, words: /\bquot(?:ation|e)s?\b/i },
  { label: "Invoices", path: "/invoices/new", sample: false, words: /\binvoices?\b/i },
  { label: "Employees", path: "/employees", sample: true, words: /\b(?:employees?|staff|hr|workers?)\b/i },
  { label: "Item Master", path: "/stock", sample: false, words: /\b(?:items?|stock|products?|item\s+master|inventory|catalog(?:ue)?)\b/i },
] as const;

export type ImportChoice = { label: string; path: string; sample: boolean; delegated: boolean; here?: boolean; buttons?: string[] };

/** The Import buttons among the page's buttons (not the "Import (3)" that confirms staged rows). */
export function importButtons(pageActions: string[] | undefined): string[] {
  return (pageActions || []).filter((l) => /\bimport\b/i.test(l)
    && !/^(?:confirm|import\s*\(\s*\d+\s*\)|import\s+(?:all|selected|now|\d+))/i.test(String(l).trim()));
}

/**
 * The module the user's reply picks after "which module do you want to import into?": a named one;
 * when they left it to the assistant, the page they are on if it has Import, else Employees (it has
 * a sample). null when the reply names none of them.
 */
export function importModuleChoice(userText: string, page: { path?: string; actions?: string[] } = {}): ImportChoice | null {
  const t = norm(userText);
  if (isDelegation(t) || /^(?:any|some)\s+(?:test|dummy|sample|random)\s+data$/i.test(t) || /^(?:this|here|this\s+(?:page|one|module|screen)|the\s+current\s+(?:page|one))$/i.test(t)) {
    const here = importButtons(page.actions);
    if (here.length && page.path) {
      const onEmployees = /^\/employees\/?(?:\?|$)/.test(page.path);
      return { label: "this page", path: page.path.split("?")[0], sample: onEmployees, delegated: true, here: true, buttons: here };
    }
    return { label: "Employees", path: "/employees", sample: true, delegated: true };
  }
  const hit = IMPORT_MODULES.find((m) => m.words.test(t));
  if (!hit) return null;
  const wantsSample = hit.sample && /\b(?:sample|test|dummy|demo|random|fake)\b/i.test(t);
  return { label: hit.label, path: hit.path, sample: wantsSample, delegated: false };
}

/** The note for the agent once the module is known (or known to be none of the importable ones). */
export function importChoiceMessage(userText: string, choice: ImportChoice | null): string {
  if (!choice) {
    const names = IMPORT_MODULES.map((m) => m.label).join(", ");
    return `${userText}\n\n(This answers your question about where to import. The pages with an Import button are ${names}. If the user's words name one of them, open that page and run pageAction import now. If they name a page without Import, say in one sentence that it has no import and name these pages. Do not ask the same question again.)`;
  }
  if (choice.here) {
    const which = (choice.buttons?.length ?? 0) > 1
      ? ` with label "${choice.buttons![0]}" (this page has ${choice.buttons!.join(", ")})`
      : "";
    const how = choice.sample
      ? `run pageAction with action "import" and source "sample" (the built-in sample loads, no file window), then say how many rows are ready and ask once whether to import them (unless save access is on)`
      : `run pageAction with action "import"${which} (the file window opens; the user picks the file)`;
    return `${userText}\n\n(The user left the choice to you and this page has Import: stay on ${choice.path} and ${how}. Do not open another page and do not ask which module again.)`;
  }
  const who = choice.delegated ? `The user left the choice to you: use ${choice.label}.` : `The user chose ${choice.label}.`;
  const how = choice.sample
    ? `run pageAction with action "import" and source "sample" (the built-in sample loads, no file window), then say how many rows are ready and ask once whether to import them (unless save access is on)`
    : `run pageAction with action "import" (the file window opens; the user picks the file)`;
  return `${userText}\n\n(${who} Navigate to ${choice.path} if you are not on it, then ${how}. Do not ask which module again.)`;
}

const BARE_PAGE_ACTION = /^(?:(?:please|pls|ok(?:ay)?|now|can\s+you|could\s+you|i\s+want\s+to|let'?s)\s+)*(import|export|download|print)(?:\s+(?:it|this|that|them|data|the\s+data|some\s+data|something|a\s+file|the\s+file|from\s+(?:a\s+)?file|this\s+(?:list|page|report|data)|the\s+(?:list|page|report)|here|to\s+(?:excel|csv|pdf)|as\s+(?:an?\s+)?(?:excel|csv|pdf)(?:\s+file)?|(?:in|into)\s+(?:excel|csv|pdf)|excel|csv|pdf|please|now))*[.!?]*$/i;

/**
 * "Import" / "export to Excel" / "print" with no other page named: this page's own button. The
 * agent is told what the page offers, so it acts here instead of forcing Employees or asking which
 * module. "" when the words name something else or the page tells nothing.
 */
export function pageActionTurnMessage(userText: string, page: { path?: string; actions?: string[] }): string {
  const t = norm(userText);
  const m = t.match(BARE_PAGE_ACTION);
  if (!m || !page.path) return "";
  const verb = m[1].toLowerCase();
  const action = verb === "download" ? "export" : verb;
  const format = /\bexcel\b/i.test(t) ? "excel" : /\bcsv\b/i.test(t) ? "csv" : /\bpdf\b/i.test(t) ? "pdf" : "";
  const actions = page.actions || [];
  const offered = action === "import" ? importButtons(actions)
    : actions.filter((l) => (action === "export" ? /\b(?:export|download|excel|csv)\b/i : /\bprint\b/i).test(l));
  const path = page.path.split("?")[0];
  if (!offered.length) {
    if (action !== "import") return "";
    const names = IMPORT_MODULES.map((x) => x.label).join(", ");
    return `${userText}\n\n(This page (${path}) shows no Import button. Ask once which page to import into; the pages with Import are ${names}. Do not import on another page without asking.)`;
  }
  const several = offered.length > 1 && action === "import"
    ? ` This page has several: ${offered.join(", ")}. If the user's words do not say which, ask which one in one short question (pageAction with label set to their choice).`
    : "";
  return `${userText}\n\n(The user means this page (${path}), which shows ${offered.join(", ")}. Run pageAction with action "${action}"${format ? ` and format "${format}"` : ""} here now.${several} Do not open another page and do not ask which module.)`;
}

const ASKS_FOR_VALUES = /\b(?:what|which|provide|enter|give|tell\s+me|need|share|missing|still\s+(?:empty|blank|required))\b[^?]*\b(?:name|e-?mail|phone|mobile|values?|details|salary|gender|date|birth|nationality|department|designation|address|fields?|amount|rate|charge)s?\b/i;

/**
 * The user left the form's values to the assistant: on an open form (or right after it asked for
 * values) "upto u" means "make them up"; "with test data" / "fill it yourself" always does.
 */
export function wantsMadeUpValues(userText: string, opts: { formOpen: boolean; lastAssistant: string }): boolean {
  const t = norm(userText);
  if (MAKE_UP_VALUES.test(t)) return true;
  return isDelegation(t) && (opts.formOpen || ASKS_FOR_VALUES.test(norm(opts.lastAssistant)));
}

export function fillAllMessage(userText: string): string {
  return `${userText}\n\n(The user left the values to you: make up realistic test values. If no create form is open, open the right New form first. Call getScreenState, then fill EVERY required field and every field that a choice made required (for example Gender, Date of Birth, Nationality / PR / FIN, Department, Designation, Salary, Per-Hour Charge) in ONE fillCurrentForm call: a plausible Singapore name, an @example.com email, an 8-digit phone starting 8 or 9, dates as YYYY-MM-DD, amounts as plain numbers, and for each dropdown one of the options the screen lists. Then call getScreenState again: if more required fields appeared or any are still empty, fill them in one more call. Do not ask the user for any value. Then follow the save rule: ask once "Shall I save this <record>?" unless save access is on.)`;
}

/**
 * The note for a reply that hands the choice over, or "" when the reply does not (the user's
 * words then go to the agent as they are).
 */
export function delegatedTurnMessage(input: { userText: string; formOpen: boolean; lastAssistant: string; currentPath?: string; pageActions?: string[] }): string {
  const userText = String(input.userText ?? "");
  // "no", "cancel", "never mind": an answer of its own, not a module or a value choice.
  if (!norm(userText) || /^(?:no|nope|nah|cancel|stop|never\s*mind|forget\s+it|leave\s+it|not\s+now|later)\b/i.test(norm(userText))) return "";
  if (asksImportModule(input.lastAssistant)) {
    const choice = importModuleChoice(userText, { path: input.currentPath, actions: input.pageActions });
    // A short reply answers the question; a long one ("what is the total of unpaid invoices…") is a
    // different request, even when it mentions a module: leave it alone.
    const words = norm(userText).split(" ").length;
    if (choice?.delegated || words <= 5) return importChoiceMessage(userText, choice);
  }
  if (wantsMadeUpValues(userText, { formOpen: input.formOpen, lastAssistant: input.lastAssistant })) return fillAllMessage(userText);
  return pageActionTurnMessage(userText, { path: input.currentPath, actions: input.pageActions });
}
