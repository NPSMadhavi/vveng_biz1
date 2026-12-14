/**
 * "open payroll" after earlier test-data messages: the page opens, the reply says so, and the old
 * question ("Which module would you like to start populating with test data?") never comes back.
 * Run: npx tsx src/lib/veda-open-after-test-data.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bareNavigationTarget, navigationTurnMessage, pageLabelForPath, parseInstantCommand } from "./ai-agent-instant-command.ts";
import { navigationReply } from "./ai-agent-turn-reply.ts";

// The user's menu, as the panel sends it (Payroll's own page is "Payroll Processing").
const pages = [
  { path: "/employees", label: "Employees", group: "Payroll" },
  { path: "/payroll", label: "Payroll Processing", group: "Payroll" },
  { path: "/payroll/ir8a", label: "IR8A", group: "Payroll" },
  { path: "/payroll/ir8a/employers", label: "Employers (IR8A)", group: "Payroll" },
  { path: "/projects", label: "Projects", group: "Projects" },
  { path: "/sales/reports", label: "Reports", group: "Sales" },
  { path: "/inventory/reports", label: "Reports", group: "Inventory" },
];

// ── 1. "open payroll" is done at once (it used to go to the model, which picked up the old topic) ──
assert.deepEqual(parseInstantCommand("open payroll", pages), { kind: "page", path: "/payroll", label: "Payroll Processing" });
assert.deepEqual(parseInstantCommand("Maya, open payroll.", pages, ["Maya"]), { kind: "page", path: "/payroll", label: "Payroll Processing" });
assert.deepEqual(parseInstantCommand("go to the payroll page", pages), { kind: "page", path: "/payroll", label: "Payroll Processing" });
assert.deepEqual(parseInstantCommand("open employees", pages), { kind: "page", path: "/employees", label: "Employees" });
assert.deepEqual(parseInstantCommand("open projects", pages), { kind: "page", path: "/projects", label: "Projects" });
// Two pages of that name: still the model's call.
assert.equal(parseInstantCommand("open reports", pages), null);
// A misheard name matches nothing: the model gets it (with the note below).
assert.equal(parseInstantCommand("open farewell", pages), null);

// ── 2. A plain "open X" stands on its own ──
assert.equal(bareNavigationTarget("open payroll"), "payroll");
assert.equal(bareNavigationTarget("Open farewell"), "farewell");
assert.equal(bareNavigationTarget("Maya, go to employees please", ["Maya"]), "employees");
assert.equal(bareNavigationTarget("open payroll and add some test data"), "", "more than opening");
assert.equal(bareNavigationTarget("open a new payroll with dummy data"), "");
assert.equal(bareNavigationTarget("open INV13"), "", "a record, not a page");
assert.equal(bareNavigationTarget("go back"), "");
assert.equal(bareNavigationTarget("which module would you like?"), "");

const note = navigationTurnMessage("open farewell", "farewell");
assert.match(note, /^open farewell\n\n\(/);
assert.match(note, /do not carry over/);
assert.match(note, /Call navigateTo/);
assert.match(note, /Never tell the user to open, click or go to/);

// ── 3. The reply says what was done ──
const opened = { target: "farewell", openedLabel: pageLabelForPath("/payroll", pages) };
assert.equal(opened.openedLabel, "Payroll Processing");
// The screenshot: an instruction to the user instead of "Opening …".
assert.equal(navigationReply("Open the “Create Payroll” form to add test payroll entries.", opened), "Opening Payroll Processing.");
assert.equal(navigationReply("Go to Payroll to see the runs.", opened), "Opening Payroll Processing.");
// The old test-data question after the page opened.
assert.equal(navigationReply("Which module would you like to start populating with test data?", opened), "Opening Payroll Processing.");
assert.equal(navigationReply("", opened), "Opening Payroll Processing.");
// A good reply is kept as it is.
assert.equal(navigationReply("Opened Payroll Processing.", opened), "Opened Payroll Processing.");
// Nothing opened and the reply went back to the old topic: say the page was not found instead.
assert.equal(
  navigationReply("Which module would you like to start populating with test data?", { target: "farewell", openedLabel: null }),
  'I couldn\'t find a page called "farewell". Which page did you mean?',
);
// Nothing opened, a reply about the request itself (unsaved form, no such page): kept.
const discard = "You have unsaved changes on this form. Discard them and open Payroll?";
assert.equal(navigationReply(discard, { target: "payroll", openedLabel: null }), discard);
// Not a plain open request: never touched.
assert.equal(navigationReply("Open the form to add entries.", { target: "", openedLabel: "Payroll Processing" }), "Open the form to add entries.");
assert.equal(pageLabelForPath("/payroll/process", pages), "Process");

// ── 4. Wiring: the old question is dropped and the note is used, for every model ──
const agent = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(agent, /const pending = navTarget \|\| aboutLastAction \? null : pendingRun;/, "the pending test-data question is not resumed");
assert.match(agent, /navTarget \? navigationTurnMessage\(String\(latestUserText\), navTarget\)\s*: aboutLastAction \? aboutLastActionMessage\(String\(latestUserText\)\) : delegatedTurnMessage\(/);
assert.match(agent, /navigationReply\(text, \{ target: navTarget, openedLabel: openedPageLabel\(\) \}\)/, "engine path");
assert.match(agent, /navigationReply\(fallbackReply\(spoken\), \{ target: navTarget, openedLabel: openedPageLabel\(\) \}\)/, "fallback path");
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /A plain "open <page>"[^\n]*do not carry over/);
const prompt = readFileSync(new URL("./ai-agent-system-prompt.ts", import.meta.url), "utf8");
assert.match(prompt, /return `\$\{interpolateContract\(configured \|\| DEFAULT_OPERATING_CONTRACT, name\)\}\\n\$\{VEDA_TURN_RULES\}`;/);

console.log("veda-open-after-test-data: ok");
