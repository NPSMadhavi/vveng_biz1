import assert from "node:assert/strict";
import {
  vedaSpeak,
  vedaTranscribe,
} from "../../artifacts/api-server/src/lib/ai-agent-gateway.ts";
import { matchVoiceControl } from "../../artifacts/po-app/src/lib/voice-controls.ts";
for (const [text, expected] of [
  ["Open the asset register", null],
  ["Stop", "shutdown"],
  ["Please stop now", "shutdown"],
]) {
  const { audio } = await vedaSpeak(text, { language: "en" });
  const transcript = await vedaTranscribe(audio, "qa.wav");
  assert.ok(transcript.trim());
  assert.equal(matchVoiceControl(transcript), expected);
}
console.log("Three synthetic speech commands checked, microphone untested");
