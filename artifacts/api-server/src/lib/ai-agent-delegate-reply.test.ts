/** "upto u" hands the choice to the assistant: import picks a module, a form gets every field. Run: npx tsx src/lib/veda-delegate-reply.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  asksImportModule, delegatedTurnMessage, fillAllMessage, importModuleChoice, isDelegation, wantsMadeUpValues,
} from "./ai-agent-delegate-reply.ts";
import { isNewRequestWhilePending } from "./ai-agent-confirm-loop.ts";

// ── Who decides ──
for (const d of ["upto u", "up to you", "Upto u.", "it's up to you", "you choose", "you can pick", "your choice", "anything", "any module", "whatever", "random", "doesn't matter", "fill it yourself", "fill everything yourself", "ok upto u"]) {
  assert.equal(isDelegation(d), true, d);
}
for (const not of ["anything else?", "employees", "save it", "upload the file you choose later from my laptop", "no"]) {
  assert.equal(isDelegation(not), false, not);
}

// ── Issue 3: "which module?" asked again and again ──
const askedModule = "Which module would you like to import data into?";
assert.equal(asksImportModule(askedModule), true);
assert.equal(asksImportModule("Sure, I can import. Which module should I use?"), true);
assert.equal(asksImportModule("What would you like to import into?"), true);
assert.equal(asksImportModule("Shall I save this employee?"), false);

// "upto u" → Employees with the built-in sample, and the agent is told not to ask again.
assert.deepEqual(importModuleChoice("upto u"), { label: "Employees", path: "/employees", sample: true, delegated: true });
const upto = delegatedTurnMessage({ userText: "upto u", formOpen: false, lastAssistant: askedModule });
assert.match(upto, /^upto u\n\n\(/, "the user's words stay first");
assert.match(upto, /use Employees/);
assert.match(upto, /\/employees/);
assert.match(upto, /source "sample"/);
assert.match(upto, /Do not ask which module again/);

// A named module resolves to its page; only Employees has a sample.
assert.equal(importModuleChoice("employees")?.path, "/employees");
assert.equal(importModuleChoice("employees")?.sample, false, "a real import unless sample data was asked for");
assert.equal(importModuleChoice("sample employees")?.sample, true);
assert.equal(importModuleChoice("item master")?.path, "/stock");
assert.equal(importModuleChoice("products")?.path, "/stock");
assert.equal(importModuleChoice("price levels")?.path, "/multi-price-level");
assert.equal(importModuleChoice("bank statement")?.path, "/accounting/bank-reconciliation");
const items = delegatedTurnMessage({ userText: "items", formOpen: false, lastAssistant: askedModule });
assert.match(items, /The user chose Item Master/);
assert.match(items, /pageAction with action "import"/);
assert.doesNotMatch(items, /source "sample"/);

// A page without Import: the agent names the ones that have it instead of asking again.
const customers = delegatedTurnMessage({ userText: "customers", formOpen: false, lastAssistant: askedModule });
for (const page of ["Employees", "Item Master", "Multi Price Level", "Bank Reconciliation", "Quotations", "Credit Notes"]) assert.match(customers, new RegExp(page));
assert.match(customers, /Do not ask the same question again/);
// "no" / "cancel" stay plain answers; a long new request is left alone.
assert.equal(delegatedTurnMessage({ userText: "no", formOpen: false, lastAssistant: askedModule }), "");
assert.equal(delegatedTurnMessage({ userText: "cancel", formOpen: false, lastAssistant: askedModule }), "");
assert.equal(delegatedTurnMessage({ userText: "what is the total of unpaid invoices this month", formOpen: false, lastAssistant: askedModule }), "");

// The note added to "upto u" does not make it look like a new request while a question waits.
assert.equal(isNewRequestWhilePending("awaiting_approval", upto), false);
assert.equal(isNewRequestWhilePending("awaiting_input", upto), false);

// ── Issue 1: fill every required and conditional field, no one-by-one questions ──
const askedValues = "I still need the Gender, Date of Birth and Per-Hour Charge. What should I enter?";
assert.equal(wantsMadeUpValues("upto u", { formOpen: true, lastAssistant: "" }), true, "form open");
assert.equal(wantsMadeUpValues("you choose", { formOpen: false, lastAssistant: askedValues }), true, "after asking for values");
assert.equal(wantsMadeUpValues("create an employee with test data", { formOpen: false, lastAssistant: "" }), true);
assert.equal(wantsMadeUpValues("fill everything yourself", { formOpen: true, lastAssistant: "" }), true);
assert.equal(wantsMadeUpValues("make them up", { formOpen: true, lastAssistant: "" }), true);
assert.equal(wantsMadeUpValues("upto u", { formOpen: false, lastAssistant: "Shall I open the dashboard?" }), false);
assert.equal(wantsMadeUpValues("John Tan", { formOpen: true, lastAssistant: askedValues }), false, "a real value is used as given");

const fill = delegatedTurnMessage({ userText: "upto u", formOpen: true, lastAssistant: askedValues });
assert.equal(fill, fillAllMessage("upto u"));
for (const must of [/EVERY required field/, /Gender/, /Date of Birth/, /Per-Hour Charge/, /Nationality/, /ONE fillCurrentForm call/, /getScreenState again/, /Do not ask the user for any value/, /Shall I save this <record>\?/]) {
  assert.match(fill, must);
}

// The route adds the note; the guidance says the same for the model.
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /delegatedTurnMessage\(\{\s*userText: String\(latestUserText\),\s*formOpen: Boolean\(formContext\?\.openForm\),\s*lastAssistant: questionBeforeLatestUser\(messages\),/);
assert.match(route, /\(delegated \|\| String\(latestUserText\)\)/);
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /Never ask which module twice/);
assert.match(guidance, /new required fields appeared/);

console.log("veda-delegate-reply: ok");
