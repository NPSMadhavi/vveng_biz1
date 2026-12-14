/**
 * Talking over her works while she is thinking (a slow model such as gpt-oss:20b) and while she
 * is speaking. Run with the po-app test runner.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STALE_BARGE_MS, standbyRepair, type StandbyState } from "../ai-agent-standby-repair.ts";
import { bargeInCutPlan, bargeInDelivery, worthInterruptingThinking } from "../ai-agent-voice-engine.ts";
import { lateTurnEventAllowed } from "../ai-agent-turn-guard.ts";
import { historyForServer, interruptedContent, INTERRUPTED_TURN_MARKER } from "../ai-agent-turn-history.ts";

const base: StandbyState = {
  phase: "THINKING", phaseForMs: 0, recDesired: true, recRunning: false, restartPending: false, micHeld: false,
  bargeListenerActive: true, bargeForMs: 0, speechBusy: false, micBlocked: false, turnBusy: true,
};

// ── 1. Thinking… : the listener stays for as long as the model thinks ──
// The bug: after 8 s with no audio the supervisor released it, the background recogniser took the
// mic, and talking over her did nothing (qwen answered within 8 s; gpt-oss:20b does not).
for (const ms of [STALE_BARGE_MS, 20_000, 60_000]) {
  assert.equal(standbyRepair({ ...base, bargeForMs: ms, phaseForMs: ms }), "none", `thinking ${ms} ms: listener kept`);
}
// No turn running and nothing playing: a leftover listener is still cleaned up.
assert.equal(standbyRepair({ ...base, phase: "IDLE", turnBusy: false, bargeForMs: STALE_BARGE_MS }), "release_barge");

// Words said while she thinks stop the request; fillers do not.
assert.equal(worthInterruptingThinking("open employees instead"), true);
assert.equal(worthInterruptingThinking("stop"), true);
assert.equal(worthInterruptingThinking("wait"), true);
assert.equal(worthInterruptingThinking("okay"), false);
assert.equal(worthInterruptingThinking("hmm"), false);

// ── 2. Speaking… : she stops and the request is cancelled at once ──
assert.equal(standbyRepair({ ...base, phase: "SPEAKING", speechBusy: true, bargeForMs: 30_000 }), "none");
assert.deepEqual(bargeInCutPlan(), { stopSpeechNow: true, cancelRequestNow: true });
assert.equal(bargeInDelivery({ cut: true, heard: "open payroll", alreadyHandled: false }), "deliver");
assert.equal(bargeInDelivery({ cut: true, heard: "open payroll", alreadyHandled: true }), "ignore", "delivered once");

// ── 3. Late packets of the cancelled run are dropped ──
assert.equal(lateTurnEventAllowed({ current: true, aborted: true }), false);
assert.equal(lateTurnEventAllowed({ current: false, aborted: false }), false);
assert.equal(lateTurnEventAllowed({ current: true, aborted: false }), true);

// ── 4. The interrupted marker is recorded once ──
assert.equal(interruptedContent(""), INTERRUPTED_TURN_MARKER);
assert.equal(interruptedContent("Opening Payroll"), `Opening Payroll ${INTERRUPTED_TURN_MARKER}`);
const once = interruptedContent(interruptedContent("Opening Payroll"));
assert.equal(once.split(INTERRUPTED_TURN_MARKER).length - 1, 1, "never twice");
assert.deepEqual(historyForServer([
  { role: "user", content: "fill dummy data" },
  { role: "assistant", content: "", interrupted: true },
  { role: "user", content: "open employees instead" },
]), [
  { role: "user", content: "fill dummy data" },
  { role: "assistant", content: INTERRUPTED_TURN_MARKER },
  { role: "user", content: "open employees instead" },
]);

// ── 5. Wiring in the panel ──
const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
// Voice turns open the listener before any reply arrives (Thinking…).
assert.match(panel, /if \(fromVoice\) speaker\?\.listenNow\(\);/);
// The cut: marker noted, run invalidated, request aborted, Listening shown, at once.
assert.match(panel, /notePreviousInterrupted\(\);\s*isSpeakingRef\.current = false;\s*_isSpeakingTts = false;\s*_responseGen\.invalidate\(\);\s*try \{ abortRef\.current\?\.abort\(\); \} catch \{ \/\* ignore \*\/ \}\s*setConvState\("listening"\);/);
// Her speech stops the moment their words are confirmed.
assert.match(panel, /cancelSpeech\(\{ bargeIn: true \}\);\s*if \(plan\.cancelRequestNow\)/);
const runtime = readFileSync(new URL("../ai-agent-standby-repair.ts", import.meta.url), "utf8");
assert.match(runtime, /!s\.speechBusy && !s\.turnBusy && s\.bargeForMs >= STALE_BARGE_MS/);

console.log("veda-barge-in-thinking: ok");
