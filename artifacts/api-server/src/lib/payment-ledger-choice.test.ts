import assert from "node:assert/strict";
import { choosePaymentLedger, type PaymentLedger } from "./payment-ledger-choice.ts";

const accounts: PaymentLedger[] = [
  { id: 1, code: "1000", name: "Cash & Cash Equivalents", type: "asset" },
  { id: 2, code: "1010", name: "Cash at Bank - SGD", type: "asset" },
  { id: 3, code: "1030", name: "Petty Cash", type: "asset" },
  { id: 4, code: "1050", name: "DBS Current", type: "asset" },
  { id: 5, code: "1060", name: "OCBC", type: "asset", isActive: false },
  { id: 6, code: "1100", name: "Accounts Receivable", type: "asset" },
];
assert.equal(choosePaymentLedger(accounts, "bank_transfer", "4").id, 4);
assert.equal(choosePaymentLedger(accounts, "cash", "3").id, 3);
assert.equal(choosePaymentLedger(accounts, "bank_transfer", "DBS Current").id, 4);
assert.equal(choosePaymentLedger(accounts, "bank_transfer", "1050 - DBS Current").id, 4);
assert.equal(choosePaymentLedger(accounts, "cash").id, 1);
assert.equal(choosePaymentLedger(accounts, "bank_transfer").id, 2);
for (const selection of ["5", "6", "999", "not-a-ledger"]) {
  assert.throws(() => choosePaymentLedger(accounts, "bank_transfer", selection), /valid active bank ledger/);
}
assert.throws(() => choosePaymentLedger(accounts, "cash", "4"), /valid active cash ledger/);
assert.throws(() => choosePaymentLedger(accounts, "bank_transfer", "3"), /valid active bank ledger/);
assert.throws(() => choosePaymentLedger([], "cash"), /No active cash ledger/);
console.log("Selected payment ledger identity, method, company scope, active status and legacy-value checks passed");
