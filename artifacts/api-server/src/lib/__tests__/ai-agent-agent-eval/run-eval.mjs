// node --import tsx artifacts/api-server/src/lib/__tests__/ai-agent-agent-eval/run-eval.mjs
import assert from "node:assert/strict";
import { classifyIntent } from "../../ai-agent-agent-route.ts";
import { parseGoalHeuristic } from "../../ai-agent-goal.ts";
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

console.log("ai-agent-agent-eval");

for (const fix of EVAL_FIXTURES) {
  check(fix.id, () => {
    const intent = classifyIntent(fix.utterance);
    const goal = parseGoalHeuristic(fix.utterance);
    if (fix.expect.intentHint) {
      assert.equal(intent, fix.expect.intentHint, `intent want ${fix.expect.intentHint} got ${intent}`);
    }
    if (fix.expect.skillHint) {
      assert.equal(goal.skill, fix.expect.skillHint, `skill want ${fix.expect.skillHint} got ${goal.skill}`);
    }
    if (fix.expect.needsClarification === true) {
      assert.equal(goal.needsClarification, true, "expected clarification");
    }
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
  const goal = parseGoalHeuristic("how many assets");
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

check("ui-design-detected-but-not-erp-skill-for-product", () => {
  const intent = classifyIntent("create a new product");
  assert.notEqual(intent, "ui_design");
  assert.equal(classifyIntent("create a modern inventory dashboard"), "ui_design");
});

console.log(`\nveda-agent-eval: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
