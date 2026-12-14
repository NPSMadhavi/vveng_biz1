// node --import tsx artifacts/api-server/src/lib/__tests__/ai-agent-agent-eval/run-eval.mjs
import assert from "node:assert/strict";
import { goalFromTurn } from "../../ai-agent-goal.ts";
import { checkConfirmation, clearConfirmation } from "../../ai-agent-confirm-gate.ts";
import { filterMemoryHitsForQuery } from "../../ai-agent-memory-vectors.ts";
import { verifyTaskOutcome } from "../../ai-agent-verify.ts";
import { observeToolResult } from "../../ai-agent-observe.ts";
import { validateErpToolResult } from "../../ai-agent-tool-result.ts";
import { isUiApplyToApp, isUiPreviewApply } from "../../ai-agent-ui-intent.ts";
import { EVAL_FIXTURES } from "./fixtures.ts";

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL ${name}:`, err instanceof Error ? err.message : err);
  }
}

console.log("veda-agent-eval");

// Code no longer works out what the user meant: every utterance reaches the model as heard.
// The recorded goal carries the words only, never an intent, slot or canned clarification.
for (const fix of EVAL_FIXTURES) {
  check(fix.id, () => {
    const goal = goalFromTurn(fix.utterance);
    assert.equal(goal.objective, fix.utterance.trim().slice(0, 240));
    assert.equal(goal.intent, "unclear");
    assert.equal(goal.needsClarification, false, "code must not ask on the model's behalf");
    assert.deepEqual(goal.slots, {});
    assert.equal(goal.clarificationAsk, undefined);
  });
}

check("memory-anti-contamination-assets", () => {
  const hits = filterMemoryHitsForQuery("what assets do we have", [
    {
      id: 1,
      content: "USER: show madhavi profile\nASSISTANT: Madhavi is in HR.",
      summary: "show madhavi profile",
      path: "/employees",
      tools: ["searchEmployees"],
      score: 0.9,
      kind: "turn",
    },
    {
      id: 2,
      content: "USER: list assets\nASSISTANT: 3 assets.",
      summary: "list assets",
      path: "/assets",
      tools: ["listRecords"],
      score: 0.7,
      kind: "command_success",
    },
  ]);
  assert.equal(hits.length, 1);
  assert.match(hits[0].content, /assets/i);
  assert.doesNotMatch(hits[0].content, /madhavi/i);
});

check("verify-data-query-requires-tools", () => {
  const goal = goalFromTurn("how many assets");
  const bad = verifyTaskOutcome({
    goal,
    observations: [],
    spoken: "There are 12 assets.",
  });
  assert.equal(bad.verified, false);
  const good = verifyTaskOutcome({
    goal,
    observations: [observeToolResult("countRecords", { count: 12 })],
    spoken: "There are 12 assets.",
  });
  assert.equal(good.verified, true);
});

check("verify-partial-and-not-enabled", () => {
  const goal = goalFromTurn("fill dummy data in all modules");
  const hidden = observeToolResult("navigateTo", { denied: true, error: "Inventory isn't enabled for this company's setup" });
  const partly = verifyTaskOutcome({
    goal,
    observations: [observeToolResult("submitCurrentForm", { ok: true }), hidden],
    spoken: "Saved the project; Inventory isn't enabled.",
  });
  assert.equal(partly.verified, false);
  assert.match(partly.claim, /^Partly done — navigateTo module not enabled/);
  const onlyHidden = verifyTaskOutcome({ goal, observations: [hidden], spoken: "Inventory isn't enabled." });
  assert.equal(onlyHidden.claim, "Module not enabled for this company");
  const role = verifyTaskOutcome({
    goal,
    observations: [observeToolResult("navigateTo", { denied: true, error: "You don't have access to Payroll" })],
    spoken: "No access.",
  });
  assert.equal(role.claim, "Blocked by permissions");
});

check("erp-result-validator-confirm", () => {
  const v = validateErpToolResult("voidInvoice", { needsConfirmation: true, message: "confirm?" });
  assert.equal(v.ok, false);
  assert.equal(v.needsConfirmation, true);
});

check("ui-apply-to-app-intent", () => {
  assert.equal(isUiPreviewApply("apply"), true);
  assert.equal(isUiApplyToApp("apply to app"), true);
  assert.equal(isUiPreviewApply("apply to app"), false);
});

check("confirm-gate-refuses-first-call-in-a-turn", () => {
  const scope = { companyId: 1, userId: 1, sessionId: "eval-gate-1" };
  clearConfirmation(scope);
  const first = checkConfirmation(scope, "submitCurrentForm", "turn-1");
  assert.equal(first.allowed, false);
  assert.equal(first.refusal.reason, "needs_confirmation");
  // Calling it again in the same turn (no user reply in between) is still refused.
  assert.equal(checkConfirmation(scope, "submitCurrentForm", "turn-1").allowed, false);
});

check("confirm-gate-allows-after-the-user-answered", () => {
  const scope = { companyId: 1, userId: 1, sessionId: "eval-gate-2" };
  clearConfirmation(scope);
  checkConfirmation(scope, "submitCurrentForm", "turn-1");
  assert.equal(checkConfirmation(scope, "submitCurrentForm", "turn-2").allowed, true);
  // Used up: the next save asks again.
  assert.equal(checkConfirmation(scope, "submitCurrentForm", "turn-3").allowed, false);
});

check("confirm-gate-is-per-tool-and-expires", () => {
  const scope = { companyId: 1, userId: 1, sessionId: "eval-gate-3" };
  clearConfirmation(scope);
  checkConfirmation(scope, "voidInvoice", "turn-1");
  assert.equal(checkConfirmation(scope, "submitCurrentForm", "turn-2").allowed, false, "a different tool needs its own yes");
  const t0 = Date.now();
  checkConfirmation(scope, "sendDocumentEmail", "turn-3", t0);
  assert.equal(checkConfirmation(scope, "sendDocumentEmail", "turn-4", t0 + 11 * 60_000).allowed, false, "stale confirmation");
});

console.log(`\nveda-agent-eval: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
