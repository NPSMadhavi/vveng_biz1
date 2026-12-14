/** Why the last request stopped. Run: npx tsx src/lib/__tests__/veda-stop-reason.test.ts */
import assert from "node:assert/strict";
import { saveStopReason, stopReasonFor } from "../ai-agent-stop-reason.ts";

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
assert.deepEqual(limit.done, ["open the page", "fill the form", "save the form"]);

// A module the company has hidden is not the user's role.
const hidden = stopReasonFor("add inventory item", "completed", [
  { tool: "navigateTo", ok: false, denied: true, error: "Inventory isn't enabled for this company's setup" },
], t0)!;
assert.equal(hidden.kind, "not_enabled");

const role = stopReasonFor("open payroll", "completed", [
  { tool: "navigateTo", ok: false, denied: true, error: "You don't have access to Payroll" },
], t0)!;
assert.equal(role.kind, "permission");

const broke = stopReasonFor("save", "completed", [{ tool: "submitCurrentForm", ok: false, error: "Name is required" }], t0)!;
assert.equal(broke.kind, "tool_error");
assert.equal(stopReasonFor("x", "failed", [], t0)!.kind, "no_result");

// Kept in the session for the model's context.
const session: Record<string, unknown> = {};
saveStopReason(session, limit);
assert.ok(Object.values(session).length === 1);

console.log("veda-stop-reason: ok");
