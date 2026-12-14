import assert from "node:assert/strict";
import {
  syncFormSessionFromClient,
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

// The open form is described to the model; the model (not keyword code) decides what an answer means.
const prompt = formatFormSessionForPrompt(s);
assert.match(prompt, /Active form session/);
assert.match(prompt, /quantity/i);

// Isolation: user B must not see user A's form
assert.equal(getFormSession(companyId, userB, sessionB), null);
const otherSync = syncFormSessionFromClient({
  companyId,
  userId: userB,
  sessionId: sessionB,
  snapshot: { ...snap, path: "/employees/new", formId: "employees-new", module: "employees" },
});
assert.ok(otherSync);
assert.equal(otherSync!.module, "employees");
assert.equal(getFormSession(companyId, userA, sessionA)?.module, "stock_items");

// Clearing removes only that session
clearFormSession(companyId, userA, sessionA);
assert.equal(getFormSession(companyId, userA, sessionA), null);
assert.ok(getFormSession(companyId, userB, sessionB));

console.log("veda-form-session tests passed");
