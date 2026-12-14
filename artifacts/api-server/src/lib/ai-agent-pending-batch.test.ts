/** Multi-item yes. Run: npx tsx src/lib/veda-pending-batch.test.ts */
import assert from "node:assert/strict";
import {
  PENDING_BATCH_TTL_MS,
  batchStillPending,
  docKey,
  finishBatchMessage,
  itemsDone,
  itemsLeft,
  pendingBatchFromQuestion,
} from "./ai-agent-pending-batch.ts";
import { asksConfirmation, isPlainYes } from "./ai-agent-confirm-loop.ts";

const q = "Shall I send INV13, QT13, PO30 and DO10 to isayipavankumar3@gmail.com?";
assert.equal(asksConfirmation(q), true);
const b = pendingBatchFromQuestion(q, 1_000)!;
assert.deepEqual(b.items, ["INV13", "QT13", "PO30", "DO10"]);
assert.deepEqual(b.recipients, ["isayipavankumar3@gmail.com"]);
assert.equal(b.verb, "send");

// Spellings of the same number match; repeats are listed once.
assert.equal(docKey("inv-13"), docKey("INV 13"));
assert.deepEqual(pendingBatchFromQuestion("Send INV13 and inv 13 and PO-30?")!.items, ["INV13", "PO-30"]);
assert.equal(pendingBatchFromQuestion("Shall I save the employee?"), null);

// Every affirmative is the approval.
for (const yes of ["yes", "go ahead", "confirm", "Yes, send them all.", "ok go ahead"]) assert.equal(isPlainYes(yes), true, yes);
for (const no of ["yes but only INV13", "no", "send it to ravi instead"]) assert.equal(isPlainYes(no), false, no);

// Only the first went out: the rest are still to do, in order.
const calls = [
  { name: "sendDocumentEmail", args: { docType: "inv", docNumber: "INV13" }, result: { triggered: true, docNumber: "INV13" }, ok: true },
  { name: "sendDocumentEmail", args: { docType: "qt", docNumber: "QT13" }, result: { error: "SMTP down" }, ok: false },
];
assert.deepEqual(itemsDone(b, calls), ["INV13"]);
assert.deepEqual(itemsLeft(b, calls), ["QT13", "PO30", "DO10"]);
// All four done: nothing left.
const all = b.items.map((n) => ({ name: "sendDocumentEmail", args: { docNumber: n.toLowerCase() }, result: {}, ok: true }));
assert.deepEqual(itemsLeft(b, all), []);

// The re-drive names exactly what is left, the address, and says not to ask again.
const msg = finishBatchMessage(b, ["QT13", "PO30", "DO10"]);
assert.match(msg, /^yes\n\n\(/);
assert.match(msg, /QT13, PO30, DO10/);
assert.match(msg, /isayipavankumar3@gmail\.com/);
assert.match(msg, /sendDocumentEmail/);
assert.match(msg, /Do not ask again/);
assert.doesNotMatch(msg, /Still not done: INV13/);

// Kept in the session for 10 minutes.
assert.equal(batchStillPending(b, 1_000 + PENDING_BATCH_TTL_MS), true);
assert.equal(batchStillPending(b, 1_001 + PENDING_BATCH_TTL_MS), false);
assert.equal(batchStillPending(null), false);
assert.equal(batchStillPending({ ...b, items: [] }, 1_000), false);

console.log("veda-pending-batch tests passed");
