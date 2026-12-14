import assert from "node:assert/strict";
import {
  bargeInCutPlan,
  bargeInDelivery,
  MIC_CONSTRAINTS,
  canTransitionVoice,
  transitionVoice,
  vadConfigForSensitivity,
  DEFAULT_VAD,
  evaluateVadFrame,
  TtsTurnTracker,
  ResponseGenerationGuard,
  VoiceStateMachine,
  resetVoiceEngineForTests,
  getVoiceMetrics,
  getMicStats,
  recordVoiceMetric,
} from "../ai-agent-voice-engine.ts";
import { voiceStateLabel, shouldAcceptTranscript } from "../ai-agent-voice.ts";

resetVoiceEngineForTests();

// ── State machine ──────────────────────────────────────────────────────────
assert.equal(canTransitionVoice("speaking", "interrupted"), true);
assert.equal(canTransitionVoice("idle", "interrupted"), false);
assert.equal(transitionVoice("speaking", "interrupted"), "interrupted");
assert.equal(transitionVoice("idle", "interrupted"), "idle");
assert.equal(canTransitionVoice("interrupted", "listening"), true);
assert.equal(canTransitionVoice("processing", "speaking"), true);
assert.equal(canTransitionVoice("error", "listening"), true);
assert.equal(canTransitionVoice("error", "speaking"), false);

const sm = new VoiceStateMachine();
assert.equal(sm.state, "idle");
assert.equal(sm.transition("listening"), "listening");
assert.equal(sm.transition("speech_detected"), "speech_detected");
assert.equal(sm.transition("transcribing"), "transcribing");
assert.equal(sm.transition("processing"), "processing");
assert.equal(sm.transition("speaking"), "speaking");
assert.equal(sm.transition("interrupted"), "interrupted");
assert.equal(sm.transition("listening"), "listening");
// Invalid from listening → then force recovery path
assert.equal(sm.transition("error"), "error");
assert.equal(sm.transition("idle"), "idle");

assert.equal(voiceStateLabel("speech_detected"), "Hearing you…");
assert.equal(voiceStateLabel("transcribing"), "Transcribing…");
assert.equal(voiceStateLabel("interrupted"), "Interrupted");

// ── VAD sensitivity curve ──────────────────────────────────────────────────
const sensitive = vadConfigForSensitivity(2);
assert.ok(sensitive.onsetRms < DEFAULT_VAD.onsetRms);
const dull = vadConfigForSensitivity(0.5);
assert.ok(dull.onsetRms > DEFAULT_VAD.onsetRms);
for (const s of [0.4, 0.6, 0.8, 1.0, 1.2, 1.5, 2.0, 2.5]) {
  const cfg = vadConfigForSensitivity(s);
  assert.ok(cfg.onsetRms >= 0.005);
  assert.ok(cfg.onsetHoldMs >= 50);
}

// ── VAD onset / silence (mocked RMS frames) ────────────────────────────────
{
  const cfg = { ...DEFAULT_VAD, onsetRms: 0.02, onsetHoldMs: 100, echoGuardMs: 50, silenceMs: 200 };
  let st = { speechStartedAt: 0, firedOnset: false, lastLoudAt: 0, heard: false };
  const t0 = 1_000_000;
  // During echo guard — no onset
  let r = evaluateVadFrame(st, 0.05, t0 + 10, cfg, t0);
  assert.equal(r.onset, false);
  st = r.state;
  // Loud but not held long enough
  r = evaluateVadFrame(st, 0.05, t0 + 60, cfg, t0);
  assert.equal(r.onset, false);
  st = r.state;
  // Held past onsetHoldMs
  r = evaluateVadFrame(st, 0.05, t0 + 170, cfg, t0);
  assert.equal(r.onset, true);
  st = r.state;
  // Quiet long enough → silence end
  r = evaluateVadFrame(st, 0.001, t0 + 400, cfg, t0);
  assert.equal(r.silenceEnd, true);
}

// Noise below threshold should never fire
{
  const cfg = { ...DEFAULT_VAD, onsetRms: 0.02, onsetHoldMs: 50, echoGuardMs: 0, silenceMs: 200 };
  let st = { speechStartedAt: 0, firedOnset: false, lastLoudAt: 0, heard: false };
  const t0 = 2_000_000;
  for (let i = 0; i < 20; i++) {
    const r = evaluateVadFrame(st, 0.005, t0 + i * 20, cfg, t0);
    assert.equal(r.onset, false);
    st = r.state;
  }
}

// Quiet speech just above threshold with hold
{
  const cfg = { ...DEFAULT_VAD, onsetRms: 0.015, onsetHoldMs: 80, echoGuardMs: 0, silenceMs: 300 };
  let st = { speechStartedAt: 0, firedOnset: false, lastLoudAt: 0, heard: false };
  const t0 = 3_000_000;
  let onsetAt = -1;
  for (let i = 0; i < 10; i++) {
    const now = t0 + i * 30;
    const r = evaluateVadFrame(st, 0.016, now, cfg, t0);
    if (r.onset) onsetAt = now - t0;
    st = r.state;
  }
  assert.ok(onsetAt >= 80, `quiet speech onset latency ${onsetAt}`);
}

// ── TTS turn invalidation (barge-in) ───────────────────────────────────────
{
  const tts = new TtsTurnTracker();
  const a = tts.next();
  assert.equal(tts.isStale(a), false);
  tts.invalidate(); // barge-in
  assert.equal(tts.isStale(a), true);
  const b = tts.next();
  assert.equal(tts.isStale(b), false);
  // Rapid consecutive invalidations
  tts.invalidate();
  tts.invalidate();
  assert.equal(tts.isStale(b), true);
}

// ── Stale response rejection + duplicate submit ────────────────────────────
{
  const g = new ResponseGenerationGuard();
  const id1 = g.begin();
  assert.equal(g.isCurrent(id1), true);
  g.invalidate();
  assert.equal(g.isCurrent(id1), false);
  const id2 = g.begin();
  assert.equal(g.isCurrent(id2), true);

  assert.equal(g.allowSubmit("open invoices"), true);
  assert.equal(g.allowSubmit("open invoices"), false); // duplicate within window
  assert.equal(g.allowSubmit("show assets"), true);
}

// ── Transcript dedupe ──────────────────────────────────────────────────────
assert.equal(shouldAcceptTranscript("open invoices", null), true);
assert.equal(shouldAcceptTranscript("open invoices", { text: "open invoices", at: Date.now() - 100 }), false);
assert.equal(shouldAcceptTranscript("open invoices", { text: "open invoices", at: Date.now() - 5000 }), true);
assert.equal(shouldAcceptTranscript("", null), false);

// ── Metrics buffer ─────────────────────────────────────────────────────────
resetVoiceEngineForTests();
recordVoiceMetric({ kind: "vad_onset", ms: 120 });
recordVoiceMetric({ kind: "barge_in_stop", ms: 80 });
recordVoiceMetric({ kind: "stt_start" });
recordVoiceMetric({ kind: "stt_end", ms: 400 });
const metrics = getVoiceMetrics();
assert.ok(metrics.some((m) => m.kind === "vad_onset"));
assert.ok(metrics.some((m) => m.kind === "barge_in_stop"));
assert.deepEqual(getMicStats().acquireCount, 0);

// ── Listening recovery path (state) ────────────────────────────────────────
{
  const m = new VoiceStateMachine();
  m.force("speaking");
  assert.equal(m.transition("interrupted"), "interrupted");
  assert.equal(m.transition("listening"), "listening");
  m.force("error");
  assert.equal(m.transition("listening"), "listening");
}

// Barge-in: she stops talking and the request is cancelled at once (no speaker check).
assert.deepEqual(bargeInCutPlan(), { stopSpeechNow: true, cancelRequestNow: true });
// The words captured after a cut are delivered even though the cut cancelled the turn
// (regression: they were dropped because the turn's signal was aborted).
assert.equal(bargeInDelivery({ cut: true, heard: "open invoices", alreadyHandled: false }), "deliver");
assert.equal(bargeInDelivery({ cut: true, heard: "", alreadyHandled: false }), "ignore"); // not the user's voice
assert.equal(bargeInDelivery({ cut: false, heard: "open invoices", alreadyHandled: false }), "ignore");
assert.equal(bargeInDelivery({ cut: true, heard: "open invoices", alreadyHandled: true }), "ignore");
// The microphone stays echo-cancelled while she speaks, so her own voice does not cut her off.
const audio = MIC_CONSTRAINTS.audio as MediaTrackConstraints;
assert.equal(audio.echoCancellation, true);
assert.equal(audio.noiseSuppression, true);
assert.equal(audio.autoGainControl, true);

console.log("veda-voice-engine tests passed");
