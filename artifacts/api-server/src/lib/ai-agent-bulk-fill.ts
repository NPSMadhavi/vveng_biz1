/**
 * "fill all data in all pages, add some dummy data, don't ask, you can save" → she saved ONE
 * payroll configuration and said "Anything else?". "do same for remaining pages" → payroll again.
 *
 * A request for dummy data on every page is a list of jobs, not one: the server walks the create
 * forms one after another (open, fill, save, unasked), keeps which are done per user, and a
 * resume carries on from there. One short summary at the end, no per-page chatter.
 */
import { OPEN_FORMS, type OpenFormTarget } from "./ai-agent-form-targets.js";

/**
 * The model decides when the user wants this (tool fillAllPagesWithDummyData, from what they mean);
 * no keyword list here. The app then walks the pages, because one model run cannot take the
 * 70-odd steps every page needs.
 */
export const BULK_FILL_TOOL = "fillAllPagesWithDummyData";
/** Tools a page step runs once the user approved the whole job (or save access is on). */
export const BULK_STEP_TOOLS: ReadonlySet<string> = new Set(["openForm", "fillCurrentForm", "submitCurrentForm", "getScreenState"]);

// Records other forms pick from come first (customers before invoices, employees before payroll).
const ORDER = [
  "customer", "vendor", "employee", "stock_item", "organization", "asset", "license", "multi_price_level",
  "payroll_config", "quotation", "sales_order", "proforma_invoice", "invoice", "delivery_order",
  "credit_note", "debit_note", "purchase_quotation", "purchase_order", "grn", "vendor_invoice",
  "vendor_proforma_invoice", "expense", "income", "journal", "customer_timesheet", "timesheet",
];

/** Every create form once (Projects and Organizations are the same form), in dependency order. */
export function bulkFillTargets(manpower = false): OpenFormTarget[] {
  const seen = new Set<string>();
  const forms = [...OPEN_FORMS]
    .filter((f) => manpower || !f.path.startsWith("/manpower/"))
    .sort((a, b) => (ORDER.indexOf(a.entity) + 1 || 99) - (ORDER.indexOf(b.entity) + 1 || 99));
  return forms.filter((f) => {
    const key = f.path.split("?")[0];
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export type BulkFillState = {
  done: string[];
  failed: Array<{ entity: string; label: string; reason: string }>;
  at: number;
  /** Pages in the run; done + failed below it means the run stopped partway. */
  total?: number;
};
const STATE_MAX_AGE_MS = 24 * 60 * 60_000;
// Kept on the server per user, not in the browser session: a second message during the run (stray
// speech, "masala dosa") saved the same session at the same time and wiped the progress.
const RUNS = new Map<string, BulkFillState>();

/** The run kept for this user ("remaining" continues it), or a fresh one. */
export function bulkFillState(owner: string, carryOn: boolean, now = Date.now()): BulkFillState {
  const kept = RUNS.get(owner);
  if (carryOn && kept && now - kept.at < STATE_MAX_AGE_MS) return { done: [...kept.done], failed: [], at: now, total: kept.total };
  return { done: [], failed: [], at: now };
}

export function saveBulkFillState(owner: string, state: BulkFillState): void {
  if (!owner) return;
  RUNS.set(owner, { ...state, done: [...state.done], failed: [...state.failed], at: Date.now() });
}

/** A run that stopped before every page was saved (and is not a day old). */
export function unfinishedBulkFill(owner: string, now = Date.now()): BulkFillState | null {
  const kept = RUNS.get(owner);
  if (!kept || now - kept.at >= STATE_MAX_AGE_MS || !kept.total) return null;
  return kept.done.length < kept.total ? kept : null;
}

/** For the model's context: the unfinished task, so it can tell the user and carry it on. */
export function unfinishedBulkFillLine(owner: string): string {
  const run = unfinishedBulkFill(owner);
  if (!run) return "";
  const failed = run.failed.map((f) => f.label).join(", ");
  return `Unfinished task: dummy data on every page — saved ${run.done.length} of ${run.total}` +
    `${failed ? ` (not saved: ${failed})` : ""}. ${BULK_FILL_TOOL} with resume=true carries on with the rest; ` +
    "it can be done, so never say it cannot.";
}

/** The user's own instruction, passed back when a page step asks them something anyway. */
export const BULK_STEP_NO_QUESTIONS =
  "I said not to ask: make up a realistic Singapore test value for that yourself, " +
  "finish the form and save it with submitCurrentForm.";

/** Page labels without the "New" in front: "New Customer" → "Customer". */
export function pageName(f: OpenFormTarget): string {
  return f.label.replace(/^New\s+/i, "");
}

/** The engine message for one page of the run. */
export function bulkFillStepMessage(f: OpenFormTarget, index: number, total: number): string {
  return `Dummy data on every page, page ${index} of ${total}: ${pageName(f)}. ` +
    `Call openForm with entity "${f.entity}". Fill every field, required ones first, with realistic Singapore test data ` +
    "(choose existing options in dropdowns; dates in the current financial year; at least one line on documents). " +
    "Then save it with submitCurrentForm. The user gave permission to save: do not ask. " +
    "If the form shows an error, fix those fields once and save again. " +
    `Reply with one short line only: "${pageName(f)}: saved" or "${pageName(f)}: not saved, <the form's reason>". No question, no "Anything else".`;
}

/** The single reply at the end of the run. */
export function bulkFillSummary(state: BulkFillState, total: number, stopped = false): string {
  const saved = state.done.length;
  const failed = state.failed.map((f) => `${f.label}${f.reason ? ` (${f.reason})` : ""}`);
  const head = stopped
    ? `Stopped. Dummy data saved on ${saved} of ${total} pages; say "do the remaining pages" to carry on.`
    : `Dummy data saved on ${saved} of ${total} pages.`;
  return failed.length ? `${head} Not saved: ${failed.join("; ")}.` : head;
}

/** A trailing "Anything else?" / "Is there anything else I can help with?" the model adds. */
export function dropAnythingElse(text: string): string {
  return String(text || "")
    .replace(/\s*(?:is there\s+)?anything else(?:\s+(?:i can|you'?d like me to|you want me to|to)\s+[^?.!]*)?\s*[?.!]*\s*$/i, "")
    .trim() || String(text || "").trim();
}
