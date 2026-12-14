/** Talking over Veda. Run: npx tsx src/lib/__tests__/veda-barge-in.test.ts */
import assert from "node:assert/strict";
import {
  BargeInGate, DEFAULT_BARGE_IN_VAD, evaluateBargeInFrame, newBargeInVadState,
  echoSimilarity, isLikelyEcho, worthInterruptingThinking, INTERRUPTED_MARKER, MIC_CONSTRAINTS,
  sttCutAllowed, repeatsOwnCommand, isSilentReply, speakingWatchdogMs,
} from "../ai-agent-voice-engine.ts";

// Mic stays open with the browser's echo cancellation, noise suppression and gain control.
const audio = MIC_CONSTRAINTS.audio as MediaTrackConstraints;
assert.equal(audio.echoCancellation, true);
assert.equal(audio.noiseSuppression, true);
assert.equal(audio.autoGainControl, true);

// ── Energy onset: ~200 ms of speech clearly above the room (and her leaking voice) ──
function feed(frames: Array<[number, number]>, start = 0) {
  let st = newBargeInVadState();
  const onsets: number[] = [];
  for (const [t, rms] of frames) {
    const r = evaluateBargeInFrame(st, rms, start + t, start);
    st = r.state;
    if (r.onset) onsets.push(t);
  }
  return onsets;
}
const frames = (from: number, to: number, rms: number, step = 16): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  for (let t = from; t < to; t += step) out.push([t, rms]);
  return out;
};
// Room at 0.01 (her voice leaking through echo cancellation), then the user at 0.08 for 400 ms.
let onsets = feed([...frames(0, 800, 0.01), ...frames(800, 1200, 0.08)]);
assert.equal(onsets.length, 1, "one onset for one burst");
assert.ok(onsets[0] >= 800 + DEFAULT_BARGE_IN_VAD.holdMs - 16 && onsets[0] <= 800 + DEFAULT_BARGE_IN_VAD.holdMs + 32, `onset at ${onsets[0]}`);
// A cough: loud for 100 ms only.
assert.equal(feed([...frames(0, 800, 0.01), ...frames(800, 900, 0.2), ...frames(900, 1400, 0.01)]).length, 0, "cough");
// Her own voice steady at 0.03 the whole time: the room level follows it, nothing fires.
assert.equal(feed(frames(0, 3000, 0.03)).length, 0, "steady speaker bleed");
// Loud from the first frame: ignored during the settle guard, then needs to beat the learnt level.
assert.equal(feed(frames(0, 250, 0.08)).length, 0, "inside settle guard");
// Two bursts → two onsets.
onsets = feed([...frames(0, 600, 0.01), ...frames(600, 1000, 0.09), ...frames(1000, 1600, 0.01), ...frames(1600, 2000, 0.09)]);
assert.equal(onsets.length, 2, "two bursts");

// ── Gate: pause at once, stop only on words, resume when none come ──
{
  const g = new BargeInGate(1200, 2);
  assert.equal(g.onset(1000, false), "none", "not speaking: nothing to pause");
  assert.equal(g.onset(1000, true), "hold");
  assert.equal(g.isHeld, true);
  assert.equal(g.onset(1050, true), "none", "already paused");
  assert.equal(g.tick(1500), "none", "still waiting for words");
  assert.equal(g.words(), "cut", "words confirm: stop for good");
  assert.equal(g.isCut, true);
  assert.equal(g.tick(5000), "none");
  assert.equal(g.words(), "none", "cut once");
}
{
  const g = new BargeInGate(1200, 2);
  assert.equal(g.onset(0, true), "hold");
  assert.equal(g.tick(1199), "none");
  assert.equal(g.tick(1200), "resume", "no words: it was not the user");
  assert.equal(g.onset(2000, true), "hold");
  assert.equal(g.tick(3300), "resume");
  assert.equal(g.falseHoldCount, 2);
  assert.equal(g.onset(4000, true), "none", "after two false pauses, energy alone no longer pauses her");
  assert.equal(g.words(), "cut", "words still stop her");
}

// ── Echo filter: her own reply heard back is never an interruption ──
const spoken = "I have opened the Bank Reconciliation page. Pick the CSV in the window that opened.";
assert.equal(isLikelyEcho("opened the bank reconciliation page", spoken), true);
assert.equal(isLikelyEcho("pick the CSV in the window", spoken), true);
assert.equal(isLikelyEcho("page", spoken), true);
assert.equal(isLikelyEcho("stop", spoken), false);
assert.equal(isLikelyEcho("open payroll instead", spoken), false);
assert.equal(isLikelyEcho("create a new invoice for Acme", spoken), false);
assert.equal(isLikelyEcho("anything", ""), false);
assert.ok(echoSimilarity("bank page now", spoken) > 0.6);
assert.equal(echoSimilarity("", spoken), 0);

// ── While she is working (nothing said yet): fillers don't cancel, instructions do ──
for (const w of ["okay", "ok thanks", "hmm", "yes", "thank you", "alright"]) assert.equal(worthInterruptingThinking(w), false, w);
for (const w of ["stop", "wait", "cancel that", "actually open payroll", "open payroll instead", "no", "never mind"]) assert.equal(worthInterruptingThinking(w), true, w);

assert.equal(INTERRUPTED_MARKER, "[Previous response interrupted by user]");

// ── Sustained speech: 250 ms, and the first moments of playback are ignored ──
assert.equal(DEFAULT_BARGE_IN_VAD.holdMs, 250);
// A 150 ms click (speaker start-up transient, a cough) never counts.
assert.deepEqual(feed([...frames(0, 800, 0.01), ...frames(800, 950, 0.2), ...frames(950, 1500, 0.01)]), []);
// Loud output right as playback starts (inside the guard) never counts.
assert.deepEqual(feed([...frames(0, DEFAULT_BARGE_IN_VAD.guardMs - 20, 0.3), ...frames(DEFAULT_BARGE_IN_VAD.guardMs, 900, 0.01)]), []);

// Words only cut her off when the mic heard real speech (an onset) since the listener opened.
assert.equal(sttCutAllowed({ energyActive: true, lastOnsetAt: 0, now: 3000, startedAt: 0 }), false, "words with no speech energy: echo or re-heard request");
assert.equal(sttCutAllowed({ energyActive: true, lastOnsetAt: 2000, now: 3000, startedAt: 0 }), true);
assert.equal(sttCutAllowed({ energyActive: true, lastOnsetAt: 500, now: 9000, startedAt: 0 }), false, "onset too old");
assert.equal(sttCutAllowed({ energyActive: true, lastOnsetAt: 900, now: 1000, startedAt: 1000 - 300 }), false, "inside the opening guard");
assert.equal(sttCutAllowed({ energyActive: false, lastOnsetAt: 0, now: 3000, startedAt: 0 }), true, "no Web Audio: words still count");
assert.equal(sttCutAllowed({ energyActive: false, lastOnsetAt: 0, now: 200, startedAt: 0 }), false);

// The user's own request heard again by the thinking-time listener is not an interruption.
assert.equal(repeatsOwnCommand("open new project", "Open new project"), true);
assert.equal(repeatsOwnCommand("hello", "hello hello"), true);
assert.equal(repeatsOwnCommand("project", "open new project"), true);
assert.equal(repeatsOwnCommand("cancel that", "open new project"), false);
assert.equal(repeatsOwnCommand("open payroll instead", "open new project"), false);
assert.equal(repeatsOwnCommand("anything", ""), false);

// ── Speaking state safety ──
for (const t of ["", "   ", "\n\t", null, undefined]) assert.equal(isSilentReply(t as any), true);
assert.equal(isSilentReply("Done."), false);
assert.equal(speakingWatchdogMs(""), 4000);
assert.equal(speakingWatchdogMs("Done."), 4000);
assert.ok(speakingWatchdogMs("x".repeat(200)) > speakingWatchdogMs("x".repeat(50)));
assert.equal(speakingWatchdogMs("x".repeat(5000)), 60000);
console.log("veda-barge-in tests passed");
