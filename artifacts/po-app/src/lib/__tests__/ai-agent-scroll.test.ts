/** scrollPage targets. Run: npx tsx src/lib/__tests__/veda-scroll.test.ts */
import assert from "node:assert/strict";
import { planScroll, scrollTargetFromText } from "../ai-agent-scroll.ts";

// Sidebar 600 px tall showing 400 px, scrolled down to Fixed Assets (top 200).
let p = planScroll(200, 600, 400, "up");
assert.deepEqual(p, { to: 0, moved: true, atTop: true, atBottom: false });
p = planScroll(0, 600, 400, "up");
assert.equal(p.moved, false, "already at the top");
assert.equal(p.atTop, true);
p = planScroll(0, 600, 400, "down");
assert.equal(p.to, 200);
assert.equal(p.atBottom, true);
assert.equal(planScroll(200, 600, 400, "bottom").moved, false, "already at the bottom");
assert.equal(planScroll(150, 600, 400, "top").to, 0);
// Long page: one step is most of a screen.
p = planScroll(0, 5000, 800, "down");
assert.equal(p.to, 640);
assert.equal(p.atTop || p.atBottom, false);
// Nothing to scroll.
assert.deepEqual(planScroll(0, 300, 400, "down"), { to: 0, moved: false, atTop: true, atBottom: true });

for (const s of ["scroll up from the sidebar", "scroll down the sidebar", "scroll the menu", "scroll the side bar up", "scroll the navigation"]) {
  assert.equal(scrollTargetFromText(s), "sidebar", s);
}
assert.equal(scrollTargetFromText("scroll down in the popup"), "modal");
assert.equal(scrollTargetFromText("scroll down"), null);
assert.equal(scrollTargetFromText("navigate to payroll"), null);
console.log("veda-scroll tests passed");
