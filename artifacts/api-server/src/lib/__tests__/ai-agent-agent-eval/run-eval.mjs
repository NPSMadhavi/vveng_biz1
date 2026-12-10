// npx tsx artifacts/api-server/src/lib/__tests__/ai-agent-agent-eval/run-eval.mjs
import assert from "node:assert/strict";
import { createTurnState, isToolConsequential } from "../../ai-agent-goal.ts";
import { filterMemoryHitsForQuery } from "../../ai-agent-memory-vectors.ts";
import { verifyStructuredOutcome } from "../../ai-agent-verify.ts";
import { observeToolResult } from "../../ai-agent-observe.ts";
import { validateErpToolResult } from "../../ai-agent-tool-result.ts";
import { buildRegistry } from "../../ai-agent-tool-registry.ts";
import { validateFieldValue } from "../../../../../po-app/src/lib/ai-agent-field-value.ts";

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

check("turn-state-no-regex-intent-routing", () => {
  const s = createTurnState({
    userText: "come back to pairol page",
    companyId: 26,
    userId: 1,
    currentPath: "/payroll/new",
  });
  assert.equal(s.objective, "come back to pairol page");
  assert.equal("intent" in s, false);
  assert.equal("skill" in s, false);
});

check("structured-field-validation-rejects-unrelated-utterance-in-number-field", () => {
  const r = validateFieldValue("baseSalary", "come back to pairol page", "Base Salary", "number");
  assert.equal(r.ok, false);
  assert.equal(r.expectedType, "number");
  assert.equal(r.reason, "expected_number");
  // Never emits canned user-facing prose ("needs a number, like 5000")
  assert.equal(/\d{3,}|like\s+5000/i.test(r.reason), false);
});

check("structured-field-validation-rejects-invalid-option-without-canned-reply", () => {
  const r = validateFieldValue(
    "gender",
    "can I changed gender to mail",
    "Gender",
    "select",
    ["Male", "Female"],
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "invalid_option");
  assert.deepEqual(r.validOptions, ["Male", "Female"]);
});

check("structured-field-validation-accepts-exact-option", () => {
  const r = validateFieldValue("gender", "male", "Gender", "select", ["Male", "Female"]);
  assert.equal(r.ok, true);
  assert.equal(r.value, "Male");
});

check("save-form-is-always-consequential-confirmation-gated", () => {
  const reg = buildRegistry([
    { type: "function", function: { name: "save_form", parameters: { type: "object", properties: {} } } },
    { type: "function", function: { name: "submitCurrentForm", parameters: { type: "object", properties: {} } } },
    { type: "function", function: { name: "get_screen_state", parameters: { type: "object", properties: {} } } },
  ]);
  assert.equal(isToolConsequential(reg.get("save_form")), true);
  assert.equal(isToolConsequential(reg.get("submitCurrentForm")), true);
  assert.equal(isToolConsequential(reg.get("get_screen_state")), false);
});

check("memory-vector-similarity-threshold-no-keyword-blacklist", () => {
  const hits = filterMemoryHitsForQuery("what assets do we have", [
    {
      id: 1,
      content: "USER: low score\nASSISTANT: skip",
      summary: "low",
      path: "/employees",
      tools: ["searchEmployees"],
      score: 0.1,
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
});

check("verify-structured-outcome-empty-response-and-grounded-data", () => {
  const bad = verifyStructuredOutcome({
    observations: [],
    spoken: "",
    companyId: 9,
    semanticRelevance: true,
  });
  assert.equal(bad.verified, false);
  const good = verifyStructuredOutcome({
    observations: [observeToolResult("countRecords", { entity: "assets", count: 12 }, { entity: "assets" }, 9)],
    spoken: "There are 12 assets.",
    companyId: 9,
    semanticRelevance: true,
  });
  assert.equal(good.verified, true);
});

function financeObservation(metric, value, label, options = {}) {
  const from = options.from || "2026-01-01";
  const to = options.to || "2026-12-31";
  const result = {
    metric: options.resultMetric || metric,
    label,
    value,
    currency: options.currency || "SGD",
    unit: options.unit || options.currency || "SGD",
    from,
    to,
    period: `${from} to ${to}`,
    ...(options.income !== undefined ? { income: options.income } : {}),
    ...(options.expenses !== undefined ? { expenses: options.expenses } : {}),
  };
  return {
    tool: "getFinancialStats",
    ok: true,
    args: { metric, period: options.period || "this_fy" },
    companyId: options.companyId || 9,
    data: result,
  };
}

function financialAnswer(observation, amount, label) {
  const result = observation.data;
  return `${label}: ${result.currency} ${amount}, ${result.from} to ${result.to}.`;
}

check("financial-total-income-and-expenses", () => {
  const inc = financeObservation("total_income", 19552.5, "total income");
  assert.equal(
    verifyStructuredOutcome({
      observations: [inc],
      spoken: financialAnswer(inc, "19,552.50", "Total income"),
      companyId: 9,
      semanticRelevance: true,
    }).verified,
    true,
  );
  const exp = financeObservation("total_expenses", 10687.13, "total expenses");
  assert.equal(
    verifyStructuredOutcome({
      observations: [exp],
      spoken: financialAnswer(exp, "10,687.13", "Total expenses"),
      companyId: 9,
      semanticRelevance: true,
    }).verified,
    true,
  );
});

check("financial-profit-loss-calculation", () => {
  const observation = financeObservation("profit_loss", 8865.37, "net profit/loss", {
    income: 19552.5,
    expenses: 10687.13,
  });
  assert.equal(
    verifyStructuredOutcome({
      observations: [observation],
      spoken: financialAnswer(observation, "8,865.37", "Net profit"),
      companyId: 9,
      semanticRelevance: true,
    }).verified,
    true,
  );
  const invalid = { ...observation, data: { ...observation.data, value: 8865.0 } };
  assert.equal(
    verifyStructuredOutcome({
      observations: [invalid],
      spoken: financialAnswer(invalid, "8,865.00", "Net profit"),
      companyId: 9,
      semanticRelevance: true,
    }).verified,
    false,
  );
});

check("financial-tenant-isolation-and-semantic-review", () => {
  const selectedIncome = financeObservation("total_income", 100, "total income", { companyId: 9 });
  assert.equal(
    verifyStructuredOutcome({
      observations: [{ ...selectedIncome, companyId: 10 }],
      spoken: financialAnswer(selectedIncome, "100.00", "Total income"),
      companyId: 9,
      semanticRelevance: true,
    }).verified,
    false,
  );
  assert.equal(
    verifyStructuredOutcome({
      observations: [selectedIncome],
      spoken: financialAnswer(selectedIncome, "100.00", "Total income"),
      companyId: 9,
      semanticRelevance: false,
    }).verified,
    false,
  );
});

check("erp-result-validator-confirm", () => {
  const v = validateErpToolResult("voidInvoice", { needsConfirmation: true, message: "confirm?" });
  assert.equal(v.ok, false);
  assert.equal(v.needsConfirmation, true);
});

console.log(`\nveda-agent-eval: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
