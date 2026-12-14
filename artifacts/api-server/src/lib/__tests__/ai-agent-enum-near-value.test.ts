/**
 * Chat of 2026-12-11: the all-pages run lost the Employee page to "Invalid key: expected one of
 * dashboard, invoices, …" (navigateTo key "employee"). A value spelt another way is taken.
 * Run: npx tsx artifacts/api-server/src/lib/__tests__/veda-enum-near-value.test.ts
 */
import assert from "node:assert/strict";
import { nearEnumValue } from "../ai-agent-tool-registry.ts";

const keys = ["dashboard", "invoices", "sales_orders", "employees", "vendors", "vendor_invoices", "item_master"];
assert.equal(nearEnumValue("employee", keys), "employees");
assert.equal(nearEnumValue("Employees", keys), "employees");
assert.equal(nearEnumValue("Sales Order", keys), "sales_orders");
assert.equal(nearEnumValue("sales-orders", keys), "sales_orders");
assert.equal(nearEnumValue("vendor invoice", keys), "vendor_invoices");
assert.equal(nearEnumValue("vendor", keys), "vendors", "not vendor_invoices");

// Nothing close, or not a string: still an error.
assert.equal(nearEnumValue("transactions", keys), null);
assert.equal(nearEnumValue("employ", keys), null);
assert.equal(nearEnumValue(3, keys), null);
// Two values equally close: no guess.
assert.equal(nearEnumValue("note", ["note", "notes"]), "note");
assert.equal(nearEnumValue("Note", ["NOTE", "note"]), null);

console.log("veda-enum-near-value: all assertions passed");
