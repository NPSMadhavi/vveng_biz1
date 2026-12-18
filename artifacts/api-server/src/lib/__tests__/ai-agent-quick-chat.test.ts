// Exercise the real chat handler with a synthetic tenant and immediate browser acknowledgements.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { recordUiAck } from "../ai-agent-ui-ack.ts";
import { sanitizeScreen } from "../ai-agent-screen-check.ts";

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
const { organizationView } = await import("../ai-agent-organization-tools.ts");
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
let renames = 0;
let draftIncome = "3006.25";
const year = new Date().getFullYear();
let taskWrites = 0;
const dbDelay = Number(process.env.VEDA_QA_DB_DELAY_MS || 0);
const mockDb = {
  async query(sql: any) {
    const text = typeof sql === "string" ? sql : sql.text;
    if (/^\s*(INSERT INTO veda_task(s|_steps)|UPDATE veda_tasks)\b/i.test(text)) {
      taskWrites++;
      if (dbDelay) await new Promise(resolve => setTimeout(resolve, dbDelay));
    }
    if (text.includes("LEFT JOIN financial_years")) return { rows: [{
      country: "SG", currency: "SGD", start_date: year + "-01-01", end_date: year + "-12-31",
    }] };
    if (text.includes("FROM income_records") && text.includes("lower(status)='draft'")) {
      return { rows: [{ income: draftIncome, expenses: "51.05" }] };
    }
    if (/SELECT id FROM asset_organizations WHERE company_id/.test(text)) return { rows: [{ id: 19 }] };
    if (/SELECT id, name, code, customer_id/.test(text)) return { rows: [{ id: 19, name: "Old name" }] };
    if (/^\s*UPDATE asset_organizations/.test(text)) {
      renames++;
      return { rows: [{ id: 19, name: "Praveen solutions" }] };
    }
    if (/INSERT INTO veda_tasks/i.test(text)) return { rows: [{ id: 1 }] };
    if (/COUNT\(\*\).*FROM assets/i.test(text)) return { rows: [{ cnt: 42 }] };
    return { rows: [] };
  },
};
async function run(question: string, session = { ...tenant, isAdmin: true }, history: Array<{role: string; content: string}> = []) {
  const req = {
    headers: {},
    session,
    log: { info() {}, warn() {}, error() {} },
    body: {
      messages: [...history, { role: "user", content: question }],
      agentSessionId: tenant.sessionId,
      currentPath: "/dashboard",
      pageCatalog: [{ label: "Employees", path: "/employees" },
        { label: "Payroll Processing", group: "Payroll", path: "/payroll" }],
      appRoutes: [{ path: "/employees", module: "employees" }, {path: "/payroll", module: "payroll"}],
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
          actionId: event.actionId,
          ok: true,
          at: Date.now(),
          after: "navigate",
          screen: {
            path: event.path.split("?")[0],
            ...(event.expectedId ? { selectedRecord: { id: 19, name: "Praveen solutions" } } : {}),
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
console.log("Task writes per count", taskWrites);
assert.equal(taskWrites, 3, "create task, record tool, complete task");
assert.match(await run("Open Employees"), /Opened Employees/i);
assert.match(await run("open employee"), /Opened Employees/i);
assert.match(await run("Navigate to the employee page"), /Opened Employees/i);
assert.match(await run("open payroll"), /Opened Payroll Processing/i);
assert.match(await run("Can you open the payroll page please?"), /Opened Payroll Processing/i);
const finance = { ...tenant, isAdmin: true };
const total = await run("what is the total income of this year", finance);
assert.ok(total.includes(year + "-01-01") && total.includes(year + "-12-31"), total);
assert.match(total, /SGD\s*3,006\.25/);
assert.equal(await run("same", finance), total);
draftIncome = "3100.15";
assert.match(await run("latest", finance), /3,100\.15/);
assert.match(await run("but here showing 3000 something", finance), /3,100\.15.*cash and bank/);
assert.match(await run("why", finance), /cash and bank entries plus drafts/);
draftIncome = "0";
assert.match(await run("same again", finance), /SGD\s*0\.00/);
draftIncome = "3100.15";
assert.match(await run("what is the net profit this year", finance), /3,049\.10/);
draftIncome = "bad";
assert.match(await run("total income this year", finance), /couldn't verify/);
assert.equal(
  calls.some((u) => u.includes("/agent/runs")),
  false,
);

const offline = globalThis.fetch;
let feedback: any;
globalThis.fetch = async (url, init) => {
  if (!String(url).includes("/agent/runs")) return offline(url, init);
  if (String(url).endsWith("/continue")) {
    feedback = JSON.parse(String(init?.body)).tool_results[0];
    return Response.json({ run_id: "rename", status: "completed", response: "Organization renamed to Praveen solutions." });
  }
  return Response.json({ run_id: "rename", status: "awaiting_tool_execution", pending_id: "pending",
    tool_calls: [{ id: "rename-19", name: "updateOrganization", approved: true,
      arguments: { id: 19, name: "Praveen solutions" } }] });
};
await run("Rename organization 19 to Praveen solutions");
globalThis.fetch = offline;
assert.equal(renames, 1, JSON.stringify(feedback));
assert.equal(feedback.content.display.recordConfirmed, true);

// A conversational question turns into an engine approval after "go ahead".
// The same change must run once without another question.
const conversation = { ...tenant, isAdmin: true };
const question = "Do you want me to rename “Old name” to “Praveen solutions”?";
const request = "Can you rename the organisation to Praveen solutions?";
const call = { name: "updateOrganization", arguments: { id: 19, name: "Praveen solutions" } };
let approvals = 0;
let starts = 0;
globalThis.fetch = async (url, init) => {
  if (!String(url).includes("/agent/runs")) return offline(url, init);
  const body = JSON.parse(String(init?.body));
  if (String(url).endsWith("/continue")) {
    if (body.approved) {
      approvals++;
      return Response.json({ run_id: "next", status: "awaiting_tool_execution", pending_id: "ready",
        tool_calls: [{ ...call, id: "call-19", approved: true }] });
    }
    return Response.json({ run_id: "next", status: "completed", response: "Organization renamed to Praveen solutions." });
  }
  if (++starts === 1) return Response.json({ run_id: "first", status: "completed", response: question });
  return Response.json({ run_id: "next", status: "awaiting_approval", pending_id: "approval",
    question: "Shall I update the organization?", approval_for: [call] });
};
const asked = await run(request, conversation);
const answer = await run("go ahead", conversation, [{ role: "user", content: request }, { role: "assistant", content: asked }]);
globalThis.fetch = offline;
assert.equal(starts, 1);
assert.equal(approvals, 0, JSON.stringify({ asked, answer }));
assert.equal(renames, 2);
assert.match(answer, /renamed/i);

const accept = (router as any).stack.find(
  (l: any) => l.route?.path === "/agent/ui-ack",
).route.stack[0].handle;
for (const visibleName of ["Praveen solutions", "Old name"]) {
  const organization = { id: 19, name: "Praveen solutions" };
  const messages: any[] = [];
  const events: string[] = [];
  const id = crypto.randomUUID();
  await emitExecutedTool({
    write(line: string) {
      const ev = JSON.parse(line.slice(6));
      events.push(ev.type);
      if (ev.type !== "navigate") return;
      assert.equal(ev.path, "/projects/organizations-sites?vedaOrg=19");
      assert.equal(ev.expectedId, 19);
      assert.equal(ev.actionId, id);
      recordUiAck({ ...tenant, action: "navigate", ok: true, path: ev.path, at: Date.now() });
      recordUiAck({ ...tenant, action: "screen", ok: true, after: "navigate", actionId: id, at: Date.now(),
        screen: sanitizeScreen({ path: ev.path.split("?")[0], selectedRecord: { id: 19, name: visibleName } }) });
    },
  } as any, { id, type: "function", function: { name: "updateOrganization", arguments: "{}" } },
  { updated: true, organization, previousName: "Old name", ...organizationView(19, organization.name) },
  messages, tenant, { verifyScreen: true });
  const evidence = JSON.parse(messages.at(-1).content);
  assert.ok(events.includes("data_changed"));
  assert.equal(evidence.updated, true);
  assert.deepEqual(evidence.organization, organization);
  assert.equal(evidence.display.pageConfirmed, true);
  assert.equal(evidence.display.recordConfirmed, visibleName === organization.name);
}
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
assert.deepEqual(await companyDbContext.run(mockDb as any, () =>
  retrieveSimilarChunks({ companyId: 1, userId: 1, query: "warehouse inventory" }),
), []);
assert.equal(attempts, 0, "no embedding request for empty history");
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
