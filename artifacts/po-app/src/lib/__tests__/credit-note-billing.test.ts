import assert from "node:assert/strict";
import { invoiceCreditBillingDetails, creditBillingItems, fetchCreditNoteInvoice } from "../credit-note-billing.ts";

const invoice = { manpowerDetails: { workLocation: "Site A", customerBillingRates: [
  { designation: "Normal Hours", workers: "2", hours: "8", rate: "25" },
  { designation: "OT 1.5x", workers: "1", hours: "2", rate: "37.5" },
] } };
const details = invoiceCreditBillingDetails(invoice);
assert.equal(details.workLocation, "Site A");
assert.equal(details.customerBillingRates.length, 2);
assert.equal(details.customerBillingRates[0].hours, "8");
assert.notEqual(details.customerBillingRates[0], invoice.manpowerDetails.customerBillingRates[0]);
const savedItems = creditBillingItems(details.customerBillingRates);
assert.deepEqual(savedItems.map((item) => item.amount), [400, 75]);
assert.equal(savedItems.reduce((sum, item) => sum + item.amount, 0), 475);
const reopened = invoiceCreditBillingDetails(JSON.parse(JSON.stringify({ manpowerDetails: details, items: savedItems })));
assert.deepEqual(reopened.customerBillingRates, details.customerBillingRates);

const legacy = invoiceCreditBillingDetails({ items: [
  { description: "<p>Technicians</p>", qty: 2, hours: "16", unitPrice: 25, uom: "Hourly" },
  { type: "section", sectionLabel: "Overtime" },
  { description: "OT 1.5x", qty: 1, hours: "2", unitPrice: 37.5, uom: "Hourly" },
] });
assert.equal(legacy.customerBillingRates[0].hours, "8");
assert.equal(legacy.customerBillingRates[0].designation, "Technicians");
assert.deepEqual(creditBillingItems(legacy.customerBillingRates).map((item) => item.amount), [400, 0, 75]);
assert.equal(invoiceCreditBillingDetails({ items: [] }).customerBillingRates.length, 0);
assert.deepEqual(creditBillingItems([
  { designation: "Free", workers: 2, hours: 8, rate: 25, isFoc: true },
  { designation: "Discounted", workers: 2, hours: 8, rate: 25, discount: 10 },
  { designation: "Blank hours", workers: 2, hours: "", rate: 25 },
  { designation: "Zero hours", workers: 2, hours: "0", rate: 25 },
]).map((item) => item.amount), [0, 360, 50, 0]);
console.log("Credit note invoice billing import, totals and save/reopen checks passed");

const urls: string[] = [];
const fetcher = (async (url: string) => {
  urls.push(url);
  if (url === "/api/invoices") return new Response(JSON.stringify([{ id: 11, invNumber: "INV11" }]));
  assert.equal(url, "/api/invoices/11", "Use the supported detail endpoint");
  return new Response(JSON.stringify({ ...invoice, invNumber: "INV11" }));
}) as typeof fetch;
const selected = await fetchCreditNoteInvoice("INV11", 11, fetcher);
assert.equal(selected.manpowerDetails.customerBillingRates.length, 2);
assert.deepEqual(urls, ["/api/invoices/11"]);
urls.length = 0;
await fetchCreditNoteInvoice(" inv11 ", undefined, fetcher);
assert.deepEqual(urls, ["/api/invoices", "/api/invoices/11"]);
await assert.rejects(() => fetchCreditNoteInvoice("missing", undefined, fetcher), /No invoice matching/);
console.log("Invoice selection and typed-reference loading checks passed");
