import assert from "node:assert/strict";
import { AgentEngineError, AgentRunConflict, type AgentRunView } from "../agent-engine-client.ts";
import {
  BrainTurnSuperseded,
  brainOwner,
  claimBrainTurn,
  releaseBrainTurn,
  activeBrainTurns,
  TURN_STALE_MS,
  brainTools,
  driveBrainTurn,
  savePendingBrainRun,
  takePendingBrainRun,
  toolSucceeded,
  promisesAction,
  actNowMessage,
  vedaBrainEnabled,
} from "../ai-agent-brain.ts";

const OWNER = brainOwner(1, 7);
const view = (v: Partial<AgentRunView>): AgentRunView => ({ run_id: "r1", session_id: "s", status: "completed", ...v } as AgentRunView);

// Off unless explicitly turned on.
delete process.env.VEDA_BRAIN;
assert.equal(vedaBrainEnabled(), false);
process.env.VEDA_BRAIN = "engine";
delete process.env.AGENT_ENGINE_URL;
assert.equal(vedaBrainEnabled(), false, "needs the engine URL and key too");

// Safety metadata rides along with each tool.
const tools = brainTools([{ type: "function", function: { name: "searchCustomers" } }, { type: "function", function: { name: "voidInvoice" } }]);
assert.deepEqual(tools[0].x_veda, { read_only: true, requires_approval: false, category: "erp" });
assert.equal(tools[1].x_veda.requires_approval, true);
assert.equal(tools[1].x_veda.read_only, false);

assert.equal(toolSucceeded({ id: 1 }), true);
for (const bad of [{ error: "x" }, { denied: true }, { needsConfirmation: true }]) assert.equal(toolSucceeded(bad), false);

async function main() {
  // Tool round trip: engine asks, BizOne executes, results go back, final answer.
  {
    const executed: string[] = [];
    const sent: any[] = [];
    const out = await driveBrainTurn({
      owner: OWNER, message: "how much does acme owe", pending: null, requestId: "q1",
      start: async () => view({ status: "awaiting_tool_execution", pending_id: "p1",
        tool_calls: [{ id: "c1", name: "searchCustomers", arguments: { query: "acme" } }] }),
      execute: async (call) => { executed.push(call.name); return { ok: true, content: [{ id: 4 }] }; },
      continueRun: async (runId, p) => { sent.push({ runId, ...p }); return view({ status: "completed", response: "Acme owes 1,500." }); },
    });
    assert.deepEqual(executed, ["searchCustomers"]);
    assert.deepEqual(sent[0].toolResults, [{ id: "c1", ok: true, content: [{ id: 4 }] }]);
    assert.equal(sent[0].pendingId, "p1");
    assert.deepEqual({ kind: out.kind, text: out.text, status: out.status }, { kind: "answer", text: "Acme owes 1,500.", status: "completed" });
  }

  // A thrown executor becomes a failed result; it never stops the run.
  {
    const sent: any[] = [];
    await driveBrainTurn({
      owner: OWNER, message: "x", pending: null, requestId: "q2",
      start: async () => view({ status: "awaiting_tool_execution", pending_id: "p", tool_calls: [{ id: "c1", name: "t", arguments: {} }] }),
      execute: async () => { throw new Error("db down"); },
      continueRun: async (_r, p) => { sent.push(p); return view({ status: "failed", response: "Could not." }); },
    });
    assert.deepEqual(sent[0].toolResults, [{ id: "c1", ok: false, content: { error: "db down" } }]);
  }

  // Save access ("don't ask, just save"): an approval the engine asks for is answered yes here and
  // the save runs in the same turn; a tool that always asks still reaches the user.
  {
    const sent: any[] = [];
    const executed: Array<{ name: string; approved: boolean }> = [];
    const out = await driveBrainTurn({
      owner: OWNER, message: "post it", pending: null, requestId: "qa",
      autoApprove: (names) => names.every((n) => n === "submitCurrentForm"),
      start: async () => view({ status: "awaiting_approval", pending_id: "p1", question: "Shall I post it?",
        approval_for: [{ name: "submitCurrentForm", arguments: {} }] }),
      execute: async (call) => { executed.push({ name: call.name, approved: call.approved }); return { ok: true, content: { saved: true } }; },
      continueRun: async (_r, p) => {
        sent.push(p);
        if (p.approved) return view({ status: "awaiting_tool_execution", pending_id: "p2",
          tool_calls: [{ id: "c1", name: "submitCurrentForm", arguments: {}, approved: true }] });
        return view({ status: "completed", response: "Posted the journal entry." });
      },
    });
    assert.equal(sent[0].approved, true, "approved without asking the user");
    assert.deepEqual(executed, [{ name: "submitCurrentForm", approved: true }]);
    assert.deepEqual({ kind: out.kind, text: out.text }, { kind: "answer", text: "Posted the journal entry." });

    const asked = await driveBrainTurn({
      owner: OWNER, message: "void it", pending: null, requestId: "qb",
      autoApprove: (names) => names.every((n) => n === "submitCurrentForm"),
      start: async () => view({ status: "awaiting_approval", pending_id: "p9", question: "Void INV1?",
        approval_for: [{ name: "voidInvoice", arguments: {} }] }),
      execute: async () => { throw new Error("must not run"); },
      continueRun: async () => { throw new Error("must not continue"); },
    });
    assert.deepEqual({ kind: asked.kind, text: asked.text }, { kind: "ask", text: "Void INV1?" });
  }

  // Approval pauses the turn and is kept for the next message, which continues the same run.
  {
    const out = await driveBrainTurn({
      owner: OWNER, message: "void inv 5", pending: null, requestId: "q3",
      start: async () => view({ status: "awaiting_approval", pending_id: "pa", question: "Void INV-5?" }),
      execute: async () => { throw new Error("must not run"); },
      continueRun: async () => { throw new Error("must not continue"); },
    });
    assert.equal(out.kind, "ask");
    assert.equal(out.text, "Void INV-5?");
    const session: any = {};
    if (out.kind === "ask") savePendingBrainRun(session, out.pending);
    assert.equal(takePendingBrainRun(session, brainOwner(2, 9)), null, "another user's pause is ignored");
    savePendingBrainRun(session, (out as any).pending);
    const pending = takePendingBrainRun(session, OWNER);
    assert.equal(pending?.runId, "r1");
    assert.equal(session.vedaBrainPending, undefined, "taken once");

    const calls: any[] = [];
    const next = await driveBrainTurn({
      owner: OWNER, message: "yes", pending, requestId: "q4",
      start: async () => { throw new Error("must continue, not start"); },
      execute: async (call) => { calls.push(call); return { ok: true, content: { voided: true } }; },
      continueRun: async (_r, p) => p.userInput === "yes"
        ? view({ status: "awaiting_tool_execution", pending_id: "pt", tool_calls: [{ id: "c9", name: "voidInvoice", arguments: { id: 5 }, approved: true }] })
        : view({ status: "completed", response: "Voided." }),
    });
    assert.equal(calls[0].approved, true);
    assert.equal(next.text, "Voided.");
  }

  // Expired pause: what they said starts a new run.
  {
    let started = false;
    await driveBrainTurn({
      owner: OWNER, message: "hello", requestId: "q5",
      pending: { runId: "old", pendingId: "p", status: "awaiting_input", owner: OWNER, at: Date.now() },
      start: async () => { started = true; return view({ response: "Hi" }); },
      execute: async () => ({ ok: true, content: null }),
      continueRun: async () => { throw new AgentEngineError("gone", "http", 404); },
    });
    assert.equal(started, true);
  }

  // Engine down mid-way is not hidden.
  await assert.rejects(driveBrainTurn({
    owner: OWNER, message: "x", pending: null, requestId: "q6",
    start: async () => { throw new AgentEngineError("timeout", "timeout"); },
    execute: async () => ({ ok: true, content: null }),
  }));

  // A retried continue (409) carries on from where the run already is.
  {
    const out = await driveBrainTurn({
      owner: OWNER, message: "x", pending: null, requestId: "q7",
      start: async () => view({ status: "awaiting_tool_execution", pending_id: "p", tool_calls: [{ id: "c1", name: "t", arguments: {} }] }),
      execute: async () => ({ ok: true, content: 1 }),
      continueRun: async () => { throw new AgentRunConflict(view({ status: "completed", response: "Already done." })); },
    });
    assert.equal(out.text, "Already done.");
  }

  // Runaway loops stop and say so.
  {
    let rounds = 0;
    const loop = view({ status: "awaiting_tool_execution", pending_id: "p", tool_calls: [{ id: "c", name: "t", arguments: {} }] });
    const out = await driveBrainTurn({
      owner: OWNER, message: "x", pending: null, requestId: "q8", maxRounds: 3,
      start: async () => loop,
      execute: async () => { rounds++; return { ok: true, content: 1 }; },
      continueRun: async () => loop,
    });
    assert.equal(rounds, 3);
    assert.equal(out.status, "partial");
  }
  {
    // A reply that announces an action is not the action (the tester's "I will navigate to Projects").
    for (const t of ["I will navigate to the Projects section for you.", "I'll open payroll now.", "Let me take you to invoices."]) {
      assert.equal(promisesAction(t), true, t);
    }
    for (const t of ["I've opened the payroll module for you.", "You're on the Invoices page.",
      "Could you tell me the project code?", "I will need the employee name first.", "Shall I save it?"]) {
      assert.equal(promisesAction(t), false, t);
    }
    const nudge = actNowMessage("open project", "I will navigate to the Projects section for you.");
    assert.ok(nudge.startsWith("open project"));
    assert.ok(nudge.includes("called no tool"));
  }
  // One turn at a time per user: a newer turn takes over; the older one runs no tool and asks the
  // engine for nothing more (two turns at once on one model make both several times slower).
  {
    const isCurrent = claimBrainTurn(OWNER);
    const executed: string[] = [];
    let continued = 0;
    const older = driveBrainTurn({
      owner: OWNER, message: "open payroll", pending: null, requestId: "old", isCurrent,
      start: async () => {
        claimBrainTurn(OWNER); // a newer message arrives while the engine is thinking
        return view({ status: "awaiting_tool_execution", pending_id: "p1", tool_calls: [{ id: "c1", name: "navigateTo", arguments: { key: "payroll" } }] });
      },
      execute: async (call) => { executed.push(call.name); return { ok: true, content: {} }; },
      continueRun: async () => { continued++; return view({ status: "completed", response: "x" }); },
    });
    await assert.rejects(older, BrainTurnSuperseded);
    assert.deepEqual(executed, []);
    assert.equal(continued, 0);

    // The newest turn runs normally; another user is not affected.
    const mine = claimBrainTurn(OWNER);
    const other = claimBrainTurn(brainOwner(1, 8));
    assert.equal(mine(), true);
    assert.equal(other(), true);
    const out = await driveBrainTurn({
      owner: OWNER, message: "open payroll", pending: null, requestId: "new", isCurrent: mine,
      start: async () => view({ status: "awaiting_tool_execution", pending_id: "p1", tool_calls: [{ id: "c1", name: "navigateTo", arguments: {} }] }),
      execute: async () => ({ ok: true, content: {} }),
      continueRun: async () => view({ status: "completed", response: "Opened Payroll." }),
    });
    assert.equal(out.text, "Opened Payroll.");
  }
  // The same user on another computer / tab has its own session: it never cancels this one
  // (repeated calls from a second system used to stop the first answering).
  {
    const laptop = claimBrainTurn(OWNER, "veda-engine:laptop");
    const desktop = claimBrainTurn(OWNER, "veda-engine:desktop");
    assert.equal(laptop(), true);
    assert.equal(desktop(), true);
    for (let i = 0; i < 5; i++) claimBrainTurn(OWNER, "veda-engine:desktop");
    assert.equal(laptop(), true, "repeated calls from the other system leave this turn running");
    // Within one session the newest turn still wins.
    const again = claimBrainTurn(OWNER, "veda-engine:laptop");
    assert.equal(laptop(), false);
    assert.equal(again(), true);
    // Finished turns free their slot; a slot left behind is swept after 60 s.
    releaseBrainTurn(OWNER, "veda-engine:laptop", again);
    const t0 = Date.now();
    claimBrainTurn(OWNER, "veda-engine:forgotten", t0);
    assert.ok(activeBrainTurns(t0) >= 1);
    const before = activeBrainTurns(t0);
    assert.equal(activeBrainTurns(t0 + TURN_STALE_MS + 1) < before, true, "stale turn cleared after 60 s");
  }
  console.log("veda-brain tests passed");
}

main().catch((e) => { console.error(e); process.exit(1); });
