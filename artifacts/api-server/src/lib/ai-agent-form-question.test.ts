/** Form-completeness questions. Run: npx tsx src/lib/veda-form-question.test.ts */
import assert from "node:assert/strict";
import { asksAboutLiveForm, asksFormCompleteness, asksFormReadBack, checkFormFirstMessage, readLiveScreen } from "./ai-agent-form-question.ts";

for (const q of [
  "are you sure that I have filled all the necessary details in the form",
  "have I filled all the required fields?",
  "is anything missing on the form?",
  "Are all the details filled in?",
  "check if any required field is empty",
  "is the form complete",
  "did I fill everything required?",
]) assert.equal(asksFormCompleteness(q), true, q);
for (const q of ["save it", "open fixed assets", "fill purchase date 20 July 2026", "what is the total of invoice INV13?", "the form is ready, save it"]) {
  assert.equal(asksFormCompleteness(q), false, q);
}
assert.equal(readLiveScreen([{ tool: "fillCurrentForm" }]), false);
assert.equal(readLiveScreen([{ tool: "getScreenState" }]), true);
assert.match(checkFormFirstMessage("is anything missing?"), /getScreenState/);
// Read the filled form back (was answered "I couldn't fetch that right now").
for (const q of [
  "can you read all the details",
  "can you read all the details that you have",
  "read out the form",
  "read back what you filled",
  "list the details",
  "show me the fields",
  "tell me the details you entered",
  "what have you filled?",
  "what's on the form?",
  "what are the details",
  "go through all the fields",
]) {
  assert.equal(asksFormReadBack(q), true, q);
  assert.equal(asksAboutLiveForm(q), true, q);
}
for (const q of [
  "save it", "open employees", "fill the phone number 91234556", "read the latest invoice",
  "list all employees", "show me invoices", "what is the salary total for May?",
]) assert.equal(asksFormReadBack(q), false, q);
const readMsg = checkFormFirstMessage("can you read all the details");
assert.match(readMsg, /getScreenState/);
assert.match(readMsg, /Label: value/);
assert.match(readMsg, /still blank/);
assert.doesNotMatch(checkFormFirstMessage("is anything missing?"), /Label: value/);
console.log("veda-form-question tests passed");
