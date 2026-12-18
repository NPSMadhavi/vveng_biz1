import assert from "node:assert/strict";
import { configureVoiceRuntime, startVoiceRuntime, stopVoiceRuntime } from "../ai-agent-voice-runtime.ts";
import { matchAssistantWake } from "../assistant-identity.ts";
import { matchVoiceControl } from "../voice-controls.ts";

let mic: MockRecognizer;
class MockRecognizer {
  onresult?: (event: unknown) => void;
  start() { mic = this; }
  abort() {}
  hear(transcript: string) {
    const result = Object.assign([{ transcript }], { isFinal: true });
    this.onresult?.({ resultIndex: 0, results: [result] });
  }
}
const commands: string[] = [];
Object.assign(globalThis, { window: { SpeechRecognition: MockRecognizer } });
configureVoiceRuntime({
  matchWake: matchAssistantWake,
  onWake: command => commands.push(command ?? ""),
  onUtterance: text => stopVoiceRuntime({ resumeStandby: matchVoiceControl(text) === "stop" }),
});
try {
  startVoiceRuntime({ session: true });
  const previous = mic!;
  previous.hear("stop");
  assert.notEqual(mic!, previous);
  previous.hear("Veda open invoices");
  mic!.hear("Veda open payroll");
  mic!.hear("stop");
  mic!.hear("Veda open projects");
  mic!.hear("stop listening");
  mic!.hear("Veda open dashboard");
  assert.deepEqual(commands, ["open payroll", "open projects"]);
} finally {
  stopVoiceRuntime();
  Reflect.deleteProperty(globalThis, "window");
}
