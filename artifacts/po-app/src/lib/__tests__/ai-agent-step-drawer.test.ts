/**
 * The "Completed N steps" list: collapsed until clicked, specific lines, no identical lines stacked.
 * Run: npx tsx src/lib/__tests__/veda-step-drawer.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { completedStepsSummary, groupedSteps, liveStepStatus, stepText } from "../ai-agent-tool-steps.ts";

// From the screenshot: Clicking, then "Working on the page" three times.
const tools = ["clickUiControl", "pageAction", "pageAction", "pageAction"];
// With the server's lines: each step says what it did.
const labels = ['Clicking "Import"', "Loading sample CSV", "Importing staged rows", "Exporting to Excel"];
assert.deepEqual(groupedSteps(tools, labels).map((s) => s.text), labels);
assert.equal(completedStepsSummary(tools.length), "Completed 4 steps");

// Without them (an older server), the three identical lines show once, counted.
const plain = groupedSteps(tools, undefined).map((s) => s.text);
assert.equal(plain.length, 2);
assert.equal(plain[1], "Using the page's Import / Export (×3)");
assert.doesNotMatch(plain.join("|"), /Working on the page/);
assert.equal(plain[0], "Clicking a button");

// Repeats only fold when next to each other; a different step in between keeps both.
assert.deepEqual(
  groupedSteps(["getScreenState", "getScreenState", "fillCurrentForm", "getScreenState"], ["Reading the screen", "Reading the screen", "Filling 6 form fields", "Reading the screen"]).map((s) => s.text),
  ["Reading the screen (×2)", "Filling 6 form fields", "Reading the screen"],
);
// A missing label (older events) falls back to the tool's wording.
assert.equal(stepText("submitCurrentForm", ""), "Saving");
assert.equal(liveStepStatus(tools, {}, labels), "Exporting to Excel…");
assert.equal(liveStepStatus(["getScreenState"], {}, undefined), "Checking screen…");

// The drawer starts collapsed: only a click adds the message to the open set, nothing opens it by itself.
const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /const \[expandedSteps, setExpandedSteps\] = useState<Set<string>>\(\(\) => new Set\(\)\);/);
assert.equal((panel.match(/setExpandedSteps\(/g) || []).length, 1, "only toggleSteps changes it");
assert.match(panel, /onClick=\{\(\) => toggleSteps\(msg\.id\)\}/);
assert.match(panel, /\{expandedSteps\.has\(msg\.id\) && \(/);
assert.match(panel, /groupedSteps\(msg\.toolCalls, msg\.stepLabels, TOOL_LABELS\)/);
assert.match(panel, /onTool\(ev\.name, typeof ev\.label === "string" \? ev\.label : undefined\)/);

console.log("veda-step-drawer: ok");
