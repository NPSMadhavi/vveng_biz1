import assert from "node:assert/strict";
import { decide } from "./gate.mjs";
const run = {
  pages: [{ status: "PASS" }],
  checks: [],
  version: "abc",
  target: "qa",
  start: "4",
};
const history = ["1", "2"].map((end) => ({
  end,
  version: "abc",
  target: "qa",
  eligible: true,
}));
assert.equal(decide(run, history).verdict, "INCOMPLETE");
run.checks = decide(run, []).missing.map((gate) => ({
  gate,
  status: "PASS",
  kind: "workflow",
}));
assert.equal(decide(run, []).verdict, "PENDING");
assert.equal(decide(run, history).verdict, "PASS");
assert.equal(decide({ ...run, version: "other" }, history).streak, 1);
assert.equal(
  decide({ ...run, pages: [{ status: "BLOCKED" }] }, history).verdict,
  "INCOMPLETE",
);
assert.equal(
  decide({ ...run, checks: [...run.checks, { status: "FAIL" }] }, history)
    .verdict,
  "FAIL",
);
assert.equal(decide(run, [...history, { eligible: false }]).streak, 1);
console.log("Missing, failing, changed and consecutive builds checked");
