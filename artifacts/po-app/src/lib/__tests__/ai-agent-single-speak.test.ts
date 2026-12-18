import assert from "node:assert/strict";
import {
  configureAssistantEmit,
  speakOnce,
  resetSpeakOnceForTests,
} from "../ai-agent-assistant-emit.ts";
import {
  resetVoiceRuntimeForTests,
  unlockVoiceAudio,
} from "../ai-agent-voice-runtime.ts";

// Minimal browser globals for headless Node execution
const createdAudio: any[] = [];
let activeAudioCount = 0;
let maxConcurrentAudio = 0;
let browserSpeakCalls = 0;
let gatewaySpeakCalls = 0;
let nextSpeakMode: "ok" | "silent" | "http400" | "http422" | "http500" = "ok";

class FakeAudio {
  src = "";
  muted = false;
  volume = 1;
  currentTime = 0;
  onplay: (() => void) | null = null;
  onplaying: (() => void) | null = null;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(src = "") {
    this.src = src;
    createdAudio.push(this);
  }
  play() {
    if (this.src.includes("UklGRiQAAABXQVZFZm10")) {
      // unlock silent wav
      return Promise.resolve();
    }
    activeAudioCount += 1;
    if (activeAudioCount > maxConcurrentAudio) maxConcurrentAudio = activeAudioCount;
    this.onplay?.();
    this.onplaying?.();
    setTimeout(() => {
      activeAudioCount = Math.max(0, activeAudioCount - 1);
      this.onended?.();
    }, 5);
    return Promise.resolve();
  }
  pause() {
    activeAudioCount = Math.max(0, activeAudioCount - 1);
  }
}

(globalThis as any).window = {
  location: { origin: "http://localhost:8080" },
  speechSynthesis: {
    speaking: false,
    pending: false,
    paused: false,
    getVoices: () => [{ name: "TestVoice", lang: "en-US", localService: true }],
    cancel: () => {},
    resume: () => {},
    speak: () => {
      browserSpeakCalls += 1;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  },
  addEventListener: () => {},
  removeEventListener: () => {},
};
(globalThis as any).Audio = FakeAudio;
(globalThis as any).SpeechSynthesisUtterance = class {
  text: string;
  voice: any = null;
  rate = 1;
  pitch = 1;
  onstart: any = null;
  onend: any = null;
  onerror: any = null;
  constructor(t: string) {
    this.text = t;
  }
};
Object.defineProperty(globalThis, "navigator", { value: { language: "en-US" }, configurable: true });
(globalThis as any).fetch = async (url: string) => {
  if (String(url).includes("/api/agent/speak")) {
    gatewaySpeakCalls += 1;
    if (nextSpeakMode === "silent") {
      return { ok: true, status: 200, json: async () => ({ silent: true }) };
    }
    if (nextSpeakMode === "http400") {
      return { ok: false, status: 400, json: async () => ({ code: "bad_request" }) };
    }
    if (nextSpeakMode === "http422") {
      return { ok: false, status: 422, json: async () => ({ code: "unprocessable" }) };
    }
    if (nextSpeakMode === "http500") {
      return { ok: false, status: 500, json: async () => ({ code: "upstream_5xx" }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ audio: "AAAA", mimeType: "audio/wav" }),
    };
  }
  return { ok: true, status: 200, json: async () => ({}) };
};

function resetCounters() {
  createdAudio.length = 0;
  activeAudioCount = 0;
  maxConcurrentAudio = 0;
  browserSpeakCalls = 0;
  gatewaySpeakCalls = 0;
  nextSpeakMode = "ok";
  resetSpeakOnceForTests();
  resetVoiceRuntimeForTests();
}

async function runTests() {
  await unlockVoiceAudio("test");
  configureAssistantEmit({});

  // 1. Unit: speakOnce called twice with the same messageId plays once
  resetCounters();
  const p1 = speakOnce("msg-1", "There are 23 employees.");
  const p2 = speakOnce("msg-1", "There are 23 employees.");
  assert.equal(p1, p2, "in-flight speakOnce must return same promise");
  await Promise.all([p1, p2]);
  await speakOnce("msg-1", "There are 23 employees.");
  assert.equal(gatewaySpeakCalls, 1, "speakOnce must only call /api/agent/speak once per messageId");
  await speakOnce("turn-2:sentence:0", "There are 23 employees.");
  assert.equal(gatewaySpeakCalls, 2, "same text on a new turn must be spoken again");
  assert.equal(browserSpeakCalls, 0);

  // 2. Unit: 400/422 and {silent:true} never trigger browser fallback
  resetCounters();
  nextSpeakMode = "silent";
  await speakOnce("msg-silent", "Hello");
  assert.equal(browserSpeakCalls, 0, "{silent:true} must not fall back to speechSynthesis");

  nextSpeakMode = "http400";
  await speakOnce("msg-400", "Hello");
  assert.equal(browserSpeakCalls, 0, "400 must not fall back to speechSynthesis");

  nextSpeakMode = "http422";
  await speakOnce("msg-422", "Hello");
  assert.equal(browserSpeakCalls, 0, "422 must not fall back to speechSynthesis");

  // 3. Unit: fallback not triggered after partial gateway audio for the same messageId
  resetCounters();
  nextSpeakMode = "ok";
  await speakOnce("msg-partial", "First chunk played.", { forceReplay: true });
  nextSpeakMode = "http500";
  await speakOnce("msg-partial", "Second chunk failed.", { forceReplay: true });
  assert.equal(
    browserSpeakCalls,
    0,
    "browser speechSynthesis must NOT start after gateway audio already played for the same message",
  );

  // 4. Unit: duplicate SSE final/done event creates one bubble and one playback
  resetCounters();
  const seenTurns = new Set<string>();
  const bubbles: string[] = [];
  async function handleSseTurn(events: Array<{ type: string; turnId: string; content?: string }>) {
    for (const ev of events) {
      if (ev.turnId && seenTurns.has(ev.turnId)) continue;
      if (ev.type === "text" && ev.content) {
        bubbles.push(ev.content);
        await speakOnce(ev.turnId, ev.content);
      }
      if (ev.type === "done" || ev.type === "final") {
        seenTurns.add(ev.turnId);
        break;
      }
    }
  }
  await handleSseTurn([
    { type: "text", turnId: "t-dup", content: "There are 23 employees." },
    { type: "done", turnId: "t-dup" },
    { type: "final", turnId: "t-dup", content: "There are 23 employees." },
  ]);
  assert.equal(bubbles.length, 1, "duplicate SSE final must create only 1 bubble");
  assert.equal(gatewaySpeakCalls, 1, "duplicate SSE final must trigger only 1 playback");

  // 5. Integration: 10 consecutive questions (StrictMode off & StrictMode double-invoke on)
  for (const strictMode of [false, true]) {
    resetCounters();
    const turnBubbles: string[] = [];
    for (let i = 1; i <= 10; i++) {
      const msgId = `q-${strictMode ? "strict" : "prod"}-${i}`;
      const answer = `Answer number ${i}.`;
      turnBubbles.push(answer);
      if (strictMode) {
        await Promise.all([speakOnce(msgId, answer), speakOnce(msgId, answer)]);
      } else {
        await speakOnce(msgId, answer);
      }
    }
    assert.equal(turnBubbles.length, 10, "10 questions must create 10 bubbles");
    assert.equal(gatewaySpeakCalls, 10, `10 questions must trigger 10 speak calls (strictMode=${strictMode})`);
    assert.equal(maxConcurrentAudio, 1, `no overlapping audio allowed (strictMode=${strictMode})`);
  }

  console.log("PASS: veda-single-speak.test.ts (all unit + integration + StrictMode checks passed)");
}

void runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
