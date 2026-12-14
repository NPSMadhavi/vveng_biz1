/** What goes to Whisper, and when it is retried. Run: npx tsx src/lib/__tests__/veda-stt-upload.test.ts */
import assert from "node:assert/strict";
import { STT_TIMEOUT_MS, sttRetryable, sttUploadDecision } from "../ai-agent-voice-engine.ts";

assert.deepEqual(sttUploadDecision({ bytes: 0 }), { send: false, reason: "empty" });
assert.deepEqual(sttUploadDecision({ bytes: 1500, durationMs: 2000, heardSpeech: true }), { send: false, reason: "too_small" });
assert.deepEqual(sttUploadDecision({ bytes: 9000, durationMs: 250, heardSpeech: true }), { send: false, reason: "too_short" });
assert.deepEqual(sttUploadDecision({ bytes: 9000, durationMs: 2000, heardSpeech: false }), { send: false, reason: "silent" });
assert.deepEqual(sttUploadDecision({ bytes: 9000, durationMs: 2000, heardSpeech: true }), { send: true });
assert.deepEqual(sttUploadDecision({ bytes: 9000 }), { send: true }, "no detector ran: size decides");

for (const s of [502, 503, 504, 429]) assert.equal(sttRetryable({ status: s }), true, String(s));
for (const s of [400, 401, 403, 422, 500]) assert.equal(sttRetryable({ status: s }), false, String(s));
assert.equal(sttRetryable({ timedOut: true }), true);
assert.equal(sttRetryable({ network: true }), true);
// The server gives up (18 s) before the browser does (20 s), so a retry never queues behind a dead request.
assert.ok(STT_TIMEOUT_MS >= 20_000);
console.log("veda-stt-upload tests passed");
