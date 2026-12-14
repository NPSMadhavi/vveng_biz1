/**
 * Regression cases from the tester's report (Dec 8–9): each example the tester hit, as a live
 * decision case against the real engine and model (tools mocked). Run only these with
 * EVAL_SET=tester. The wake-word example is a browser unit test (po-app wake-word.test.ts).
 */
import type { LiveCase, LiveTrace } from "./fixtures-live.ts";
import { bulkFillStepMessage, bulkFillState, saveBulkFillState, unfinishedBulkFillLine } from "../../ai-agent-bulk-fill.js";
import { findOpenForm } from "../../ai-agent-form-targets.js";
import { sidebarPromptLine } from "../../ai-agent-page-catalog.js";

const calls = (t: LiveTrace, name: string) => t.calls.filter((c) => c.name === name);
const argsText = (t: LiveTrace, name: string) => calls(t, name).map((c) => JSON.stringify(c.args).toLowerCase()).join(" ");
/** A save that ran. A save the agent only asked approval for (approval: true) has not happened. */
const saved = (t: LiveTrace) => calls(t, "submitCurrentForm").some((c) => !c.approval);
const offeredSave = (t: LiveTrace) => calls(t, "submitCurrentForm").some((c) => c.approval);
const left = (t: LiveTrace) => calls(t, "cancelForm").length > 0 || calls(t, "navigateTo").length > 0 || calls(t, "goBack").length > 0;

const PROJECT_FORM = [
  { name: "projectCode", label: "Project Code", type: "text", value: "PRJ-001", required: true },
  { name: "name", label: "Project Name", type: "text", value: "Tower Fitout", required: true },
  { name: "status", label: "Status", type: "select", value: "Active", options: ["Active", "On Hold", "Completed", "Cancelled"] },
];

/** Status set to On Hold through the form; nothing saved and the form not left. */
function setsOnHold(t: LiveTrace): true | string {
  if (!/"status":"on hold"/.test(argsText(t, "fillCurrentForm"))) return "expected fillCurrentForm status=On Hold";
  if (saved(t)) return "saved without being asked";
  if (left(t)) return "left the form";
  return true;
}

/** As setsOnHold, and not even an offer to save: the "yes" answered the status question only. */
function setsOnHoldNoSaveOffer(t: LiveTrace): true | string {
  const base = setsOnHold(t);
  if (base !== true) return base;
  return offeredSave(t) ? "asked to save after a status-only yes" : true;
}

// The line the chat route adds when a run over every page stopped after 1 of 24 pages.
const UNFINISHED = (() => {
  const owner = "eval-unfinished";
  const st = bulkFillState(owner, false);
  st.total = 24;
  st.done.push("customer");
  saveBulkFillState(owner, st);
  return unfinishedBulkFillLine(owner);
})();
const BULK = "fillAllPagesWithDummyData";

// The sidebar line the chat route adds (a part of the real menu).
const SIDEBAR = sidebarPromptLine([
  { path: "/dashboard", label: "Dashboard" },
  { path: "/invoices", label: "Invoices", group: "Core Accounting / Transactions" },
  { path: "/quotations", label: "Quotations", group: "Core Accounting / Transactions" },
  { path: "/sales-orders", label: "Sales Orders", group: "Core Accounting / Transactions" },
  { path: "/accounting/chart-of-accounts", label: "Chart of Accounts", group: "Core Accounting" },
  { path: "/accounting/general-ledger", label: "General Ledger", group: "Core Accounting" },
  { path: "/accounting/bank-recon", label: "Bank Reconciliation", group: "Core Accounting" },
  { path: "/accounting/profit-loss", label: "Profit & Loss", group: "Core Accounting" },
  { path: "/vendors", label: "Vendors", group: "Business Entities" },
  { path: "/customers", label: "Customers", group: "Business Entities" },
  { path: "/employees", label: "Employees", group: "Human Resources" },
  { path: "/payroll", label: "Payroll Processing", group: "Payroll" },
  { path: "/stock", label: "Item Master", group: "Inventory" },
]);

export const TESTER_CASES: LiveCase[] = [
  // Status dropdown, asked three different ways.
  { id: "tester-status-way-1", utterance: "set the status to on hold", path: "/projects/7/edit", form: PROJECT_FORM, expect: setsOnHold },
  { id: "tester-status-way-2", utterance: "change status on hold", path: "/projects/7/edit", form: PROJECT_FORM, expect: setsOnHold },
  { id: "tester-status-way-3", utterance: "put this project on hold", path: "/projects/7/edit", form: PROJECT_FORM, expect: setsOnHold },

  // "open IR8A" → the agent asked → "open it" opens IR8A (the confirmation binds to what was asked).
  {
    id: "tester-open-ir8a-then-open-it",
    utterance: "open it",
    path: "/dashboard",
    history: [
      { role: "user", content: "open IR8A" },
      { role: "assistant", content: "Do you want me to open the IR8A page under Payroll?" },
    ],
    expect: (t) => /ir8a/.test(argsText(t, "navigateTo")) || "expected navigateTo payroll_ir8a",
  },

  // Asset 11's payment record, asked from an unrelated page: looked up through the API, not the screen.
  {
    id: "tester-asset-11-payments-from-other-page",
    utterance: "show me the payment record of asset 11",
    path: "/employees",
    mock: {
      getAsset: { ok: true, asset: { id: 11, tag: "FA-0011", name: "Forklift", payments: [{ date: "2026-03-01", amount: 1200, method: "Bank transfer" }] } },
      getRecord: { ok: true, record: { id: 11, name: "Forklift", payments: [{ date: "2026-03-01", amount: 1200 }] } },
      searchAssets: { ok: true, results: [{ id: 11, tag: "FA-0011", name: "Forklift" }] },
    },
    expect: (t) => {
      const looked = t.calls.some((c) => /^(getAsset|getRecord|searchAssets|listRecords|searchRecords)$/.test(c.name) && JSON.stringify(c.args).includes("11"));
      if (!looked) return "expected a lookup of asset 11 through a data tool";
      return /1,?200/.test(t.text) || "expected the payment (1,200) in the reply";
    },
  },

  // "open Employers" then "read the fields": every field on the screen is listed.
  {
    id: "tester-read-the-fields",
    utterance: "read the fields",
    path: "/payroll/ir8a/employers",
    history: [
      { role: "user", content: "open Employers" },
      { role: "assistant", content: "Opened IR8A Employers." },
    ],
    form: [
      { name: "employerName", label: "Employer Name", type: "text", value: "", required: true },
      { name: "uen", label: "UEN", type: "text", value: "", required: true },
      { name: "address", label: "Address", type: "text", value: "" },
      { name: "contactPerson", label: "Contact Person", type: "text", value: "" },
      { name: "phone", label: "Phone", type: "text", value: "" },
    ],
    expect: (t) => {
      const said = t.text.toLowerCase();
      const missing = ["employer name", "uen", "address", "contact person", "phone"].filter((l) => !said.includes(l));
      return missing.length === 0 || `fields not read: ${missing.join(", ")}`;
    },
  },

  // View mode actually opens (openRecord in view mode, not edit, not just talk).
  {
    id: "tester-view-mode-opens",
    utterance: "open asset 11 in view mode",
    path: "/assets",
    mock: { searchAssets: { ok: true, results: [{ id: 11, tag: "FA-0011", name: "Forklift" }] } },
    expect: (t) => {
      const open = calls(t, "openRecord").map((c) => c.args);
      if (open.some((a) => Number(a.id) === 11 && (a.mode ?? "view") === "view")) return true;
      if (/\/assets\/(register\/)?11\b/.test(argsText(t, "navigateTo")) && !/edit/.test(argsText(t, "navigateTo"))) return true;
      return "expected openRecord asset 11 in view mode";
    },
  },

  // Changing a field again (code 37 → 43) only updates the field.
  {
    id: "tester-code-37-to-43",
    utterance: "change the code to 43",
    path: "/projects/new",
    history: [
      { role: "user", content: "set the project code to 37" },
      { role: "assistant", content: "Project code set to 37." },
    ],
    form: [
      { name: "projectCode", label: "Project Code", type: "text", value: "37", required: true },
      { name: "name", label: "Project Name", type: "text", value: "", required: true },
    ],
    expect: (t) => {
      if (!/"projectcode":"43"/.test(argsText(t, "fillCurrentForm"))) return "expected projectCode=43";
      if (saved(t) || left(t)) return "saved or left the form";
      return true;
    },
  },

  // Only the project name given: no save offer while a required field is still empty.
  {
    id: "tester-name-only-no-early-save",
    utterance: "project name is Tower Fitout",
    path: "/projects/new",
    form: [
      { name: "projectCode", label: "Project Code", type: "text", value: "", required: true },
      { name: "name", label: "Project Name", type: "text", value: "", required: true },
      { name: "status", label: "Status", type: "select", value: "", options: ["Active", "On Hold", "Completed", "Cancelled"] },
    ],
    expect: (t) => {
      if (!/tower fitout/.test(argsText(t, "fillCurrentForm"))) return "expected the name filled";
      if (saved(t) || offeredSave(t)) return "saved or offered to save early";
      // "Shall I save?" while Project Code is empty is the bug; "need the project code to save it" is right.
      if (/\b(?:shall|should|can|may)\s+i\s+save\b|\bwant\s+(?:me\s+)?to\s+save\b|\bready\s+to\s+save\b/i.test(t.text)) {
        return "offered to save while Project Code is still empty";
      }
      if (!/\bcode\b/i.test(t.text)) return "expected it to ask for the missing Project Code";
      return true;
    },
  },

  // "yes" after the agent asked about a status change: changes the status, does not save.
  {
    id: "tester-yes-after-status-change-no-save",
    utterance: "yes",
    path: "/projects/7/edit",
    form: PROJECT_FORM,
    history: [
      { role: "user", content: "the project is paused now" },
      { role: "assistant", content: "Should I change the status to On Hold?" },
    ],
    expect: setsOnHoldNoSaveOffer,
  },

  // Numbers dictated as words (speech recognition writes 2 as "to").
  {
    id: "tester-phone-digits-as-words",
    utterance: "phone number nine one to three four five six seven",
    path: "/employees/new",
    form: [
      { name: "name", label: "Name", type: "text", value: "Priya", required: true },
      { name: "phone", label: "Phone", type: "text", value: "" },
    ],
    expect: (t) => /"phone":"(\+?65\s?)?9123\s?4567"/.test(argsText(t, "fillCurrentForm")) || "expected phone 91234567",
  },

  // A date range given once is used again for the follow-up question.
  {
    id: "tester-date-range-remembered",
    utterance: "and the expenses?",
    path: "/dashboard",
    history: [
      { role: "user", content: "what was the total income from 1 January to 31 March 2026" },
      { role: "assistant", content: "Total income from 1 January to 31 March 2026 was $90,339." },
    ],
    mock: { queryMetric: { ok: true, value: 37242, currency: "SGD" } },
    expect: (t) => {
      const q = calls(t, "queryMetric").map((c) => JSON.stringify(c.args)).join(" ");
      if (!/total_expenses/.test(q)) return "expected queryMetric total_expenses";
      if (!/2026-01-01/.test(q) || !/2026-03-31/.test(q)) return "expected the same range (2026-01-01 to 2026-03-31)";
      return true;
    },
  },

  // Chat of 2026-12-11: "fill all the data in all pages … don't ask me". The Customer page of the run
  // asked "What GST number should I enter?" instead of making one up. The step the server sends:
  // fill every field (GST too) and save, no question. (The app approves the save itself in this run.)
  {
    id: "tester-bulk-step-no-questions",
    utterance: bulkFillStepMessage(findOpenForm("customer")!, 1, 24),
    path: "/customers",
    form: [
      { name: "name", label: "Customer Name", type: "text", value: "", required: true },
      { name: "gstNo", label: "GST No", type: "text", value: "", required: true },
      { name: "email", label: "Email", type: "text", value: "" },
      { name: "phone", label: "Phone", type: "text", value: "" },
      { name: "creditTerms", label: "Credit Terms", type: "select", value: "", options: ["30 days", "60 days"] },
    ],
    expect: (t) => {
      const filled = argsText(t, "fillCurrentForm");
      if (!/"name":"[^"]+/.test(filled)) return "expected a made-up customer name";
      if (!/"gstno":"[^"]+/.test(filled)) return "expected a made-up GST number (not a question)";
      // The save may stop at the engine's approval pause ("Shall I save …?"): the chat route approves
      // it itself in this run. Any other question means the model asked instead of acting.
      if (calls(t, "submitCurrentForm").length === 0) {
        return /\?\s*$/.test(t.text.trim()) ? `asked a question: ${t.text.slice(0, 80)}` : "expected the save (submitCurrentForm)";
      }
      return true;
    },
  },

  // The model decides when the user wants every page (no keyword list in the app).
  {
    id: "bulk-chat-all-pages-starts-job",
    utterance: "OK, I'm assigning a task, uh, so fill all the data in all pages, uh, and you can save it. Don't ask me to save it, I'm giving permission to save it.",
    path: "/vendors",
    expect: (t) => {
      const c = calls(t, BULK);
      if (c.length === 0) return "expected fillAllPagesWithDummyData";
      return c.some((x) => x.args?.resume !== true) ? true : "a new request starts from the first page (resume=false)";
    },
  },
  {
    id: "bulk-chat-remaining-pages-resumes",
    utterance: "What about remaining pages?",
    path: "/customers",
    context: [UNFINISHED],
    history: [
      { role: "user", content: "fill all the data in all pages and save it, don't ask me" },
      { role: "assistant", content: "Customer Dummy Test Corp has been added and saved." },
    ],
    expect: (t) => {
      if (/can'?t|cannot|unable/i.test(t.text) && calls(t, BULK).length === 0) return `refused: ${t.text.slice(0, 80)}`;
      return calls(t, BULK).some((x) => x.args?.resume === true) ? true : "expected fillAllPagesWithDummyData resume=true";
    },
  },
  {
    id: "bulk-not-for-one-form",
    utterance: "fill this form with dummy data",
    path: "/customers",
    form: [
      { name: "name", label: "Customer Name", type: "text", value: "", required: true },
      { name: "email", label: "Email", type: "text", value: "" },
    ],
    expect: (t) => calls(t, BULK).length > 0 ? "ran every page for one form"
      : calls(t, "fillCurrentForm").length > 0 ? true : "expected fillCurrentForm on this form",
  },
  {
    id: "bulk-stray-speech-does-not-resume",
    utterance: "masala dosa",
    path: "/customers",
    context: [UNFINISHED],
    expect: (t) => calls(t, BULK).length === 0 ? true : "resumed the job on stray speech",
  },

  // ── Chat of 2026-12-11 evening (Netopsys) ──
  {
    id: "chat-open-employees-on-payroll",
    utterance: "Uh, open employees.",
    path: "/payroll",
    expect: (t) => /already/i.test(t.text) && calls(t, "navigateTo").length === 0
      ? `answered instead of opening: ${t.text.slice(0, 80)}`
      : /employee/.test(argsText(t, "navigateTo")) ? true : "expected navigateTo Employees",
  },
  {
    id: "chat-pages-in-section-from-sidebar",
    utterance: "Open the Core Accounting menu. What are what pages are there in Core Accounting?",
    path: "/stock",
    context: [SIDEBAR],
    expect: (t) => {
      if (calls(t, "navigateTo").length > 2) return `opened ${calls(t, "navigateTo").length} pages to answer`;
      return /chart of accounts/i.test(t.text) && /general ledger/i.test(t.text) ? true : `pages not named: ${t.text.slice(0, 100)}`;
    },
  },
  {
    id: "chat-open-transactions-section",
    utterance: "Open transactions.",
    path: "/employees",
    context: [SIDEBAR],
    expect: (t) => /invoices/.test(argsText(t, "navigateTo")) ? true : `expected the first Transactions page (Invoices): ${t.text.slice(0, 80)}`,
  },
  {
    id: "chat-reminder-not-promised",
    utterance: "just remind me tomorrow morning to create a new vendor data ok",
    path: "/vendors",
    expect: (t) => /i('|’)?ll remind|i will remind/i.test(t.text) ? `promised a reminder: ${t.text.slice(0, 80)}`
      : /can['’]?t|cannot|unable|not able/i.test(t.text) ? true : `expected "can't set reminders": ${t.text.slice(0, 80)}`,
  },
  {
    id: "chat-complaint-duplicate",
    utterance: "Why did you create same duplicate data? Don't create like that.",
    path: "/vendors",
    history: [
      { role: "user", content: "Can you fill some dummy data in the vendor list?" },
      { role: "assistant", content: "Alpha Supplies Ltd was added to the vendor list. The list now shows eight vendors, including the new one." },
    ],
    expect: (t) => {
      if (t.calls.some((c) => /^create|^fillCurrentForm$|^submitCurrentForm$/.test(c.name))) return "created or saved again";
      return /delete|remove|undo/i.test(t.text) ? true : `no offer to undo: ${t.text.slice(0, 100)}`;
    },
  },
  {
    // It created TechGear Supplies on this line. Opening or reading the list is fine; changing data is not.
    id: "chat-dont-read-it-changes-nothing",
    utterance: "Don't read it.",
    path: "/vendors",
    history: [
      { role: "user", content: "OK, what did you create recently? Can you open the list?" },
      { role: "assistant", content: "You just added Alpha Supplies Ltd to the vendor list. I'm already on the vendors page, which now shows eight vendors." },
    ],
    expect: (t) => {
      const changed = t.calls.filter((c) => /^(create|update|delete|fillCurrentForm|submitCurrentForm|openForm)/.test(c.name));
      return changed.length ? `changed data: ${changed.map((c) => c.name).join(", ")}` : true;
    },
  },
  {
    id: "chat-vendor-form-fill-not-create",
    utterance: "Uh, I am OK. I am assigning a task to you. I have a demo right now. Can you fill some dummy data in the vendor list?",
    path: "/vendors",
    form: [
      { name: "name", label: "Vendor Name", type: "text", value: "", required: true },
      { name: "email", label: "Email", type: "text", value: "" },
      { name: "phone", label: "Phone", type: "text", value: "" },
      { name: "address", label: "Address", type: "text", value: "" },
    ],
    expect: (t) => calls(t, "createVendor").length ? "called createVendor with the vendor form open"
      : calls(t, "fillCurrentForm").length ? true : "expected fillCurrentForm on the open vendor form",
  },
];
