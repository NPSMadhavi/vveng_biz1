/**
 * The voice conversation must not switch off while the user is still in it.
 *
 * Bug: "Hi! How can I help you?" was spoken, then 20 s of quiet (the user thinking, reading the
 * screen) ended the conversation without a word: it looked like the assistant turned off. Same in
 * the middle of a conversation after any finished answer. The greeting was not a chat message, so
 * it was never counted as her question.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { awaitsAnswer, idleCheckIn, PATIENT_ROUNDS, DONE_ROUNDS } = await import("../ai-agent-idle-checkin.ts");

const ROUND_MS = 10_000;
/** How long the silence lasts before she stands by, for a given last line. */
function standbyAfterMs(lastAssistant: string, formOpen = false): number {
  let quietRounds = 0;
  for (;;) {
    if (idleCheckIn({ lastAssistant, formOpen, quietRounds }) === "standby") return (quietRounds + 1) * ROUND_MS;
    quietRounds++;
    if (quietRounds > 100) throw new Error("never stands by");
  }
}

// Her greeting is a question: she waits for the answer.
const greeting = "Hi! How can I help you?";
assert.equal(awaitsAnswer(greeting), true);
assert.ok(standbyAfterMs(greeting) >= 120_000, `after the greeting she waits about two minutes (got ${standbyAfterMs(greeting)} ms)`);

// After a finished answer, a pause to read it is not the end of the conversation.
assert.ok(standbyAfterMs("Your total bank balance is SGD 12,400.") >= 60_000, "a finished answer keeps listening about a minute");
// A form still open: as patient as a question.
assert.ok(standbyAfterMs("Filled in the basic salary.", true) >= 120_000);
// It still stands by in the end (no endless open mic taking room talk as commands).
assert.ok(standbyAfterMs("Saved.") <= 5 * 60_000);
assert.ok(PATIENT_ROUNDS > DONE_ROUNDS);

// The panel counts the spoken greeting as her last line until a real reply arrives.
const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /const repliesAtStart = messagesRef\.current\.length;/);
assert.match(panel, /spokenGreeting = greetingText;/);
assert.match(panel, /const lastReply = \(!repliedSince && spokenGreeting\)/);

console.log("veda-voice-no-early-standby: ok");
