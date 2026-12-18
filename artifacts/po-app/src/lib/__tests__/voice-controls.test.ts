import assert from "node:assert/strict";
import { setAssistantIdentity } from "../assistant-identity.ts";
import { matchVoiceControl, setVoiceControls } from "../voice-controls.ts";

const is = (text: string, want: string | null) =>
  assert.equal(matchVoiceControl(text), want, `"${text}" should be ${want}`);

// The exact phrases, with the polite / addressing words around them.
is("bye", "stop");
is("Veda, that's all.", "stop");
is("end the conversation", "stop");
is("stop", "stop");
is("okay Veda, stop now", "stop");
is("be quiet", "pause");
is("stop talking", "pause");
is("shut down", "shutdown");
is("the agent should shut down", "shutdown");
is("stop listening please", "shutdown");
is("close the panel", "closePanel");
is("can you close the chat", "closePanel");
assert.equal(matchVoiceControl("excuse me", ["interrupt"]), "interrupt");
assert.equal(matchVoiceControl("hey veda", ["interrupt"]), "interrupt");

// Anything more than the phrase is a request for the model, never a control.
is("stop the invoice from being sent", null);
is("close the invoice", null);
is("exit the form", null);
is("wait for the payment", null);
is("open payroll", null);
is("bye the way, open payroll", null);

// The company's own assistant name works like "Veda".
setAssistantIdentity({ agentName: "Shekar" });
is("Shekar stop", "stop");
is("close Shekar", "closePanel");
is("open customer Shekar Traders", null);
setAssistantIdentity({ agentName: "Veda" });

// Lists from config replace the defaults; a missing list keeps its default.
setVoiceControls({ stop: ["we are done"] });
is("we are done", "stop");
is("bye", null);
is("stop", "stop");
setVoiceControls({ shutdown: ["stop", "stop it", "stop veda", "stop listening", "shut down"] });
is("stop it", "stop");
is("stop Veda", "stop");
is("Veda stop", "stop");
is("stop listening", "shutdown");
is("shut down", "shutdown");
setVoiceControls(null);
is("bye", "stop");

console.log("voice-controls tests passed");
