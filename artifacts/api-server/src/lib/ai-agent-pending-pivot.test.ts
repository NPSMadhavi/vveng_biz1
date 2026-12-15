/** A save question is waiting and the user asks for something else: the new request runs. Run: npx tsx src/lib/veda-pending-pivot.test.ts */
import assert from "node:assert/strict";
import type { AgentRunView } from "./agent-engine-client.ts";
import { isNewRequestWhilePending } from "./ai-agent-confirm-loop.ts";
import { brainOwner, driveBrainTurn } from "./ai-agent-brain.ts";

// ── From the stress test: "Shall I save this employee?" was asked twice while the user moved on ──
for (const pivot of [
  "open a form that i can send as an email",
  "no, open the invoices page",
  "actually send this invoice to the customer by email",
  "print the invoice",
  "import some employees",
  "forget it, go to the dashboard",
]) {
  assert.equal(isNewRequestWhilePending("awaiting_approval", pivot), true, pivot);
}
// A long sentence that is no decision is a new request while an approval waits.
assert.equal(isNewRequestWhilePending("awaiting_approval", "what is the total of all unpaid invoices this month"), true);

// Answers to the waiting question still answer it.
for (const answer of ["yes", "Yes please", "no", "save it", "go ahead", "change the salary to 5000", "don't save", "cancel", "later"]) {
  assert.equal(isNewRequestWhilePending("awaiting_approval", answer), false, answer);
}
// A reply to "Which module?" (awaiting_input) is the answer, not a new request.
for (const answer of ["employees", "the customers one", "upto u", "whatever you think is best for testing"]) {
  assert.equal(isNewRequestWhilePending("awaiting_input", answer), false, answer);
}
assert.equal(isNewRequestWhilePending("awaiting_input", "open the dashboard"), true);

// ── driveBrainTurn starts the new request instead of continuing the old run ──
const view = (v: Partial<AgentRunView>): AgentRunView => ({ run_id: "r2", session_id: "s", status: "completed", ...v } as AgentRunView);
async function main() {
  const continued: unknown[] = [];
  let started = 0;
  const out = await driveBrainTurn({
    owner: brainOwner(1, 7), message: "open a form that i can send as an email", requestId: "q1",
    pending: { runId: "old", pendingId: "p-old", status: "awaiting_approval", owner: brainOwner(1, 7), at: Date.now() },
    start: async () => { started++; return view({ response: "Opened a new invoice." }); },
    execute: async () => ({ ok: true, content: {} }),
    continueRun: async (...a) => { continued.push(a); return view({ response: "Shall I save this employee?" }); },
  });
  assert.equal(started, 1, "the new request started a run");
  assert.equal(continued.length, 0, "the old save question was not asked again");
  assert.equal(out.text, "Opened a new invoice.");

  // "yes" still answers the waiting question.
  let started2 = 0;
  const sent: any[] = [];
  await driveBrainTurn({
    owner: brainOwner(1, 7), message: "yes", requestId: "q2",
    pending: { runId: "old", pendingId: "p-old", status: "awaiting_approval", owner: brainOwner(1, 7), at: Date.now() },
    start: async () => { started2++; return view({}); },
    execute: async () => ({ ok: true, content: {} }),
    continueRun: async (runId, p) => { sent.push({ runId, ...p }); return view({ response: "Saved." }); },
  });
  assert.equal(started2, 0);
  assert.equal(sent[0].runId, "old");

  // A question she asked (awaiting_input) is never carried on: the next message starts a new run,
  // so a new question gets its own answer (it used to get the answer to the question before).
  for (const message of ["What is our total income for this financial year?", "vendor", "employees"]) {
    let started3 = 0, continued3 = 0;
    const out3 = await driveBrainTurn({
      owner: brainOwner(1, 7), message, requestId: "q3",
      pending: { runId: "old", pendingId: "p-old", status: "awaiting_input", owner: brainOwner(1, 7), at: Date.now() },
      start: async () => { started3++; return view({ response: "Total income is SGD 57,356.25." }); },
      execute: async () => ({ ok: true, content: {} }),
      continueRun: async () => { continued3++; return view({ response: "Do you mean tax filings?" }); },
    });
    assert.equal(started3, 1, message);
    assert.equal(continued3, 0, message);
    assert.equal(out3.text, "Total income is SGD 57,356.25.");
  }
  console.log("veda-pending-pivot: ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
