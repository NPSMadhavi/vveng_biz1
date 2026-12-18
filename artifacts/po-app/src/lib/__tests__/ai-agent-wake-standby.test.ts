/**
 * Waking her at a normal voice, again and again. Run: npx tsx src/lib/__tests__/veda-wake-standby.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  HUNG_TURN_MS, IDLE_THINKING_MS, WAKE_TAKES_OVER_MS, STALE_BARGE_MS, STALE_SPEAKING_MS,
  sameRequest, standbyRepair, wakeWhileActive, type StandbyState,
} from "../ai-agent-standby-repair.ts";
import { DEFAULT_VAD, evaluateVadFrame, vadConfigForSensitivity } from "../ai-agent-voice-engine.ts";

// ── 1. A normal voice is loud enough ──
// Recording starts at conversational level (was 0.018: only a raised voice started it).
assert.ok(DEFAULT_VAD.onsetRms <= 0.01);
{
  // A normal voice (0.012 RMS) held for a moment fires onset; at the old 0.018 it never did.
  let st = { speechStartedAt: 0, firedOnset: false, lastLoudAt: 0, heard: false };
  let fired = false;
  for (let t = 1000; t <= 1300; t += 20) {
    const r = evaluateVadFrame(st, 0.012, t, DEFAULT_VAD, 0);
    st = r.state;
    fired = fired || r.onset;
  }
  assert.equal(fired, true, "normal speech starts recording");
  let old = { speechStartedAt: 0, firedOnset: false, lastLoudAt: 0, heard: false };
  let oldFired = false;
  for (let t = 1000; t <= 1300; t += 20) {
    const r = evaluateVadFrame(old, 0.012, t, { ...DEFAULT_VAD, onsetRms: 0.018 }, 0);
    old = r.state;
    oldFired = oldFired || r.onset;
  }
  assert.equal(oldFired, false, "the old threshold missed it");
}
assert.ok(vadConfigForSensitivity(2.5).onsetRms >= 0.005, "never so low that room hum triggers it");

// ── 2. Wake and commands are never gated on a voice check (Voice Match removed) ──

// ── 3. Stuck states are undone so the next wake is heard ──
const base: StandbyState = {
  phase: "IDLE", phaseForMs: 0, recDesired: true, recRunning: true, restartPending: false, micHeld: false,
  bargeListenerActive: false, bargeForMs: 0, speechBusy: false, micBlocked: false, turnBusy: false,
};
assert.equal(standbyRepair(base), "none", "healthy standby");
// THINKING after an utterance nobody picked up: the recogniser never restarted.
assert.equal(standbyRepair({ ...base, phase: "THINKING", recRunning: false, phaseForMs: IDLE_THINKING_MS }), "release_thinking");
assert.equal(standbyRepair({ ...base, phase: "THINKING", recRunning: false, phaseForMs: 2000 }), "none", "a turn is about to start");
assert.equal(standbyRepair({ ...base, phase: "THINKING", turnBusy: true, phaseForMs: 60_000 }), "none", "a long turn is left alone");
assert.equal(standbyRepair({ ...base, phase: "THINKING", turnBusy: true, phaseForMs: HUNG_TURN_MS }), "release_thinking", "a hung turn is not");
// SPEAKING with nothing playing, the barge listener left on.
assert.equal(standbyRepair({ ...base, phase: "SPEAKING", phaseForMs: STALE_SPEAKING_MS }), "release_speaking");
assert.equal(standbyRepair({ ...base, phase: "SPEAKING", speechBusy: true, phaseForMs: 30_000 }), "none", "she is talking");
assert.equal(standbyRepair({ ...base, bargeListenerActive: true, bargeForMs: STALE_BARGE_MS, recRunning: false }), "release_barge");
// The recogniser should run but is not, and nothing will restart it.
assert.equal(standbyRepair({ ...base, recRunning: false }), "restart_recognition");
assert.equal(standbyRepair({ ...base, phase: "LISTENING", recRunning: false }), "restart_recognition");
assert.equal(standbyRepair({ ...base, recRunning: false, restartPending: true }), "none");
assert.equal(standbyRepair({ ...base, recRunning: false, micBlocked: true }), "none", "echo tail: it restarts by itself");
assert.equal(standbyRepair({ ...base, recRunning: false, micHeld: true }), "none", "Settings is recording a sample");

// Her name while a conversation is marked active.
assert.equal(wakeWhileActive({ waitingForSpeech: true, turnBusyForMs: 0, speaking: false, quietForMs: 0 }), "ack");
assert.equal(wakeWhileActive({ waitingForSpeech: false, turnBusyForMs: 0, speaking: false, quietForMs: 5000 }), "restart", "a lost loop is restarted");
// Called again while a request waits: she answers (it used to be ignored for two minutes).
assert.equal(wakeWhileActive({ waitingForSpeech: false, turnBusyForMs: 20_000, speaking: false, quietForMs: 20_000 }), "restart", "calling her while a request waits takes over");
assert.equal(wakeWhileActive({ waitingForSpeech: false, turnBusyForMs: WAKE_TAKES_OVER_MS, speaking: false, quietForMs: WAKE_TAKES_OVER_MS }), "restart");
assert.equal(wakeWhileActive({ waitingForSpeech: false, turnBusyForMs: 500, speaking: false, quietForMs: 500 }), "ignore", "a repeat of the same call right after sending is not");
assert.equal(wakeWhileActive({ waitingForSpeech: false, turnBusyForMs: HUNG_TURN_MS, speaking: false, quietForMs: HUNG_TURN_MS }), "restart", "a hung turn is restarted");
assert.equal(wakeWhileActive({ waitingForSpeech: false, turnBusyForMs: 0, speaking: true, quietForMs: 9000 }), "ignore");

// ── Wiring ──
const runtime = readFileSync(new URL("../ai-agent-voice-runtime.ts", import.meta.url), "utf8");
assert.match(runtime, /_supervisor = setInterval\(superviseStandby, 2000\)/);
assert.match(runtime, /export function startVoiceRuntime[\s\S]*?startStandbySupervisor\(\);/);
assert.match(runtime, /export function stopVoiceRuntime\([^)]*\) \{\s*stopStandbySupervisor\(\);/);
assert.match(runtime, /if \(prev !== next\) _phaseAt = Date\.now\(\);/);
const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /const loopGen = \+\+loopGenRef\.current;/);
assert.match(panel, /if \(loopGen === loopGenRef\.current\) \{\s*convActiveRef\.current = false;/, "an old loop's cleanup never ends a newer one");
assert.match(panel, /isTurnBusy: \(\) => inFlightRef\.current \|\| isSpeakingRef\.current/);
assert.match(panel, /const what = wakeWhileActive\(/);
for (const gone of ["assertSpeakerForVoice", "speakerCheckId", "speaker-gate", "voice-match-gate", "voice-sample", "voiceMatchOn", "veda:voice-ignored"]) {
  assert.ok(!panel.includes(gone), `panel no longer uses ${gone}`);
  assert.ok(!runtime.includes(gone), `runtime no longer uses ${gone}`);
}

console.log("veda-wake-standby: ok");

// ── Saying the same request again while it runs lets it finish ──
assert.equal(sameRequest("Open payroll.", "open  payroll"), true);
assert.equal(sameRequest("open payroll", "open project"), false);
assert.equal(sameRequest("", ""), false);
