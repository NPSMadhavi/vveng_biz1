// node --import tsx scripts/check-veda-agent-route.mjs
import assert from "node:assert/strict";
import {
  classifyIntent,
  engineHistoryFromMessages,
  engineSessionId,
  isInfraMonitorIntent,
  publicAgentEngineFailure,
  shouldRouteToAgentEngine,
} from "../artifacts/api-server/src/lib/ai-agent-agent-route.ts";
import {
  detectSpeechLang,
  getSpeechVoicePrefs,
  shouldAcceptTranscript,
  voiceStateLabel,
} from "../artifacts/po-app/src/lib/ai-agent-voice.ts";
import { AgentEngineError } from "../artifacts/api-server/src/lib/agent-engine-client.ts";
import { parseGoalHeuristic, planFromGoal } from "../artifacts/api-server/src/lib/ai-agent-goal.ts";
import { buildToolRegistry, validateToolArgs } from "../artifacts/api-server/src/lib/ai-agent-tool-registry.ts";
import { verifyTaskOutcome } from "../artifacts/api-server/src/lib/ai-agent-verify.ts";
import { observeToolResult } from "../artifacts/api-server/src/lib/ai-agent-observe.ts";

assert.equal(classifyIntent("Check GPU usage"), "infra_monitor");
assert.equal(classifyIntent("What about temperature?"), "infra_monitor");
assert.equal(classifyIntent("Is YOLO running?"), "infra_monitor");
assert.equal(classifyIntent("List available AI models"), "infra_monitor");
assert.equal(classifyIntent("How much RAM is available?"), "infra_monitor");
assert.equal(classifyIntent("hello"), "chitchat");
assert.equal(classifyIntent("open payroll"), "navigate");
assert.equal(classifyIntent("how many employees"), "data_query");
assert.equal(classifyIntent("what is the payroll total"), "data_query");
assert.equal(isInfraMonitorIntent("what is the total income"), false);

assert.equal(shouldRouteToAgentEngine("Check GPU usage"), true);
assert.equal(shouldRouteToAgentEngine("hello"), true);
assert.equal(shouldRouteToAgentEngine("open payroll", { hasDirectRoute: true }), false);
assert.equal(shouldRouteToAgentEngine("how many invoices", { gatewayNeedsTools: true }), false);

assert.equal(engineSessionId(26, 9), "veda-engine:26:9");
assert.equal(engineSessionId(26, 9, "ui-abc"), "veda-engine:ui-abc");

const hist = engineHistoryFromMessages([
  { role: "user", content: "Check GPU usage" },
  { role: "assistant", content: "VRAM is 9 GB." },
  { role: "user", content: "What about temperature?" },
], 12);
assert.deepEqual(hist, [
  { role: "user", content: "Check GPU usage" },
  { role: "assistant", content: "VRAM is 9 GB." },
]);

assert.match(publicAgentEngineFailure(new AgentEngineError("x", "auth", 401), true), /authentication/i);
assert.match(publicAgentEngineFailure(new AgentEngineError("timeout", "timeout"), true), /monitoring service/i);

assert.equal(detectSpeechLang("te-IN"), "te");
assert.equal(detectSpeechLang("ta-IN"), "ta");
assert.equal(detectSpeechLang("bn-BD"), "bn");
assert.equal(getSpeechVoicePrefs("en-SG").ttsVoice, "en-US-female");
assert.equal(getSpeechVoicePrefs("te-IN").stt, "te-IN");
assert.equal(shouldAcceptTranscript("", null), false);
assert.equal(shouldAcceptTranscript("hi", { text: "hi", at: Date.now() - 100 }), false);
assert.equal(shouldAcceptTranscript("hi", { text: "hi", at: Date.now() - 5000 }), true);
assert.equal(voiceStateLabel("interrupted"), "Interrupted");

const goal = parseGoalHeuristic("what assets do we have");
assert.ok(goal.objective);
const plan = planFromGoal(goal);
assert.ok(Array.isArray(plan) && plan.length >= 1);
const registry = buildToolRegistry([
  { type: "function", function: { name: "countRecords", description: "count", parameters: { type: "object", properties: { entity: { type: "string" } }, required: ["entity"] } } },
]);
assert.ok(registry.has("countRecords"));
assert.equal(validateToolArgs(registry.get("countRecords"), {}).ok, false);
assert.equal(validateToolArgs(registry.get("countRecords"), { entity: "assets" }).ok, true);
const verified = verifyTaskOutcome({
  goal,
  observations: [observeToolResult("countRecords", { count: 3 })],
  spoken: "There are 3 assets.",
});
assert.equal(verified.verified, true);

console.log("PASS check-veda-agent-route");
