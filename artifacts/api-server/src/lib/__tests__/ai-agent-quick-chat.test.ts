// Exercise the real chat handler with a synthetic tenant and immediate browser acknowledgements.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { recordUiAck } from "../ai-agent-ui-ack.ts";

Object.assign(process.env, {
  DATABASE_URL: "postgres://localhost:1/unused",
  VEDA_BRAIN: "engine",
  AGENT_ENGINE_URL: "http://localhost:1",
  AGENT_ENGINE_API_KEY: "qa",
  AI_API_URL: "http://localhost:1",
  AI_MODEL: "qa",
  AI_API_KEY: "qa",
});
const { companyDbContext } = await import("@workspace/db");
const interval = globalThis.setInterval;
globalThis.setInterval = ((fn: any, ms: number, ...args: any[]) =>
  interval(fn, ms, ...args).unref()) as typeof setInterval;
const { default: router, emitExecutedTool } =
  await import("../../routes/agent.ts").finally(() => {
    globalThis.setInterval = interval;
  });
const handle = (router as any).stack.find(
  (l: any) => l.route?.path === "/agent/chat",
).route.stack[0].handle;
const tenant = { userId: 90001, companyId: 90002, sessionId: "quick-test" };
const calls: string[] = [];
globalThis.fetch = async (url) => {
  calls.push(String(url));
  throw Error("No network in this test");
};
const mockDb = {
  async query(sql: any) {
    const text = typeof sql === "string" ? sql : sql.text;
    if (/INSERT INTO veda_tasks/i.test(text)) return { rows: [{ id: 1 }] };
    if (/COUNT\(\*\).*FROM assets/i.test(text)) return { rows: [{ cnt: 42 }] };
    return { rows: [] };
  },
};
async function run(question: string) {
  const req = {
    headers: {},
    session: { ...tenant, isAdmin: true },
    log: { info() {}, warn() {}, error() {} },
    body: {
      messages: [{ role: "user", content: question }],
      agentSessionId: tenant.sessionId,
      currentPath: "/dashboard",
      pageCatalog: [{ label: "Employees", path: "/employees" }],
      appRoutes: [{ path: "/employees", module: "employees" }],
    },
  };
  const start = performance.now();
  const events: any[] = [];
  const res = Object.assign(new EventEmitter(), {
    setHeader() {},
    end() {
      this.emit("finish");
      this.emit("close");
    },
    write(value: string) {
      if (!value.startsWith("data: ")) return;
      const event = JSON.parse(value.slice(6));
      events.push(event);
      if (event.type === "navigate") {
        recordUiAck({
          ...tenant,
          action: "navigate",
          ok: true,
          path: event.path,
          at: Date.now(),
        });
        recordUiAck({
          ...tenant,
          action: "screen",
          ok: true,
          at: Date.now(),
          after: "navigate",
          screen: {
            path: event.path,
            title: "Employees",
            dialog: null,
            formOpen: false,
            formFields: 0,
            fieldErrors: [],
            fieldLabels: [],
          },
        });
      }
    },
  });
  await companyDbContext.run(mockDb as any, () => handle(req, res));
  console.log(
    "Chat handler with synthetic database and client",
    question,
    Math.round(performance.now() - start),
    "ms",
  );
  assert.equal(events.at(-1)?.type, "done");
  return events
    .filter((e) => e.type === "text")
    .map((e) => e.content)
    .join("");
}
assert.match(await run("How many assets do we have?"), /42 assets/i);
assert.match(await run("Open Employees"), /Opened Employees/i);
assert.equal(
  calls.some((u) => u.includes("/agent/runs")),
  false,
);

const accept = (router as any).stack.find(
  (l: any) => l.route?.path === "/agent/ui-ack",
).route.stack[0].handle;
for (const saved of [true, false]) {
  const messages: any[] = [];
  const turn = { submittedThisTurn: true };
  const start = performance.now();
  await emitExecutedTool(
    {
      write(data: string) {
        const event = JSON.parse(data.slice(6));
        if (event.type !== "form_action") return;
        assert.ok(event.actionId);
        setTimeout(
          () =>
            void accept(
              {
                session: tenant,
                body: {
                  sessionId: tenant.sessionId,
                  action: "screen",
                  after: event.type,
                  actionId: event.actionId,
                  ok: true,
                  screen: {
                    path: "/example",
                    formOpen: !saved,
                    saveCheck: saved
                      ? { saved, via: "closed" }
                      : { saved, blockers: ["Required"] },
                  },
                },
              },
              { json() {} },
            ),
          25,
        );
      },
    },
    {
      id: "test",
      type: "function",
      function: { name: "submitCurrentForm", arguments: "{}" },
    },
    { _formAction: true, action: "save", _turn: turn },
    messages,
    tenant,
    { verifyScreen: true },
  );
  const elapsed = performance.now() - start;
  const evidence = JSON.parse(messages.at(-1).content);
  assert.equal(evidence.saveCheck.saved, saved);
  assert.equal(turn.submittedThisTurn, saved);
  if (!saved) assert.equal(evidence.ok, false);
  assert.ok(elapsed < 1500, "Save acknowledgement timed out");
  console.log("Synthetic save report", saved, Math.round(elapsed), "ms");
}

const { retrieveSimilarChunks } = await import("../ai-agent-memory-vectors.ts");
process.env.VEDA_GATEWAY_URL = "http://localhost:1";
let attempts = 0;
globalThis.fetch = async (_url, init) =>
  new Promise<Response>((_, reject) => {
    attempts++;
    init!.signal!.addEventListener(
      "abort",
      () => reject(new Error("timeout")),
      { once: true },
    );
  });
const slowGateway = {
  async query(sql: string) {
    return {
      rows: sql.includes("FROM veda_memory_chunks")
        ? [{ id: 1, content: "warehouse inventory", embedding: [0] }]
        : [],
    };
  },
};
const fail = setTimeout(() => {
  throw Error("Optional memory lookup held up the turn");
}, 1800);
const hits = await companyDbContext.run(slowGateway as any, () =>
  retrieveSimilarChunks({
    companyId: 1,
    userId: 1,
    query: "warehouse inventory",
  }),
);
clearTimeout(fail);
assert.equal(attempts, 1);
assert.equal(hits[0]?.id, 1);
console.log("Memory lookup deadline and local matching verified");
