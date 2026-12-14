import assert from "node:assert/strict";
import {
  BARGE_HOLD_MAX_MS,
  SPEAK_FETCH_SLACK_MS,
  replyWaitLimitMs,
  speakDeadlineMs,
  speakingReleaseTarget,
  speakingWatchdogMs,
} from "../ai-agent-voice-engine.ts";

// ── Where the mic goes when she stops talking ────────────────────────────────
// Conversation open: back to Listening, recogniser restarts.
assert.deepEqual(
  speakingReleaseTarget({ busy: false, phase: "SPEAKING", sessionActive: true, resumeRec: false }),
  { phase: "LISTENING", resumeRec: true },
);
// Wake-word mode: idle, still listening for her name if it was listening before she spoke.
assert.deepEqual(
  speakingReleaseTarget({ busy: false, phase: "SPEAKING", sessionActive: false, resumeRec: true }),
  { phase: "IDLE", resumeRec: true },
);
// Mic was off before she spoke: idle, and the mic stays off.
assert.deepEqual(
  speakingReleaseTarget({ busy: false, phase: "SPEAKING", sessionActive: false, resumeRec: false }),
  { phase: "IDLE", resumeRec: false },
);
// Still playing or fetching: leave it alone.
assert.equal(speakingReleaseTarget({ busy: true, phase: "SPEAKING", sessionActive: true, resumeRec: true }), null);
// Phase already moved on (a new turn is thinking, or already listening): leave it alone.
assert.equal(speakingReleaseTarget({ busy: false, phase: "THINKING", sessionActive: true, resumeRec: true }), null);
assert.equal(speakingReleaseTarget({ busy: false, phase: "LISTENING", sessionActive: true, resumeRec: true }), null);
assert.equal(speakingReleaseTarget({ busy: false, phase: "IDLE", sessionActive: false, resumeRec: true }), null);

// ── Time limits: every wait is bounded ──────────────────────────────────────
const reply = "Saved! The Printer (HP LaserJet Pro M404dn) is now in your asset list as Asset-15.";
// One line: its length-based playing time plus time to fetch the audio.
assert.equal(speakDeadlineMs(reply), speakingWatchdogMs(reply) + SPEAK_FETCH_SLACK_MS);
assert.ok(speakDeadlineMs("") >= 4_000 + SPEAK_FETCH_SLACK_MS);
assert.ok(speakDeadlineMs("x".repeat(10_000)) <= 60_000 + SPEAK_FETCH_SLACK_MS);
// The turn waits longer than a single line (so a normal reply is never cut) but not forever.
assert.ok(replyWaitLimitMs(reply) > speakDeadlineMs(reply));
assert.ok(replyWaitLimitMs(reply, 12_000) === replyWaitLimitMs(reply) + 12_000);
assert.ok(replyWaitLimitMs("x".repeat(10_000), 12_000) <= 120_000);
assert.equal(replyWaitLimitMs(reply, -5), replyWaitLimitMs(reply));
// A line paused for a possible interruption ends within seconds, not never.
assert.ok(BARGE_HOLD_MAX_MS > 0 && BARGE_HOLD_MAX_MS <= 15_000);

console.log("veda-speaking-release tests passed");
