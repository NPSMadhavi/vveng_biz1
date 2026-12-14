/** "Don't ask me, just save": what it covers and what still asks. Run: npx tsx src/lib/__tests__/veda-save-access.test.ts */
import assert from "node:assert/strict";
import { hasSaveAccess, preApprovedBySaveAccess, setSaveAccess } from "../ai-agent-save-access.ts";
import { vedaToolMeta } from "../ai-agent-tool-registry.ts";

const owner = "bizone:1:7";
assert.equal(hasSaveAccess(owner), false);
assert.equal(preApprovedBySaveAccess(owner, "submitCurrentForm"), false, "off by default: saving asks");

setSaveAccess(owner, true);
assert.equal(hasSaveAccess(owner), true);
for (const n of ["submitCurrentForm", "createInvoice", "createEmployee", "createAsset", "confirmDocument"]) {
  assert.equal(preApprovedBySaveAccess(owner, n), true, `${n} runs without asking`);
  assert.equal(vedaToolMeta(n, { preApproved: (t) => preApprovedBySaveAccess(owner, t) }).requires_approval, false, n);
}
for (const n of ["voidInvoice", "sendDocumentEmail", "knockOffInvoice", "forgetMemory", "deleteInvoice"]) {
  assert.equal(preApprovedBySaveAccess(owner, n), false, `${n} still asks`);
}
assert.equal(preApprovedBySaveAccess("bizone:1:8", "submitCurrentForm"), false, "only for the user who gave it");
assert.equal(preApprovedBySaveAccess("bizone:2:7", "submitCurrentForm"), false, "only in that company");

// It runs out, and "ask me again" ends it.
assert.equal(hasSaveAccess(owner, Date.now() + 25 * 3_600_000), false, "expires");
setSaveAccess(owner, true);
setSaveAccess(owner, false);
assert.equal(preApprovedBySaveAccess(owner, "submitCurrentForm"), false);
assert.equal(vedaToolMeta("submitCurrentForm").requires_approval, true, "without save access saving asks");
console.log("veda-save-access tests passed");

// The user's own words, in any phrasing, turn it on (same turn) or off.
import { saveAccessIntent } from "../ai-agent-save-access.ts";
for (const on of [
  "What I say, don't ask me to say.", "dont ask me", "Do not ask me again, just do it", "stop asking",
  "no need to ask", "just save it", "go ahead and save everything", "save without asking",
  "I'm giving you access for now", "you have full access",
]) assert.equal(saveAccessIntent(on), "on", on);
for (const off of ["ask me before saving again", "ask me first", "always ask", "keep asking me"]) {
  assert.equal(saveAccessIntent(off), "off", off);
}
for (const none of ["save it", "go for it", "post a journal of 500", "don't check the GST box", "just create an invoice", "ask the customer for their email"]) {
  assert.equal(saveAccessIntent(none), null, none);
}
// The message itself says to save: no approval question this turn (void / send / delete still ask).
import { asksToSaveNow, turnPreApproval } from "../ai-agent-save-access.ts";
for (const yes of ["create organization Prem Sai and save it", "save it", "Post the journal", "add a customer Acme", "update the site name to HQ"]) {
  assert.equal(asksToSaveNow(yes), true, yes);
}
for (const no of ["shall I save?", "can you create an invoice", "don't save yet", "open payroll", "what did you save?", "go for it"]) {
  assert.equal(asksToSaveNow(no), false, no);
}
const noAccess = "bizone:9:9";
const approves = turnPreApproval(noAccess, "create organization Prem Sai and save it");
assert.equal(approves("submitCurrentForm"), true);
assert.equal(approves("updateOrganization"), true);
assert.equal(approves("voidInvoice"), false);
assert.equal(approves("deleteOrganization"), false);
assert.equal(turnPreApproval(noAccess, "open organizations")("submitCurrentForm"), false);
console.log("veda-save-access phrases passed");

// The first message of the reported session grants access in that same turn.
assert.equal(saveAccessIntent("dont ask me shall i save this save it dont ask me i am giving acess for now"), "on");

// "Shall I save it?" while save access is on is caught (the route then saves instead of asking).
import { asksPermissionToSave, saveNowMessage, shouldSaveInsteadOfAsking } from "../ai-agent-save-access.ts";
for (const ask of ["I've filled in Sample Construction. Shall I save it?", "Do you want me to save this project?",
  "Should I post the journal now?", "Ready to save?", "Want me to create the customer?"]) {
  assert.equal(asksPermissionToSave(ask), true, ask);
}
for (const no of ["Saved Sample Construction.", "Which customer should this be for?", "What did you want to save?", "Project saved. Moving to Inventory next."]) {
  assert.equal(asksPermissionToSave(no), false, no);
}
assert.match(saveNowMessage("fill all modules"), /submitCurrentForm/);
// Any "Shall I save it / this … / the …" phrasing (the warehouse trace).
for (const ask of ["All fields are filled in. Shall I save this warehouse?", "Shall I save this invoice?",
  "Shall I save the record?", "Shall I save it?", "Shall I save this warehouse."]) {
  assert.equal(asksPermissionToSave(ask), true, ask);
}
// The route saves instead of asking for a plain answer and for a run paused for input…
const ask = "All fields are filled in. Shall I save this warehouse?";
assert.equal(shouldSaveInsteadOfAsking({ kind: "answer", status: "completed", text: ask }, true), true);
assert.equal(shouldSaveInsteadOfAsking({ kind: "ask", status: "awaiting_input", text: ask }, true), true);
// …not with save access off, not for a tool waiting for approval, not for other questions.
assert.equal(shouldSaveInsteadOfAsking({ kind: "answer", status: "completed", text: ask }, false), false);
assert.equal(shouldSaveInsteadOfAsking({ kind: "ask", status: "awaiting_approval", text: ask }, true), false);
assert.equal(shouldSaveInsteadOfAsking({ kind: "ask", status: "awaiting_input", text: "What is the warehouse code?" }, true), false);
console.log("veda-save-access re-drive passed");
