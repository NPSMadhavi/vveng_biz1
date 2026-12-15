/**
 * A turn never ends without words, and a dropped connection to the engine is tried once more.
 * Both used to end in "I can't reach the AI right now". Run: npx tsx src/lib/ai-agent-no-words.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
process.env.DATABASE_URL ||= "postgres://test:test@localhost:5432/test"; // imported modules need it; never connected
const { hasNoWords } = await import("./ai-agent-turn-reply.ts");
const { AgentEngineError, AgentRunConflict, createAgentRun, isTransientEngineError } = await import("./agent-engine-client.ts");

// ── A tool call written as text, or nothing, has no words; real answers do ──
for (const none of ['{"path":"Ap","prefill":{},"reason":"Open Vendor Invoices"}', "", "   ", "```json\n{\"name\":\"navigateTo\"}\n```", "[]"]) {
  assert.equal(hasNoWords(none), true, none);
}
for (const words of ["4.", "Okay.", "There are two supplier bills still pending payment.", "SGD 8,050.00", "Total: {a lot}"]) {
  assert.equal(hasNoWords(words), false, words);
}

// ── Which engine failures get one more try ──
assert.equal(isTransientEngineError(new AgentEngineError("x", "network")), true);
assert.equal(isTransientEngineError(new AgentEngineError("x", "http", 502)), true);
assert.equal(isTransientEngineError(new AgentEngineError("x", "rate_limit", 429)), true);
assert.equal(isTransientEngineError(new AgentEngineError("x", "timeout")), false, "a busy model is not asked twice");
assert.equal(isTransientEngineError(new AgentEngineError("x", "cancelled")), false);
assert.equal(isTransientEngineError(new AgentEngineError("x", "auth", 401)), false);
assert.equal(isTransientEngineError(new AgentEngineError("x", "http", 400)), false);
assert.equal(isTransientEngineError(new AgentEngineError("x", "http", 504)), false, "a model step that timed out is not started again");

// ── createAgentRun: a dropped connection is retried once; a run the engine already has is used ──
process.env.AGENT_ENGINE_URL = "http://engine.test";
process.env.AGENT_ENGINE_API_KEY = "k";
const realFetch = globalThis.fetch;
const run = { run_id: "r1", session_id: "s", status: "completed", response: "Hi" };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
async function withFetch(responses: Array<() => Response>, fn: () => Promise<void>) {
  let i = 0;
  globalThis.fetch = (async () => { const r = responses[Math.min(i, responses.length - 1)]; i++; return r(); }) as typeof fetch;
  try { await fn(); } finally { globalThis.fetch = realFetch; }
  return i;
}
const base = { owner: "o", message: "hello", retryDelayMs: 1 };
let calls = await withFetch([() => { throw new TypeError("fetch failed"); }, () => reply(200, run)], async () => {
  assert.equal((await createAgentRun(base)).run_id, "r1");
});
assert.equal(calls, 2, "network drop: tried once more");
calls = await withFetch([() => reply(502, { detail: "bad gateway" }), () => reply(409, { ...run, run_id: "r-existing" })], async () => {
  assert.equal((await createAgentRun(base)).run_id, "r-existing");
});
assert.equal(calls, 2, "a retry the engine already has: its run is used");
calls = await withFetch([() => reply(500, {}), () => reply(500, {})], async () => {
  await assert.rejects(createAgentRun(base), AgentEngineError);
});
assert.equal(calls, 2, "only one more try");
calls = await withFetch([() => reply(401, {})], async () => {
  await assert.rejects(createAgentRun(base), AgentEngineError);
});
assert.equal(calls, 1, "a refused key is not retried");
assert.ok(AgentRunConflict);

// ── The route: a reply with no words is sent back once (never after a save), and never ends silent ──
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
assert.ok(route.includes("if (!bulkFill && !changedStoredData && (outcome.kind === \"answer\" || outcome.kind === \"ask\") && hasNoWords(outcome.text)) {"));
assert.ok(route.includes("outcome = await drive(wordsNowMessage(String(latestUserText), String(outcome.text || \"\")), `${requestId}-words`, null);"));
assert.ok(route.includes("if (!text) text = brainMessage(\"noWords\")"));
assert.ok(route.includes("if (hasNoWords(text)) return \"\";"));
const cfg = JSON.parse(readFileSync(new URL("../../config/veda/agent-config.json", import.meta.url), "utf8"));
assert.ok(cfg.brain.messages.noWords && cfg.brain.messages.wordsNow.includes("{reply}"));

console.log("ai-agent-no-words: ok");
