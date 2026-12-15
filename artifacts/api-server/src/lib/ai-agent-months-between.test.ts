/** queryMetric byMonth: the months of a period. Run: npx tsx src/lib/ai-agent-months-between.test.ts */
import assert from "node:assert/strict";
process.env.DATABASE_URL ||= "postgres://test:test@localhost:5432/test"; // imported modules need it; never connected
const { monthsBetween } = await import("./ai-agent-data-tools.ts");

const year = monthsBetween("2026-01-01", "2026-12-31");
assert.equal(year.length, 12);
assert.deepEqual(year[1], { month: "2026-02", from: "2026-02-01", to: "2026-02-28" });
assert.deepEqual(year[11], { month: "2026-12", from: "2026-12-01", to: "2026-12-31" });
// A financial year across two calendar years, clipped at both ends.
const fy = monthsBetween("2026-04-15", "2027-03-10");
assert.equal(fy.length, 12);
assert.deepEqual(fy[0], { month: "2026-04", from: "2026-04-15", to: "2026-04-30" });
assert.deepEqual(fy[11], { month: "2027-03", from: "2027-03-01", to: "2027-03-10" });
assert.equal(monthsBetween("2024-02-01", "2024-02-29")[0].to, "2024-02-29");
console.log("veda-months-between: ok");
