/**
 * Sales history facts for suggestions: lines, per-item totals, usual terms, stock and cost.
 * Run: node --import tsx artifacts/api-server/src/lib/veda-sales-history.test.ts
 */
import assert from "node:assert/strict";
import { linesOf, matchesItem, summarizeSalesHistory, type HistoryDoc } from "./ai-agent-sales-history.ts";

const docs: HistoryDoc[] = [
  { kind: "quotation", number: "QT10", customerName: "Acme Pte Ltd", date: "2026-09-01", status: "accepted", currency: "SGD", paymentTerms: "30 days",
    items: [{ description: "Steel Pipe 2in", partNumber: "SP-2", qty: 50, unitPrice: 12, amount: 600 }, { description: "Elbow joint", qty: 20, unitPrice: 3.5 }] },
  { kind: "invoice", number: "INV11", customerName: "Acme Pte Ltd", date: "2026-09-05", status: "paid", currency: "SGD", paymentTerms: "30 days",
    items: [{ description: "Steel Pipe 2in", partNumber: "SP-2", qty: 50, unitPrice: 12, amount: 600 }] },
  { kind: "quotation", number: "QT13", customerName: "Acme Pte Ltd", date: "2026-11-03", status: "draft", currency: "SGD", paymentTerms: "30 days",
    items: [{ description: "Steel Pipe 2in", partNumber: "SP-2", quantity: 50, amount: 625 }] },
  { kind: "invoice", number: "INV12", customerName: "Acme Pte Ltd", date: "2026-10-01", status: "sent", currency: "SGD", paymentTerms: "COD",
    items: "not a list" },
];

const out = summarizeSalesHistory(docs, {
  stock: [{ code: "SP-2", name: "Steel Pipe 2in", listPrice: 13, cost: 9.8, inStock: 120, uom: "pcs" }],
});
const pipe = out.items[0];
assert.equal(pipe.item, "Steel Pipe 2in");
assert.equal(pipe.timesQuoted, 2);
assert.equal(pipe.timesInvoiced, 1);
assert.equal(pipe.lastPrice, 12.5); // QT13: amount 625 / quantity 50
assert.equal(pipe.lastDoc, "QT13");
assert.equal(pipe.minPrice, 12);
assert.equal(pipe.maxPrice, 12.5);
assert.equal(pipe.avgPrice, 12.17);
assert.equal(pipe.usualQty, 50);
assert.equal(pipe.cost, 9.8);
assert.equal(pipe.inStock, 120);
assert.equal(out.usualPaymentTerms, "30 days");
assert.equal(out.usualCurrency, "SGD");
assert.deepEqual(out.documents, { quotations: 2, invoices: 2 });
assert.equal(out.recentLines[0].doc, "QT13"); // newest first
assert.match(out.note, /Suggest from them/);

// One item asked about.
const elbow = summarizeSalesHistory(docs, { item: "elbow" });
assert.equal(elbow.items.length, 1);
assert.equal(elbow.items[0].lastPrice, 3.5);
assert.equal(matchesItem({ item: "Steel Pipe 2in", partNumber: "SP-2" }, "steel pipe"), true);
assert.equal(matchesItem({ item: "Steel Pipe 2in", partNumber: "SP-2" }, "copper"), false);

// Never sold but in the item master: its list price and cost still help.
const fresh = summarizeSalesHistory(docs, { item: "copper", stock: [{ code: "CU-1", name: "Copper wire", listPrice: 4, cost: 2.5, inStock: 300, uom: "m" }] });
assert.equal(fresh.items.length, 0);
assert.equal(fresh.stockOnly?.[0].code, "CU-1");

// Nothing at all.
assert.match(summarizeSalesHistory([]).note, /No matching/);
assert.deepEqual(linesOf({ ...docs[0], items: [null, { foo: 1 }] }), []);

console.log("veda-sales-history tests passed");
