/**
 * "Open Balance Sheet and check if total assets match total liabilities and equity": the page marks
 * its totals as figures, so the assistant reads them from the screen (getScreenState metrics) and
 * compares them itself instead of asking the user what the page shows.
 * Run from artifacts/po-app: npx tsx src/lib/__tests__/ai-agent-balance-sheet-figures.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { visibleMetrics } from "../ai-agent-screen-report";

// ── 1. The page marks both totals (and each subtotal) with their shown value ──
const page = readFileSync(new URL("../../pages/accounting/balance-sheet.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
for (const label of ["Total Assets", "Total Equity & Liabilities"]) {
  const at = page.indexOf(`data-veda-metric="${label}"`);
  assert.ok(at > 0, `${label} is marked`);
  assert.ok(page.slice(at, at + 400).includes("data-veda-metric-value"), `${label} marks its value`);
}
assert.ok(page.includes("data-veda-metric={subtotalLabel}"), "section subtotals (Total Current Assets…) are marked");
assert.ok(page.includes("data-veda-metric={label}"), "Total Equity is marked");
assert.ok(page.includes(`data-veda-metric="Difference (Assets minus Equity & Liabilities)"`), "an imbalance is marked");

// ── 2. Reading the screen returns them, the way getScreenState does ──
// A minimal DOM: the marked rows as the page renders them.
type Fake = { dataset: Record<string, string>; textContent: string; children: Fake[]; hidden?: boolean };
const el = (dataset: Record<string, string>, textContent: string, children: Fake[] = [], hidden = false): Fake =>
  ({ dataset, textContent, children, hidden });
function wrap(f: Fake): any {
  return {
    dataset: f.dataset,
    textContent: f.textContent,
    closest: () => null,
    getBoundingClientRect: () => (f.hidden ? { width: 0, height: 0 } : { width: 300, height: 20 }),
    querySelector: (sel: string) => {
      const hit = f.children.find((c) => sel === "[data-veda-metric-value]" && "vedaMetricValue" in c.dataset);
      return hit ? wrap(hit) : null;
    },
  };
}
const rows = [
  el({ vedaMetric: "Total Current Assets" }, "Total Current Assets 45,430.00", [el({ vedaMetricValue: "" }, "45,430.00")]),
  el({ vedaMetric: "Total Assets" }, "Total Assets 125,430.00", [el({ vedaMetricValue: "" }, "125,430.00")]),
  el({ vedaMetric: "Total Equity" }, "Total Equity 80,000.00", [el({ vedaMetricValue: "" }, "80,000.00")]),
  el({ vedaMetric: "Total Equity & Liabilities" }, "Total Equity & Liabilities 125,430.00", [el({ vedaMetricValue: "" }, "125,430.00")]),
  el({ vedaMetric: "Hidden" }, "1", [], true),
];
const root: any = { querySelectorAll: (sel: string) => (sel === "[data-veda-metric]" ? rows.map(wrap) : []) };
const figures = visibleMetrics(root);
const byLabel = Object.fromEntries(figures.map((m) => [m.label, m.value]));
assert.equal(byLabel["Total Assets"], "125,430.00");
assert.equal(byLabel["Total Equity & Liabilities"], "125,430.00");
assert.equal(byLabel["Total Current Assets"], "45,430.00");
assert.equal(byLabel["Hidden"], undefined, "only what is visible");
// Both totals are there, so the comparison needs nothing from the user.
assert.equal(byLabel["Total Assets"], byLabel["Total Equity & Liabilities"]);

console.log("ai-agent-balance-sheet-figures: ok");
