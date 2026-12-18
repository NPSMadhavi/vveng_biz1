/**
 * Chat of 2026-12-11: "Can you read the all menu lists in my sidebar?" got "I can't read the sidebar";
 * "What pages are there in Core Accounting?" took three minutes of opening pages. The engine is now
 * given the sidebar, section by section.
 * Run: npx tsx artifacts/api-server/src/lib/__tests__/veda-sidebar-context.test.ts
 */
import assert from "node:assert/strict";
import { buildVedaLiveContextBlock } from "../ai-agent-system-prompt.ts";
import { readFileSync } from "node:fs";
import { sanitizePageCatalog, sidebarPromptLine, enginePagesPrompt, appPagesPromptBlock } from "../ai-agent-page-catalog.ts";

const pages = sanitizePageCatalog([
  { path: "/dashboard", label: "Dashboard" },
  { path: "/invoices", label: "Invoices", group: "Core Accounting / Transactions" },
  { path: "/quotations", label: "Quotations", group: "Core Accounting / Transactions" },
  { path: "/accounting/chart-of-accounts", label: "Chart of Accounts", group: "Core Accounting" },
  { path: "/vendors", label: "Vendors", group: "Business Entities" },
  { path: "/customers", label: "Customers", group: "Business Entities" },
  { path: "/address-book", label: "Address Book", group: "Business Entities" },
]);
const line = sidebarPromptLine(pages);
assert.match(line, /^Sidebar menu/);
assert.match(line, /without opening anything/);
assert.match(line, /\n- Core Accounting › Transactions: Invoices, Quotations/);
assert.match(line, /\n- Core Accounting: Chart of Accounts/);
assert.match(line, /\n- Business Entities: Vendors, Customers, Address Book/);
assert.match(line, /\n- Other: Dashboard/);

assert.equal(sidebarPromptLine([]), "", "no catalog: no line");
const many = Array.from({ length: 300 }, (_, i) => ({ path: `/p${i}`, label: `Page number ${i}`, group: `Section ${i}` }));
assert.ok(sidebarPromptLine(many).length <= 3000, "kept short: the engine context is clipped at 16000");

const route = readFileSync(new URL("../../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /enginePagesPrompt\(pageCatalog\)/);
const compact = enginePagesPrompt(pages);
for (const page of pages) assert.ok(compact.includes(page.label + ": " + page.path));
assert.ok(compact.includes("Core Accounting / Transactions"));
assert.ok(compact.length < sidebarPromptLine(pages).length + appPagesPromptBlock(pages).length);
assert.equal(enginePagesPrompt([]), "");
const fields = Array.from({ length: 21 }, (_, i) => ({
  name: "field_" + i, label: "Label " + i, options: ["Enabled", "Disabled"], value: false,
}));
const context = buildVedaLiveContextBlock({
  companyId: 1, includeFieldMetadata: true, openForm: { openForm: "/edit", fields },
});
assert.ok(context.includes(JSON.stringify(fields[0])));
assert.equal(context.split("Label 0").length, 2);
assert.ok(context.includes("Label 20 [Enabled | Disabled]=false"));
assert.match(enginePagesPrompt([{ path: "/orders", label: "Orders", newPath: "/orders/new", flags: ["vedaNew"] }]), /New: \/orders\/new.*vedaNew/);

console.log("veda-sidebar-context: all assertions passed");
