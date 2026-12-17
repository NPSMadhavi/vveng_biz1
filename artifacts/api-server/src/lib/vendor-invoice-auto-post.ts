import { ensurePaymentLedgerColumns, resolvePaymentLedger } from "./payment-ledger.js";
import { syncPaymentJournal } from "./payment-journal-sync.js";
/**
 * vendor-invoice-auto-post.ts
 *
 * Accrual-basis journal entries for the AP (vendor invoice) module.
 *
 * ON VENDOR INVOICE CREATED (when expenseAccountId is set):
 *   DR <expenseAccount>                 = totalAmount   → expense recognised
 *   CR 2000 Accounts Payable (AP)       = totalAmount   → liability to vendor
 *
 * ON PAYMENT RECORDED:
 *   DR 2000 Accounts Payable            = paymentAmount → liability settled
 *   CR 1010 Cash at Bank - SGD          = paymentAmount → cash paid out
 *
 * ON VENDOR INVOICE DELETED  → reverse the expense JE
 * ON PAYMENT DELETED         → reverse the payment JE
 *
 * All functions are idempotent (safe to call multiple times).
 */

import { vendorPaymentsTable, db, accountsTable, journalEntriesTable, journalLinesTable, vendorInvoicesTable } from "@workspace/db";
import { eq, and, sql, inArray } from "drizzle-orm";
import { ensureAccountsSeeded, ensureNamedAccount } from "./accounts-seed.js";
import { assertPeriodWritable } from "./financial-year.js";
import { toSgd, toSgdFixed } from "./exchange-rate.js";
import { buildVendorInvoiceJournalLines, vendorInvoiceJournalLinesMatch } from "./vendor-invoice-journal-lines.js";

const COST_OF_SERVICES = { code: "5010", name: "Cost of Services", type: "expense", subType: "cost_of_sales", isSystem: false };

async function getAccountByCode(companyId: number, code: string) {
  const [acct] = await db.select()
    .from(accountsTable)
    .where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.code, code)))
    .limit(1);
  return acct ?? null;
}

async function getAccountById(id: number, companyId: number) {
  const [acct] = await db.select().from(accountsTable).where(and(eq(accountsTable.id, id), eq(accountsTable.companyId, companyId))).limit(1);
  return acct ?? null;
}

function isManpowerDetails(value: unknown): boolean {
  return !!value && typeof value === "object" && Object.keys(value as object).length > 0;
}

async function resolveVendorDebitAccount(pi: {
  id: number;
  companyId: number;
  expenseAccountId?: number | null;
  items?: Array<{ stockItemId?: number | null }> | null;
  manpowerDetails?: unknown;
}) {
  const chosen = pi.expenseAccountId ? await getAccountById(pi.expenseAccountId, pi.companyId) : null;
  if (chosen && chosen.code !== "5000") return chosen;
  let items = pi.items;
  let manpowerDetails = pi.manpowerDetails;
  if (items == null || manpowerDetails === undefined) {
    const [row] = await db.select({
      items: vendorInvoicesTable.items,
      manpowerDetails: vendorInvoicesTable.manpowerDetails,
    })
      .from(vendorInvoicesTable)
      .where(and(eq(vendorInvoicesTable.id, pi.id), eq(vendorInvoicesTable.companyId, pi.companyId)))
      .limit(1);
    if (items == null) items = (row?.items as Array<{ stockItemId?: number | null }> | null) ?? null;
    if (manpowerDetails === undefined) manpowerDetails = row?.manpowerDetails ?? null;
  }
  // Match the existing manpower repair rule, so reconciliation does not move
  // service costs back to 5000 each time a report is opened.
  if (chosen) {
    if (isManpowerDetails(manpowerDetails)) {
      const services = await ensureNamedAccount(pi.companyId, COST_OF_SERVICES);
      if (services) return services;
    }
    return chosen;
  }
  const hasStock = Array.isArray(items) && items.some((item) => Number(item?.stockItemId) > 0);
  if (hasStock) {
    const inventory = await getAccountByCode(pi.companyId, "1200");
    if (inventory) return inventory;
  }
  if (isManpowerDetails(manpowerDetails)) {
    const services = await ensureNamedAccount(pi.companyId, COST_OF_SERVICES);
    if (services) return services;
  }
  return await getAccountByCode(pi.companyId, "5000")
    ?? await getAccountByCode(pi.companyId, "1200");
}

/** Move already-posted manpower vendor invoices off Cost of Goods Sold. */
export async function repointManpowerVendorCostOfServices(companyId: number): Promise<void> {
  try {
    const services = await ensureNamedAccount(companyId, COST_OF_SERVICES);
    const cogs = await getAccountByCode(companyId, "5000");
    if (!services || !cogs || services.id === cogs.id) return;
    await db.execute(sql`
      UPDATE journal_lines AS jl
      SET account_id = ${services.id}
      FROM journal_entries AS je
      INNER JOIN vendor_invoices AS vi
        ON vi.id = je.ref_id AND vi.company_id = je.company_id
      WHERE jl.journal_entry_id = je.id
        AND jl.account_id = ${cogs.id}
        AND je.company_id = ${companyId}
        AND je.ref_type = 'vendor_invoice'
        AND vi.manpower_details IS NOT NULL
        AND vi.manpower_details::text NOT IN ('null', '{}', '""')
        AND (vi.expense_account_id IS NULL OR vi.expense_account_id = ${cogs.id})
    `);
  } catch {
    /* missing tables on an older tenant must not block the journal screen */
  }
}

// ── Vendor Invoice Created ────────────────────────────────────────────────────

export async function postVendorInvoiceJE(
  pi: {
    id: number;
    companyId: number;
    piNumber: string;
    vendorName: string;
    piDate?: string | null;
    totalAmount: number | string;
    gstAmount?: number | string;
    gstTreatment?: string;
    expenseAccountId?: number | null;
    items?: Array<{ stockItemId?: number | null }> | null;
    currency?: string | null;
    exchangeRate?: string | number | null;
  },
  userId: number,
  log?: any,
): Promise<void> {
  await ensureAccountsSeeded(pi.companyId);

  const entryDate = pi.piDate || new Date().toISOString().split("T")[0];
  const apAcct = await getAccountByCode(pi.companyId, "2000");
  const expAcct = await resolveVendorDebitAccount(pi);
  if (!apAcct || !expAcct) {
    if (log) log.warn({ companyId: pi.companyId, piNumber: pi.piNumber }, "vendor-invoice-auto-post: AP or debit account not found");
    return;
  }

  const inputTaxAcct = await getAccountByCode(pi.companyId, "1110");
  const expectedLines = buildVendorInvoiceJournalLines(pi, {
    expense: expAcct.id, payable: apAcct.id, inputTax: inputTaxAcct?.id,
  });
  const desc = `Vendor PI ${pi.piNumber} — ${pi.vendorName}`;

  try {
    await db.transaction(async (tx) => {
      // Serialize concurrent create/edit/report syncs for the same source invoice.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${pi.companyId}::integer, ${pi.id}::integer)`);
      const liveEntries = await tx.select().from(journalEntriesTable).where(and(
        eq(journalEntriesTable.companyId, pi.companyId),
        eq(journalEntriesTable.refType, "vendor_invoice"),
        eq(journalEntriesTable.refId, pi.id),
        sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
        sql`${journalEntriesTable.reversalOfId} IS NULL`,
        eq(journalEntriesTable.status, "posted"),
      ));
      const existing = liveEntries[0];
      const actualLines = existing ? await tx.select().from(journalLinesTable)
        .where(eq(journalLinesTable.journalEntryId, existing.id)) : [];
      if (liveEntries.length === 1 && existing.entryDate === entryDate
        && existing.refNumber === pi.piNumber && existing.description === desc
        && vendorInvoiceJournalLinesMatch(actualLines, expectedLines)) return;

      // Both the old and new dates must be open before changing a posted entry.
      for (const date of new Set([entryDate, ...liveEntries.map((entry) => entry.entryDate)])) {
        const periodCheck = await assertPeriodWritable(pi.companyId, date);
        if (!periodCheck.ok) throw new Error(periodCheck.error);
      }
      const values = {
        companyId: pi.companyId, entryDate, description: desc,
        refType: "vendor_invoice", refId: pi.id, refNumber: pi.piNumber, status: "posted",
      };
      let entryId = existing?.id;
      if (existing) {
        await tx.update(journalEntriesTable).set(values).where(eq(journalEntriesTable.id, existing.id));
        await tx.delete(journalLinesTable).where(eq(journalLinesTable.journalEntryId, existing.id));
      } else {
        const [created] = await tx.insert(journalEntriesTable).values({ ...values, createdBy: userId }).returning();
        entryId = created.id;
      }
      await tx.insert(journalLinesTable).values(expectedLines.map((line) => ({
        ...line, journalEntryId: entryId!, description: desc,
      })));
      const duplicateIds = liveEntries.slice(1).map((entry) => entry.id);
      if (duplicateIds.length) {
        await tx.update(journalEntriesTable).set({ isDeleted: 1, status: "reversed" })
          .where(inArray(journalEntriesTable.id, duplicateIds));
      }
    });
  } catch (err) {
    log?.error?.({ err, piNumber: pi.piNumber }, "vendor-invoice-auto-post: journal sync failed");
    throw err;
  }
}

// ── Vendor Invoice Deleted ────────────────────────────────────────────────────

export async function reverseVendorInvoiceJE(
  piId: number,
  companyId: number,
  _piNumber: string,
  _vendorName: string,
  _userId: number,
  log?: any,
): Promise<void> {
  try {
    await ensureAccountsSeeded(companyId);
    const { removeJournalEntriesForRef } = await import("./journal-entry-remove.js");
    await removeJournalEntriesForRef({
      companyId,
      refType: "vendor_invoice",
      refId: piId,
      log,
    });
  } catch (err) {
    if (log) log.warn({ err, piId }, "vendor-invoice-auto-post: remove JE skipped (non-fatal)");
  }
}

// ── Payment Recorded ──────────────────────────────────────────────────────────

export async function postPaymentJE(
  payment: {
    id: number;
    vendorInvoiceId: number;
    companyId: number;
    paymentDate: string;
    amount: number | string;
    reference?: string | null;
    paymentMethod?: string | null;
    paymentAccount?: string | null;
    currency?: string | null;
    exchangeRate?: string | number | null;
  },
  piNumber: string,
  vendorName: string,
  userId: number,
  log?: any,
): Promise<void> {
  await ensurePaymentLedgerColumns();
  await ensureAccountsSeeded(payment.companyId);
  const [saved] = await db.select().from(vendorPaymentsTable).where(and(eq(vendorPaymentsTable.id, payment.id), eq(vendorPaymentsTable.companyId, payment.companyId))).limit(1);
  const ledger = await resolvePaymentLedger(payment.companyId, payment.paymentMethod ?? saved?.paymentMethod, payment.paymentAccount ?? saved?.paymentAccount);
  const other = await getAccountByCode(payment.companyId, "2000");
  if (!other) throw new Error("Settlement account 2000 not found");
  const amount = toSgdFixed(payment.amount, payment.currency, payment.exchangeRate);
  const description = `Payment made — Vendor Invoice ${piNumber} — ${vendorName}${payment.reference ? ` (Ref: ${payment.reference})` : ""}`;
  await syncPaymentJournal({
    companyId: payment.companyId, refType: "vendor_payment", refId: payment.id, refNumber: piNumber,
    entryDate: payment.paymentDate, description, userId,
    lines: [
      { accountId: other.id, debit: amount, credit: "0.00" },
      { accountId: ledger.id, debit: "0.00", credit: amount },
    ],
  });
}

export async function reversePaymentJE(
  paymentId: number,
  companyId: number,
  _piNumber: string,
  _vendorName: string,
  _userId: number,
  log?: any,
): Promise<void> {
  const { removeJournalEntriesForRef } = await import("./journal-entry-remove.js");
  await removeJournalEntriesForRef({
    companyId,
    refType: "vendor_payment",
    refId: paymentId,
    log,
  });
}

/** Reconcile active vendor invoice journals, including missing entries and stale edited amounts. */
export async function backfillVendorInvoiceJEs(companyId: number, userId: number, log?: any): Promise<number> {
  const rows = await db.select().from(vendorInvoicesTable)
    .where(and(
      eq(vendorInvoicesTable.companyId, companyId),
      sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`,
    ));

  let posted = 0;
  for (const pi of rows) {
    const status = String(pi.status || "").toLowerCase();
    if (status === "void" || status === "cancelled" || status === "draft") continue;
    try {
      await postVendorInvoiceJE({
        id: pi.id,
        companyId: pi.companyId,
        piNumber: pi.piNumber,
        vendorName: pi.vendorName,
        piDate: pi.piDate,
        totalAmount: pi.totalAmount,
        gstAmount: pi.gstAmount,
        gstTreatment: pi.gstTreatment ?? undefined,
        expenseAccountId: pi.expenseAccountId,
        items: (pi.items as Array<{ stockItemId?: number | null }> | null) ?? null,
        currency: pi.currency,
        exchangeRate: (pi as any).exchangeRate,
      }, userId, log);
      posted++;
    } catch (err) {
      if (log) log.warn({ err, piNumber: pi.piNumber }, "vendor-invoice-auto-post: backfill skipped");
    }
  }
  return posted;
}
