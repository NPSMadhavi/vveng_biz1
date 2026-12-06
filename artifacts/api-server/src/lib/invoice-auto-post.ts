/**
 * invoice-auto-post.ts
 *
 * IRAS-compliant automatic journal entry creation when a Singapore invoice
 * is confirmed or voided.
 *
 * IRAS GST F5 mapping (standard-rated supply):
 *   DR 1100  Accounts Receivable          = total amount (incl. GST)   → receivable
 *   CR 4000  Sales Revenue                = taxable amount (ex-GST)    → IRAS Box 1
 *   CR 2010  GST Output Tax Payable       = GST dollar amount          → IRAS Box 6
 *
 * Zero-rated / no GST (overseas customer or 0% rate):
 *   DR 1100  Accounts Receivable          = total amount
 *   CR 4000  Sales Revenue                = total amount
 */

import { db, accountsTable, journalEntriesTable, journalLinesTable, companiesTable, invoicesTable } from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { ensureAccountsSeeded } from "./accounts-seed.js";
import { isSingaporeCountry } from "./singapore.js";
import { assertPeriodWritable } from "./financial-year.js";
import { toSgd } from "./exchange-rate.js";

interface InvoiceSnap {
  id: number;
  companyId: number;
  invNumber: string;
  customerName: string;
  issueDate?: string | null;
  totalAmount: string;   // document currency amount incl. GST
  subtotal: string;      // sum of line items before overall discount
  discountAmount: string;// overall invoice discount
  tax: string;           // GST amount in document currency
  currency?: string | null;
  exchangeRate?: string | number | null;
}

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

/**
 * Called when an invoice is newly confirmed.
 * Creates an IRAS-compliant double-entry journal entry.
 * Safe to call multiple times — idempotent.
 */
export async function postInvoiceJE(invoice: InvoiceSnap, userId: number, log?: any): Promise<void> {
  const { id, companyId, invNumber, customerName, issueDate } = invoice;

  if (!(await isSingapore(companyId))) return;

  const entryDate = (issueDate || new Date().toISOString().split("T")[0]);
  const periodCheck = await assertPeriodWritable(companyId, entryDate);
  if (!periodCheck.ok) throw new Error(periodCheck.error);

  // Idempotency: skip if a JE was already posted for this invoice
  const [existing] = await db.select({ id: journalEntriesTable.id })
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, companyId),
      eq(journalEntriesTable.refType, "invoice"),
      eq(journalEntriesTable.refId, id),
    ))
    .limit(1);
  if (existing) return;

  // Ensure Chart of Accounts is seeded
  await ensureAccountsSeeded(companyId);

  const [arAcct, revenueAcct, gstAcct] = await Promise.all([
    getAccountByCode(companyId, "1100"), // Trade Debtors / AR
    getAccountByCode(companyId, "4000"), // Sales Revenue
    getAccountByCode(companyId, "2010"), // GST Output Tax Payable
  ]);

  if (!arAcct || !revenueAcct) {
    if (log) log.error({ companyId, invNumber }, "invoice-auto-post: required accounts (1100 / 4000) not found");
    return;
  }

  const cur = invoice.currency;
  const fx = invoice.exchangeRate;
  // Ledger always in SGD so Trial Balance / BS / P&L / Cash Flow stay consistent
  const totalAmt   = toSgd(invoice.totalAmount, cur, fx);
  const subtotalAmt= toSgd(invoice.subtotal, cur, fx);
  const discAmt    = toSgd(invoice.discountAmount, cur, fx);
  const taxableAmt = parseFloat((subtotalAmt - discAmt).toFixed(2));
  const gstAmt     = toSgd(invoice.tax, cur, fx);

  const desc = `Invoice ${invNumber} — ${customerName}`;

  const lines: Array<{ accountId: number; description: string; debit: string; credit: string }> = [];

  // DR: Trade Debtors — full receivable (incl. GST) in SGD
  lines.push({ accountId: arAcct.id, description: desc, debit: totalAmt.toFixed(2), credit: "0.00" });

  if (gstAmt > 0.004 && gstAcct) {
    // CR: Sales Revenue (taxable amount ex-GST) — IRAS Box 1 supply value
    lines.push({ accountId: revenueAcct.id, description: `Sales — ${invNumber}`, debit: "0.00", credit: taxableAmt.toFixed(2) });
    // CR: GST Output Tax Payable — IRAS Box 6 output tax
    lines.push({ accountId: gstAcct.id,     description: `GST Output Tax (9%) — ${invNumber}`, debit: "0.00", credit: gstAmt.toFixed(2) });
  } else {
    // Zero-rated / no GST: full amount credited to revenue
    lines.push({ accountId: revenueAcct.id, description: `Sales — ${invNumber}`, debit: "0.00", credit: totalAmt.toFixed(2) });
  }

  try {
    const [entry] = await db.insert(journalEntriesTable).values({
      companyId,
      entryDate,
      description: desc,
      refType: "invoice",
      refId: id,
      refNumber: invNumber,
      status: "posted",
      createdBy: userId,
    }).returning();

    await db.insert(journalLinesTable).values(
      lines.map(l => ({
        journalEntryId: entry.id,
        accountId: l.accountId,
        description: l.description,
        debit: l.debit,
        credit: l.credit,
      }))
    );
  } catch (err) {
    if (log) log.error({ err, invNumber }, "invoice-auto-post: DB insert failed (non-fatal)");
  }
}

/**
 * Backfill JEs for all confirmed/paid invoices that were created before
 * auto-posting was introduced. Idempotent — skips any invoice that already
 * has a JE. Returns the number of JEs newly posted.
 */
export async function backfillInvoiceJEs(
  companyId: number,
  userId: number,
  log?: any,
): Promise<number> {
  // Only act on Singapore companies
  if (!(await isSingapore(companyId))) return 0;

  // Confirmed, paid, or partial invoices that have no JE yet
  const rows = await db.execute<{
    id: number; inv_number: string; customer_name: string; issue_date: string | null;
    total_amount: string; subtotal: string; discount_amount: string; tax: string;
    currency: string | null; exchange_rate: string | null;
  }>(
    sql.raw(`
      SELECT i.id, i.inv_number, i.customer_name, i.issue_date,
             i.total_amount, i.subtotal, i.discount_amount, i.tax,
             i.currency, i.exchange_rate
      FROM invoices i
      WHERE i.company_id = ${companyId}
        AND COALESCE(i.is_deleted, 0) = 0
        AND i.status NOT IN ('draft','void')
        AND NOT EXISTS (
          SELECT 1 FROM journal_entries je
          WHERE je.company_id = ${companyId}
            AND je.ref_type = 'invoice'
            AND je.ref_id = i.id
            AND COALESCE(je.is_deleted, 0) = 0
        )
    `)
  );

  let posted = 0;
  for (const r of rows.rows) {
    try {
      await postInvoiceJE({
        id: r.id,
        companyId,
        invNumber: r.inv_number,
        customerName: r.customer_name,
        issueDate: r.issue_date,
        totalAmount: r.total_amount,
        subtotal: r.subtotal,
        discountAmount: r.discount_amount,
        tax: r.tax,
        currency: r.currency,
        exchangeRate: r.exchange_rate,
      }, userId, log);
      posted++;
    } catch (err) {
      if (log) log.warn({ err, invNumber: r.inv_number }, "invoice backfill: JE post failed (non-fatal)");
    }
  }
  return posted;
}

/**
 * Called when a confirmed invoice is voided/deleted.
 * Soft-removes JE(s) from statements — does NOT post a VOID reverse entry.
 * Safe to call multiple times — idempotent.
 */
export async function reverseInvoiceJE(
  invoice: Pick<InvoiceSnap, "id" | "companyId" | "invNumber" | "customerName">,
  _userId: number,
  log?: any,
): Promise<void> {
  const { id, companyId } = invoice;

  if (!(await isSingapore(companyId))) return;

  const { removeJournalEntriesForRef } = await import("./journal-entry-remove.js");
  await removeJournalEntriesForRef({
    companyId,
    refType: "invoice",
    refId: id,
    log,
  });
}
