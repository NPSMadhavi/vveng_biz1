/** "Read the dashboard": the cards' figures reach getScreenState and pass the amount check. Run: npx tsx src/lib/ai-agent-screen-metrics.test.ts */
import assert from "node:assert/strict";
import { sanitizeMetrics } from "./ai-agent-screen-check.ts";
import { guardModelText, unavailable } from "./ai-agent-metric-answer.ts";

const metrics = sanitizeMetrics([
  { label: "Total Income", value: "SGD 487,841.50" },
  { label: "Total Expenses", value: "SGD 12,300.00" },
  { label: "", value: "SGD 1.00" },
]);
assert.deepEqual(metrics, [
  { label: "Total Income", value: "SGD 487,841.50" },
  { label: "Total Expenses", value: "SGD 12,300.00" },
]);
assert.equal(sanitizeMetrics([]), undefined);

const screen = JSON.stringify({ ok: true, path: "/dashboard", metrics });
const reply = "Total Income is SGD 487,841.50 and Total Expenses are SGD 12,300.00.";
assert.equal(guardModelText(reply, screen), reply);
// Without the cards, the same reply is refused (what happened before).
assert.equal(guardModelText(reply, JSON.stringify({ ok: true, path: "/dashboard" })), unavailable);
console.log("veda-screen-metrics: ok");

// Any page: the text it shows (a detail page, a summary) grounds the amounts read from it.
const detail = JSON.stringify({ ok: true, path: "/projects/12", screen: { visibleRows: [], visibleText: "Project P-012\nBudget\nSGD 25,000.00\nSpent\nSGD 8,450.75" } });
const read = "Budget is SGD 25,000.00 and Spent is SGD 8,450.75.";
assert.equal(guardModelText(read, detail), read);
console.log("veda-screen-metrics (page text): ok");
