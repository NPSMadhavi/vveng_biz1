/**
 * Create Payroll (Tan Wei Ming): "Do you want to add a new earning?" → "no save it this one" got
 * "Okay, I'll keep the form open", then "I need to add an earning or deduction"; and replies called
 * Mobile Allowance required and filled fields blank.
 * Run: npx tsx src/lib/veda-create-payroll-save.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { falseFieldClaims, fieldTruthMessage } from "./ai-agent-form-truth.js";
import { asksToSaveNow } from "./ai-agent-save-access.js";
import { VEDA_TURN_RULES } from "./ai-agent-system-prompt.js";

// ── "no, save it": the model reads it (turn rule below); a message that says to save runs unasked ──
assert.equal(asksToSaveNow("save it"), true);

// ── Live field read-back: claims checked against the form the browser reported ──
const fields = [
  { key: "Employee", label: "Employee", type: "select", value: "Tan Wei Ming", required: true },
  { key: "Month", label: "Month", type: "select", value: "January 2026", required: true },
  { key: "payrollPeriod", label: "Payroll Period", type: "select", value: "Monthly", required: true },
  { key: "baseSalary", label: "Basic Salary", type: "text", value: "25000", required: true },
  { key: "phone", label: "Mobile Allowance", type: "text", value: "" },
  { key: "transport", label: "Transport Allowance", type: "text", value: "150" },
  { key: "overtimeRate", label: "Overtime Rate", type: "text", value: "" , required: true },
];
assert.deepEqual(falseFieldClaims("I can't save yet: Mobile Allowance is required.", fields),
  [{ label: "Mobile Allowance", claim: "required", actual: "optional (no required mark)" }], "invented required blocker");
assert.deepEqual(falseFieldClaims("Basic Salary is still blank, what should it be?", fields),
  [{ label: "Basic Salary", claim: "blank", actual: 'holds "25000"' }], "a field just set is not blank");
assert.deepEqual(falseFieldClaims("The Month field is empty and Transport Allowance hasn't been filled.", fields).map((c) => c.label).sort(),
  ["Month", "Transport Allowance"]);
assert.deepEqual(falseFieldClaims("Overtime Rate is required and still empty.", fields), [], "true claims pass");
assert.deepEqual(falseFieldClaims("Month is required; Mobile Allowance is optional.", fields), [], "optional named as optional");
assert.deepEqual(falseFieldClaims("Saved payroll for Tan Wei Ming, January 2026.", fields), []);
assert.deepEqual(falseFieldClaims("Mobile Allowance is required.", []), [], "no live form: nothing to check");
const truth = fieldTruthMessage("fill all the fields", falseFieldClaims("Mobile Allowance is required. Basic Salary is blank.", fields));
assert.match(truth, /Mobile Allowance: optional/);
assert.match(truth, /Basic Salary: holds "25000"/);
assert.match(truth, /getScreenState/);
assert.match(truth, /keep the numbers the user gave/);

// ── Wired into the chat turn ──
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /const turnApproves = turnPreApproval\(owner, String\(latestUserText\)\);/);
// Otherwise unchanged; only a yes to her question, or a reply to it, goes with that question.
assert.match(route, /: asSaid \? String\(latestUserText\)\s*: newMessageNote\(String\(latestUserText\)\),\s*requestId, pending\);/, "the user's words go to the model as said");
assert.match(route, /const asSaid = Boolean\(yesTo\) \|\| pending\?\.status === "awaiting_approval" \|\| !hadConversation;/, "a yes to a save goes exactly as said");
assert.doesNotMatch(route, /declinesOfferAndSaves|declineSave/, "no keyword shortcut");
assert.match(route, /falseFieldClaims\(outcome\.text, ack!\.screen!\.fields\)/);
assert.match(route, /drive\(fieldTruthMessage\(/);

// ── The rules every model reads ──
assert.match(VEDA_TURN_RULES, /Never put one field's value in another/);
assert.match(VEDA_TURN_RULES, /required only when the form marks it required/);
assert.match(VEDA_TURN_RULES, /"No, save it"/);

console.log("veda-create-payroll-save: all assertions passed");
