/** getScreenState right after a page opens. Run: npx tsx src/lib/veda-screen-after-load.test.ts */
import assert from "node:assert/strict";
import { SCREEN_RECHECK_MS, STILL_LOADING_NOTE, sanitizeScreen, screenAfterLoad } from "./ai-agent-screen-check.ts";
import { guardModelText, unavailable } from "./ai-agent-metric-answer.ts";

type S = { path: string; loading?: boolean; metrics?: { label: string; value: string }[] };
const loadingDash: S = { path: "/dashboard", loading: true, metrics: [{ label: "Total Income", value: "S$0.00" }] };
const loadedDash: S = { path: "/dashboard", metrics: [{ label: "Total Income", value: "S$487,841.50" }] };

// Loaded already: read once, no waiting.
{
  let waits = 0;
  const out = await screenAfterLoad(() => loadedDash, async () => { waits++; });
  assert.equal(out, loadedDash);
  assert.equal(waits, 0);
}

// Still loading: waits once (about 800 ms) for the browser's next report, then reads the loaded one.
{
  let current = loadingDash;
  const waited: number[] = [];
  const out = await screenAfterLoad(() => current, async (_since, ms) => { waited.push(ms); current = loadedDash; });
  assert.deepEqual(waited, [SCREEN_RECHECK_MS]);
  assert.equal(SCREEN_RECHECK_MS, 800);
  assert.deepEqual(out, loadedDash);
}

// Still loading after the second look: says so, so the model uses queryMetric instead of 0.00.
{
  let waits = 0;
  const out = await screenAfterLoad(() => loadingDash, async () => { waits++; });
  assert.equal(waits, 1, "retries once only");
  assert.equal((out as any).note, STILL_LOADING_NOTE);
  assert.match(STILL_LOADING_NOTE, /queryMetric/);
}

// The browser's card figures and loading flag survive the server's clean-up.
{
  const s = sanitizeScreen({ path: "/dashboard", title: "Dashboard", formOpen: false, formFields: 0, loading: true,
    metrics: [{ label: "Total Income", value: "S$487,841.50" }, { label: "", value: "x" }, "junk"] })!;
  assert.deepEqual(s.metrics, [{ label: "Total Income", value: "S$487,841.50" }]);
  assert.equal(s.loading, true);
  assert.equal(sanitizeScreen({ path: "/dashboard", loading: "yes" })!.loading, undefined);
}

// A reply read off the loaded cards is grounded by the screen; before, the screen had no figures
// and "SGD 487,841.50" was refused as "I couldn't fetch that right now".
{
  const reply = "Total income for this financial year is SGD 487,841.50.";
  assert.equal(guardModelText(reply, JSON.stringify(sanitizeScreen({ path: "/dashboard", metrics: loadedDash.metrics }))), reply);
  assert.equal(guardModelText(reply, JSON.stringify(sanitizeScreen({ path: "/dashboard" }))), unavailable);
}

console.log("veda-screen-after-load: all passed");
