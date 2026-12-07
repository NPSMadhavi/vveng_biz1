import assert from "node:assert/strict";
import { classifyFormUtterance } from "../ai-agent-form-intent.ts";

const fields = [
  { key: "employeeId", label: "Employee ID" },
  { key: "name", label: "Name" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
];

const emailPending = {
  currentExpectedField: { key: "email", label: "Email" },
  lastFilledField: { key: "name", label: "Name" },
  fields,
  hasPendingChanges: true,
  previousQuestion: "What's their email address?",
};

// 1. Undo while a field is pending — NOT a name/email answer
{
  const r = classifyFormUtterance("undo", emailPending);
  assert.equal(r.intent, "UNDO_CHANGE");
}

// 2. Incomplete clarifier
{
  const r = classifyFormUtterance("i mean", emailPending);
  assert.equal(r.intent, "CLARIFY_PREVIOUS_STATEMENT");
  assert.equal(r.awaitContinuation, true);
}

// 3. Update name while email pending
{
  const r = classifyFormUtterance("Change the employee name to Rahul", emailPending);
  assert.equal(r.intent, "UPDATE_SPECIFIC_FIELD");
  assert.equal(r.targetFieldKey, "name");
  assert.equal(r.valueText?.toLowerCase().includes("rahul"), true);
}

// 4. Rename employee id
{
  const r = classifyFormUtterance("Rename the employee ID to 1", emailPending);
  assert.equal(r.intent, "UPDATE_SPECIFIC_FIELD");
  assert.equal(r.targetFieldKey, "employeeId");
  assert.equal(r.valueText, "1");
}

// 5. Bare "rename" is ambiguous — do not answer email
{
  const r = classifyFormUtterance("rename", emailPending);
  assert.notEqual(r.intent, "ANSWER_CURRENT_FIELD");
  assert.ok(r.intent === "UNKNOWN_OR_AMBIGUOUS" || r.intent === "UPDATE_SPECIFIC_FIELD");
}

// 6. Correction of previous
{
  const r = classifyFormUtterance("No, I said Rohan", emailPending);
  assert.equal(r.intent, "CORRECT_PREVIOUS_ANSWER");
  assert.equal(r.targetFieldKey, "name");
  assert.match(String(r.valueText), /Rohan/i);
}

// 7. Real email answer still works
{
  const r = classifyFormUtterance("rahul at gmail dot com", emailPending);
  assert.equal(r.intent, "ANSWER_CURRENT_FIELD");
  assert.equal(r.targetFieldKey, "email");
}

// 8. Save / cancel / back
assert.equal(classifyFormUtterance("save it", emailPending).intent, "SAVE_FORM");
assert.equal(classifyFormUtterance("cancel", emailPending).intent, "CANCEL_OPERATION");
assert.equal(classifyFormUtterance("go back", emailPending).intent, "NAVIGATE_BACK");

// 9. Phone update while email pending
{
  const r = classifyFormUtterance("Change the phone number to 9876543210", emailPending);
  assert.equal(r.intent, "UPDATE_SPECIFIC_FIELD");
  assert.equal(r.targetFieldKey, "phone");
}

// 10. Echoed validation + rename command — must NOT answer email
{
  const r = classifyFormUtterance(
    "e mail isn t valid can you rename the e mail id to 1",
    emailPending,
  );
  assert.equal(r.intent, "UPDATE_SPECIFIC_FIELD");
  assert.equal(r.targetFieldKey, "employeeId");
  assert.equal(r.valueText, "1");
}

// 11. "can you rename…" is a command, not ASK_QUESTION
{
  const r = classifyFormUtterance("can you rename the employee id to 1", emailPending);
  assert.equal(r.intent, "UPDATE_SPECIFIC_FIELD");
  assert.equal(r.targetFieldKey, "employeeId");
}

// 12. Soft preamble + change name
{
  const r = classifyFormUtterance("ok change name to Rahul", emailPending);
  assert.equal(r.intent, "UPDATE_SPECIFIC_FIELD");
  assert.equal(r.targetFieldKey, "name");
  assert.match(String(r.valueText), /Rahul/i);
}

// 13. Bare ok is confirm — never an email answer
{
  const r = classifyFormUtterance("ok", emailPending);
  assert.equal(r.intent, "CONFIRM_ACTION");
}

console.log("ai-agent-form-intent tests passed");
