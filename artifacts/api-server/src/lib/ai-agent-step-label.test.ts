/** Each step's line in the chat says what it did. Run: npx tsx src/lib/veda-step-label.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stepLabelFor } from "./ai-agent-step-label.ts";

assert.equal(stepLabelFor("clickUiControl", JSON.stringify({ label: "Import" })), 'Clicking "Import"');
assert.equal(stepLabelFor("clickControl", { name: "Add Item" }), 'Clicking "Add Item"');
assert.equal(stepLabelFor("pageAction", { action: "import", source: "sample" }), "Loading sample CSV");
assert.equal(stepLabelFor("pageAction", { action: "confirm_import" }), "Importing staged rows");
assert.equal(stepLabelFor("pageAction", { action: "import", label: "Import from PDF/Excel" }), 'Opening "Import from PDF/Excel"');
assert.equal(stepLabelFor("pageAction", { action: "import" }), "Opening Import");
assert.equal(stepLabelFor("pageAction", { action: "export", format: "excel" }), "Exporting to Excel");
assert.equal(stepLabelFor("pageAction", { action: "print" }), "Printing the page");
assert.equal(stepLabelFor("fillCurrentForm", { fields: { name: "A", email: "b", phone: "c" } }), "Filling 3 form fields");
assert.equal(stepLabelFor("fillCurrentForm", "{}"), "Filling form fields");
assert.equal(stepLabelFor("getScreenState", "{}"), "Reading the screen");
assert.equal(stepLabelFor("navigateTo", { path: "/credit-notes/new" }), "Opening credit notes");
assert.equal(stepLabelFor("sendDocumentEmail", { docType: "qt", docNumber: "QT-0015" }), "Emailing QT-0015");
assert.equal(stepLabelFor("sendDocumentEmail", { docType: "cn" }), "Emailing credit note");
assert.equal(stepLabelFor("searchCustomers", "{}"), "", "the panel's own wording");
assert.equal(stepLabelFor("clickUiControl", "not json"), "");
// Long labels are cut short.
assert.ok(stepLabelFor("clickUiControl", { label: "x".repeat(200) }).length <= 52);

const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /type: "tool_call", name: tc\.function\.name, \.\.\.\(stepLabel \? \{ label: stepLabel \} : \{\}\)/);
console.log("veda-step-label: ok");
