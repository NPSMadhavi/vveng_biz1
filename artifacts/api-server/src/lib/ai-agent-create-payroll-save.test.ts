/**
 * Create Payroll (Tan Wei Ming): "Do you want to add a new earning?" → "no save it this one" got
 * "Okay, I'll keep the form open", then "I need to add an earning or deduction"; and replies called
 * Mobile Allowance required and filled fields blank.
 * Run: npx tsx src/lib/veda-create-payroll-save.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { declineAndSaveMessage, declinesOfferAndSaves, falseFieldClaims, fieldTruthMessage } from "./ai-agent-form-truth.js";
import { asksToSaveNow } from "./ai-agent-save-access.js";
import { VEDA_TURN_RULES } from "./ai-agent-system-prompt.js";

// ── "no, save it" is a no to the offer and an order to save ──
for (const yes of ["no save it this one", "No, save it", "nope just save the form", "no thanks, submit it", "don't add, save it", "No. Save this one please"]) {
  assert.equal(declinesOfferAndSaves(yes), true, yes);
}
for (const no of ["no", "no thanks", "don't save it", "no, save it later", "no, don't save", "save it", "yes save it", "no wait", "no add transport allowance"]) {
  assert.equal(declinesOfferAndSaves(no), false, no);
}
assert.equal(asksToSaveNow("save it"), true);
const msg = declineAndSaveMessage("no save it this one", "Do you want to add a new earning?");
assert.match(msg, /^no save it this one/);
assert.match(msg, /"Do you want to add a new earning\?"/);
assert.match(msg, /add nothing more/);
assert.match(msg, /submitCurrentForm now/);
assert.match(msg, /each field error exactly as the form shows it/);
assert.match(msg, /Do not say the form is kept open/);
assert.match(msg, /optional/);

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
assert.match(route, /turnPreApproval\(owner,\s*declinesOfferAndSaves\(String\(latestUserText\)\) \? "save it" : String\(latestUserText\)\)/,
  "the save runs this turn without another approval question");
assert.match(route, /const declineSave = !navTarget && !aboutLastAction && !formQuestion && declinesOfferAndSaves\(/);
assert.match(route, /await drive\(firstMessage, requestId, declineSave \? null : pending\)/, "the no never goes to the waiting question");
assert.match(route, /falseFieldClaims\(outcome\.text, ack!\.screen!\.fields\)/);
assert.match(route, /drive\(fieldTruthMessage\(/);

// ── The rules every model reads ──
assert.match(VEDA_TURN_RULES, /"Month" \(January 2026[^"]*\) and "Payroll Period" \(Monthly, Bi-weekly, Weekly\)/);
assert.match(VEDA_TURN_RULES, /Mobile Allowance are optional/);
assert.match(VEDA_TURN_RULES, /"No, save it"/);
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /Create Payroll has two different pickers/);
assert.match(guidance, /"No, save it" after you offered/);

console.log("veda-create-payroll-save: all assertions passed");
