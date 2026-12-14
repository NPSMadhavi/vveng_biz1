/**
 * "fill all data in all pages add some dummy data dont ask … you can save" saved one payroll
 * configuration and said "Anything else?"; "do same for remainig pages" did payroll again.
 * Run: npx tsx src/lib/veda-bulk-fill.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BULK_FILL_TOOL, BULK_STEP_NO_QUESTIONS, BULK_STEP_TOOLS, bulkFillState, bulkFillStepMessage, bulkFillSummary,
  bulkFillTargets, dropAnythingElse, pageName, saveBulkFillState, unfinishedBulkFill, unfinishedBulkFillLine,
} from "./ai-agent-bulk-fill.js";
import { saveAccessIntent, turnPreApproval } from "./ai-agent-save-access.js";
import { AGENT_TOOLS } from "./ai-agent-catalog.js";

const FIRST = "i am assign a task fill all data in all pages add some dummy data dont ask shall isave you can save i am givining perimission for sav";
const NEXT = "do same for remainig pages dont say again after created i will check all pages";

// ── The model decides: a tool it calls from what the user means, not a keyword list ──
const tool = AGENT_TOOLS.find((t: any) => t.function.name === BULK_FILL_TOOL) as any;
assert.ok(tool, "fillAllPagesWithDummyData is offered to the model");
assert.deepEqual(tool.function.parameters.required, ["resume"]);
assert.match(tool.function.description, /all pages, all modules or every form/);
assert.match(tool.function.description, /resume=true/);
assert.ok(BULK_STEP_TOOLS.has("submitCurrentForm") && !BULK_STEP_TOOLS.has("sendDocumentEmail"), "the job approves page saves only");

// ── Permission: "you can save" / "givining perimission" turn save access on; saves run unasked ──
assert.equal(saveAccessIntent(FIRST), "on");
assert.equal(saveAccessIntent("you can save"), "on");
assert.equal(saveAccessIntent("i am giving permission"), "on");
assert.equal(turnPreApproval("t-owner", "save it")("submitCurrentForm"), true);

// ── Every create form once, records before the documents that use them ──
const targets = bulkFillTargets(false);
const keys = targets.map((f) => f.entity);
assert.ok(keys.length >= 20, `every create form (${keys.length})`);
assert.equal(new Set(targets.map((f) => f.path.split("?")[0])).size, targets.length, "Projects and Organizations are one form");
assert.ok(keys.indexOf("customer") < keys.indexOf("invoice"), "customers before invoices");
assert.ok(keys.indexOf("employee") < keys.indexOf("payroll_config"), "employees before payroll");
assert.ok(keys.indexOf("vendor") < keys.indexOf("purchase_order"));
assert.ok(!keys.includes("timesheet"), "manpower-only forms are left out on a trading company");
assert.ok(bulkFillTargets(true).some((f) => f.entity === "timesheet"), "and included for manpower");
assert.equal(pageName(targets[0]), "Customer");

// ── One page's job: open, fill all, save without asking, one line back ──
const step = bulkFillStepMessage(targets[0], 1, targets.length);
assert.match(step, /page 1 of \d+: Customer/);
assert.match(step, /openForm with entity "customer"/);
assert.match(step, /Fill every field/);
assert.match(step, /submitCurrentForm/);
assert.match(step, /do not ask/);
assert.match(step, /No question, no "Anything else"/);

// ── Progress kept on the server per user: "remaining" skips what is done, a new request starts over ──
const owner = `test-${Date.now()}`;
const state = bulkFillState(owner, false);
state.total = 24;
state.done.push("customer", "vendor", "employee", "payroll_config");
state.failed.push({ entity: "asset", label: "Asset", reason: "Category is required" });
saveBulkFillState(owner, state);
assert.deepEqual(bulkFillState(owner, true).done, ["customer", "vendor", "employee", "payroll_config"], "remaining: done pages are skipped");
assert.deepEqual(bulkFillState(owner, true).failed, [], "failed pages are tried again");
assert.deepEqual(bulkFillState(owner, false).done, [], "a new all-pages request starts over");
assert.deepEqual(bulkFillState("someone-else", true).done, [], "another user's run is not theirs");
assert.ok(unfinishedBulkFill(owner), "4 of 24 saved: unfinished");
assert.match(unfinishedBulkFillLine(owner), /saved 4 of 24 \(not saved: Asset\)/);
assert.equal(unfinishedBulkFill(owner, Date.now() + 25 * 60 * 60_000), null, "a day-old run is not continued");
assert.equal(unfinishedBulkFillLine("nobody"), "", "no run: no context line");

// ── Chat of 2026-12-11: "What about remaining pages?" got "I can't". The model is told about the run ──
assert.match(unfinishedBulkFillLine(owner), /fillAllPagesWithDummyData with resume=true/);
assert.match(unfinishedBulkFillLine(owner), /never say it cannot/);
assert.match(BULK_STEP_NO_QUESTIONS, /I said not to ask/);

// ── One short summary at the end ──
assert.equal(bulkFillSummary(state, 24), "Dummy data saved on 4 of 24 pages. Not saved: Asset (Category is required).");
assert.equal(bulkFillSummary({ done: ["customer"], failed: [], at: 0 }, 24), "Dummy data saved on 1 of 24 pages.");
assert.match(bulkFillSummary({ done: ["customer"], failed: [], at: 0 }, 24, true), /^Stopped\..*do the remaining pages/);

// ── "Anything else?" is never tacked on ──
assert.equal(dropAnythingElse("The payroll configuration for Test Employee has been saved. Anything else?"),
  "The payroll configuration for Test Employee has been saved.");
assert.equal(dropAnythingElse("Saved. Is there anything else I can help with?"), "Saved.");
assert.equal(dropAnythingElse("All payroll records for January 2026 have been created with dummy data. Anything else?"),
  "All payroll records for January 2026 have been created with dummy data.");
assert.equal(dropAnythingElse("Anything else?"), "Anything else?", "never empties a reply");
assert.equal(dropAnythingElse("Nothing else is needed on the form."), "Nothing else is needed on the form.");

// ── Wired into the chat turn ──
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.doesNotMatch(route, /asksBulkDummyFill|continuesBulkFill|resumesBulkFill/, "no keyword trigger");
assert.match(route, /if \(call\.name === BULK_FILL_TOOL\) \{/, "the model's tool call starts the job");
assert.match(route, /const bulkFill = bulk\.request !== null;/);
assert.match(route, /const approves = \(name: string\) => name === BULK_FILL_TOOL \? asksToSaveNow\(String\(latestUserText\)\)/,
  "the job runs unasked only when this message says to save, not on save access left on");
assert.match(route, /bulkFillState\(owner, bulk\.request\.resume\)/, "resume comes from the model's call");
assert.match(route, /last\.kind === "ask" && isCurrent\(\)/, "a step that asks is answered with dummy data, not left for the user");
assert.match(route, /unfinishedBulkFillLine\(owner\)/, "the model is told about an unfinished run");
assert.match(route, /for \(const f of todo\)/);
assert.match(route, /st\.tool === "submitCurrentForm" && st\.ok/, "a page counts as done only when its save worked");
assert.match(route, /saveBulkFillState\(owner, state\)/);
assert.match(route, /guardReply\(sanitizeSpokenReply\(dropAnythingElse\(outcome\.text\)\)\)/);

console.log("veda-bulk-fill: all assertions passed");
