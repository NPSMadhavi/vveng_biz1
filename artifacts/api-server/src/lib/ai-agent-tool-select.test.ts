/**
 * Per-turn tool selection.
 * Run: node --import tsx artifacts/api-server/src/lib/veda-tool-select.test.ts
 */
import assert from "node:assert/strict";
import { TOOL_GROUPS, groupsForTurn, selectToolsForTurn, turnTextForToolSelection } from "./ai-agent-tool-select.ts";

const t = (name: string) => ({ type: "function", function: { name } });
const CORE = ["navigateTo", "getScreenState", "fillCurrentForm", "submitCurrentForm", "pageAction", "searchRecords", "openRecord", "rememberAboutUser"];
const ALL = [...CORE, ...new Set(Object.values(TOOL_GROUPS).flatMap((g) => g.tools))].map(t);
const ON = { VEDA_TOOL_SELECTION: "on" };
const names = (tools: Array<{ function?: { name?: string } }>) => tools.map((x) => x.function?.name);

// Plain navigation: core only.
{
  const r = selectToolsForTurn(ALL, { text: "Open projects.", paths: ["/projects"] }, ON);
  assert.deepEqual(r.groups, []);
  assert.deepEqual(names(r.tools), CORE);
}

// Form edits on the open page need no module group ("change gender to male").
{
  const r = selectToolsForTurn(ALL, { text: "hello, change gender to male", paths: ["/projects"] }, ON);
  assert.ok(names(r.tools).includes("fillCurrentForm"));
}

// The request names a module.
{
  const r = selectToolsForTurn(ALL, { text: "create an invoice for ABC Pte Ltd", paths: ["/dashboard"] }, ON);
  assert.ok(r.groups.includes("sales"));
  for (const n of ["createInvoice", "searchCustomers", "searchStockItems"]) assert.ok(names(r.tools).includes(n), n);
  assert.ok(!names(r.tools).includes("createEmployee"));
  assert.ok(!names(r.tools).includes("createAsset"));
}

// The page names a module even when the words do not.
assert.ok(groupsForTurn({ text: "add a new one", paths: ["/manpower/employees"] }).includes("hr"));
assert.ok(groupsForTurn({ text: "save it", paths: ["/purchase-orders/new"] }).includes("purchase"));
assert.ok(groupsForTurn({ text: "how much did we sell this month?", paths: [] }).includes("numbers"));

// Catalog order is kept, so the same turn always gives the same prompt.
{
  const a = selectToolsForTurn(ALL, { text: "update the vendor", paths: [] }, ON);
  const b = selectToolsForTurn(ALL, { text: "update the vendor", paths: [] }, ON);
  assert.deepEqual(names(a.tools), names(b.tools));
  const order = names(ALL);
  const idx = names(a.tools).map((n) => order.indexOf(n));
  assert.deepEqual(idx, [...idx].sort((x, y) => x - y));
}

// Unknown (ungrouped) tools are never dropped.
assert.ok(names(selectToolsForTurn([t("brandNewTool")], { text: "", paths: [] }, ON).tools).includes("brandNewTool"));

// Ambiguous requests retain all tools, even on a known page.
assert.equal(selectToolsForTurn(ALL, { text: "do that", paths: ["/invoices"] }, {}).tools.length, ALL.length);
const invoice = { text: "send the invoice", paths: ["/assets"] };
assert.deepEqual(selectToolsForTurn(ALL, { ...invoice, currentText: "yes" }, {}).tools, ALL);
const auto = names(selectToolsForTurn(ALL, invoice, {}).tools);
for (const name of [...CORE, "getInvoice", "sendDocumentEmail", "getAsset"]) assert.ok(auto.includes(name), name);
assert.ok(!auto.includes("createEmployee"));
assert.deepEqual(selectToolsForTurn(ALL, invoice, { VEDA_TOOL_SELECTION: "off" }).tools, ALL);
assert.equal(selectToolsForTurn(ALL, { text: "hi", paths: [] }, {}).tools.length, ALL.length);
assert.equal(selectToolsForTurn(ALL, { text: "hi", paths: [] }, { VEDA_TOOL_SELECTION: "off" }).tools.length, ALL.length);

// Follow-ups keep the module from the earlier turn.
{
  const text = turnTextForToolSelection([
    { role: "user", content: "make a quotation for Acme" },
    { role: "assistant", content: "Shall I save the quotation?" },
    { role: "user", content: "yes" },
  ]);
  assert.ok(groupsForTurn({ text, paths: [] }).includes("sales"));
}

console.log("veda-tool-select tests passed");
