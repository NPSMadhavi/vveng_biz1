/**
 * Echo half-duplex acceptance tests (fake recognizer).
 * Run: node --import tsx artifacts/po-app/src/lib/__tests__/ai-agent-echo-guard.test.ts
 */
import assert from "node:assert/strict";
import {
  classifyEchoDrop,
  ECHO_OVERLAP_WINDOW_MS,
  ECHO_TAIL_MS,
  isWakeOnlyUtterance,
  overlapsSpokenText,
} from "../ai-agent-echo-guard.ts";
import { setAssistantIdentity } from "../assistant-identity.ts";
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

assert.equal(ECHO_TAIL_MS, 250);
assert.equal(ECHO_OVERLAP_WINDOW_MS, 15_000);

// Bare wake must never be dropped as echo (even in tail / vs greeting overlap)
{
  assert.equal(isWakeOnlyUtterance("ai agent"), true);
  assert.equal(isWakeOnlyUtterance("hey ai agent"), true);
  setAssistantIdentity({ agentName: "Veda" });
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

console.log("ai-agent-echo-guard.test.ts: ALL PASS");
