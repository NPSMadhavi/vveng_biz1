/**
 * Company assistant identity and wake-word acceptance checks.
 * Run: node --import tsx artifacts/po-app/src/lib/__tests__/assistant-identity.test.ts
 */
import assert from "node:assert/strict";
import { matchAssistantWake, setAssistantIdentity, getAssistantName, canonicalAssistantText, displayWakeWord } from "../assistant-identity.ts";

const nova = {
  agentName: "Nova",
  aliases: ["no-va"],
  speakingVoice: "female",
  voiceAccessMode: "restricted" as const,
  continuousListening: true,
  allowInterruptions: true,
};
const atlas = {
  agentName: "Atlas",
  aliases: ["at-lass"],
  speakingVoice: "male",
  voiceAccessMode: "personal" as const,
  continuousListening: false,
  allowInterruptions: false,
};

setAssistantIdentity(nova);
assert.equal(getAssistantName(), "Nova");
const novaHit = matchAssistantWake("please NOVA open invoices");
assert.equal(novaHit.hit, true);
assert.equal(novaHit.followOn, "open invoices");
assert.equal(matchAssistantWake("hey no-va show payables").followOn, "show payables");
assert.equal(matchAssistantWake("hey veda open invoices").hit, false);

setAssistantIdentity(atlas);
assert.equal(getAssistantName(), "Atlas");
assert.equal(matchAssistantWake("atlas run payroll").followOn, "run payroll");
assert.equal(matchAssistantWake("nova open invoices").hit, false);
assert.equal(matchAssistantWake("ATLAS").hit, true);
assert.equal(matchAssistantWake("ATLAS").followOn, undefined);

setAssistantIdentity(null);
assert.equal(getAssistantName(), "Veda");
assert.equal(matchAssistantWake("hey veda open invoices").followOn, "open invoices");
assert.equal(matchAssistantWake("vida").hit, true);

// A custom wake word wakes her too, and its command is understood like "veda ...".
setAssistantIdentity({ agentName: "Veda", wakeWord: "Hey Jarvis" });
assert.equal(matchAssistantWake("hey jarvis open invoices").followOn, "open invoices");
assert.equal(matchAssistantWake("jarvis").hit, true);
assert.equal(matchAssistantWake("veda").hit, true);
assert.equal(canonicalAssistantText("jarvis open invoices"), "veda open invoices");
assert.equal(displayWakeWord(), "Hey Jarvis");
setAssistantIdentity({ agentName: "Nova" });
assert.equal(displayWakeWord(), "Hey Nova");
setAssistantIdentity(null);

// Custom names: recognition spellings of the name wake her at the start, nowhere else.
setAssistantIdentity({ agentName: "maya" });
for (const heard of ["maya", "Mayaa", "maia", "mayya", "hey maaya", "ok maia open invoices", "maa ya"]) {
  assert.equal(matchAssistantWake(heard).hit, true, heard);
}
assert.equal(matchAssistantWake("maia open invoices").followOn, "open invoices");
assert.equal(matchAssistantWake("hey mayaa show sales orders").followOn, "show sales orders");
for (const heard of ["my answer is no", "major invoices", "like racism today adding the greetings for", "may i come in", "may", "mayor", "mary open invoices", "begin the not a chaitanya"]) {
  assert.equal(matchAssistantWake(heard).hit, false, heard);
}
setAssistantIdentity({ agentName: "Nova" });
assert.equal(matchAssistantWake("noova open invoices").followOn, "open invoices");
assert.equal(matchAssistantWake("nuva").hit, true);
assert.equal(matchAssistantWake("now a").hit, true); // how "Nova" is often transcribed
assert.equal(matchAssistantWake("open nova invoices").hit, true); // exact name anywhere (unchanged)
assert.equal(matchAssistantWake("open noova invoices").hit, false); // sound-alike only at the start
setAssistantIdentity(null);

console.log("assistant-identity tests passed");
