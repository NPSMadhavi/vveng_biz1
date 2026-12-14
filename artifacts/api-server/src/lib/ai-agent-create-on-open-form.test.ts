/**
 * Chat of 2026-12-11: on the New Vendor form, "fill some dummy data in the vendor list" ran
 * createVendor and also filled and saved the form (two vendors); "Don't read it." ran createVendor
 * again. A create tool for the record whose form is open is refused; the form is filled instead.
 * Run: npx tsx artifacts/api-server/src/lib/veda-create-on-open-form.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createBlockedByOpenForm, createBlockedMessage } from "./ai-agent-form-targets.ts";

assert.equal(createBlockedByOpenForm("createVendor", "/vendors")?.label, "Vendor");
assert.equal(createBlockedByOpenForm("createVendor", "/vendors?vedaNew=1")?.label, "Vendor");
assert.equal(createBlockedByOpenForm("createCustomer", "/customers")?.label, "Customer");
assert.equal(createBlockedByOpenForm("createEmployee", "/employees/new")?.label, "Employee");
assert.equal(createBlockedByOpenForm("createStockItem", "/stock/new")?.label, "Stock Item");
assert.equal(createBlockedByOpenForm("createPurchaseOrder", "/purchase-orders/new")?.label, "Purchase Order");
assert.equal(createBlockedByOpenForm("createCategory", "/inventory/categories?vedaNew=1")?.label, "Category");

// Another record's form, no form, or not a create tool: runs as before.
assert.equal(createBlockedByOpenForm("createVendor", "/customers"), null);
assert.equal(createBlockedByOpenForm("createVendor", null), null);
assert.equal(createBlockedByOpenForm("createVendor", ""), null);
assert.equal(createBlockedByOpenForm("fillCurrentForm", "/vendors"), null);
assert.equal(createBlockedByOpenForm("searchVendors", "/vendors"), null);

const msg = createBlockedMessage(createBlockedByOpenForm("createVendor", "/vendors")!, "createVendor");
assert.match(msg, /^Not run: the Vendor form is open on screen/);
assert.match(msg, /fillCurrentForm .* submitCurrentForm/);
assert.match(msg, /did not ask to create anything this turn, create nothing/);

// Wired where the engine's tool calls run: only a real form (3+ fields) not left this turn.
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /const formOnScreen = !navigatedPath && \(formContext\?\.fields\?\.length \|\| 0\) >= 3 \? formContext\?\.openForm : null;/);
assert.match(route, /const sameForm = createBlockedByOpenForm\(call\.name, formOnScreen\);/);

console.log("veda-create-on-open-form: all assertions passed");
