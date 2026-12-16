/**
 * "Previously what I said" re-ran "open dashboard". The agent answers questions about the
 * conversation from the history it is sent (no phrase matching in code): the history goes in
 * order with the earlier user turns, the guidance says to quote them and call no tool, and with
 * no earlier user message the model is told so.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { earlierMessagesLine, engineHistoryFromMessages, NO_EARLIER_MESSAGE_LINE } from "./ai-agent-agent-route.ts";

const turns = [
  { role: "user", content: "open dashboard" },
  { role: "assistant", content: "Opened Dashboard." },
  { role: "user", content: "previously what I said" },
];
// The earlier user turn goes to the agent, in order; the current one is sent as the message.
assert.deepEqual(engineHistoryFromMessages(turns), [
  { role: "user", content: "open dashboard" },
  { role: "assistant", content: "Opened Dashboard." },
]);
assert.equal(earlierMessagesLine(turns), "");
// Nothing before: the model is told there is no earlier message.
assert.equal(earlierMessagesLine([{ role: "user", content: "previously what I said" }]), NO_EARLIER_MESSAGE_LINE);
assert.equal(earlierMessagesLine([{ role: "assistant", content: "Hi!" }, { role: "user", content: "what did I say" }]), NO_EARLIER_MESSAGE_LINE);

const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /unfinishedBulkFillLine\(owner\),\s*earlierMessagesLine\(messages\),/);

// Engine and fallback prompts both carry the rule.
const cfg = (f: string) => readFileSync(new URL(`../../config/veda/${f}`, import.meta.url), "utf8");
for (const f of ["engine-guidance.md", "gateway-compact-prompt.md", "gateway-qa-prompt.md"]) {
  assert.match(cfg(f), /A question about the conversation itself \("previously what I said"/, f);
  assert.match(cfg(f), /call no tool and do not repeat that request|Call no tool and do not repeat that request/, f);
}
console.log("veda-recall-history: ok");
