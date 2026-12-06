/**
 * expense-auto-post.ts
 *
 * Cash-basis journal entries for the Expenses module.
 *
 * ON EXPENSE CONFIRMED:
 *   DR <category expense account>     = net amount  → expense recognised
 *   DR 1110 GST Input Tax Recoverable = gstAmount   → only if gstClaimable & gstAmount > 0
 *   CR 1010 Cash at Bank - SGD        = total paid  → cash / bank paid out
 *
 * Payroll payment records credit 2040 Staff Salaries Payable instead of the bank.
 *
 * ON EXPENSE DELETED (if was confirmed) → soft-remove JE (no VOID reverse)
 *
 * backfillExpenseJEs() → idempotent catch-up for confirmed expenses missing a JE.
 */

import { db, accountsTable, journalEntriesTable, journalLinesTable, expensesTable } from "@workspace/db";
import { eq, and, isNull, sql } from "drizzle-orm";
import { ensureAccountsSeeded } from "./accounts-seed.js";
import { assertPeriodWritable } from "./financial-year.js";
import { getExchangeRateToSGD, toSgd } from "./exchange-rate.js";

// Expense category → GL account code (from the default chart of accounts)
const CATEGORY_ACCOUNT: Record<string, string> = {
  staff_costs:              "6000", // Salaries and Wages
  rental:                   "6100", // Rent and Utilities
  utilities:                "6110", // Electricity and Water
  office_supplies:          "6200", // Office Supplies
  professional_fees:        "6400", // Professional Fees
  advertising:              "6500", // Marketing and Advertising
  travel:                   "6600", // Travel and Entertainment
  entertainment:            "6600", // Travel and Entertainment
  bank_charges:             "6800", // Bank Charges and Fees
  insurance:                "6900", // Insurance
  motor_vehicle_private:    "7200", // Miscellaneous Expenses
  motor_vehicle_commercial: "7200", // Miscellaneous Expenses
  training:                 "6020", // Employee Benefits
  other:                    "7200", // Miscellaneous Expenses
};

async function getAccountByCode(companyId: number, code: string) {
  const [acct] = await db.select()
    .from(accountsTable)
    .where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.code, code)))
    .limit(1);
  return acct ?? null;
}

async function getAccountById(companyId: number, id: number) {
  const [acct] = await db.select()
    .from(accountsTable)
    .where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.id, id)))
    .limit(1);
  return acct ?? null;
}

// ── Expense Confirmed ─────────────────────────────────────────────────────────

function isPayrollPayment(expense: { notes?: string | null; description?: string | null }) {
  return (
    (expense.notes ?? "").includes("payroll-payment:") ||
    (expense.description ?? "").startsWith("Payroll payment")
  );
}

function ledgerCodeFromNotes(notes?: string | null) {
  const match = notes?.match(/Ledger:\s*(\d+)/);
  return match?.[1] ?? null;
}

async function payableAccount(companyId: number) {
  return (
    (await getAccountByCode(companyId, "2040")) ??
    (await getAccountByCode(companyId, "2000"))
  );
}

/** Payroll payment records credit salaries payable, not the bank. */
async function alignPayrollPaymentCredit(
  companyId: number,
  journalEntryId: number,
) {
  const payable = await payableAccount(companyId);
  const bank = await getAccountByCode(companyId, "1010");
  if (!payable || !bank) return;

  await db.update(journalLinesTable)
    .set({ accountId: payable.id })
    .where(and(
      eq(journalLinesTable.journalEntryId, journalEntryId),
      eq(journalLinesTable.accountId, bank.id),
    ));
}

export async function postExpenseJE(
  expense: {
    id: number;
    companyId: number;
    expenseDate: string;
    vendorName: string;
    description: string;
    category: string;
    accountId?: number | null;
    amount: string | number;
    gstAmount: string | number;
    gstClaimable: boolean;
    notes?: string | null;
    currency?: string | null;
    exchangeRate?: string | number | null;
  },
  userId: number,
  log?: any,
): Promise<number | null> {
  await ensureAccountsSeeded(expense.companyId);

  const periodCheck = await assertPeriodWritable(expense.companyId, expense.expenseDate);
  if (!periodCheck.ok) throw new Error(periodCheck.error);

  // Idempotency: skip if a JE already exists for this expense
  const [existing] = await db.select({ id: journalEntriesTable.id })
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, expense.companyId),
      eq(journalEntriesTable.refType,   "expense"),
      eq(journalEntriesTable.refId,     expense.id),
      sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
    ))
    .limit(1);
  if (existing) {
    return existing.id;
  }

  const payrollPayment = isPayrollPayment(expense);
  let fxRate = expense.exchangeRate;
  const currency = expense.currency || "SGD";
  if (String(currency).toUpperCase() !== "SGD" && (fxRate == null || Number(fxRate) === 1)) {
    try {
      fxRate = await getExchangeRateToSGD(currency, expense.expenseDate);
    } catch {
      fxRate = 1;
    }
  }
  const netAmount = toSgd(expense.amount, currency, fxRate);
  const gstAmount = toSgd(expense.gstAmount ?? "0", currency, fxRate);
  const claimGst  = !payrollPayment && expense.gstClaimable && gstAmount > 0.001;
  const totalPaid = claimGst ? netAmount + gstAmount : netAmount;

  const expenseCode =
    ledgerCodeFromNotes(expense.notes) ??
    CATEGORY_ACCOUNT[expense.category] ??
    (/^\d+$/.test(String(expense.category || "")) ? String(expense.category) : null) ??
    "7200";
  const creditAcct =
    (await getAccountByCode(expense.companyId, "1010")) ??
    (await getAccountByCode(expense.companyId, "1000")) ??
    (await getAccountByCode(expense.companyId, "1020"));
  const linkedAcct = expense.accountId
    ? await getAccountById(expense.companyId, Number(expense.accountId))
    : null;
  const [mappedAcct, inputTaxAcct] = await Promise.all([
    linkedAcct ? Promise.resolve(null) : getAccountByCode(expense.companyId, expenseCode),
    claimGst ? getAccountByCode(expense.companyId, "1110") : Promise.resolve(null),
  ]);
  const expAcct = linkedAcct ?? mappedAcct;
  const bankAcct = creditAcct;

  if (!bankAcct || !expAcct) {
    if (log) log.warn({ companyId: expense.companyId, expenseId: expense.id }, "expense-auto-post: bank or expense account not found");
    return null;
  }

  const desc = `Expense — ${expense.vendorName} — ${expense.description}`;

  try {
    const [entry] = await db.insert(journalEntriesTable).values({
      companyId:   expense.companyId,
      entryDate:   expense.expenseDate,
      description: desc,
      refType:     "expense",
      refId:       expense.id,
      refNumber:   `EXP-${expense.id}`,
      status:      "posted",
      createdBy:   userId,
    }).returning();

    if (claimGst && inputTaxAcct) {
      // Split: DR Expense (net) + DR Input Tax (GST) + CR Bank (total)
      await db.insert(journalLinesTable).values([
        { journalEntryId: entry.id, accountId: expAcct.id,      description: desc, debit: netAmount.toFixed(2), credit: "0.00"            },
        { journalEntryId: entry.id, accountId: inputTaxAcct.id, description: desc, debit: gstAmount.toFixed(2), credit: "0.00"            },
        { journalEntryId: entry.id, accountId: bankAcct.id,     description: desc, debit: "0.00",               credit: totalPaid.toFixed(2) },
      ]);
    } else {
      await db.insert(journalLinesTable).values([
        { journalEntryId: entry.id, accountId: expAcct.id,  description: desc, debit: netAmount.toFixed(2), credit: "0.00"            },
        { journalEntryId: entry.id, accountId: bankAcct.id, description: desc, debit: "0.00",               credit: netAmount.toFixed(2) },
      ]);
    }

    // Write journalEntryId back so the expense record knows its JE
    await db.update(expensesTable)
      .set({ journalEntryId: entry.id, updatedAt: new Date() })
      .where(eq(expensesTable.id, expense.id));

    return entry.id;
  } catch (err) {
    if (log) log.error({ err, expenseId: expense.id }, "expense-auto-post: JE insert failed (non-fatal)");
    return null;
  }
}

// ── Expense Deleted (was confirmed) ──────────────────────────────────────────
// Soft-remove JE(s) from all statements — do NOT post a VOID reverse entry.

export async function reverseExpenseJE(
  expenseId: number,
  companyId: number,
  _vendorName: string,
  _userId: number,
  log?: any,
): Promise<void> {
  const { removeJournalEntriesForRef } = await import("./journal-entry-remove.js");
  await removeJournalEntriesForRef({
    companyId,
    refType: "expense",
    refId: expenseId,
    log,
  });
  try {
    await db.update(expensesTable)
      .set({ journalEntryId: null, updatedAt: new Date() })
      .where(and(eq(expensesTable.id, expenseId), eq(expensesTable.companyId, companyId)));
  } catch {
    /* non-fatal */
  }
}

// ── Backfill: post JEs for confirmed expenses that don't have one yet ─────────

export async function backfillExpenseJEs(
  companyId: number,
  fallbackUserId: number,
  log?: any,
): Promise<number> {
  const pending = await db.select()
    .from(expensesTable)
    .where(and(
      eq(expensesTable.companyId, companyId),
      eq(expensesTable.status, "confirmed"),
      isNull(expensesTable.journalEntryId),
      sql`COALESCE(${expensesTable.isDeleted}, 0) = 0`,
    ));

  let posted = 0;
  for (const exp of pending) {
    const jeId = await postExpenseJE(exp, fallbackUserId, log);
    if (jeId) posted++;
  }

  if (posted > 0 && log) {
    log.info({ companyId, posted }, "expense-auto-post: backfilled JEs for confirmed expenses");
  }
  return posted;
}
