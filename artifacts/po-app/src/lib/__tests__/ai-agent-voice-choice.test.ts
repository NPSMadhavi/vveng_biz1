/** The speaking voice chosen in Settings → AI Assistant decides which TTS voice is requested. */
import assert from "node:assert/strict";
// A tiny localStorage for Node, so "remembered after a reload" can be tested.
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
};
const { DEFAULT_ASSISTANT, setAssistantIdentity } = await import("../assistant-identity.ts");
const { getSpeechVoicePrefs, parseVoiceId, speakingGender } = await import("../ai-agent-voice.ts");

assert.deepEqual(parseVoiceId("en-US-female-bella"), { voiceId: "en-US-female-bella", language: "en", gender: "female" });
assert.deepEqual(parseVoiceId("en-US-male"), { voiceId: "en-US-male", language: "en", gender: "male" });
for (const notId of ["", "female", "male", "Bella", "en-US-robot"]) assert.equal(parseVoiceId(notId), null, notId);

const voiceFor = (speakingVoice: string, lang: string) => {
  setAssistantIdentity({ speakingVoice });
  return getSpeechVoicePrefs(lang).ttsVoice;
};

// Nothing chosen (or older saves): female by default, male when chosen.
assert.equal(voiceFor("", "en"), "en-US-female");
assert.equal(voiceFor("male", "en"), "en-US-male");

// A named English voice is used for English...
assert.equal(voiceFor("en-US-female-bella", "en"), "en-US-female-bella");
assert.equal(speakingGender(), "female");
// ...and other languages keep their own voice in the same gender.
assert.equal(voiceFor("en-US-female-bella", "te"), "te-IN-female");
assert.equal(voiceFor("en-US-male-puck", "ta"), "ta-IN-male");
assert.equal(speakingGender(), "male");

// Sarah, saved in Settings, is still used right after a page reload: before the company's settings
// load again the panel only has the defaults, and the remembered voice speaks.
voiceFor("en-US-female-sarah", "en");
setAssistantIdentity(DEFAULT_ASSISTANT); // the reload: defaults until GET /api/ai-assistant answers
assert.equal(getSpeechVoicePrefs("en").ttsVoice, "en-US-female-sarah");
setAssistantIdentity({ speakingVoice: "en-US-female-sarah" }); // the settings arrive
assert.equal(getSpeechVoicePrefs("en").ttsVoice, "en-US-female-sarah");
// The loaded settings win over the memory (another voice chosen on another device).
assert.equal(voiceFor("en-US-male-puck", "en"), "en-US-male-puck");
setAssistantIdentity(DEFAULT_ASSISTANT);
assert.equal(getSpeechVoicePrefs("en").ttsVoice, "en-US-male-puck");

// Nicole was removed: a saved or remembered Nicole speaks in the default voice.
assert.equal(voiceFor("en-US-female-nicole", "en"), "en-US-female");
store.set("veda_speaking_voice", "en-US-female-nicole");
setAssistantIdentity(DEFAULT_ASSISTANT);
assert.equal(getSpeechVoicePrefs("en").ttsVoice, "en-US-female");

console.log("veda voice choice: ok");
