/**
 * The model server (gateway, llama-server or the tunnel) drops a call: it is tried once more before
 * the turn fails, the failure is logged with its address, status and cause, and the user is told
 * calmly, never with the transport error. Run: npx tsx src/lib/ai-agent-gateway-retry.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.DATABASE_URL ||= "postgres://t:t@localhost:5432/t"; // imported modules need it; never connected
process.env.VEDA_GATEWAY_URL = "http://gateway.test:8001";
process.env.VEDA_LLM_MODEL = "test-model"; // no model lookup
process.env.VEDA_API_KEY = "secret-key-123";
process.env.VEDA_RETRY_DELAY_MS = "1";

const { vedaChat, GatewayCallError, isTransientGatewayError, publicAiError, AI_UNREACHABLE } = await import("./ai-agent-gateway.ts");

const realFetch = globalThis.fetch;
const realWarn = console.warn;
const logs: any[] = [];
console.warn = (...args: any[]) => { logs.push(args); };

type Step = "ok" | "network" | "hang" | number | "empty";
let calls: string[] = [];
function script(steps: Step[]) {
  calls = [];
  logs.length = 0;
  let i = 0;
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    calls.push(String(url));
    const step = steps[Math.min(i++, steps.length - 1)];
    if (step === "network") {
      return Promise.reject(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }));
    }
    if (step === "hang") {
      return new Promise((_r, reject) => init?.signal?.addEventListener("abort", () =>
        reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
    }
    if (typeof step === "number") return Promise.resolve(new Response("Bad Gateway", { status: step }));
    if (step === "empty") return Promise.resolve(new Response(JSON.stringify({ response: "" }), { status: 200 }));
    return Promise.resolve(new Response(JSON.stringify({ response: "There are 3 pending bills." }), { status: 200 }));
  }) as typeof fetch;
}

// ── 1. One transient failure, then the retry answers ──
for (const first of ["network", 502, 503, 504, 500, "empty"] as Step[]) {
  script([first, "ok"]);
  assert.equal(await vedaChat("vendors pending", { timeoutMs: 2000 }), "There are 3 pending bills.", String(first));
  assert.equal(calls.length, 2, `${first}: retried once`);
  const log = logs.find((l) => l[0] === "[veda-gateway] chat call failed")?.[1];
  assert.ok(log, `${first}: failure logged`);
  assert.equal(log.willRetry, true);
  assert.equal(log.url, "http://gateway.test:8001/api/v1/chat", "logged address, no query or key");
  if (typeof first === "number") assert.equal(log.status, first);
  if (first === "network") assert.equal(log.cause, "ECONNREFUSED", "root cause logged (tunnel or server down)");
}

// The gateway is told the same limit, so it stops the model when this call gives up.
{
  let sent: any;
  globalThis.fetch = ((_u: string, init?: RequestInit) => { sent = JSON.parse(String(init?.body)); return Promise.resolve(new Response(JSON.stringify({ response: "ok" }), { status: 200 })); }) as typeof fetch;
  await vedaChat("hello", { timeoutMs: 240_000 });
  assert.equal(sent.timeout_sec, 240);
  await vedaChat("hello", { timeoutMs: 900_000 });
  assert.equal(sent.timeout_sec, 600, "the gateway accepts at most 600");
}

// ── 2. A timeout gets its own fresh time limit on the retry ──
{
  script(["hang", "ok"]);
  const t0 = Date.now();
  assert.equal(await vedaChat("total bank balance", { timeoutMs: 60 }), "There are 3 pending bills.");
  assert.equal(calls.length, 2);
  assert.ok(Date.now() - t0 < 2000);
  const log = logs.find((l) => l[0] === "[veda-gateway] chat call failed")?.[1];
  assert.equal(log.kind, "timeout");
}

// ── 3. Still down after the retry: exactly two tries, a classified error, a calm message ──
{
  script(["network", "network", "network"]);
  let caught: any;
  await vedaChat("hello", { timeoutMs: 2000 }).catch((e) => { caught = e; });
  assert.equal(calls.length, 2, "one retry only");
  assert.ok(caught instanceof GatewayCallError && caught.kind === "network");
  const failures = logs.filter((l) => l[0] === "[veda-gateway] chat call failed").map((l) => l[1]);
  assert.deepEqual(failures.map((f) => [f.attempt, f.willRetry]), [[1, true], [2, false]]);
  const said = publicAiError(caught);
  assert.equal(said, "I couldn't reach the AI service right now. Please try again in a moment.");
  assert.equal(said, AI_UNREACHABLE);
  assert.doesNotMatch(said, /fetch failed|ECONN|gateway|502|timed out|http/i, "no transport detail for the user");
}
{
  script([503, 503]);
  await assert.rejects(vedaChat("hello", { timeoutMs: 2000 }), (e: any) => e.kind === "http" && e.status === 503);
  assert.equal(calls.length, 2);
}

// ── 4. Not retried: a refused key or bad request, and the user cancelling ──
for (const status of [400, 401, 403, 422]) {
  script([status, "ok"]);
  await assert.rejects(vedaChat("hello", { timeoutMs: 2000 }), (e: any) => e.status === status);
  assert.equal(calls.length, 1, `${status}: not retried`);
}
{
  script(["hang", "ok"]);
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), 20);
  await assert.rejects(vedaChat("hello", { timeoutMs: 5000, signal: ctrl.signal }), (e: any) => e.kind === "cancelled");
  assert.equal(calls.length, 1, "a barge-in is not retried");
}
assert.equal(isTransientGatewayError(new Error("x")), false);

// ── 5. The key never reaches the log ──
{
  script([502, 502]);
  globalThis.fetch = ((url: string) => { calls.push(url); return Promise.resolve(new Response("bad key secret-key-123", { status: 502 })); }) as typeof fetch;
  await vedaChat("hello", { timeoutMs: 2000 }).catch(() => {});
  assert.doesNotMatch(JSON.stringify(logs), /secret-key-123/);
}

// ── 6. The panel says the same calm words, and the chat route logs where it broke ──
const panel = readFileSync(new URL("../../../po-app/src/components/agent-panel.tsx", import.meta.url), "utf8");
assert.ok(panel.includes(`const AI_UNREACHABLE = "I couldn't reach the AI service right now. Please try again in a moment.";`));
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.ok(route.includes("kind: e?.kind, url:"), "the chat route logs the failure's kind and address");

globalThis.fetch = realFetch;
console.warn = realWarn;
console.log("ai-agent-gateway-retry: ok");
