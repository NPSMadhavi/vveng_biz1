import assert from "node:assert/strict";
import { sanitizeScreen, screenIntentFor, screenOutcome, pathShowsForm } from "../ai-agent-screen-check.ts";

const list = { path: "/employees", title: "Employees", dialog: null, formOpen: false, formFields: 0, fieldLabels: [] };
const form = { path: "/employees/new", title: "Create Employee", dialog: null, formOpen: true, formFields: 14, fieldLabels: ["Name"] };
const vendorDialog = { path: "/vendors", title: "Vendors", dialog: "New Vendor", formOpen: true, formFields: 9, fieldLabels: [] };

// The screenshot case: asked for the employee form, the list is showing -> not confirmed, with the facts.
const miss = screenOutcome({ path: "/employees/new", wantsForm: true }, list);
assert.equal(miss.confirmed, false);
assert.match(miss.note!, /asked for \/employees\/new with its form/);
assert.match(miss.note!, /page \/employees \("Employees"\), no form open/);

// Shown as asked.
assert.equal(screenOutcome({ path: "/employees/new", wantsForm: true }, form).confirmed, true);
assert.equal(screenOutcome({ path: "/employees/new/" }, form).confirmed, true); // trailing slash, form by route
// A dialog form opened by a query flag that the page removes afterwards.
assert.equal(screenOutcome({ path: "/vendors?vedaNew=1" }, vendorDialog).confirmed, true);
assert.equal(screenOutcome({ path: "/vendors?vedaNew=1" }, { ...vendorDialog, dialog: null, formOpen: false }).confirmed, false);
// A form asked for without a path (dialog forms): any open form counts.
assert.equal(screenOutcome({ wantsForm: true }, vendorDialog).confirmed, true);
assert.equal(screenOutcome({ wantsForm: true }, list).confirmed, false);
// A plain page: only the page has to match.
assert.equal(screenOutcome({ path: "/accounting/bank-reconciliation" }, { ...list, path: "/accounting/bank-reconciliation" }).confirmed, true);
assert.equal(screenOutcome({ path: "/accounting/bank-reconciliation" }, list).confirmed, false);
// No report: unknown, never a false failure.
assert.equal(screenOutcome({ path: "/employees/new" }, null).confirmed, null);
// Actions without a target (go back, close dialog) are only described.
assert.equal(screenOutcome({}, list).confirmed, true);

assert.equal(pathShowsForm("/invoices/12/edit"), true);
assert.equal(pathShowsForm("/customers?vedaNew=1"), true);
assert.equal(pathShowsForm("/news"), false);

// Browser input is cleaned.
assert.equal(sanitizeScreen(null), null);
assert.equal(sanitizeScreen({ path: "javascript:alert(1)" }), null);
const clean = sanitizeScreen({ path: "/x", title: "  A   B ", formOpen: "yes", formFields: -3, fieldLabels: ["a", 2, "", "x".repeat(99)] })!;
assert.deepEqual(clean, { path: "/x", title: "A B", dialog: null, formOpen: false, formFields: 0, fieldLabels: ["a", "2", "x".repeat(40)], fieldErrors: [] });

// A save the form rejected: not saved, and the note names each field and why (any form).
const rejected = { ...form, fieldErrors: [
  "Salary Type: Invalid enum value. Expected 'hourly' | 'monthly', received 'Monthly'",
  "Per hour charge: Expected string, received number",
] };
const saveMiss = screenOutcome({ editsForm: "save" }, rejected as any);
assert.equal(saveMiss.confirmed, false);
assert.match(saveMiss.note!, /^Not saved: the form shows errors: Salary Type: .*Per hour charge: /);
assert.match(saveMiss.note!, /Do not ask the user to confirm the save again/);
assert.equal(screenOutcome({ editsForm: "fill" }, rejected as any).confirmed, false);
// No errors on screen: the fill/save is fine; errors never fail a plain navigation.
assert.equal(screenOutcome({ editsForm: "save" }, { ...form, fieldErrors: [] } as any).confirmed, true);
assert.equal(screenOutcome({ path: "/employees/new" }, rejected as any).confirmed, true);
assert.deepEqual(sanitizeScreen({ path: "/x", fieldErrors: ["a: b", 3, ""] })!.fieldErrors, ["a: b", "3"]);
// A dropdown the browser could not set: the fill is not confirmed, and the options reach the model.
const unfilled = sanitizeScreen({ ...form, fillProblems: [{ field: "Status", reason: "no_option", value: "paused", options: ["Active", "On Hold", "Completed"] }, "junk", { reason: "x" }] })!;
assert.equal(unfilled.fillProblems!.length, 1); // malformed entries are dropped
const fillMiss = screenOutcome({ editsForm: "fill" }, unfilled);
assert.equal(fillMiss.confirmed, false);
assert.deepEqual(fillMiss.problems![0].options, ["Active", "On Hold", "Completed"]); // structured, for the model
assert.equal(sanitizeScreen({ ...form })!.fillProblems, undefined);

console.log("veda screen check: ok");

// Which tool results act on the screen (the directives BizOne streams to the browser).
assert.deepEqual(screenIntentFor({ _openForm: true, path: "/employees/new" }), { path: "/employees/new", wantsForm: true });
assert.deepEqual(screenIntentFor({ _openDirectoryForm: true, type: "vendor" }), { wantsForm: true });
assert.deepEqual(screenIntentFor({ _navigate: true, path: "/invoices/7" }), { path: "/invoices/7" });
assert.deepEqual(screenIntentFor({ _goBack: true }), {});
assert.deepEqual(screenIntentFor({ _formAction: true, action: "save" }), { editsForm: "save" });
assert.deepEqual(screenIntentFor({ _formAction: true, action: "preview" }), {});
assert.deepEqual(screenIntentFor({ _fillForm: true, fields: {} }), { editsForm: "fill" });
assert.equal(screenIntentFor({ matches: [] }), null); // a lookup does not touch the screen
assert.equal(screenIntentFor(null), null);
console.log("veda screen intent: ok");

// ── Save verified by the browser (the asset trace: "Saving the asset now" with the form still open) ──
{
  const assetDialog = { path: "/assets", title: "Fixed Assets", dialog: "New Asset", formOpen: true, formFields: 12, fieldLabels: [], fieldErrors: [] };
  const notSaved = screenOutcome({ editsForm: "save" }, sanitizeScreen({ ...assetDialog, saveCheck: { saved: false, stillOpen: true, emptyRequired: ["Purchase Date", "Asset Category"] } }));
  assert.equal(notSaved.confirmed, false);
  assert.match(notSaved.note!, /NOT saved/);
  assert.match(notSaved.note!, /Purchase Date, Asset Category/);
  assert.match(notSaved.note!, /Never say it is saving/);
  const blocked = screenOutcome({ editsForm: "save" }, sanitizeScreen({ ...assetDialog, saveCheck: { saved: false, blockers: ["Asset code already exists"] } }));
  assert.match(blocked.note!, /Asset code already exists/);
  const silent = screenOutcome({ editsForm: "save" }, sanitizeScreen({ ...assetDialog, saveCheck: { saved: false, stillOpen: true } }));
  assert.match(silent.note!, /save did not go through/);
  // Saved: confirmed.
  const ok = screenOutcome({ editsForm: "save" }, sanitizeScreen({ ...assetDialog, dialog: null, formOpen: false, saveCheck: { saved: true, via: "closed" } }));
  assert.equal(ok.confirmed, true);
  // Malformed verdicts are dropped (old behaviour applies).
  assert.equal(sanitizeScreen({ ...assetDialog, saveCheck: { saved: "yes" } })!.saveCheck, undefined);
  console.log("veda screen save check: ok");
}
