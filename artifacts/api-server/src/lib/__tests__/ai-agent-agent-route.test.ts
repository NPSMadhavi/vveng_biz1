/**
 * The history sent to the engine only grows at its end from one turn to the next (its start moves
 * in steps), so the model server can reuse the prompt it has already read.
 */
import assert from "node:assert/strict";
import { engineHistoryFromMessages, stableTail } from "../ai-agent-agent-route.ts";

const nums = (n: number) => Array.from({ length: n }, (_, i) => i);

// Short conversations: everything.
assert.deepEqual(stableTail(nums(5), 12), nums(5));
assert.deepEqual(stableTail(nums(12), 12), nums(12));
// Longer: between 12 and 23 kept; the start stays put until it can jump 12 at once.
assert.equal(stableTail(nums(13), 12)[0], 0);
assert.equal(stableTail(nums(23), 12).length, 23);
assert.equal(stableTail(nums(24), 12)[0], 12);
assert.equal(stableTail(nums(35), 12)[0], 12);
assert.equal(stableTail(nums(36), 12)[0], 24);

// Turn after turn (user + assistant each), the next history starts like the last one, except when
// the start jumps: at most once every 6 turns.
let jumps = 0;
const chat: Array<{ role: string; content: string }> = [];
let previous: Array<{ role: string; content: string }> = [];
for (let turn = 0; turn < 30; turn++) {
  chat.push({ role: "user", content: `ask ${turn}` });
  const history = engineHistoryFromMessages(chat, 12);
  assert.ok(history.length <= 23);
  const keepsStart = previous.every((m, i) => history[i] && history[i].content === m.content);
  if (!keepsStart) jumps++;
  previous = history;
  chat.push({ role: "assistant", content: `answer ${turn}` });
}
assert.ok(jumps <= 5, `start moved ${jumps} times in 30 turns`);

// The latest user message is sent separately, not in the history.
const h = engineHistoryFromMessages([{ role: "user", content: "a" }, { role: "assistant", content: "b" }, { role: "user", content: "c" }]);
assert.deepEqual(h.map((m) => m.content), ["a", "b"]);

console.log("veda-agent-route tests passed");
