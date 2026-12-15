/**
 * "total bank balance" after a vendor-invoice turn never gets the earlier invoice reply again.
 * Live: it got "There are no pending tax invoices or vendor invoices shown on this page—everything is
 * confirmed." in 4 s with no lookup. Run: npx tsx src/lib/ai-agent-fresh-answer.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
process.env.DATABASE_URL ||= "postgres://test:test@localhost:5432/test"; // imported modules need it; never connected
const { repeatsEarlierReply } = await import("./ai-agent-turn-reply.ts");
const { freshAnswerMessage } = await import("./ai-agent-brain.ts");
const { isNewRequestWhilePending, newMessageNote } = await import("./ai-agent-confirm-loop.ts");

// ── After invoice talk, "total bank balance" goes as a message of its own ──
// (Against the engine: with the invoice turn in view the model listed pending tax invoices; with
// this note it called queryMetric cash_balance three times out of three.)
const asSent = newMessageNote("total bank balance");
assert.match(asSent, /^total bank balance\n\n\(This is the user's new message: answer it\./);
assert.match(asSent, /Use the earlier conversation only where this message refers back to it/);
assert.doesNotMatch(asSent, /invoice/i, "nothing of the earlier turn goes with it");
assert.equal(isNewRequestWhilePending("awaiting_input", asSent), false, "the note is not read as the user's words");

const invoiceTurn = "I’ve checked the lists: there are no pending vendor invoices, no pending tax invoices, and no pending sales invoices. All the invoices that are listed are confirmed. Let me know if you’d like to look at anything else.";
const stale = "There are no pending tax invoices or vendor invoices shown on this page—everything is confirmed.";

// ── The stale reply to "total bank balance" is caught ──
assert.equal(repeatsEarlierReply(stale, "total bank balance", [invoiceTurn]), true);
// A real answer is not.
assert.equal(repeatsEarlierReply("Your bank balance in the system is SGD -350 as of today.", "total bank balance", [invoiceTurn]), false);
assert.equal(repeatsEarlierReply("I can't see a bank balance on this page or in the accounts.", "total bank balance", [invoiceTurn]), false);
// A follow-up on the same subject shares words with it: not caught.
assert.equal(repeatsEarlierReply("There are still no pending vendor invoices, only confirmed ones.", "and the vendor ones?", [invoiceTurn]), false);
// Short replies and replies unlike any earlier one: not caught.
assert.equal(repeatsEarlierReply("Okay.", "stop", [invoiceTurn]), false);
assert.equal(repeatsEarlierReply("Sure, which quarter would you like?", "quarter sale", ["Which quarter sale are you referring to?"]), false);
assert.equal(repeatsEarlierReply(stale, "total bank balance", []), false, "nothing said before: nothing repeated");

// ── What the model is sent back with: this message, then why ──
const sent = freshAnswerMessage("total bank balance", stale);
assert.match(sent, /^total bank balance\n\n\(/, "the user's own words come first");
assert.match(sent, /repeats what you said for an earlier message/);
assert.match(sent, /look up what it asks now/);

// ── The route: checked only when no tool ran this turn, then sent back once ──
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
assert.ok(route.includes(`if (!bulkFill && outcome.kind === "answer" && stepResults.length === 0) {`));
assert.ok(route.includes("if (repeatsEarlierReply(outcome.text, String(latestUserText), earlier)) {"));
assert.ok(route.includes("outcome = await drive(freshAnswerMessage(String(latestUserText), outcome.text), `${requestId}-fresh`, null);"));
assert.ok(route.includes("const hadConversation = (messages as any[]).some((m) => m?.role === \"assistant\" && String(m?.content ?? \"\").trim());"));
// A turn's reply starts empty: it is built only from this turn's model reply, never an earlier one.
assert.doesNotMatch(route, /lastReply|previousReply|priorReply/);

// ── The rules: a figure needs a lookup this turn; the bank balance has one ──
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /Every message is answered on its own\. A question about a figure \(a bank or cash balance/);
assert.match(guidance, /Never answer it with what an earlier reply said or with what the open page is about/);
const catalog = readFileSync(new URL("./ai-agent-catalog.ts", import.meta.url), "utf8");
assert.match(catalog, /"cash_balance"/);
const cfg = JSON.parse(readFileSync(new URL("../../config/veda/agent-config.json", import.meta.url), "utf8"));
assert.ok(cfg.brain.messages.freshAnswer.includes("{reply}"));

console.log("ai-agent-fresh-answer: ok");
