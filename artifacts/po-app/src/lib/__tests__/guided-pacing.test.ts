/** "Ask the inputs 1 by 1" is an instruction for the guided flow, never a field value. */
import assert from "node:assert/strict";
import { isGuidedPacingRequest, pacingReply } from "../ai-agent-optimistic-fill.ts";

for (const said of [
  "Ask the inputs 1 by 1",
  "ask the inputs one by one",
  "ask me one by one",
  "ask me 1 by 1 please",
  "okay ask me the questions",
  "ask me the fields one at a time",
  "now ask one by one",
  "one by one",
  "1 by 1",
  "step by step",
  "go step by step",
  "let's go one by one",
  "you ask me",
  "you ask me the details one by one",
  "can you ask me each field",
  "guide me",
  "guide me through the form",
  "help me fill it",
  "take the inputs one by one from me",
  "Ask the inputs 1 by 1.",
]) {
  assert.equal(isGuidedPacingRequest(said), true, said);
}

for (const value of [
  "Chaitanya",
  "Premsai Kumar",
  "jane.tan88@example.com",
  "91234567",
  "male",
  "Sales",
  "Software Engineer",
  "5000",
  "one",
  "Ask Industries",
  "name is One By One Pte Ltd and email is a@b.com",
  "step by step trading pte ltd sales department manager role in Singapore",
  "skip",
]) {
  assert.equal(isGuidedPacingRequest(value), false, value);
}

assert.equal(pacingReply("What's the employee's full name?"), "Sure — one at a time. What's the employee's full name?");
console.log("guided-pacing tests passed");
