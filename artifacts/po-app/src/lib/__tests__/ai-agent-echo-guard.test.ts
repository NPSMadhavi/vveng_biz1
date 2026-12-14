/**
 * Echo half-duplex acceptance tests (fake recognizer).
 * Run: node --import tsx artifacts/po-app/src/lib/__tests__/veda-echo-guard.test.ts
 */
import assert from "node:assert/strict";
import { humanizeForSpeech } from "../ai-agent-speak-style.ts";
import {
  classifyEchoDrop,
  ECHO_OVERLAP_WINDOW_MS,
  ECHO_TAIL_MS,
  clearSpokenLines,
  isPieceOfRecentSpeech,
  isRepeatOfRecentSpeech,
  isWakeOnlyUtterance,
  overlapsSpokenText,
  rememberSpokenLine,
} from "../ai-agent-echo-guard.ts";
import {
  configureAssistantEmit,
  emitAssistantMessage,
} from "../ai-agent-assistant-emit.ts";

const GENDER_ASK = "And their gender — male or female?";
const RETRY = "Please choose one of: Male, Female.";
const SOFT = 'I heard "meal". Did you mean Male?';
const WAKE = "Hi Prem, I'm here.";
const AGENT = "You have 12 open sales orders.";
const ERROR = "That email isn't valid. Say it again.";

assert.equal(overlapsSpokenText("Please ch", RETRY), true);
assert.equal(overlapsSpokenText("please choose one of", RETRY), true);
assert.equal(overlapsSpokenText("Sorr", "Sorry, I didn't quite catch that. Want to undo, change a field, or keep going?"), true);
assert.equal(overlapsSpokenText("Sorry", "Sorry, I didn't quite catch that. Want to undo, change a field, or keep going?"), true);
assert.equal(overlapsSpokenText("male", GENDER_ASK), false, "option token is not echo");
assert.equal(overlapsSpokenText("female", GENDER_ASK), false);
assert.equal(overlapsSpokenText(GENDER_ASK, GENDER_ASK), true);

{
  const now = Date.now();
  assert.equal(
    classifyEchoDrop({
      transcript: "Please ch",
      isSpeaking: true,
      ttsFinishedAt: now,
      lastSpokenText: RETRY,
      lastSpokenAt: now,
      now,
    }),
    "speaking",
  );
  assert.equal(
    classifyEchoDrop({
      transcript: "Please choose one",
      isSpeaking: false,
      ttsFinishedAt: now - 100,
      lastSpokenText: RETRY,
      lastSpokenAt: now - 100,
      now,
    }),
    "tail",
  );
  assert.equal(
    classifyEchoDrop({
      transcript: RETRY,
      isSpeaking: false,
      ttsFinishedAt: now - 2000,
      lastSpokenText: RETRY,
      lastSpokenAt: now - 2000,
      now,
    }),
    "overlap",
  );
  assert.equal(
    classifyEchoDrop({
      transcript: "male",
      isSpeaking: false,
      ttsFinishedAt: now - 2000,
      lastSpokenText: GENDER_ASK,
      lastSpokenAt: now - 2000,
      now,
    }),
    null,
    "real answer male must be accepted",
  );
}

assert.equal(ECHO_TAIL_MS, 500);
assert.equal(ECHO_OVERLAP_WINDOW_MS, 15_000);

// Bare wake must never be dropped as echo (even in tail / vs greeting overlap)
{
  assert.equal(isWakeOnlyUtterance("veda"), true);
  assert.equal(isWakeOnlyUtterance("Veda"), true);
  assert.equal(isWakeOnlyUtterance("hey veda"), true);
  assert.equal(isWakeOnlyUtterance("hey veda open invoices"), false);
  const now = Date.now();
  assert.equal(
    classifyEchoDrop({
      transcript: "veda",
      isSpeaking: false,
      ttsFinishedAt: now - 100,
      lastSpokenText: "Hi Prem, I'm here.",
      lastSpokenAt: now - 100,
      now,
    }),
    null,
    "bare veda in echo tail must wake",
  );
  assert.equal(
    classifyEchoDrop({
      transcript: "hey veda",
      isSpeaking: false,
      ttsFinishedAt: now - 100,
      lastSpokenText: "Hi Prem, I'm here.",
      lastSpokenAt: now - 100,
      now,
    }),
    null,
  );
}

type FakeSession = {
  messages: Array<{ role: string; content: string }>;
  filled: Record<string, unknown>;
  lastSpoken: string;
  speaking: boolean;
  dropped: Array<{ text: string; reason: string }>;
};

function createFakeSession(): FakeSession {
  return { messages: [], filled: {}, lastSpoken: "", speaking: false, dropped: [] };
}

function ingestFakeTranscript(
  session: FakeSession,
  raw: string,
  phase: "gender" | "retry" | "soft" | "wake" | "agent" | "error",
) {
  const now = Date.now();
  const reason = classifyEchoDrop({
    transcript: raw,
    isSpeaking: session.speaking,
    ttsFinishedAt: session.speaking ? now : now - 900,
    lastSpokenText: session.lastSpoken,
    lastSpokenAt: now - (session.speaking ? 0 : 900),
    now,
  });
  if (reason) {
    session.dropped.push({ text: raw, reason });
    return;
  }
  session.messages.push({ role: "user", content: raw });
  if (phase === "gender" || phase === "retry" || phase === "soft") {
    session.filled.gender = raw;
  }
}

function speakPhase(
  session: FakeSession,
  text: string,
  phase: "gender" | "retry" | "soft" | "wake" | "agent" | "error",
) {
  session.speaking = true;
  session.lastSpoken = text;
  session.messages.push({ role: "assistant", content: text });
  // Fake recognizer hears the assistant while speaking
  ingestFakeTranscript(session, text.slice(0, 10), phase);
  ingestFakeTranscript(session, text, phase);
  session.speaking = false;
  // Post-tail full echo
  ingestFakeTranscript(session, text, phase);
}

{
  const s = createFakeSession();
  speakPhase(s, GENDER_ASK, "gender");
  assert.equal(s.filled.gender, undefined);
  assert.ok(!s.messages.some((m) => m.role === "user"));
  assert.ok(s.dropped.length >= 2);
  ingestFakeTranscript(s, "male", "gender");
  assert.equal(s.filled.gender, "male");
}

{
  const s = createFakeSession();
  speakPhase(s, RETRY, "retry");
  assert.equal(s.filled.gender, undefined);
  assert.ok(!s.messages.some((m) => m.role === "user"));
}

{
  const s = createFakeSession();
  speakPhase(s, SOFT, "soft");
  assert.equal(s.filled.gender, undefined);
  assert.ok(!s.messages.some((m) => m.role === "user"));
}

{
  const s = createFakeSession();
  speakPhase(s, WAKE, "wake");
  assert.ok(!s.messages.some((m) => m.role === "user"));
}

{
  const s = createFakeSession();
  speakPhase(s, AGENT, "agent");
  assert.ok(!s.messages.some((m) => m.role === "user"));
}

{
  const s = createFakeSession();
  speakPhase(s, ERROR, "error");
  assert.ok(!s.messages.some((m) => m.role === "user"));
}

{
  const spoken: string[] = [];
  configureAssistantEmit({
    appendAssistant: (text) => spoken.push(text),
    setSpeakingUi: () => {},
    clearMicTranscript: () => {},
  });
  const r = await emitAssistantMessage({
    text: "Retry hint for gender",
    speak: false,
    kind: "guided_retry",
  });
  assert.equal(r.spoken, false);
  assert.equal(spoken[0], "Retry hint for gender");
}

// Tester log: her opening words caught by the mic as she began, cut off and misheard, then sent as
// a command ("open projects you re on the ork"). Answers that only reuse her words are kept.
{
  clearSpokenLines();
  rememberSpokenLine("Opened Projects — you're on the Organizations & Sites page. What would you like to do?");
  assert.equal(isRepeatOfRecentSpeech("open projects you re on the ork"), true);
  assert.equal(isRepeatOfRecentSpeech("opened projects you're on the"), true);
  assert.equal(isRepeatOfRecentSpeech("open projects please"), false);
  assert.equal(isRepeatOfRecentSpeech("open projects and show the sites list"), false);
  assert.equal(isRepeatOfRecentSpeech("can you open the payroll"), false);
  clearSpokenLines();
  rememberSpokenLine("Shall I create a new invoice for Acme?");
  assert.equal(isRepeatOfRecentSpeech("yes create a new invoice for acme"), false);
  clearSpokenLines();
}

// Tester log: a piece from the middle of her line, numbers split differently by recognition.
{
  const her = "Dashboard opened. Here it is — current FY 2026-2028, showing Total Income, Expenses, Net Profit, and outstanding balances all at zero so far. What would you like to do?";
  clearSpokenLines();
  rememberSpokenLine(her);
  // Caught while she spoke (barge-in): her own voice.
  assert.equal(isPieceOfRecentSpeech("fy20 262028 showing total income"), true);
  assert.equal(isPieceOfRecentSpeech("net profit and outstanding balances"), true);
  // Real interruptions are kept.
  assert.equal(isPieceOfRecentSpeech("stop"), false);
  assert.equal(isPieceOfRecentSpeech("open the payroll page"), false);
  assert.equal(isPieceOfRecentSpeech("show me last year's income"), false);
  // Just after she finished: the same piece is dropped as overlap.
  assert.equal(overlapsSpokenText("fy20 262028 showing total income", her), true);
  assert.equal(overlapsSpokenText("show total income for this year", her), false);
  clearSpokenLines();
}

// Live test: her own "Saved — journal entry JE-0001 is posted" heard back as "save journal entry
// j oh oh oh one is posted" (the id read digit by digit, recognised as words). Her own voice.
{
  const said = humanizeForSpeech("Saved — journal entry JE-0001 is posted, debiting Accounts Receivable 500 and crediting Cash at Bank 500.");
  clearSpokenLines();
  rememberSpokenLine(said);
  assert.equal(isRepeatOfRecentSpeech("save journal entry j oh oh oh one is posted"), true);
  assert.equal(isRepeatOfRecentSpeech("saved journal entry je 0001 is posted"), true);
  assert.equal(overlapsSpokenText("save journal entry j oh oh oh one is posted", said), true);
  // The user's own requests about it are kept.
  assert.equal(isRepeatOfRecentSpeech("open journal entry one"), false);
  assert.equal(isRepeatOfRecentSpeech("post another journal of 500"), false);
  assert.equal(overlapsSpokenText("oh okay create an invoice", said), false);
  clearSpokenLines();
}

console.log("veda-echo-guard.test.ts: ALL PASS");
