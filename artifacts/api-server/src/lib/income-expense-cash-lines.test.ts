import assert from "node:assert/strict";
import { projectCashBankTransactions, cashBankMethods } from "./income-expense-cash-lines.ts";

const accounts = [
  { id: 1, code: "1000", name: "Cash", type: "asset" },
  { id: 2, code: "1010", name: "Cash at Bank - SGD", type: "asset" },
  { id: 3, code: "1055", name: "DBS Operating", type: "asset" },
  { id: 4, code: "1066", name: "Branch Cash", type: "asset", isActive: false },
  { id: 5, code: "4000", name: "Sales Revenue", type: "revenue", subType: "sales" },
  { id: 6, code: "6000", name: "Salaries", type: "expense" },
  { id: 7, code: "2010", name: "GST Payable", type: "liability" },
  { id: 8, code: "1100", name: "Accounts Receivable", type: "asset" },
  { id: 9, code: "2000", name: "Accounts Payable", type: "liability" },
  { id: 10, code: "1500", name: "Equipment", type: "asset" },
];
const entries: any[] = [], lines: any[] = [];
function journal(id: number, refType: string, values: [number, number, number][], status = "posted") {
  entries.push({ id, entryDate: "2026-12-17", description: refType, refType, refId: id, refNumber: `DOC-${id}`, status });
  for (const [accountId, debit, credit] of values) lines.push({ id: lines.length + 1, journalEntryId: id, accountId, debit: String(debit), credit: String(credit) });
}
journal(1, "income_record", [[3, 109, 0], [5, 0, 100], [7, 0, 9]]);
journal(2, "invoice", [[8, 200, 0], [5, 0, 200]]); // unpaid invoice: no movement
journal(3, "payroll", [[6, 300, 0], [9, 0, 300]]); // accrual: no movement
journal(4, "invoice_payment", [[2, 200, 0], [8, 0, 200]]);
journal(5, "vendor_payment", [[9, 70, 0], [3, 0, 70]]);
journal(6, "expense", [[6, 30, 0], [4, 0, 30]]); // inactive ledger's historical payment
journal(7, "manual", [[2, 50, 0], [1, 0, 50]]); // cash-to-bank transfer: both actual movements
journal(8, "asset_purchase", [[10, 60, 0], [2, 0, 60]]);
journal(9, "pos_sale", [[1, 25, 0], [5, 0, 25]]);
journal(10, "manual", [[1, 999, 0], [5, 0, 999]], "draft");
journal(11, "fy_opening", [[1, 999, 0], [9, 0, 999]]);
journal(12, "income_record", [[1, 888, 0], [5, 0, 888]]); entries.at(-1).isDeleted = 1;
journal(13, "manual", [[1, 777, 0], [5, 0, 777]]); entries.at(-1).reversalOfId = 1;

const rows = projectCashBankTransactions(entries, lines, accounts);
assert.equal(rows.length, 8);
assert.equal(rows.find((row) => row.refId === 1)?.incomeAmount, 109, "Cash receipt must include GST exactly once");
assert.equal(rows.find((row) => row.refId === 1)?.accountCode, "1055", "Show the actual selected bank ledger");
assert.equal(cashBankMethods(accounts).get(4), "cash", "Historical transactions must survive ledger deactivation");
assert.deepEqual(rows.filter((row) => row.refId === 7).map((row) => row.category), ["Cash/Bank Transfer", "Cash/Bank Transfer"]);
assert.equal(rows.filter((row) => row.paymentMethod === "cash").reduce((sum, row) => sum + row.incomeAmount, 0), 25);
assert.equal(rows.filter((row) => row.paymentMethod === "bank").reduce((sum, row) => sum + row.incomeAmount, 0), 359);
assert.equal(rows.reduce((sum, row) => sum + row.expenseAmount, 0), 210);
assert.equal(rows.reduce((sum, row) => sum + row.netAmount, 0), 174);
assert.ok(rows.every((row) => ["cash", "bank"].includes(row.paymentMethod)));
assert.ok(rows.every((row) => ![2, 3, 10, 11, 12, 13].includes(row.refId!)));
console.log("Cash/bank-only report checks passed: custom ledgers, GST, settlements, transfers, historical ledgers and non-cash exclusions");
