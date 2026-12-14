/**
 * Import / Export / Send Email act on the open page (quotations, invoices, credit notes, fixed assets,
 * payroll…), not only Employees. Run: npx tsx src/lib/veda-page-actions-any-page.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  checkPageAction, isConfirmImportLabel, isConfirmImportText, opensFileWindow, screenHasStagedImport,
} from "./ai-agent-page-action-guard.ts";
import { delegatedTurnMessage, importButtons, importModuleChoice, pageActionTurnMessage } from "./ai-agent-delegate-reply.ts";
import { emailDocFromPath, resolveEmailArgs } from "./ai-agent-email-target.ts";
import { authorizeTool, type AgentAuthContext } from "./agent-rbac.ts";
import { sanitizeScreen } from "./ai-agent-screen-check.ts";

// ── 1. "import" / "export" without another page named: this page ──
const quotationForm = { path: "/quotations/new", actions: ["Import Customer PO", "Import from PDF/Excel", "Import from Quotation"] };
const q = pageActionTurnMessage("import", quotationForm);
assert.match(q, /this page \(\/quotations\/new\)/);
assert.match(q, /pageAction with action "import"/);
assert.match(q, /several: Import Customer PO, Import from PDF\/Excel, Import from Quotation/);
assert.doesNotMatch(q, /Employees/, "never forced to Employees");

const creditNote = { path: "/credit-notes/new", actions: ["Import from Excel / PDF"] };
assert.match(pageActionTurnMessage("import data", creditNote), /\/credit-notes\/new\), which shows Import from Excel \/ PDF/);
assert.doesNotMatch(pageActionTurnMessage("import data", creditNote), /several/);

const assets = { path: "/assets/register", actions: ["Export"] };
const ex = pageActionTurnMessage("export to excel", assets);
assert.match(ex, /action "export" and format "excel" here now/);
assert.match(pageActionTurnMessage("download this list as csv", { path: "/payroll", actions: ["Download", "Export"] }), /format "csv"/);
assert.match(pageActionTurnMessage("print", { path: "/invoices/12", actions: ["Print", "Send Email"] }), /action "print"/);

// No Import on this page: ask once (the list now includes the document forms), never import elsewhere silently.
const noImport = pageActionTurnMessage("import", { path: "/invoices", actions: ["Export", "New Invoice"] });
assert.match(noImport, /shows no Import button\. Ask once which page/);
assert.match(noImport, /Quotations/);
// Other wording goes to the model unchanged.
assert.equal(pageActionTurnMessage("import employees from my laptop", quotationForm), "");
assert.equal(pageActionTurnMessage("send invoice 12 to a@b.com", quotationForm), "");

// "Which module?" → "upto u": this page when it has Import, else Employees with its sample.
const here = importModuleChoice("upto u", { path: "/stock", actions: ["Import", "Export"] });
assert.deepEqual({ path: here?.path, here: here?.here, sample: here?.sample }, { path: "/stock", here: true, sample: false });
const onQuote = delegatedTurnMessage({ userText: "you choose", formOpen: false, lastAssistant: "Which module would you like to import into?", currentPath: "/quotations/new", pageActions: quotationForm.actions });
assert.match(onQuote, /stay on \/quotations\/new/);
assert.match(onQuote, /label "Import Customer PO"/);
assert.doesNotMatch(onQuote, /\/employees/);
assert.equal(importModuleChoice("upto u", { path: "/dashboard", actions: [] })?.path, "/employees");
// Named modules, now including the document forms.
assert.equal(importModuleChoice("credit notes")?.path, "/credit-notes/new");
assert.equal(importModuleChoice("purchase orders")?.path, "/purchase-orders/new");
assert.equal(importModuleChoice("quotation")?.path, "/quotations/new");
assert.equal(importModuleChoice("purchase quotations")?.path, "/purchase-quotations/new");
assert.equal(importModuleChoice("you do it")?.path, "/employees", "the word 'do' is not Delivery Orders");
assert.deepEqual(importButtons(["Import (3)", "Import from PO", "Confirm Import", "Export"]), ["Import from PO"]);

// ── 2. Staged rows: "click Import" adds them, on any module ──
for (const t of ["click import", "Click Import", "click on the import button", "press import", "import them", "yes, import them", "confirm import", "confirm the import", "import all of them", "add them", "go ahead and import", "finish the import", "import the rows"]) {
  assert.equal(isConfirmImportText(t), true, t);
}
for (const t of ["import", "import employees", "import from PO", "import customer po", "import data into stock", "export them"]) {
  assert.equal(isConfirmImportText(t), false, t);
}
for (const l of ["Import (3)", "Confirm Import", "Import Selected", "Import all", "Start Import"]) assert.equal(isConfirmImportLabel(l), true, l);
for (const l of ["Import", "Import from PO", "Import Customer PO", "Upload Statement"]) assert.equal(isConfirmImportLabel(l), false, l);
// The confirm button is not a file window ("open" next is not about a file picker).
assert.equal(opensFileWindow("Import (3)"), false);
assert.equal(opensFileWindow("Import from PDF/Excel"), true);
assert.equal(screenHasStagedImport({ dialog: "Import Price Levels", actions: ["Import (12)"] }), true);
assert.equal(screenHasStagedImport({ dialog: null, actions: ["Import"] }), false);
// The repeat guard still stops a second "import" on the same page; confirm_import never goes through it.
const owner = "c1:u1";
assert.equal(checkPageAction(owner, "import", undefined, "/multi-price-level", "import").ok, true);

// ── 3. Send email on a document page = that document; recipients never guessed ──
assert.deepEqual(emailDocFromPath("/quotations/15"), { docType: "qt", id: 15 });
assert.deepEqual(emailDocFromPath("/credit-notes/3/edit"), { docType: "cn", id: 3 });
assert.deepEqual(emailDocFromPath("/purchase-orders/7?tab=lines"), { docType: "po", id: 7 });
assert.equal(emailDocFromPath("/invoices"), null);
assert.equal(emailDocFromPath("/invoices/new"), null);

const onQuotation = resolveEmailArgs({ recipients: ["buyer@example.com"] }, "/quotations/15");
assert.equal(onQuotation.ok, true);
assert.deepEqual(onQuotation.ok && { docType: onQuotation.args.docType, id: onQuotation.args.id }, { docType: "qt", id: 15 });
const named = resolveEmailArgs({ docType: "inv", docNumber: "INV-0042", recipients: ["a@example.com"] }, "/quotations/15");
assert.equal(named.ok && named.args.docType, "inv", "a named document wins over the page");
const noTo = resolveEmailArgs({}, "/delivery-orders/9");
assert.equal(noTo.ok, false);
assert.match(!noTo.ok ? noTo.error : "", /Who should I send it to/);
const salesOrder = resolveEmailArgs({ recipients: ["a@example.com"] }, "/sales-orders/4");
assert.match(!salesOrder.ok ? salesOrder.error : "", /not available for sales orders/);
const list = resolveEmailArgs({ recipients: ["a@example.com"] }, "/invoices");
assert.match(!list.ok ? list.error : "", /Which document should I email/);

// Permission follows the page's document type, not "invoices".
const quotesOnly: AgentAuthContext = { userId: 3, role: "User", isAdmin: false, companyId: 1, modules: ["quotations"], permissions: [] };
assert.equal(authorizeTool(quotesOnly, "sendDocumentEmail", { recipients: ["a@example.com"] }, "/quotations/15"), null);
assert.ok(authorizeTool(quotesOnly, "sendDocumentEmail", { recipients: ["a@example.com"] }, "/invoices/15")?.denied);

// ── Wiring ──
assert.deepEqual(sanitizeScreen({ path: "/stock", actions: ["Import", "Export"] })?.actions, ["Import", "Export"]);
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /isConfirmImportText\(turn\?\.userText\?\.\(\) \|\| ""\)\) \{\s*action = "confirm_import";/);
assert.match(route, /if \(action === "confirm_import"\) \{\s*clearFileWindow\(owner\);/);
assert.match(route, /isConfirmImportLabel\(label\)[^\n]*\n\s*return executeTool\("pageAction", \{ action: "confirm_import"/);
assert.match(route, /const target = resolveEmailArgs\(args \|\| \{\}, String\(currentPath \|\| ""\)\);/);
assert.match(route, /actions: pageActionsNow,/);
assert.match(route, /timeoutMs: toolResult\.action === "confirm_import" \? 9000 : 4000/);
const catalog = readFileSync(new URL("./ai-agent-catalog.ts", import.meta.url), "utf8");
assert.match(catalog, /enum: \["export", "import", "print", "confirm_import"\]/);
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /act on the page that is open unless the user names another one/);
assert.match(guidance, /pageAction with action "confirm_import"/);

console.log("veda-page-actions-any-page: ok");
