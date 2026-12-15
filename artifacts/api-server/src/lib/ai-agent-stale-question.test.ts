/**
 * From the live accounting test: a question she asked must not swallow the next request, a
 * one-word answer to it is taken, the Balance Sheet is read off the screen, and a void needs the
 * user's own reason. Run: npx tsx src/lib/ai-agent-stale-question.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AgentRunView } from "./agent-engine-client.ts";
import { brainOwner, driveBrainTurn } from "./ai-agent-brain.ts";
import { afterQuestionMessage, questionPending } from "./ai-agent-confirm-loop.ts";
import { reasonFromUser, VOID_REASON_NEEDED } from "./ai-agent-turn-reply.ts";
import { sanitizeMetrics } from "./ai-agent-screen-check.ts";

const owner = brainOwner(1, 7);
const view = (v: Partial<AgentRunView>): AgentRunView => ({ run_id: "new", session_id: "s", status: "completed", ...v } as AgentRunView);

// ── 1. The transcript: each new request gets its own answer, never the last turn's follow-up ──
// A fake engine that answers whatever message it is given about that message only, and an old run
// that, if it were carried on, would answer its own (earlier) question: the one-turn lag.
const turns: Array<{ say: string; asked: string; reply: string; staleReply: string }> = [
  {
    say: "Record an income entry of SGD 5,000 received from a customer",
    asked: "Which account code or name should I use for the internet and utilities expense?",
    reply: "Which income account should I credit for the SGD 5,000?",
    staleReply: "Which expense account should I post the SGD 450 to?",
  },
  {
    say: "Check if the debit and credit amounts on this journal entry balance before saving",
    asked: "Which income account should I credit for the SGD 5,000?",
    reply: "The debits and credits both total SGD 450.00, so the entry balances.",
    staleReply: "Which income account should I credit for the SGD 5,000?",
  },
];
async function main() {
  for (const status of ["awaiting_input", "awaiting_approval"] as const) {
    for (const t of turns) {
      let started = 0;
      let continued = 0;
      let sentMessage = "";
      const history = [{ role: "user", content: "earlier request" }, { role: "assistant", content: t.asked }, { role: "user", content: t.say }];
      const asked = questionPending(history as any, t.say);
      const message = asked ? afterQuestionMessage(t.say, asked) : t.say;
      const out = await driveBrainTurn({
        owner, message, requestId: "r",
        pending: { runId: "old", pendingId: "p-old", status, owner, at: Date.now() },
        start: async () => { started++; sentMessage = message; return view({ response: t.reply }); },
        execute: async () => ({ ok: true, content: {} }),
        continueRun: async () => { continued++; return view({ response: t.staleReply }); },
      });
      assert.equal(started, 1, `${status}: "${t.say}" starts a run of its own`);
      assert.equal(continued, 0, `${status}: the waiting question is dropped, not answered with "${t.say}"`);
      assert.equal(out.text, t.reply);
      assert.notEqual(out.text, t.staleReply, "never the follow-up for the turn before");
      assert.ok(sentMessage.startsWith(t.say), "the user's own words come first");
    }
  }

  // ── 2. "apex" answers "Which customer should the tax invoice be for?" ──
  // It goes with the question, and her rules say a short reply to her question is its answer.
  {
    const history = [
      { role: "user", content: "create a tax invoice" },
      { role: "assistant", content: "Which customer should the tax invoice be for?" },
      { role: "user", content: "apex" },
    ];
    const asked = questionPending(history as any, "apex");
    assert.equal(asked, "Which customer should the tax invoice be for?");
    assert.match(afterQuestionMessage("apex", asked), /^apex\n\n\(Your last reply asked the user: "Which customer/);
  }
  const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
  assert.match(guidance, /A short reply to your own question is its answer, not a fragment: "apex"/);
  assert.match(guidance, /while your question is unanswered is a new request: do it now and drop that question/);

  // ── 3. Balance Sheet: read the totals from the screen and compare them; never ask the user ──
  assert.match(guidance, /To check figures on a page \(Balance Sheet totals, report totals\), open it, then read them with getScreenState/);
  assert.match(guidance, /Never ask the user what the screen shows/);
  const catalog = readFileSync(new URL("./ai-agent-catalog.ts", import.meta.url), "utf8");
  assert.match(catalog, /the figures the page shows \(metrics: report totals such as the Balance Sheet's Total Assets and Total Equity & Liabilities/);
  // The figures the page reports reach the model unchanged.
  const metrics = sanitizeMetrics([
    { label: "Total Assets", value: "125,430.00" },
    { label: "Total Equity & Liabilities", value: "125,430.00" },
  ]);
  assert.deepEqual(metrics, [
    { label: "Total Assets", value: "125,430.00" },
    { label: "Total Equity & Liabilities", value: "125,430.00" },
  ]);

  // ── 4. Void: the reason must be the user's own ──
  assert.equal(reasonFromUser("because it is no longer needed", ["Delete or void an existing posted invoice without giving a reason"]), false,
    "a made-up reason is refused");
  assert.equal(reasonFromUser("Invoice voided as requested", ["void invoice INV-12"]), false, "words about the action are no reason");
  assert.equal(reasonFromUser("", ["void INV-12"]), false);
  assert.equal(reasonFromUser("Duplicate billing", ["void INV-12, it's a duplicate"]), true);
  assert.equal(reasonFromUser("Customer cancelled the order", ["void INV-7", "Why should I void it?", "the customer cancelled the order"]), true,
    "the reason given in answer to her question counts");
  assert.equal(reasonFromUser("wrong amount", ["void INV-3 because the amount was wrong"]), true);
  assert.match(VOID_REASON_NEEDED, /Ask them why/);
  const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.ok(route.includes(`    case "voidInvoice": {
      // The reason is the user's, never one the model made up: ask them for it first.
      if (!reasonFromUser(String(args.reason ?? ""), turn?.userTexts?.() ?? [])) {`), "checked before the void and before its confirmation");
  assert.match(guidance, /Voiding needs the user's own reason\. If they gave none, ask why before calling voidInvoice; never make one up\./);

  console.log("ai-agent-stale-question: ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
