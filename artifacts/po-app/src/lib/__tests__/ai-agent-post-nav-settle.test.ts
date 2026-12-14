/** After opening a page, wait for its data before reporting it. Run: npx tsx src/lib/__tests__/veda-post-nav-settle.test.ts */
import assert from "node:assert/strict";
import { settle } from "../ai-agent-screen-report.ts";

// A fake clock: sleep moves time on, nothing really waits.
function clock() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => { t += ms; } };
}

// Dashboard: heading shows at once, cards read 0.00 while their requests are open, then fill in.
{
  const c = clock();
  const page = (t: number) => t < 700
    ? { sig: "Dashboard|S$0.00", busy: true, value: "S$0.00" }
    : { sig: "Dashboard|S$487,841.50", busy: false, value: "S$487,841.50" };
  const out = await settle({ ...c, maxMs: 2000, quietMs: 250, sample: () => page(c.now()) });
  assert.equal(out.value, "S$487,841.50", "reports the loaded figure, not the empty card");
  assert.equal(out.settled, true);
  assert.ok(c.now() >= 950 && c.now() < 2000, `waited for the load and a quiet spell (${c.now()} ms)`);
}

// Not busy but the numbers still change (no spinner on the page): waits for them to stop changing.
{
  const c = clock();
  const page = (t: number) => ({ sig: t < 500 ? `cards ${Math.floor(t / 100)}` : "cards final", busy: false, value: t < 500 ? "partial" : "final" });
  const out = await settle({ ...c, maxMs: 2000, quietMs: 250, sample: () => page(c.now()) });
  assert.equal(out.value, "final");
}

// A page that is already loaded is reported quickly (no fixed wait).
{
  const c = clock();
  const out = await settle({ ...c, maxMs: 2000, quietMs: 250, sample: () => ({ sig: "Invoices", busy: false, value: "ok" }) });
  assert.equal(out.settled, true);
  assert.ok(c.now() <= 500, `quick when nothing is loading (${c.now()} ms)`);
}

// Still loading at the limit: stops at about maxMs and says it did not settle (the report is
// then marked loading and the browser reports again when it finishes).
{
  const c = clock();
  const out = await settle({ ...c, maxMs: 2000, quietMs: 250, sample: () => ({ sig: "Dashboard", busy: true, value: "S$0.00" }) });
  assert.equal(out.settled, false);
  assert.ok(c.now() >= 2000 && c.now() < 2200, `bounded wait (${c.now()} ms)`);
}

console.log("veda-post-nav-settle: all passed");
