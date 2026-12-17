/**
 * Import / Export / Print on whichever page is open, not only Employees; "click Import" in an import
 * window adds the staged rows. Run: npx tsx src/lib/__tests__/veda-page-action-any-page.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  chooseConfirmImport, choosePageControl, pageActionLabels, pickAmongActions, sampleImportNote,
} from "../ai-agent-page-action.ts";

// ── A quotation form has three Imports: the named one is pressed, else the assistant asks ──
const quotation = ["Save Draft", "Import Customer PO", "Import from PDF/Excel", "Import from Quotation", "Add Item", "Cancel"];
const ask = pickAmongActions("import", quotation);
assert.equal(ask.index, -1, "nothing pressed without knowing which");
assert.deepEqual(ask.choices, ["Import Customer PO", "Import from PDF/Excel", "Import from Quotation"]);
assert.equal(quotation[pickAmongActions("import", quotation, "from excel").index], "Import from PDF/Excel");
assert.equal(quotation[pickAmongActions("import", quotation, "customer po").index], "Import Customer PO");
assert.equal(quotation[pickAmongActions("import", quotation, "previous quotation").index], "Import from Quotation");

// Credit / debit / delivery-order forms: one Import, pressed straight away.
const creditNote = ["Save", "Import from Excel / PDF", "Add Line"];
assert.equal(creditNote[pickAmongActions("import", creditNote).index], "Import from Excel / PDF");
// Invoice form: "from PO" picks the PO import.
const invoice = ["Import Customer PO", "Import from PO", "Save"];
assert.equal(invoice[pickAmongActions("import", invoice, "from PO").index], "Import from PO");
// Multi Price Level / Item Master list: the plain Import.
const priceLevels = ["New Price Level", "Export", "Import"];
assert.equal(priceLevels[pickAmongActions("import", priceLevels).index], "Import");

// ── Export on Fixed Assets, Payroll, Timesheet report ──
const assetRegister = ["Add Asset", "Export", "Filter"];
assert.equal(assetRegister[choosePageControl("export", undefined, assetRegister)], "Export");
const payroll = ["Run Payroll", "Download", "Export"];
assert.equal(payroll[pickAmongActions("export", payroll).index], "Export", "the plain Export over Download");
const timesheets = ["Export Excel", "Export PDF"];
assert.deepEqual(pickAmongActions("export", timesheets).choices, ["Export Excel", "Export PDF"], "no format named: ask");
assert.equal(timesheets[choosePageControl("export", "pdf", timesheets)], "Export PDF");
const gst = ["Export CSV"];
assert.equal(gst[choosePageControl("export", "csv", gst)], "Export CSV");

// ── The staged import window's own confirm button ──
for (const label of ["Import (3)", "Import (12)", "Confirm Import", "Confirm", "Import Selected", "Import all", "Import 25 rows", "Start Import"]) {
  assert.equal(chooseConfirmImport([label]), 0, label);
}
for (const label of ["Import", "Import from PO", "Import Customer PO", "Import from PDF/Excel", "Download Template", "Use Sample Employee CSV", "Delete all"]) {
  assert.equal(chooseConfirmImport([label]), -1, label);
}
assert.equal(chooseConfirmImport(["Cancel", "Back", "Import (5)"]), 2);
// A staged confirm is not one of the page's "which Import?" choices.
assert.equal(pickAmongActions("import", ["Import", "Import (3)"]).index, 0);

// ── What the page offers, reported to the server ──
assert.deepEqual(
  pageActionLabels(["Save", "Import from PDF/Excel", "Export", "Send Email", "Print", "Delete", "Download PDF", "Export"]),
  ["Import from PDF/Excel", "Export", "Send Email", "Print", "Download PDF"],
);
assert.deepEqual(pageActionLabels(["Delete all exports"]), [], "never a delete");

assert.equal(pickAmongActions("print", ["Print", "Bulk Print"], "Bulk Print").index, 1);
assert.equal(pickAmongActions("export", ["Import Excel", "Export PDF"]).index, 1);

// The sample note points at confirm_import, not a guessed click.
assert.match(sampleImportNote({ ok: true, rows: 3, label: "sample employee CSV" }), /confirm_import/);

// The panel passes the label through; the screen report and each request carry the page's buttons.
const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /ev\.label \? String\(ev\.label\) : undefined, ev\.search \? String\(ev\.search\) : undefined, signal\)/);
assert.match(panel, /pageActions: typeof document !== "undefined" \? visiblePageActions\(\) : \[\]/);
const report = readFileSync(new URL("../ai-agent-screen-report.ts", import.meta.url), "utf8");
assert.match(report, /actions: a/);

console.log("veda-page-action-any-page: ok");
