/** Why the last request stopped. Run: npx tsx src/lib/__tests__/veda-stop-reason.test.ts */
import assert from "node:assert/strict";
import { explainStop, isWhyQuestion, lastStopReason, saveStopReason, stopReasonFor } from "../ai-agent-stop-reason.ts";

const t0 = 5_000_000;

// A clean turn leaves nothing to explain (and clears an older reason).
assert.equal(stopReasonFor("create a project", "completed", [{ tool: "openForm", ok: true }, { tool: "submitCurrentForm", ok: true }], t0), null);

// A failed try that a later try of the same tool fixed is not a reason.
assert.equal(stopReasonFor("pick vendor", "completed", [
  { tool: "pickOption", ok: false, error: "no match" }, { tool: "pickOption", ok: true },
], t0), null);

// Out of steps: says so, lists what was done, offers to continue.
const limit = stopReasonFor("fill dummy data in all modules", "partial", [
  { tool: "navigateTo", ok: true }, { tool: "fillCurrentForm", ok: true }, { tool: "submitCurrentForm", ok: true },
], t0)!;
assert.equal(limit.kind, "step_limit");
const limitText = explainStop(limit);
assert.match(limitText, /more steps than I can take/);
assert.match(limitText, /Done before that: open the page, fill the form, save the form/);
assert.match(limitText, /continue/);

// A module the company has hidden is not the user's role.
const hidden = stopReasonFor("add inventory item", "completed", [
  { tool: "navigateTo", ok: false, denied: true, error: "Inventory isn't enabled for this company's setup" },
], t0)!;
assert.equal(hidden.kind, "not_enabled");
assert.match(explainStop(hidden), /isn't enabled for this company's setup/);

const role = stopReasonFor("open payroll", "completed", [
  { tool: "navigateTo", ok: false, denied: true, error: "You don't have access to Payroll" },
], t0)!;
assert.equal(role.kind, "permission");
assert.match(explainStop(role), /Not done: open the page \(You don't have access to Payroll\)/);

const broke = stopReasonFor("save", "completed", [{ tool: "submitCurrentForm", ok: false, error: "Name is required" }], t0)!;
assert.equal(broke.kind, "tool_error");
assert.equal(stopReasonFor("x", "failed", [], t0)!.kind, "no_result");

// Kept in the session for 30 minutes.
const session: Record<string, unknown> = {};
saveStopReason(session, limit);
assert.equal(lastStopReason(session, t0 + 60_000)?.kind, "step_limit");
assert.equal(lastStopReason(session, t0 + 31 * 60_000), null);
saveStopReason(session, null);
assert.equal(lastStopReason(session, t0 + 1_000), null);

// "Why" follow-ups, and questions that are not about the last stop.
for (const q of ["why?", "Why not", "what happened", "What went wrong?", "why did you stop", "why didn't you save it",
  "so why couldn't you finish", "what stopped it", "why was it blocked"]) {
  assert.equal(isWhyQuestion(q), true, q);
}
for (const q of ["why is revenue down this month", "why did you choose vendor 4", "what happened to invoice 12 last year in the system report", "create a project", ""]) {
  assert.equal(isWhyQuestion(q), false, q);
}

console.log("veda-stop-reason: ok");
