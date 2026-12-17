import assert from "node:assert/strict";
import { buildVendorInvoiceJournalLines, vendorInvoiceJournalLinesMatch } from "./vendor-invoice-journal-lines.ts";

const accounts = { expense: 5010, payable: 2000, inputTax: 1110 };
const oldLines = buildVendorInvoiceJournalLines({ totalAmount: 50, gstTreatment: "zero_rated" }, accounts);
const updated = buildVendorInvoiceJournalLines({ totalAmount: 1600, gstTreatment: "zero_rated" }, accounts);
assert.equal(vendorInvoiceJournalLinesMatch(oldLines, updated), false, "Editing 50 to 1600 must update Cost of Services");
assert.equal(updated[0].debit, "1600.00");
assert.equal(vendorInvoiceJournalLinesMatch(updated.slice().reverse(), updated), true, "Repeat synchronization must be a no-op");
assert.equal(vendorInvoiceJournalLinesMatch([], updated), false, "Missing/removed journals must be recreated");
assert.equal(vendorInvoiceJournalLinesMatch([...updated, ...updated], updated), false, "Duplicate entries must not double the cost");

const gst = buildVendorInvoiceJournalLines({ totalAmount: 1744, gstAmount: 144, gstTreatment: "standard_rated" }, accounts);
assert.deepEqual(gst.map((line) => line.debit), ["1600.00", "144.00", "0.00"]);
const gstEdit = buildVendorInvoiceJournalLines({ totalAmount: 1744, gstAmount: 0, gstTreatment: "zero_rated" }, accounts);
assert.equal(vendorInvoiceJournalLinesMatch(gst, gstEdit), false, "GST changes matter even when the payable total is unchanged");
const reclassified = buildVendorInvoiceJournalLines({ totalAmount: 1600 }, { ...accounts, expense: 5000 });
assert.equal(vendorInvoiceJournalLinesMatch(updated, reclassified), false, "Changing the expense account must update the journal");
const foreign = buildVendorInvoiceJournalLines({ totalAmount: 109, gstAmount: 9, currency: "USD", exchangeRate: 1.35 }, accounts);
assert.deepEqual(foreign.map((line) => line.debit), ["135.00", "12.15", "0.00"]);
for (const lines of [updated, gst, gstEdit, foreign]) {
  const debit = lines.reduce((sum, line) => sum + Number(line.debit), 0);
  const credit = lines.reduce((sum, line) => sum + Number(line.credit), 0);
  assert.ok(Math.abs(debit - credit) < 0.005, "Journal must remain balanced");
}
console.log("Vendor invoice journal amount, GST, FX, classification and idempotency checks passed");
