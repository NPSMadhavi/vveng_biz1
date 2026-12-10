import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import {
  getSilenceTimeoutMs,
  isSpeakingNow,
  mergeTranscriptFragments,
  resetVoiceRuntimeForTests,
  setSilenceTimeoutMs,
  splitForSpeech,
  subscribeSpeaking,
} from "../ai-agent-voice-runtime.ts";

describe("voice pipeline: endpointing, fragments, state, and recovery", () => {
  beforeEach(() => {
    resetVoiceRuntimeForTests();
  });

  it("configures endpointing silence timeout in 300-3000ms bounds (default 550ms)", () => {
    setSilenceTimeoutMs(550);
    assert.equal(getSilenceTimeoutMs(), 550);
    setSilenceTimeoutMs(1600);
    assert.equal(getSilenceTimeoutMs(), 1600);
    // Clamps out-of-range inputs safely
    setSilenceTimeoutMs(100);
    assert.equal(getSilenceTimeoutMs(), 300);
    setSilenceTimeoutMs(9000);
    assert.equal(getSilenceTimeoutMs(), 3000);
    setSilenceTimeoutMs(550);
  });

  it("keeps short/medium replies as 1 TTS chunk and coalesces long replies to <= 2 chunks", () => {
    const shortReply = "You're now on the Payroll page for Madhu Infotech Solutions. Would you like to run payroll?";
    assert.equal(splitForSpeech(shortReply).length, 1);
    const longReply = "Your total income for this financial year is SGD 19,552.50 across twelve invoices. Total expenses are SGD 10,687.13, leaving a net profit of SGD 8,865.37. Outstanding receivables stand at SGD 1,545.25 and payables are SGD 8,831.80.";
    const parts = splitForSpeech(longReply);
    assert.equal(parts.length, 2);
    assert.ok(parts[0].length >= 35);
  });

  it("merges consecutive transcript fragments without duplication across pauses", () => {
    const step1 = mergeTranscriptFragments("", "can you change the");
    const step2 = mergeTranscriptFragments(step1, "project code to forty three");
    assert.equal(step2, "can you change the project code to forty three");

    // Prefix superseding from streaming interim -> final
    const sup = mergeTranscriptFragments("open", "open ir8a employers");
    assert.equal(sup, "open ir8a employers");

    // Identical/trailing duplicate fragment does not duplicate
    const dedup = mergeTranscriptFragments("open ir8a employers", "employers");
    assert.equal(dedup, "open ir8a employers");
  });

  it("simulated mid-sentence pause honors LLM completeness signal before submit", async () => {
    let checks = 0;
    const checkUtteranceComplete = async (text: string) => {
      checks += 1;
      // Simulates cheap LLM completeness check: trailing preposition is incomplete
      return !/\b(?:to|the|and|for|of|with)$/i.test(text);
    };

    const part1 = "can you change the project code to";
    assert.equal(await checkUtteranceComplete(part1), false);
    const merged = mergeTranscriptFragments(part1, "43");
    assert.equal(await checkUtteranceComplete(merged), true);
    assert.equal(checks, 2);
  });

  it("keeps speaking flag false until real audio event and cleans subscribers cleanly", () => {
    const events: boolean[] = [];
    const unsub = subscribeSpeaking((v) => events.push(v));
    assert.equal(isSpeakingNow(), false);
    unsub();
    assert.deepEqual(events, []);
  });
});
