/**
 * The user talks over her: the browser cancels its request and the server stops the model at once
 * (engine or gateway call closed), for any model. Run: npx tsx src/lib/veda-barge-in-abort.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.DATABASE_URL ||= "postgres://t:t@localhost:5432/t"; // imported modules need it; never connected
process.env.AGENT_ENGINE_URL = "http://engine.test";
process.env.AGENT_ENGINE_API_KEY = "k";

const { AgentEngineError, continueAgentRun, createAgentRun } = await import("./agent-engine-client.ts");
const { BrainTurnSuperseded, driveBrainTurn } = await import("./ai-agent-brain.ts");

// A model that keeps generating until its HTTP request is closed.
let closed = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = ((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
  init?.signal?.addEventListener("abort", () => {
    closed++;
    reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
  });
})) as typeof fetch;

// ── 1. Engine call closed the moment the user cuts in ──
{
  const ctrl = new AbortController();
  const p = createAgentRun({ owner: "1:2", message: "fill dummy data", signal: ctrl.signal });
  setTimeout(() => ctrl.abort(), 20);
  const t0 = Date.now();
  await assert.rejects(p, (e: any) => e instanceof AgentEngineError && e.code === "cancelled");
  assert.ok(Date.now() - t0 < 1000, "stopped at once, not at the 60 s timeout");
  assert.equal(closed, 1, "the HTTP request to the engine was closed");
}
// Already cancelled: nothing is sent.
{
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(continueAgentRun("run1", { owner: "1:2", pendingId: "p", signal: ctrl.signal }),
    (e: any) => e.code === "cancelled");
  assert.equal(closed, 1);
}

// ── 2. The turn stops quietly (no fallback model run, no reply) ──
{
  const ctrl = new AbortController();
  const p = driveBrainTurn({
    owner: "1:2", message: "fill dummy data", pending: null, requestId: "r1", signal: ctrl.signal,
    start: () => createAgentRun({ owner: "1:2", message: "fill dummy data", signal: ctrl.signal }),
    execute: async () => ({ ok: true, content: {} }),
  });
  setTimeout(() => ctrl.abort(), 20);
  await assert.rejects(p, (e: any) => e instanceof BrainTurnSuperseded);
}
// Cancelled between tool steps: no further tool runs, the engine is not asked again.
{
  const ctrl = new AbortController();
  let ran = 0;
  let continued = 0;
  const p = driveBrainTurn({
    owner: "1:2", message: "x", pending: null, requestId: "r2", signal: ctrl.signal,
    start: async () => ({
      run_id: "run", session_id: "s", status: "awaiting_tool_execution", pending_id: "p",
      tool_calls: [{ id: "a", name: "navigateTo", arguments: {} }, { id: "b", name: "fillCurrentForm", arguments: {} }],
    }),
    execute: async () => { ran++; ctrl.abort(); return { ok: true, content: {} }; },
    continueRun: (async () => { continued++; throw new Error("not reached"); }) as any,
  });
  await assert.rejects(p, (e: any) => e instanceof BrainTurnSuperseded);
  assert.equal(ran, 1, "the second tool never ran");
  assert.equal(continued, 0);
}
globalThis.fetch = realFetch;

// ── 3. Wiring: the request's close aborts the engine and the gateway calls ──
const agent = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(agent, /res\.on\("close", \(\) => \{\s*if \(res\.writableEnded\) return;\s*clientGone = true;\s*turnAbort\.abort\(\);/);
assert.match(agent, /isCurrent,\s*signal: turnAbort\.signal,/, "engine run");
assert.match(agent, /requestId: turnRequestId,\s*signal: turnAbort\.signal,/, "createAgentRun");
assert.match(agent, /gwCfg\.chatTimeoutMs,\s*signal: turnAbort\.signal,/, "gateway fallback");
const gateway = readFileSync(new URL("./ai-agent-gateway.ts", import.meta.url), "utf8");
assert.match(gateway, /const onCancel = \(\) => controller\.abort\(\);/);
assert.match(gateway, /opts\?\.signal\?\.addEventListener\("abort", onCancel, \{ once: true \}\);/);

// ── 4. The same interruption rule for every model (gpt-oss, qwen) ──
const { VEDA_TURN_RULES } = await import("./ai-agent-system-prompt.ts");
assert.match(VEDA_TURN_RULES, /\[Interrupted by user before completing action\]/);
assert.match(VEDA_TURN_RULES, /builds on that request[^.]*finish the unfinished request first/);
assert.match(VEDA_TURN_RULES, /cancels or switches[^.]*drop the unfinished request/);
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
const interruptRule = VEDA_TURN_RULES.split("\n").find((l) => l.includes("[Interrupted by user"))!;
assert.ok(guidance.includes(interruptRule.slice(2)), "engine guidance has the same interruption rule");

console.log("veda-barge-in-abort: ok");
