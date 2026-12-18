/**
 * A plain yes to Veda's own confirmation question is the approval: never the same question again.
 * Run: node --import tsx artifacts/api-server/src/lib/veda-confirm-loop.test.ts
 */
import assert from "node:assert/strict";
import {
  asksConfirmation, confirmedQuestion, coveredByYes, doItNowMessage, isPlainYes, questionBeforeLatestUser,
  confirmedRename, matchesRename, renameProposal,
} from "./ai-agent-confirm-loop.ts";

const renameQuestion = "Renaming 'Praveen solutions' to 'Taloja solutions'—should I proceed?";
assert.deepEqual(renameProposal(renameQuestion), { before: "Praveen solutions", after: "Taloja solutions" });
assert.equal(renameProposal('Rename "Alpha" to "Bravo" or "Charlie"?'), null);
const saved = { owner: "owner", sessionId: "session", at: Date.now(), question: renameQuestion, id: 19, name: "Taloja solutions" };
const decide = (reply: string) => confirmedRename(saved, saved.owner, saved.sessionId, renameQuestion, reply);
const quoted = "Shall I rename the organization “rammaya” to “tanuja”?";
const question = confirmedQuestion([{ role: "assistant", content: quoted }, { role: "user", content: "yes" }], "yes");
assert.deepEqual(renameProposal(question), { before: "rammaya", after: "tanuja" });
assert.ok(confirmedRename({ ...saved, question: quoted, name: "tanuja" }, saved.owner, saved.sessionId, question, "yes"));
assert.equal(decide("go ahead"), saved);
for (const reply of ["asmaya", "no", "go ahead with a different name", "go ahead 22", "yes?"]) {
  assert.equal(decide(reply), null);
}
assert.equal(confirmedRename(saved, "owner", "another", renameQuestion, "yes"), null);
assert.equal(confirmedRename({ ...saved, at: 0 }, "owner", "session", renameQuestion, "yes"), null);
const renameCall = { name: "updateOrganization", arguments: { id: 19, name: saved.name } };
assert.ok(matchesRename(saved, [renameCall]));
assert.ok(!matchesRename(saved, [renameCall, renameCall]));
for (const extra of [{ id: 20 }, { name: "Elsewhere" }, { code: "new" }]) {
  assert.ok(!matchesRename(saved, [{ ...renameCall, arguments: { ...renameCall.arguments, ...extra } }]));
}

// The live loop: four documents, one address, "yes" asked again three times.
const ask = "Ready to send INV13, QT13, PO30 and DO10 to isayipavankumar3@gmail.com — shall I go ahead?";
const again = "Shall I send INV13, QT13, PO30 and DO10 to isayipavankumar3@gmail.com?";
const history = [
  { role: "user", content: "send INV13 QT13 PO30 DO10 to isayipavankumar3@gmail.com" },
  { role: "assistant", content: ask },
  { role: "user", content: "yes" },
];
assert.equal(confirmedQuestion(history, "yes"), ask);
assert.equal(asksConfirmation(again), true); // the repeat is recognised as the same kind of question
// Every one of the four sends is covered by that yes.
for (let i = 0; i < 4; i++) assert.equal(coveredByYes(ask, "sendDocumentEmail"), true);
assert.ok(doItNowMessage(ask).includes("INV13, QT13, PO30 and DO10"));

// The second round of the loop: the yes answers the repeated question just the same.
const loop = [...history, { role: "assistant", content: again }, { role: "user", content: "yes" }];
assert.equal(confirmedQuestion(loop, "yes"), again);

for (const yes of ["yes", "Yes.", "ok", "okay go ahead", "go ahead", "confirm", "send them", "Yes, send them all.", "do it", "sure"]) {
  assert.equal(isPlainYes(yes), true, yes);
}
for (const not of ["no", "yes but send it to ravi", "now", "what?", "", "send INV14 instead"]) {
  assert.equal(isPlainYes(not), false, not);
}

for (const q of [ask, again, "I've filled it in. Shall I save it?", "Do you want me to void INV3?", "Should I post the journal?"]) {
  assert.equal(asksConfirmation(q), true, q);
}
for (const s of ["I sent INV13.", "Which email should it go to?", "Here are your overdue invoices."]) {
  assert.equal(asksConfirmation(s), false, s);
}

// A yes covers only the kind of action asked about, and never a delete.
assert.equal(coveredByYes("Shall I save it?", "submitCurrentForm"), true);
assert.equal(coveredByYes(ask, "voidInvoice"), false);
assert.equal(coveredByYes("Shall I void INV3?", "voidInvoice"), true);
assert.equal(coveredByYes("Shall I delete vendor 3?", "deleteVendor"), false);
assert.equal(coveredByYes("", "sendDocumentEmail"), false);

// Only the assistant message right before the latest user message counts.
assert.equal(questionBeforeLatestUser([{ role: "user", content: "hi" }]), "");
assert.equal(confirmedQuestion([{ role: "assistant", content: "Here are your invoices." }, { role: "user", content: "yes" }], "yes"), "");

console.log("veda-confirm-loop tests passed");
