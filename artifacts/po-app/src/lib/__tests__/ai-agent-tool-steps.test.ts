import assert from "node:assert/strict";
import { completedStepsSummary, liveStepStatus, toolStepLabel, userInitial } from "../ai-agent-tool-steps.ts";

assert.equal(toolStepLabel("getScreenState"), "Checking screen");
assert.equal(toolStepLabel("scrollPage"), "Scrolling");
assert.equal(toolStepLabel("assertVisible"), "Checking the page");
assert.equal(toolStepLabel("searchCustomers", { searchCustomers: "Searching customers" }), "Searching customers");
assert.equal(toolStepLabel("searchPayslips"), "Searching payslips");
assert.equal(toolStepLabel("getGSTReturn"), "Loading GST return");
assert.equal(toolStepLabel("frobnicate"), "Running frobnicate");
assert.equal(toolStepLabel(""), "Working");
for (const t of ["getScreenState", "assertVisible", "pageAction", "searchPayslips", "getGSTReturn"]) {
  assert.ok(!/[a-z][A-Z]/.test(toolStepLabel(t)), `no camelCase shown for ${t}`);
}

assert.equal(liveStepStatus(["getScreenState", "scrollPage"]), "Scrolling…");
assert.equal(liveStepStatus([]), "Working…");
assert.equal(liveStepStatus(undefined), "Working…");

assert.equal(completedStepsSummary(1), "Completed 1 step");
assert.equal(completedStepsSummary(6), "Completed 6 steps");

assert.equal(userInitial("premsai"), "P");
assert.equal(userInitial("  _madhavi"), "M");
assert.equal(userInitial("élodie"), "É");
assert.equal(userInitial(""), "U");
assert.equal(userInitial(null), "U");
assert.equal(userInitial("___"), "U");
console.log("veda-tool-steps: ok");
