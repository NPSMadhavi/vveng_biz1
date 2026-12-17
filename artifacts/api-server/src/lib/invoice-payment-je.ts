import { ensurePaymentLedgerColumns, resolvePaymentLedger } from "./payment-ledger.js";
import { syncPaymentJournal } from "./payment-journal-sync.js";
/**
 * invoice-payment-je.ts
 *
 * Journal entries for AR (customer invoice) payment recording.
 *
 * ON PAYMENT RECEIVED:
 *   DR 1010 Cash at Bank - SGD   = paymentAmount → cash received
 *   CR 1100 Accounts Receivable  = paymentAmount → AR settled
 *
 * ON PAYMENT DELETED → reverse the payment JE
 *
 * Only posts for Singapore companies (same rule as invoice-auto-post).
 */

import { invoicePaymentsTable, db, accountsTable, journalEntriesTable, journalLinesTable, companiesTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { ensureAccountsSeeded } from "./accounts-seed.js";
import { isSingaporeCountry } from "./singapore.js";
import { assertPeriodWritable } from "./financial-year.js";
import { toSgdFixed } from "./exchange-rate.js";

async function isSingapore(companyId: number): Promise<boolean> {
  const [co] = await db.select({ country: companiesTable.country })
    .from(companiesTable)
    .where(eq(companiesTable.id, companyId))
    .limit(1);
  return isSingaporeCountry(co?.country);
}

async function getAccountByCode(companyId: number, code: string) {
  const [acct] = await db.select()
    .from(accountsTable)
    .where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.code, code)))
    .limit(1);
  return acct ?? null;
}

export async function postARPaymentJE(
  payment: {
    id: number;
    invoiceId: number;
    companyId: number;
    paymentDate: string;
    amount: number | string;
    reference?: string | null;
    paymentMethod?: string | null;
    paymentAccount?: string | null;
    currency?: string | null;
    exchangeRate?: string | number | null;
  },
  invNumber: string,
  customerName: string,
  userId: number,
  log?: any,
): Promise<void> {
  await ensurePaymentLedgerColumns();
  if (!(await isSingapore(payment.companyId))) return;
  await ensureAccountsSeeded(payment.companyId);
  const [saved] = await db.select().from(invoicePaymentsTable).where(and(eq(invoicePaymentsTable.id, payment.id), eq(invoicePaymentsTable.companyId, payment.companyId))).limit(1);
  const ledger = await resolvePaymentLedger(payment.companyId, payment.paymentMethod ?? saved?.paymentMethod, payment.paymentAccount ?? saved?.paymentAccount);
  const other = await getAccountByCode(payment.companyId, "1100");
  if (!other) throw new Error("Settlement account 1100 not found");
  const amount = toSgdFixed(payment.amount, payment.currency, payment.exchangeRate);
  const description = `Payment received — Invoice ${invNumber} — ${customerName}${payment.reference ? ` (Ref: ${payment.reference})` : ""}`;
  await syncPaymentJournal({
    companyId: payment.companyId, refType: "invoice_payment", refId: payment.id, refNumber: invNumber,
    entryDate: payment.paymentDate, description, userId,
    lines: [
      { accountId: ledger.id, debit: amount, credit: "0.00" },
      { accountId: other.id, debit: "0.00", credit: amount },
    ],
  });
}

export async function reverseARPaymentJE(
  paymentId: number,
  companyId: number,
  _invNumber: string,
  _customerName: string,
  _userId: number,
  log?: any,
): Promise<void> {
  const { removeJournalEntriesForRef } = await import("./journal-entry-remove.js");
  await removeJournalEntriesForRef({
    companyId,
    refType: "invoice_payment",
    refId: paymentId,
    log,
  });
}
