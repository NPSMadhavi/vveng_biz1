/**
 * Voice access decisions. Voice never replaces login.
 * Run: node --import tsx artifacts/api-server/src/lib/ai-assistant-policy.test.ts
 */
import assert from "node:assert/strict";
import { decideVoiceAccess } from "./ai-assistant-policy.ts";

assert.equal(decideVoiceAccess({
  mode: "standard", serviceUp: false, verified: false, replay: true, currentUserId: 1,
}).allow, true);

assert.equal(decideVoiceAccess({
  mode: "restricted", serviceUp: false, verified: false, replay: false, currentUserId: 1,
}).code, "SPEAKER_SERVICE_UNAVAILABLE");

assert.equal(decideVoiceAccess({
  mode: "personal", serviceUp: true, verified: true, replay: true, speakerUserId: 1, currentUserId: 1,
}).code, "REPLAY_REJECTED");

assert.equal(decideVoiceAccess({
  mode: "restricted", serviceUp: true, verified: false, replay: false, currentUserId: 4,
}).allow, false);

assert.equal(decideVoiceAccess({
  mode: "personal", serviceUp: true, verified: true, replay: false, speakerUserId: 9, currentUserId: 4,
}).code, "UNAUTHORIZED_SPEAKER");

assert.equal(decideVoiceAccess({
  mode: "restricted", serviceUp: true, verified: true, replay: false, speakerUserId: 9, currentUserId: 4,
}).code, "SPEAKER_VERIFIED");

console.log("ai-assistant-policy tests passed");
