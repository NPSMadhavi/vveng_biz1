/** Interrupted turns stay in the history. Run: npx tsx src/lib/__tests__/veda-turn-history.test.ts */
import assert from "node:assert/strict";
import { INTERRUPTED_TURN_MARKER, historyForServer, interruptedContent } from "../ai-agent-turn-history.ts";

// "joining date 2016 720 26" → cut off while thinking (empty bubble) → "save this form".
const panel = [
  { role: "user" as const, content: "open Tanuja's profile" },
  { role: "assistant" as const, content: "Opened Tanuja's profile.", complete: true },
  { role: "user" as const, content: "joining date 2016 720 26", fromVoice: true },
  { role: "assistant" as const, content: "", interrupted: true },
  { role: "assistant" as const, content: "Ignored voice (speaker did not match)", notice: true },
];
const sent = [...historyForServer(panel), { role: "user" as const, content: "save this form" }];
assert.deepEqual(sent, [
  { role: "user", content: "open Tanuja's profile" },
  { role: "assistant", content: "Opened Tanuja's profile." },
  { role: "user", content: "joining date 2016 720 26" },
  { role: "assistant", content: INTERRUPTED_TURN_MARKER },
  { role: "user", content: "save this form" },
]);

// Cut off mid-sentence: her words so far, then the marker.
assert.equal(interruptedContent("Setting the joining date"), `Setting the joining date ${INTERRUPTED_TURN_MARKER}`);
// The old "…" placeholder is never sent as a reply.
assert.equal(interruptedContent("…"), INTERRUPTED_TURN_MARKER);
// Finished replies and empty, not-interrupted placeholders are unchanged / left out.
assert.deepEqual(historyForServer([{ role: "assistant", content: "Done." }, { role: "assistant", content: "" }]),
  [{ role: "assistant", content: "Done." }]);
// The same marker text as the server (api-server/src/lib/ai-agent-interrupt.ts).
assert.equal(INTERRUPTED_TURN_MARKER, "[Interrupted by user before completing action]");
console.log("veda-turn-history: ok");
