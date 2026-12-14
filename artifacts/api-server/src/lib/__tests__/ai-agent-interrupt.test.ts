/** Turn after a barge-in. Run: npx tsx src/lib/__tests__/veda-interrupt.test.ts */
import assert from "node:assert/strict";
import {
  INTERRUPTED_MARKER, INTERRUPTED_TURN_MARKER, interruptedContextLine, interruptedRequest, isInterruptedReply,
} from "../ai-agent-interrupt.ts";

// No interruption: nothing added.
assert.equal(interruptedContextLine(undefined), "");
assert.equal(interruptedContextLine(false), "");
assert.equal(interruptedContextLine("yes please"), "");
assert.equal(interruptedContextLine(false, [
  { role: "user", content: "open projects" }, { role: "assistant", content: "Opened Projects." },
  { role: "user", content: "save this form" },
]), "");

// Cut off after its work was done (flag only, nothing pending): answer the new message.
const line = interruptedContextLine(true);
assert.ok(line.startsWith(INTERRUPTED_MARKER));
assert.match(line, /directly/);
assert.match(line, /Do not mention the interruption/);
assert.equal(interruptedContextLine("true"), line);

// The live case: "joining date 2016 720 26" → cut off while thinking → "save this form".
const live = [
  { role: "user", content: "open Tanuja's profile" },
  { role: "assistant", content: "Opened Tanuja's profile." },
  { role: "user", content: "joining date 2016 720 26" },
  { role: "assistant", content: INTERRUPTED_TURN_MARKER },
  { role: "user", content: "save this form" },
];
assert.equal(interruptedRequest(live), "joining date 2016 720 26");
const carry = interruptedContextLine(true, live);
assert.ok(carry.startsWith(INTERRUPTED_MARKER));
assert.match(carry, /unfinished request was: "joining date 2016 720 26"/);
assert.match(carry, /first do the unfinished request.*then do the new message/);
assert.match(carry, /drop the unfinished request and do only the new message/);
// The history alone is enough (the flag can be lost on a reload).
assert.equal(interruptedContextLine(undefined, live), carry);

// Older panels left "…" or dropped the bubble: still found.
assert.equal(interruptedRequest([{ role: "user", content: "set department to IT" }, { role: "assistant", content: "…" },
  { role: "user", content: "and save" }]), "set department to IT");
assert.equal(interruptedRequest([{ role: "user", content: "make it July 20" }, { role: "user", content: "save it" }]),
  "make it July 20");

// A cut-off reply that had already said something keeps its words and the marker.
assert.equal(isInterruptedReply({ role: "assistant", content: `Setting the joining date… ${INTERRUPTED_TURN_MARKER}` }), true);
assert.equal(isInterruptedReply({ role: "assistant", content: "Done." }), false);
assert.equal(isInterruptedReply({ role: "user", content: INTERRUPTED_TURN_MARKER }), false);

// Quotes in the request cannot break the instruction.
assert.match(interruptedContextLine(true, [{ role: "user", content: 'name "Ann"' }, { role: "assistant", content: INTERRUPTED_TURN_MARKER },
  { role: "user", content: "save" }]), /unfinished request was: "name 'Ann'"/);
console.log("veda-interrupt: ok");
