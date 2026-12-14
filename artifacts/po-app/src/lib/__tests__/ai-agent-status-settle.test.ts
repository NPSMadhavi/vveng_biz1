/**
 * The working bubble and step pills always settle: no spinner left turning after a turn ends.
 * Run with the po-app test runner.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { settledConvState, settleMessage } from "../ai-agent-status-settle.ts";

// ── 1. "processing" with nothing running settles ──
// The screenshot: "✓ Opened Fixed Asset Disposal" + spinner under a finished reply.
assert.equal(settledConvState({ convState: "processing", turnBusy: false, speaking: false, convActive: false }), "idle");
assert.equal(settledConvState({ convState: "processing", turnBusy: false, speaking: false, convActive: true }), "listening");
// Still working or speaking: left alone.
assert.equal(settledConvState({ convState: "processing", turnBusy: true, speaking: false, convActive: true }), null);
assert.equal(settledConvState({ convState: "processing", turnBusy: false, speaking: true, convActive: true }), null);
// Other states are not touched.
for (const st of ["idle", "listening", "speaking", "interrupted", "error"]) {
  assert.equal(settledConvState({ convState: st, turnBusy: false, speaking: false, convActive: true }), null, st);
}

// ── 2. A message whose turn ended is complete (its live step line stops spinning) ──
const live = { id: "asst-1", content: "", toolCalls: ["navigateTo"] };
assert.equal(settleMessage(live, "asst-1").complete, true);
const other = { id: "asst-0", content: "hi", complete: false };
assert.equal(settleMessage(other, "asst-1"), other, "other messages untouched");
const done = { id: "asst-1", content: "ok", complete: true };
assert.equal(settleMessage(done, "asst-1"), done, "already complete: same object");

// ── 3. Wiring in the panel ──
const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
// At the end of every turn (answered, failed or cut off).
assert.match(panel, /releaseSpeakingUi\("turn_complete"\);\s*\/\/[^\n]*\n\s*setMessages\(p => p\.map\(m => settleMessage\(m, aid\)\)\);/);
// On the voice runtime going idle / listening.
assert.match(panel, /: settledConvState\(\{\s*convState: s, turnBusy: inFlightRef\.current,/);
// A watchdog for anything else that leaves it on.
assert.match(panel, /if \(convState !== "processing" \|\| thinking\) return;\s*const timer = window\.setTimeout\(/);
// The live step spinner only shows on an incomplete message.
assert.match(panel, /<Loader2 className="h-2\.5 w-2\.5 animate-spin" \/>\s*\{liveStepStatus\(/);

console.log("veda-status-settle: ok");
