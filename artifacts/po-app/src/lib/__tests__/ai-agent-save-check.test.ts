/** Save verification. Run: npx tsx src/lib/__tests__/veda-save-check.test.ts */
import assert from "node:assert/strict";
import { judgeSave } from "../ai-agent-save-check.ts";

const assetForm = { path: "/assets", dialog: "New Asset", formOpen: true };

// The reported trace: Save clicked, the asset form still open, nothing else → NOT saved.
let r = judgeSave({ before: assetForm, after: assetForm, emptyRequired: ["Purchase Date", "Asset Category"] });
assert.equal(r.saved, false);
assert.equal(r.stillOpen, true);
assert.deepEqual(r.emptyRequired, ["Purchase Date", "Asset Category"]);
assert.deepEqual(r.blockers, ["Purchase Date is required", "Asset Category is required"]);
assert.equal(judgeSave({ before: assetForm, after: assetForm }).saved, false, "still open, no blockers shown");

// Errors the form or app shows: not saved, with the exact blockers.
r = judgeSave({ before: assetForm, after: assetForm, fieldErrors: ["Purchase date is required"] });
assert.deepEqual([r.saved, r.blockers], [false, ["Purchase date is required"]]);
r = judgeSave({ before: assetForm, after: { ...assetForm, dialog: null, formOpen: false }, toasts: [{ text: "Failed to save asset", error: true }] });
assert.equal(r.saved, false, "an error toast wins even if the dialog closed");

// Real saves.
assert.deepEqual(judgeSave({ before: assetForm, after: assetForm, toasts: [{ text: "Asset created successfully" }] }), { saved: true, via: "toast" });
assert.deepEqual(judgeSave({ before: assetForm, after: { path: "/assets", dialog: null, formOpen: false } }), { saved: true, via: "closed" });
assert.deepEqual(judgeSave({
  before: { path: "/employees/new", dialog: null, formOpen: true },
  after: { path: "/employees/42", dialog: null, formOpen: false },
}), { saved: true, via: "closed" });
assert.deepEqual(judgeSave({
  before: { path: "/invoices/new", dialog: null, formOpen: true },
  after: { path: "/invoices/88", dialog: null, formOpen: true },
}), { saved: true, via: "navigated" }, "moved from the create screen to the record");
// A "saved" message that is really a failure is not success.
assert.equal(judgeSave({ before: assetForm, after: assetForm, toasts: [{ text: "Could not be saved: code already exists" }] }).saved, false);
console.log("veda-save-check tests passed");
// A fast save: the form was gone before the first look and is still gone.
assert.deepEqual(judgeSave({ before: { path: "/assets", dialog: null, formOpen: false }, after: { path: "/assets", dialog: null, formOpen: false } }), { saved: true, via: "closed" });
console.log("veda-save-check fast-save test passed");
