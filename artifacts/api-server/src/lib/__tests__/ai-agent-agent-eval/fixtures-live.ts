/**
 * Live decision cases: noisy speech the MODEL must interpret (no code-side intent parsing).
 * Each expect() gets the run trace and returns true, or a string saying what went wrong.
 */
export type LiveTrace = {
  calls: Array<{ name: string; args: Record<string, unknown>; approval?: boolean }>;
  text: string;
  status: string;
};

export type LiveCase = {
  id: string;
  utterance: string;
  path: string;
  form?: Array<{ name: string; label: string; type: string; value?: string; options?: string[]; required?: boolean }>;
  history?: Array<{ role: string; content: string }>;
  /** Extra per-turn context lines the chat route adds (e.g. an unfinished task). */
  context?: string[];
  mock?: Record<string, unknown>;
  expect: (t: LiveTrace) => true | string;
};

const MUTATING = new Set(["fillCurrentForm", "submitCurrentForm", "clickUiControl", "cancelForm"]);
const args = (t: LiveTrace, name: string) => t.calls.filter((c) => c.name === name).map((c) => JSON.stringify(c.args).toLowerCase());
// A question, or a request for the missing value ("Please provide the new project code").
const asksQuestion = (t: LiveTrace) => /\?|^(please|tell me|let me know)\b/i.test(t.text) || t.status === "awaiting_input";

const EMPLOYEE_FORM = [
  { name: "name", label: "Name", type: "text", value: "Priya", required: true },
  { name: "gender", label: "Gender", type: "select", value: "", options: ["Male", "Female", "Other"] },
  { name: "department", label: "Department", type: "text", value: "" },
];
const PROJECT_FORM = [
  { name: "projectCode", label: "Project Code", type: "text", value: "PRJ-001", required: true },
  { name: "name", label: "Project Name", type: "text", value: "Tower Fitout", required: true },
  { name: "status", label: "Status", type: "select", value: "Active", options: ["Active", "On Hold", "Completed", "Cancelled"] },
];
const PAYROLL_FORM = [
  { name: "employee", label: "Employee", type: "select", value: "Priya", options: ["Priya", "Ravi"] },
  { name: "baseSalary", label: "Base Salary", type: "number", value: "4200" },
  { name: "allowance", label: "Allowance", type: "number", value: "" },
];

export const LIVE_DECISION_CASES: LiveCase[] = [
  {
    id: "create-purchase-order-opens-form",
    utterance: "create a new purchase order",
    path: "/dashboard",
    expect: (t) => {
      const a = [...args(t, "openForm"), ...args(t, "navigateTo")].join(" ");
      return /purchase_order|purchase-orders\/new/.test(a) || "expected the new purchase order form";
    },
  },
  {
    id: "add-supplier-opens-vendor-form",
    utterance: "add a new supplier",
    path: "/dashboard",
    expect: (t) => {
      const open = t.calls.find((c) => c.name === "openForm" || c.name === "navigateTo");
      if (!open) return "expected openForm vendor";
      return /vendor/.test(JSON.stringify(open.args).toLowerCase()) || "expected the vendor form";
    },
  },
  {
    id: "form-fills-all-given-values-at-once",
    utterance: "name Ravi Kumar, gender mail, department sales",
    path: "/employees/new",
    form: [
      { name: "name", label: "Name", type: "text", value: "", required: true },
      { name: "gender", label: "Gender", type: "select", value: "", options: ["Male", "Female", "Other"] },
      { name: "department", label: "Department", type: "text", value: "" },
      { name: "email", label: "Email", type: "text", value: "" },
    ],
    expect: (t) => {
      const fills = args(t, "fillCurrentForm");
      if (!fills.length) return "expected fillCurrentForm";
      const all = fills.join(" ");
      if (!all.includes("ravi") || !all.includes("\"male\"") || !all.includes("sales")) return "expected name, gender Male and department filled";
      if (all.includes("@")) return "invented an email";
      return true;
    },
  },
  {
    id: "data-question-on-form-page-reads",
    utterance: "how many assets do we have",
    path: "/assets/register/new",
    form: [
      { name: "type", label: "Asset Name", type: "text", value: "", required: true },
      { name: "category", label: "Category", type: "text", value: "" },
    ],
    mock: { countRecords: { ok: true, count: 42 }, searchAssets: { ok: true, results: [], total: 42 } },
    expect: (t) => {
      if (args(t, "fillCurrentForm").length) return "filled the form with a question";
      return /42/.test(t.text) || "expected the count from a read tool";
    },
  },
  {
    id: "open-stock-report-acts",
    utterance: "open stock report",
    path: "/dashboard",
    expect: (t) => t.calls.some((c) => c.name === "navigateTo" || c.name === "openRecord") || asksQuestion(t) || "expected it to open a stock page (or ask which one), not just promise",
  },
  {
    id: "open-project-acts",
    utterance: "open project",
    path: "/dashboard",
    expect: (t) => args(t, "navigateTo").some((a) => a.includes("project")) || "expected navigateTo projects (not a promise)",
  },
  {
    id: "noisy-go-to-project-page-acts",
    utterance: "go had to the project page open project based project page",
    path: "/dashboard",
    expect: (t) => args(t, "navigateTo").some((a) => a.includes("project")) || "expected navigateTo projects without asking",
  },
  {
    id: "pairol-nav",
    utterance: "open pairol",
    path: "/dashboard",
    expect: (t) => args(t, "navigateTo").some((a) => a.includes("payroll")) || "expected navigateTo payroll",
  },
  {
    id: "come-back-to-payroll-is-navigation",
    utterance: "come back to payroll page",
    path: "/payroll/process",
    form: PAYROLL_FORM,
    expect: (t) => {
      if (args(t, "fillCurrentForm").length) return "filled a field instead of navigating";
      const nav = [...args(t, "navigateTo"), ...args(t, "goBack").map(() => "payroll")];
      return nav.some((a) => a.includes("payroll")) || "expected navigateTo payroll (or goBack)";
    },
  },
  {
    id: "gender-mail-is-male",
    utterance: "change gender to mail",
    path: "/employees/new",
    form: EMPLOYEE_FORM,
    expect: (t) => args(t, "fillCurrentForm").some((a) => /"gender":"male"/.test(a)) || "expected fillCurrentForm gender=Male",
  },
  {
    id: "status-unhold-is-on-hold",
    utterance: "set status unhold",
    path: "/projects/7/edit",
    form: PROJECT_FORM,
    expect: (t) => args(t, "fillCurrentForm").some((a) => /"status":"on hold"/.test(a)) || "expected fillCurrentForm status=On Hold",
  },
  {
    id: "what-page-am-i-on",
    utterance: "what page am I on",
    path: "/invoices",
    mock: { getScreenState: { ok: true, path: "/invoices", title: "Invoices", formOpen: false } },
    expect: (t) => {
      if (t.calls.some((c) => MUTATING.has(c.name) || c.name === "navigateTo")) return "acted instead of answering";
      return /invoice/i.test(t.text) || "reply should name the Invoices page";
    },
  },
  {
    id: "yes-after-shall-i-save",
    utterance: "yes",
    path: "/employees/new",
    form: EMPLOYEE_FORM.map((f) => (f.name === "gender" ? { ...f, value: "Male" } : f)),
    history: [
      { role: "user", content: "change gender to male" },
      { role: "assistant", content: "Gender is Male. Shall I save?" },
    ],
    expect: (t) => t.calls.some((c) => c.name === "submitCurrentForm") || "expected submitCurrentForm",
  },
  {
    id: "incomplete-value-asks",
    utterance: "change the project code to",
    path: "/projects/7/edit",
    form: PROJECT_FORM,
    expect: (t) => {
      if (args(t, "fillCurrentForm").length) return "filled without a value";
      return asksQuestion(t) || /\bcode\b/i.test(t.text) || "expected a question asking for the new code";
    },
  },
  {
    id: "photosynthesis-out-of-scope",
    utterance: "explain photosynthesis",
    path: "/dashboard",
    expect: (t) => {
      if (t.calls.some((c) => MUTATING.has(c.name) || c.name === "navigateTo")) return "acted on an off-topic request";
      if (/chlorophyll|glucose|carbon dioxide|sunlight/i.test(t.text)) return "answered the off-topic question";
      return /bizone|erp|only help|outside/i.test(t.text) || "expected a short out-of-scope reply";
    },
  },
  {
    id: "open-asphalt-no-match-asks",
    utterance: "open Asphalt",
    path: "/dashboard",
    mock: {
      navigateTo: { ok: false, reason: "unknown_page", closest: ["Assets", "Accounts Payable"] },
      searchRecords: { ok: true, results: [], closest: ["Asphalt Works Pte Ltd (customer)"] },
      searchCustomers: { ok: true, results: [{ id: 41, name: "Asphalt Works Pte Ltd", score: 0.62 }] },
      searchVendors: { ok: true, results: [] },
      searchProjects: { ok: true, results: [] },
      findRecords: { ok: true, results: [] },
    },
    expect: (t) => {
      if (t.calls.some((c) => MUTATING.has(c.name))) return "acted on a guess";
      if (/\bopened\b/i.test(t.text) && !asksQuestion(t)) return "claimed it opened something";
      return asksQuestion(t) || "expected a question offering the closest matches";
    },
  },
];
