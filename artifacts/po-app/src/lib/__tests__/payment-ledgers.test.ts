import assert from "node:assert/strict";
import { filterPaymentLedgers, paymentLedgerKind, type PaymentLedger } from "../payment-ledgers.ts";

const accounts: PaymentLedger[] = [
  { id: 1, code: "1000", name: "Cash & Cash Equivalents", type: "asset" },
  { id: 2, code: "1010", name: "Cash at Bank - SGD", type: "asset" },
  { id: 3, code: "1020", name: "Cash at Bank - Foreign Currency", type: "asset" },
  { id: 4, code: "1030", name: "Petty Cash", type: "asset" },
  { id: 5, code: "1050", name: "DBS Current", type: "asset" },
  { id: 6, code: "1060", name: "Branch Cash", type: "asset" },
  { id: 7, code: "1070", name: "HDFC Bank", type: "asset", isActive: false },
  { id: 8, code: "6000", name: "Bank Charges", type: "expense" },
  { id: 9, code: "2100", name: "Bank Loan", type: "liability" },
  { id: 10, code: "1100", name: "Accounts Receivable", type: "asset" },
  { id: 11, code: "1250", name: "Bank Building", type: "asset", subType: "fixed_asset" },
  { id: 12, code: "1011", name: "Current Account", type: "asset" },
  { id: 13, code: "1500", name: "Business Account", type: "asset", description: "Operating bank account" },
];
assert.deepEqual(filterPaymentLedgers(accounts, "bank").map((row) => row.id), [2, 12, 3, 5, 13]);
assert.deepEqual(filterPaymentLedgers(accounts, "cash").map((row) => row.id), [1, 4, 6]);
assert.equal(paymentLedgerKind("Bank Transfer"), "bank");
assert.equal(paymentLedgerKind("bank_transfer"), "bank");
assert.equal(paymentLedgerKind("Cheque"), "bank");
assert.equal(paymentLedgerKind("Online Payment"), "bank");
assert.equal(paymentLedgerKind("NETS"), "bank");
assert.equal(paymentLedgerKind("PayNow"), "bank");
assert.equal(paymentLedgerKind("Credit Card"), "bank");
assert.equal(paymentLedgerKind("Voucher"), null);
assert.equal(paymentLedgerKind("Cash"), "cash");
assert.equal(paymentLedgerKind("petty_cash"), "cash");
assert.equal(paymentLedgerKind("Other"), null);
const many = Array.from({ length: 75 }, (_, index) => ({ id: index, code: String(8000 + index), name: `Branch Bank ${index}`, type: "asset" }));
assert.equal(filterPaymentLedgers(many, "bank").length, 75, "All matching ledgers must be available");
assert.equal(filterPaymentLedgers([{ id: 70, code: "1999", name: "Operating", type: "asset" }], "bank", [70]).length, 1);
console.log("Bank/cash payment ledger filtering and payment method checks passed");
