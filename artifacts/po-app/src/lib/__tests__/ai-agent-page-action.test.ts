/**
 * pageAction picks the page's own Export / Import / Print button (and the format), never a
 * delete-like control and never a template download.
 */
import assert from "node:assert/strict";
import { chooseFormatItem, choosePageControl } from "../ai-agent-page-action.ts";

const page = ["New Item", "Import Items", "Export", "Download Template", "Print", "Delete Selected", "Filters"];
assert.equal(page[choosePageControl("export", undefined, page)], "Export");
assert.equal(page[choosePageControl("import", undefined, page)], "Import Items");
assert.equal(page[choosePageControl("print", undefined, page)], "Print");

// The format named on the button wins; a button for another format is not pressed.
const formats = ["Export PDF", "Export Excel", "Export CSV"];
assert.equal(formats[choosePageControl("export", "excel", formats)], "Export Excel");
assert.equal(formats[choosePageControl("export", "csv", formats)], "Export CSV");
assert.equal(formats[choosePageControl("export", "pdf", formats)], "Export PDF");
assert.equal(["Download Excel"][choosePageControl("export", "excel", ["Download Excel"])], "Download Excel");

// Nothing to press: -1 (the assistant then lists what the page has).
assert.equal(choosePageControl("export", undefined, ["New Item", "Save"]), -1);
assert.equal(choosePageControl("import", undefined, ["Export", "Print"]), -1);
// Never a delete-like or template control.
assert.equal(choosePageControl("export", undefined, ["Delete and export"]), -1);
assert.equal(choosePageControl("export", undefined, ["Download Template"]), -1);

// A format menu that opened after "Export".
assert.equal(chooseFormatItem("excel", ["As PDF", "As Excel (.xlsx)", "As CSV"]), 1);
assert.equal(chooseFormatItem("csv", ["As PDF", "As Excel"]), -1);

assert.equal(choosePageControl("export", "pdf", ["Import from PDF/Excel", "Send PDF", "Print PDF"]), -1);
assert.equal(choosePageControl("export", "excel", ["Import Excel", "Export"]), 1);
assert.equal(choosePageControl("export", "excel", ["Export PDF"]), -1);
console.log("veda-page-action tests passed");
