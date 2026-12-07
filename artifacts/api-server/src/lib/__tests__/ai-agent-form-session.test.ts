import assert from "node:assert/strict";
import {
  syncFormSessionFromClient,
  applyUtteranceToFormSession,
  formatFormSessionForPrompt,
  clearFormSession,
  getFormSession,
} from "../ai-agent-form-session.ts";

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
assert.equal(s!.currentField, "name");

// Fill current field with bare answer
let r = applyUtteranceToFormSession(s, "Widget Pro");
assert.equal(r.handled, true);
assert.equal(r.updatedField, "name");
s = r.session;
assert.equal(s!.collected.name, "Widget Pro");
assert.equal(s!.currentField, "sku");

r = applyUtteranceToFormSession(s, "SKU-100");
s = r.session;
r = applyUtteranceToFormSession(s, "Change the quantity to 50");
assert.equal(r.handled, true);
assert.equal(r.updatedField, "quantity");
assert.equal(r.value, "50");
s = r.session;
assert.equal(s!.collected.quantity, "50");

const prompt = formatFormSessionForPrompt(s);
assert.match(prompt, /Active form session/);
assert.match(prompt, /do not generate UI/i);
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

// Cancel
r = applyUtteranceToFormSession(getFormSession(companyId, userA, sessionA), "cancel");
assert.equal(r.handled, true);
assert.equal(getFormSession(companyId, userA, sessionA), null);

// Clarify / meta must not fill current field
{
  const clarifyS = syncFormSessionFromClient({
    companyId,
    userId: userA,
    sessionId: "clarify-sess",
    snapshot: {
      path: "/employees/new",
      formId: "employee-form",
      module: "employees",
      fields: [
        { name: "name", label: "Name", type: "text", required: true },
        { name: "email", label: "Email", type: "email", required: true },
      ],
      values: { name: "Praveen" },
      currentField: "email",
    },
  });
  r = applyUtteranceToFormSession(clarifyS, "i mean");
  assert.equal(r.handled, true);
  assert.ok(r.message);
  assert.match(String(r.message), /mean|listening/i);
  assert.equal(r.updatedField, undefined);
  assert.equal(clarifyS!.collected.email, undefined);

  r = applyUtteranceToFormSession(clarifyS, "rename");
  assert.equal(r.handled, true);
  assert.ok(r.message);
  assert.equal(r.updatedField, undefined);

  r = applyUtteranceToFormSession(clarifyS, "Change the name to Rahul");
  assert.equal(r.handled, true);
  assert.equal(r.updatedField, "name");
  assert.equal(r.value, "Rahul");
}

console.log("ai-agent-form-session tests passed");
