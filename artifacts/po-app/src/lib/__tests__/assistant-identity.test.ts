/**
 * Company assistant identity and wake-word acceptance checks.
 * Run: node --import tsx artifacts/po-app/src/lib/__tests__/assistant-identity.test.ts
 */
import assert from "node:assert/strict";
import { matchAssistantWake, setAssistantIdentity, getAssistantName } from "../assistant-identity.ts";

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
assert.equal(getAssistantName(), "AI Agent");
assert.equal(matchAssistantWake("hey ai agent open invoices").followOn, "open invoices");
assert.equal(matchAssistantWake("eye agent").hit, true);

setAssistantIdentity({ agentName: "Veda" });
assert.equal(getAssistantName(), "Veda");
assert.equal(matchAssistantWake("hey veda open invoices").followOn, "open invoices");
assert.equal(matchAssistantWake("vida").hit, true);

console.log("assistant-identity tests passed");
