/**
 * Forms the assistant can open with openForm. The model picks one key from the tool's enum;
 * the server looks it up here (no phrase matching). `path` is the canonical route RBAC checks;
 * `manpowerPath` is where the same form lives for manpower companies.
 */
export type OpenFormTarget = { entity: string; path: string; label: string; manpowerPath?: string };

export const OPEN_FORMS: readonly OpenFormTarget[] = [
  { entity: "customer_timesheet", path: "/manpower/customers/timesheets/new", label: "New Customer Timesheet" },
  { entity: "timesheet", path: "/manpower/suppliers/timesheets/new", label: "New Timesheet" },
  { entity: "vendor_proforma_invoice", path: "/vendor-proforma-invoices/new", label: "New Vendor Proforma Invoice" },
  { entity: "customer", path: "/customers?vedaNew=1", label: "New Customer" },
  { entity: "vendor_invoice", path: "/vendor-invoices/new", manpowerPath: "/manpower/suppliers/vendor-invoices/new", label: "New Vendor Invoice" },
  { entity: "purchase_quotation", path: "/purchase-quotations/new", manpowerPath: "/manpower/suppliers/quotations/new", label: "New Purchase Quotation" },
  { entity: "vendor", path: "/vendors?vedaNew=1", label: "New Vendor" },
  { entity: "proforma_invoice", path: "/proforma-invoices/new", label: "New Proforma Invoice" },
  { entity: "payroll_config", path: "/payroll/config/new", label: "New Payroll Configuration" },
  { entity: "multi_price_level", path: "/multi-price-level/new", label: "New Price Level" },
  { entity: "purchase_order", path: "/purchase-orders/new", label: "New Purchase Order" },
  { entity: "sales_order", path: "/sales-orders/new", label: "New Sales Order" },
  { entity: "delivery_order", path: "/delivery-orders/new", label: "New Delivery Order" },
  { entity: "credit_note", path: "/credit-notes/new", label: "New Credit Note" },
  { entity: "debit_note", path: "/debit-notes/new", label: "New Debit Note" },
  { entity: "grn", path: "/grn/new", label: "New GRN" },
  { entity: "invoice", path: "/invoices/new", label: "New Invoice" },
  { entity: "quotation", path: "/quotations/new", label: "New Quotation" },
  { entity: "employee", path: "/employees/new", label: "New Employee" },
  { entity: "asset", path: "/assets/new", label: "New Asset" },
  { entity: "license", path: "/licenses/new", label: "New License" },
  // Sidebar "Projects" is Organizations & Sites: a new project is a New Organization there.
  { entity: "project", path: "/projects/organizations-sites?vedaNew=1", label: "New Organization (Projects)" },
  { entity: "organization", path: "/projects/organizations-sites?vedaNew=1", label: "New Organization (Projects)" },
  { entity: "stock_item", path: "/stock/new", label: "New Stock Item" },
  { entity: "expense", path: "/accounting/expenses/new", label: "New Expense" },
  { entity: "income", path: "/accounting/income/new", label: "New Income" },
  { entity: "journal", path: "/accounting/journal-entries/new", label: "New Journal Entry" },
];

export const OPEN_FORM_KEYS: string[] = OPEN_FORMS.map((f) => f.entity);

/** The form for a key ("purchase_order"); also accepts "purchase order" / "Purchase-Order". */
export function findOpenForm(entity: unknown): OpenFormTarget | null {
  const key = String(entity ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return OPEN_FORMS.find((f) => f.entity === key) ?? null;
}

const pageOf = (p: string) => (String(p || "").split("?")[0].replace(/\/new$/, "").replace(/\/+$/, "") || "/").toLowerCase();
const CREATE = /\b(?:create|add|new|make|register|set\s+up|enter)\b/i;

/** Words that name a form's record: its key ("purchase_order" -> "purchase order") and its label's. */
function formWords(f: OpenFormTarget): string[] {
  const words = new Set<string>([f.entity.replace(/_/g, " ")]);
  for (const w of f.label.replace(/[()]/g, " ").split(/\s+/)) if (w.length >= 4 && !/^new$/i.test(w)) words.add(w.toLowerCase());
  return [...words];
}

/**
 * On a page and asked to create the record that page makes ("create a new organization, add
 * some dummy data and save it" on Projects): its New form, so the request goes on instead of
 * stopping at "you're already on this page, what would you like to do?". The words must name
 * the record ("new organization" on the customers page opens nothing).
 */
export function createFormOnPage(pagePath: string, userText: string): OpenFormTarget | null {
  const text = String(userText || "").toLowerCase();
  if (!CREATE.test(text)) return null;
  const here = pageOf(pagePath);
  return OPEN_FORMS.find((f) => pageOf(f.path) === here
    && formWords(f).some((w) => new RegExp(`\\b${w.replace(/s$/, "")}s?\\b`, "i").test(text))) ?? null;
}

/**
 * A create tool ("createVendor") while that record's form is open on screen: the call would add a
 * second, separate record. Chat of 2026-12-11: on the New Vendor form, "fill some dummy data in the
 * vendor list" ran createVendor and also filled and saved the form (two vendors); "Don't read it."
 * then ran createVendor again. The form on screen is the one to fill and save.
 */
export function createBlockedByOpenForm(toolName: string, openFormPath: unknown): OpenFormTarget | null {
  const m = /^create([A-Z]\w*)$/.exec(String(toolName || ""));
  if (!m || !openFormPath) return null;
  const form = findOpenForm(m[1].replace(/([a-z0-9])([A-Z])/g, "$1_$2"));
  return form && pageOf(form.path) === pageOf(String(openFormPath)) ? form : null;
}

export function createBlockedMessage(form: OpenFormTarget, toolName: string): string {
  return `Not run: the ${form.label.replace(/^New /, "")} form is open on screen, and ${toolName} would add a second, separate record. ` +
    "Put the values in the open form with fillCurrentForm and save it with submitCurrentForm. " +
    "If the user did not ask to create anything this turn, create nothing.";
}

const OPEN_EXISTING = /\b(?:open|show|view|go\s+to|find|see|display|look\s+at|pull\s+up)\b/i;

/**
 * May openForm make a NEW record now? Not when the user asked to open, show or find something
 * and said nothing about creating ("open prem orgaization" opened a New Organization and filled
 * it with "Sample Org"). Any other wording ("raise an invoice", "yes" to an offer) is left to
 * the model. Only this turn's words count: an earlier "create a new organization" does not.
 */
export function mayOpenNewForm(userText: string): boolean {
  const said = String(userText || "");
  if (CREATE.test(said)) return true;
  return !OPEN_EXISTING.test(said);
}

export const NOT_ASKED_TO_CREATE =
  "The user did not ask to create a new record, so no New form was opened. To open an existing one, find it by name (openOrganization for organizations, searchRecords/openRecord for others). If it does not exist, say so and ask whether to create it.";
