import assert from "node:assert/strict";
import { filterInvoiceVendors, mapPurchaseOrderToViLines } from "../vendor-invoice-sources.ts";
import { calcViSubtotal, mapDocItemsToViLines, normalizeViItemsForApi } from "../vendor-invoice-items.ts";

const vendors = Array.from({ length: 75 }, (_, id) => ({
  id, name: `Vendor ${id}`, usageType: id % 2 ? "manpower" : "general",
}));
assert.equal(filterInvoiceVendors(vendors, "").length, 75);
assert.deepEqual(filterInvoiceVendors(vendors, " VENDOR 74 "), [vendors[74]]);
assert.deepEqual(filterInvoiceVendors(vendors, "missing"), []);

const rows = [
  { designation: "Accountant", workers: "1", hours: "8", rate: "30" },
  { designation: "IT", workers: "1", hours: "6", rate: "40" },
  { designation: "Developer", workers: "1", hours: "4", rate: "50" },
];
const po = {
  items: [{ description: "Accountant, IT, Developer", qty: 3, unitPrice: 30 }],
  manpowerDetails: { billingType: "Hourly", customerBillingRates: rows },
};
const mapped = mapPurchaseOrderToViLines(po);
assert.equal(mapped.length, 3);
for (const [index, line] of mapped.entries()) {
  assert.equal(line.description, rows[index].designation);
  assert.equal(line.qty, Number(rows[index].workers));
  assert.equal(line.hours, rows[index].hours);
  assert.equal(line.unitPrice, Number(rows[index].rate));
  assert.equal(line.uom, "Hourly");
}
assert.equal(new Set(mapped.map((line) => line.lineId)).size, 3);
assert.equal(normalizeViItemsForApi(mapped).length, 3);
assert.equal(mapPurchaseOrderToViLines(po).concat(mapPurchaseOrderToViLines(po)).length, 6);

const legacyPo = {
  items: [{ description: "Accountant, IT, Developer", qty: 3, hours: "0", uom: "Hourly", unitPrice: 30, discount: 0 }],
  manpowerDetails: { designation: "Accountant, IT, Developer", workers: "3" },
};
const legacyLines = mapPurchaseOrderToViLines(legacyPo);
assert.deepEqual(legacyLines.map((line) => line.description), ["Accountant", "IT", "Developer"]);
assert.deepEqual(legacyLines.map((line) => line.qty), [1, 1, 1]);
assert.deepEqual(legacyLines.map((line) => line.unitPrice), [30, 30, 30]);
assert.equal(calcViSubtotal(legacyLines), 90);
assert.equal(mapPurchaseOrderToViLines({ ...legacyPo, manpowerDetails: null }).length, 1);
assert.equal(mapPurchaseOrderToViLines({ ...legacyPo, items: [{ ...legacyPo.items[0], qty: 4 }] }).length, 1);
const legacyWithHours = mapPurchaseOrderToViLines({
  items: [{ description: "Accountant, IT", qty: 2, hours: "80", unitPrice: 20, uom: "Hourly" }],
  manpowerDetails: {},
});
assert.deepEqual(legacyWithHours.map((line) => line.hours), ["40", "40"]);
assert.equal(calcViSubtotal(legacyWithHours), 1600);

const perWorker = mapPurchaseOrderToViLines({
  manpowerDetails: { customerBillingRates: [
    { designation: "Technician", workers: "3", hours: "8", rate: "25" },
    { designation: "Assistant", workers: "2", hours: "", rate: "10" },
    { designation: "Standby", workers: "1", hours: "0", rate: "25" },
  ] },
});
assert.deepEqual(perWorker.map((line) => line.amount), [600, 20, 0]);
assert.equal(perWorker[0].qty, 3);
assert.equal(perWorker[0].hours, "8");
const saved = normalizeViItemsForApi(perWorker);
assert.equal(saved[0].hoursPerWorker, true);
assert.equal(calcViSubtotal(mapDocItemsToViLines(saved)), 620);
// Existing timesheet rows already contain total hours for all workers.
assert.equal(calcViSubtotal(mapDocItemsToViLines([
  { qty: 3, hours: "8", unitPrice: 25, uom: "Hourly" },
])), 200);

const items = [
  { type: "section", sectionLabel: "Parts", sectionAlign: "center" },
  { description: "Part A", partNumber: "A1", qty: 2, unitPrice: 25, discount: 10, uom: "Pcs", stockItemId: 7, warehouseId: 2 },
  { description: "Part A", partNumber: "A1", qty: 3, unitPrice: 20, discount: 0, uom: "Pcs", isFoc: true },
];
const general = mapPurchaseOrderToViLines({ items });
assert.equal(general.length, 3);
assert.equal(general[0].type, "section");
assert.equal(general[0].sectionLabel, "Parts");
assert.equal(general[0].sectionAlign, "center");
assert.equal(general[1].amount, 45);
assert.equal(general[1].stockItemId, 7);
assert.equal(general[1].warehouseId, 2);
assert.equal(general[2].qty, 3);
assert.equal(general[2].amount, 0);
assert.deepEqual(
  mapPurchaseOrderToViLines({ items, manpowerDetails: { customerBillingRates: [{ category: "Normal Hour", rate: "30" }] } })
    .map(({ lineId, ...line }) => line),
  general.map(({ lineId, ...line }) => line),
);
console.log("Vendor invoice source regression checks passed");
