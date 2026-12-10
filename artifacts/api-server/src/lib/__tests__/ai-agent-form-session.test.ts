import assert from "node:assert/strict";
import {
  syncFormSessionFromClient,
  setFormFieldValue,
  markFormSaveStatus,
  formatFormSessionForPrompt,
  clearFormSession,
  getFormSession,
} from "../ai-agent-form-session.js";

const companyId = 1;
const userA = 10;
const userB = 11;
const sessionA = "ui-session-a";
const sessionB = "ui-session-b";

clearFormSession(companyId, userA, sessionA);
clearFormSession(companyId, userB, sessionB);

const snap = {
  path: "/stock/new",
  formId: "stock-new",
  module: "stock_items",
  mode: "create" as const,
  recordId: null,
  fields: [
    { name: "name", label: "Product Name", type: "text", required: true, value: null },
    { name: "sku", label: "SKU", type: "text", required: true, value: null },
    { name: "quantity", label: "Quantity", type: "number", required: true, value: null },
    { name: "notes", label: "Notes", type: "textarea", required: false, value: null },
  ],
  values: {},
  errors: {},
};

let s = syncFormSessionFromClient({
  companyId,
  userId: userA,
  sessionId: sessionA,
  snapshot: snap,
});
assert.ok(s);
assert.equal(s!.module, "stock_items");
assert.ok(s!.missingRequired.includes("name"));

s = setFormFieldValue(s!, "name", "Widget Pro");
assert.equal(s.collected.name, "Widget Pro");
s = setFormFieldValue(s, "sku", "SKU-100");
s = setFormFieldValue(s, "quantity", "50");
assert.equal(s.missingRequired.length, 0);
assert.equal(s.saveStatus, "ready");

const prompt = formatFormSessionForPrompt(s);
assert.match(prompt, /Active form state/);
assert.match(prompt, /untrusted UI data/i);
assert.match(prompt, /quantity/);

// Isolation: user B must not see user A values
const other = getFormSession(companyId, userB, sessionB);
assert.equal(other, null);
const otherSync = syncFormSessionFromClient({
  companyId,
  userId: userB,
  sessionId: sessionB,
  snapshot: { ...snap, path: "/employees/new", formId: "employee-form", module: "employees" },
});
assert.ok(otherSync);
assert.equal(otherSync!.module, "employees");
assert.equal(Object.keys(otherSync!.collected).length, 0);
assert.notEqual(getFormSession(companyId, userA, sessionA)?.collected.name, undefined);

const saved = markFormSaveStatus(s, "saved");
assert.equal(saved.saveStatus, "saved");

clearFormSession(companyId, userA, sessionA);
assert.equal(getFormSession(companyId, userA, sessionA), null);

console.log("ai-agent-form-session tests passed");
