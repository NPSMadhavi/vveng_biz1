/**
 * "open Business entities" opens the Business Entities section (not Fixed Asset Disposal), and
 * "why did you open" is answered, not refused or acted on.
 * Run: npx tsx src/lib/veda-business-entities-why.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { instantReply, parseInstantCommand, sectionPages } from "./ai-agent-instant-command.ts";
import { aboutLastActionMessage, ABOUT_LAST_ACTION_BLOCKED, asksAboutLastAction, lastActionFallback } from "./ai-agent-turn-reply.ts";

// The user's menu, as the panel sends it (sidebar order).
const pages = [
  { path: "/assets", label: "Add Asset", group: "Fixed Assets" },
  { path: "/assets/register", label: "Asset Register", group: "Fixed Assets" },
  { path: "/assets/disposal", label: "Asset Disposal", group: "Fixed Assets" },
  { path: "/assets/disposal-report", label: "Asset Disposal Report", group: "Fixed Assets" },
  { path: "/vendors", label: "Vendors", group: "Business Entities" },
  { path: "/customers", label: "Customers", group: "Business Entities" },
  { path: "/address-book", label: "Address Book", group: "Business Entities" },
  { path: "/employees", label: "Employees", group: "Payroll" },
  { path: "/payroll", label: "Payroll Processing", group: "Payroll" },
];

// ── 1. "open Business entities" ──
for (const said of ["open Business entities", "Open business entities.", "go to the business entities page", "open business entity"]) {
  const cmd = parseInstantCommand(said, pages);
  assert.ok(cmd && cmd.kind === "page", said);
  assert.equal(cmd.path, "/vendors", `${said}: the section's first page`);
  assert.notEqual(cmd.path, "/assets/disposal", "never Asset Disposal");
}
const be = parseInstantCommand("open Business entities", pages)!;
assert.equal(instantReply(be), "Opening Vendors in Business Entities. Customers and Address Book are there too.");
assert.deepEqual(sectionPages("business entities", pages)?.pages.map((p) => p.label), ["Vendors", "Customers", "Address Book"]);
// Pages of their own still win over a section of the same name.
assert.equal((parseInstantCommand("open payroll", pages) as any).path, "/payroll");
assert.equal((parseInstantCommand("open customers", pages) as any).path, "/customers");
assert.equal((parseInstantCommand("open asset disposal", pages) as any).path, "/assets/disposal");
assert.equal(parseInstantCommand("open entities of business", pages), null);

// ── 2. "why did you open" is a question about the last turn ──
for (const q of [
  "why did you open", "why did you open asset disposal?", "Why u opened this", "how come you opened that page",
  "why is this page open", "what did you just do", "why this page", "but why did you go there",
]) assert.equal(asksAboutLastAction(q), true, q);
for (const c of [
  "why don't you open payroll", "open business entities", "open why page", "how about opening customers",
  "fill dummy data", "why not open vendors",
]) assert.equal(asksAboutLastAction(c), false, c);

const note = aboutLastActionMessage("why did you open");
assert.match(note, /^why did you open\n\n\(/);
assert.match(note, /Do not call tools that act/);
assert.match(note, /say so plainly and name the page that matches/);
assert.match(ABOUT_LAST_ACTION_BLOCKED, /^Not run:/);
assert.equal(lastActionFallback("open Business entities"),
  'That was for your last request, "open Business entities". If it isn\'t the page you wanted, tell me which one and I\'ll open it.');
assert.doesNotMatch(lastActionFallback("x"), /didn't actually do that/);

// ── 3. Wiring: no "I didn't do that yet", no fresh navigateTo, the waiting question kept ──
const agent = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(agent, /const aboutLastAction = !navTarget && asksAboutLastAction\(question\);/);
assert.match(agent, /if \(blockedOnQuestion\(call\.name\)\) \{/, "engine: acting tools are not run");
assert.match(agent, /if \(blockedOnQuestion\(tc\.function\.name\)\) return/, "fallback: acting tools are not run");
assert.match(agent, /const notChanged = aboutLastAction \? "" : brainMessage\("notChanged"\);/, "no \"I didn't actually do that yet\"");
assert.match(agent, /outcome\.kind === "answer" && !aboutLastAction && !bulkFill && \(/, "no act-now retry");
assert.match(agent, /: aboutLastAction \? aboutLastActionMessage\(String\(latestUserText\)\) : delegatedTurnMessage\(/);
assert.match(agent, /if \(aboutLastAction && pendingRun && !asking\) savePendingBrainRun\(req\.session, pendingRun\);/);

// ── 4. Same rules for every model ──
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /Business Entities is never Asset Disposal/);
assert.match(guidance, /"Why did you open …\?"[^\n]*not a command/);
const prompt = readFileSync(new URL("./ai-agent-system-prompt.ts", import.meta.url), "utf8");
assert.match(prompt, /Business Entities is never Asset Disposal/);

console.log("veda-business-entities-why: ok");

// ── 5. Topic switch after "Upload a statement" ──
{
  const { navigationReply } = await import("./ai-agent-turn-reply.ts");
  const { bareNavigationTarget } = await import("./ai-agent-instant-command.ts");
  assert.equal(bareNavigationTarget("open business entities"), "business entities");
  const repeat = "The file picker should now be open. Please select the statement file from your computer and let me know when it's loaded.";
  assert.equal(navigationReply(repeat, { target: "business entities", openedLabel: "Vendors" }), "Opening Vendors.");
  assert.equal(navigationReply(repeat, { target: "business entities", openedLabel: null }),
    'I couldn\'t find a page called "business entities". Which page did you mean?');
  assert.match(agent, /if \(navTarget\) clearFileWindow\(owner\);/);
  assert.match(agent, /!navTarget && isFileWindowFollowUp\(owner/);
  console.log("veda-business-entities-why (upload switch): ok");
}
