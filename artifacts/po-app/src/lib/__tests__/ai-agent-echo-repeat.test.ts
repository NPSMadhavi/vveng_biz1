/** Her own sentence heard back late is dropped; the user's answers are kept. */
import assert from "node:assert/strict";
import { clearSpokenLines, isRepeatOfRecentSpeech, rememberSpokenLine } from "../ai-agent-echo-guard.ts";

const t0 = 1_000_000;
rememberSpokenLine("I'm here. What should I do?", t0);
assert.equal(isRepeatOfRecentSpeech("I'm here, what should I do?", t0 + 9_000), true);
assert.equal(isRepeatOfRecentSpeech("i am here what should i do", t0 + 20_000), true);
assert.equal(isRepeatOfRecentSpeech("I'm here, what should I do?", t0 + 61_000), false); // a minute later
assert.equal(isRepeatOfRecentSpeech("open invoices", t0 + 5_000), false);
assert.equal(isRepeatOfRecentSpeech("what should I do", t0 + 5_000), false); // part of it only

clearSpokenLines();
rememberSpokenLine("Shall I create a new invoice for Acme?", t0);
assert.equal(isRepeatOfRecentSpeech("create a new invoice for Acme", t0 + 3_000), false); // the user answering
assert.equal(isRepeatOfRecentSpeech("yes create it", t0 + 3_000), false);
assert.equal(isRepeatOfRecentSpeech("shall I create a new invoice for acme", t0 + 6_000), true);

clearSpokenLines();
rememberSpokenLine("No command received. Shutting down myself.", t0);
rememberSpokenLine("Opened Create Employee. What should I fill in?", t0 + 1_000);
assert.equal(isRepeatOfRecentSpeech("no command received shutting down myself", t0 + 15_000), true);
assert.equal(isRepeatOfRecentSpeech("opened create employee what should I fill in", t0 + 4_000), true);
assert.equal(isRepeatOfRecentSpeech("employee name is Ravi Kumar", t0 + 4_000), false);
console.log("veda-echo-repeat tests passed");
