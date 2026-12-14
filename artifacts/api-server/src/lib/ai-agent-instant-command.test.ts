/**
 * Instant commands: exact "open <page>", "open/edit <document number>", "go back" only.
 * Run: node --import tsx artifacts/api-server/src/lib/veda-instant-command.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { commandText, instantReply, navigateNowMessage, parseInstantCommand } from "./ai-agent-instant-command.ts";

const pages = [
  { path: "/dashboard", label: "Dashboard" },
  { path: "/invoices", label: "Invoices" },
  { path: "/quotations", label: "Quotations" },
  { path: "/purchase-orders", label: "Purchase Orders" },
  { path: "/accounting/profit-loss", label: "Profit & Loss" },
  { path: "/sales/reports", label: "Reports" },
  { path: "/inventory/reports", label: "Reports" },
];
const parse = (t: string) => parseInstantCommand(t, pages, ["Nova"]);

// Pages: exact names from the menu, singular or plural, with the usual wrappers.
for (const [said, path] of [
  ["open invoices", "/invoices"], ["Open invoice", "/invoices"], ["go to the dashboard", "/dashboard"],
  ["Veda, open quotations please.", "/quotations"], ["Nova show me purchase orders", "/purchase-orders"],
  ["open profit and loss", "/accounting/profit-loss"], ["take me to invoices page", "/invoices"],
  ["can you open the dashboard", "/dashboard"],
] as const) {
  const cmd = parse(said);
  assert.equal(cmd?.kind, "page", said);
  assert.equal((cmd as any).path, path, said);
}

// Records: a document number, with or without its kind; edit words open it for editing.
assert.deepEqual(parse("open INV13"), { kind: "record", docType: null, prefix: "inv", digits: "13", mode: "view", spoken: "INV13" });
assert.deepEqual(parse("edit invoice 13"), { kind: "record", docType: "inv", prefix: "", digits: "13", mode: "edit", spoken: "invoice 13" });
assert.equal((parse("open PO 30") as any).prefix, "po");
assert.equal((parse("show DO-10") as any).digits, "10");
assert.equal((parse("update the quotation QT13") as any).docType, "qt");
assert.equal((parse("Veda, open INV13.") as any).spoken, "INV13");

// Back.
for (const b of ["go back", "Back.", "Veda go back please", "previous page"]) assert.deepEqual(parse(b), { kind: "back" }, b);

// Everything else goes to the model: questions, filters, names, misheard or longer sentences.
for (const not of [
  "show overdue invoices", "open the invoice for Acme", "what are today's sales", "open 13",
  "open reports", // two pages called Reports: the model asks which
  "create a new invoice", "open invoices and send INV13 to ravi", "open invoices from last month",
  "send INV13 to x@y.com", "open invoys", "yes", "", "invoices",
]) {
  assert.equal(parse(not), null, not);
}

assert.equal(commandText("Hey Veda, please open invoices now!"), "open invoices");
// Chat of 2026-12-11: these went to the model, which said "You're already on the Payroll page".
assert.equal(commandText("Uh, open employees."), "open employees");
assert.equal(commandText("said open business entities"), "open business entities");
assert.equal(commandText("Umm, I said open payroll"), "open payroll");
// An open request that ended with nothing opened goes back to the model once.
assert.match(navigateNowMessage("open employees", "employees"), /Call navigateTo .* never answer that you are already on a page/);
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /if \(navTarget && !navigatedPath && !openedSomething && !bulkFill && outcome\.kind !== "ask" && isCurrent\(\)\) \{/);
assert.match(route, /drive\(navigateNowMessage\(String\(latestUserText\), navTarget\), `\$\{requestId\}-nav`, null\)/);
assert.equal(instantReply({ kind: "page", path: "/invoices", label: "Invoices" }), "Opening Invoices.");
assert.equal(instantReply(parse("edit INV13")!, "INV13"), "Opening INV13 for editing.");
assert.equal(instantReply({ kind: "back" }), "Going back.");

// Tabs on screen (Settings): "open ai assistant" is the AI Assistant tab, never Veda herself.
const settingsTabs = ["Running Numbers", "Email", "Companies", "Documents", "Profile", "Account", "Maintenance", "AI Assistant", "Letters"];
const onSettings = (t: string) => parseInstantCommand(t, [...pages, { path: "/settings/ai-assistant", label: "AI Assistant" }], ["Nova"], settingsTabs);
assert.deepEqual(onSettings("open ai assistant"), { kind: "tab", label: "AI Assistant" });
assert.deepEqual(onSettings("Veda, go to the email tab"), { kind: "tab", label: "Email" });
assert.deepEqual(onSettings("click running numbers"), { kind: "tab", label: "Running Numbers" });
assert.deepEqual(onSettings("switch to letters"), { kind: "tab", label: "Letters" });
assert.equal(onSettings("open invoices")?.kind, "page"); // not a tab here: the page
assert.equal(onSettings("open ai assistant settings"), null); // more than the tab's name: the model
assert.equal(parseInstantCommand("click delete", pages, [], ["Profile"]), null); // buttons are never instant
assert.equal(instantReply({ kind: "tab", label: "AI Assistant" }), "Opening AI Assistant.");

console.log("veda-instant-command tests passed");
