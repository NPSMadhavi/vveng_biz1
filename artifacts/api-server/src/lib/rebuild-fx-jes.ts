/**
 * Rebuild journal entries for foreign-currency documents so the ledger
 * (and therefore TB / BS / P&L / Cash Flow) is always in SGD.
 */
import { db, invoicesTable, vendorInvoicesTable, incomeRecordsTable, expensesTable, journalEntriesTable, journalLinesTable, invoicePaymentsTable, vendorPaymentsTable } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { toSgd, getExchangeRateToSGD } from "./exchange-rate.js";
import { postInvoiceJE } from "./invoice-auto-post.js";
import { postVendorInvoiceJE, postPaymentJE } from "./vendor-invoice-auto-post.js";
import { postIncomeJE } from "./income-auto-post.js";
import { postExpenseJE, reverseExpenseJE } from "./expense-auto-post.js";
import { postARPaymentJE } from "./invoice-payment-je.js";

async function jeDebitTotal(companyId: number, refType: string, refId: number): Promise<number> {
  const [entry] = await db.select({ id: journalEntriesTable.id })
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, companyId),
      eq(journalEntriesTable.refType, refType),
      eq(journalEntriesTable.refId, refId),
      eq(journalEntriesTable.status, "posted"),
      sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
    ))
    .limit(1);
  if (!entry) return 0;
  const lines = await db.select({ debit: journalLinesTable.debit })
    .from(journalLinesTable)
    .where(eq(journalLinesTable.journalEntryId, entry.id));
  return lines.reduce((s, l) => s + (parseFloat(l.debit ?? "0") || 0), 0);
}

async function removeJe(companyId: number, refType: string, refId: number, log?: any) {
  const { removeJournalEntriesForRef } = await import("./journal-entry-remove.js");
  await removeJournalEntriesForRef({ companyId, refType, refId, log });
}

/**
 * Idempotent: only reverse+repost when posted JE total ≠ expected SGD total.
 * Returns number of JEs rebuilt.
 */
export async function rebuildForeignCurrencyJEs(
  companyId: number,
  userId: number,
  log?: any,
): Promise<number> {
  let rebuilt = 0;

  // ── Sales invoices ────────────────────────────────────────────────────────
  const invoices = await db.select().from(invoicesTable).where(and(
    eq(invoicesTable.companyId, companyId),
    sql`COALESCE(${invoicesTable.isDeleted}, 0) = 0`,
    sql`${invoicesTable.status} NOT IN ('draft','void')`,
    sql`UPPER(COALESCE(${invoicesTable.currency}, 'SGD')) <> 'SGD'`,
  ));
  for (const inv of invoices) {
    const expected = toSgd(inv.totalAmount, inv.currency, (inv as any).exchangeRate);
    const current = await jeDebitTotal(companyId, "invoice", inv.id);
    if (Math.abs(current - expected) <= 0.02 && current > 0) continue;
    try {
      await removeJe(companyId, "invoice", inv.id, log);
      await postInvoiceJE({
        id: inv.id,
        companyId,
        invNumber: inv.invNumber,
        customerName: inv.customerName,
        issueDate: inv.issueDate,
        totalAmount: inv.totalAmount,
        subtotal: inv.subtotal,
        discountAmount: inv.discountAmount,
        tax: inv.tax,
        currency: inv.currency,
        exchangeRate: (inv as any).exchangeRate,
      }, userId, log);
      rebuilt++;
    } catch (err) {
      log?.warn?.({ err, invNumber: inv.invNumber }, "rebuild-fx-jes: invoice failed");
    }
  }

  // ── Vendor invoices ───────────────────────────────────────────────────────
  const vis = await db.select().from(vendorInvoicesTable).where(and(
    eq(vendorInvoicesTable.companyId, companyId),
    sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`,
    sql`UPPER(COALESCE(${vendorInvoicesTable.currency}, 'SGD')) <> 'SGD'`,
  ));
  for (const pi of vis) {
    const status = String(pi.status || "").toLowerCase();
    if (status === "void" || status === "cancelled" || status === "draft") continue;
    const expected = toSgd(pi.totalAmount, pi.currency, (pi as any).exchangeRate);
    const current = await jeDebitTotal(companyId, "vendor_invoice", pi.id);
    if (Math.abs(current - expected) <= 0.02 && current > 0) continue;
    try {
      await removeJe(companyId, "vendor_invoice", pi.id, log);
      await postVendorInvoiceJE({
        id: pi.id,
        companyId,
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
      rebuilt++;
    } catch (err) {
      log?.warn?.({ err, piNumber: pi.piNumber }, "rebuild-fx-jes: vendor invoice failed");
    }
  }

  // ── Income ────────────────────────────────────────────────────────────────
  const incomes = await db.select().from(incomeRecordsTable).where(and(
    eq(incomeRecordsTable.companyId, companyId),
    sql`COALESCE(${incomeRecordsTable.isDeleted}, 0) = 0`,
    eq(incomeRecordsTable.status, "confirmed"),
    sql`UPPER(COALESCE(${incomeRecordsTable.currency}, 'SGD')) <> 'SGD'`,
  ));
  for (const inc of incomes) {
    const gross = (parseFloat(inc.amount ?? "0") || 0) + (parseFloat(inc.gstAmount ?? "0") || 0);
    const expected = toSgd(gross, inc.currency, (inc as any).exchangeRate);
    const current = await jeDebitTotal(companyId, "income_record", inc.id);
    if (Math.abs(current - expected) <= 0.02 && current > 0) continue;
    try {
      await removeJe(companyId, "income_record", inc.id, log);
      await postIncomeJE({
        id: inc.id,
        paymentAccount: inc.paymentAccount, paymentMethod: inc.paymentMethod,
        companyId,
        incomeDate: inc.incomeDate,
        description: inc.description,
        amount: inc.amount,
        gstAmount: inc.gstAmount,
        gstTreatment: inc.gstTreatment,
        accountId: inc.accountId,
        currency: inc.currency,
        exchangeRate: (inc as any).exchangeRate,
      }, userId, log);
      rebuilt++;
    } catch (err) {
      log?.warn?.({ err, incomeId: inc.id }, "rebuild-fx-jes: income failed");
    }
  }

  // ── Expenses (may lack exchange_rate — fetch live rate when needed) ───────
  const expenses = await db.select().from(expensesTable).where(and(
    eq(expensesTable.companyId, companyId),
    sql`COALESCE(${expensesTable.isDeleted}, 0) = 0`,
    eq(expensesTable.status, "confirmed"),
    sql`UPPER(COALESCE(${expensesTable.currency}, 'SGD')) <> 'SGD'`,
  ));
  for (const exp of expenses) {
    let rate = 1;
    try {
      rate = await getExchangeRateToSGD(exp.currency || "USD", exp.expenseDate);
    } catch {
      rate = 1;
    }
    const claimGst = !!exp.gstClaimable && (parseFloat(exp.gstAmount ?? "0") || 0) > 0.001;
    const net = parseFloat(exp.amount ?? "0") || 0;
    const gst = parseFloat(exp.gstAmount ?? "0") || 0;
    const total = claimGst ? net + gst : net;
    const expected = toSgd(total, exp.currency, rate);
    const current = await jeDebitTotal(companyId, "expense", exp.id);
    if (Math.abs(current - expected) <= 0.02 && current > 0) continue;
    try {
      await reverseExpenseJE(exp.id, companyId, exp.vendorName, userId, log);
      await postExpenseJE({
        ...exp,
        exchangeRate: rate,
      }, userId, log);
      rebuilt++;
    } catch (err) {
      log?.warn?.({ err, expenseId: exp.id }, "rebuild-fx-jes: expense failed");
    }
  }

  // ── AR payments on foreign-currency invoices ─────────────────────────────
  for (const inv of invoices) {
    const payments = await db.select().from(invoicePaymentsTable)
      .where(eq(invoicePaymentsTable.invoiceId, inv.id));
    for (const pmt of payments) {
      const expected = toSgd(pmt.amount, inv.currency, (inv as any).exchangeRate);
      const current = await jeDebitTotal(companyId, "invoice_payment", pmt.id);
      if (Math.abs(current - expected) <= 0.02 && current > 0) continue;
      try {
        await removeJe(companyId, "invoice_payment", pmt.id, log);
        await postARPaymentJE(
          {
            id: pmt.id,
        paymentAccount: pmt.paymentAccount, paymentMethod: pmt.paymentMethod,
            invoiceId: inv.id,
            companyId,
            paymentDate: pmt.paymentDate,
            amount: pmt.amount,
            reference: pmt.reference,
            currency: inv.currency,
            exchangeRate: (inv as any).exchangeRate,
          },
          inv.invNumber,
          inv.customerName,
          userId,
          log,
        );
        rebuilt++;
      } catch (err) {
        log?.warn?.({ err, paymentId: pmt.id }, "rebuild-fx-jes: AR payment failed");
      }
    }
  }

  // ── AP payments on foreign-currency vendor invoices ──────────────────────
  for (const pi of vis) {
    const payments = await db.select().from(vendorPaymentsTable)
      .where(eq(vendorPaymentsTable.vendorInvoiceId, pi.id));
    for (const pmt of payments) {
      const expected = toSgd(pmt.amount, pi.currency, (pi as any).exchangeRate);
      const current = await jeDebitTotal(companyId, "vendor_payment", pmt.id);
      if (Math.abs(current - expected) <= 0.02 && current > 0) continue;
      try {
        await removeJe(companyId, "vendor_payment", pmt.id, log);
        await postPaymentJE(
          {
            id: pmt.id,
        paymentAccount: pmt.paymentAccount, paymentMethod: pmt.paymentMethod,
            vendorInvoiceId: pi.id,
            companyId,
            paymentDate: pmt.paymentDate,
            amount: pmt.amount,
            reference: pmt.reference,
            currency: pi.currency,
            exchangeRate: (pi as any).exchangeRate,
          },
          pi.piNumber,
          pi.vendorName,
          userId,
          log,
        );
        rebuilt++;
      } catch (err) {
        log?.warn?.({ err, paymentId: pmt.id }, "rebuild-fx-jes: AP payment failed");
      }
    }
  }

  if (rebuilt > 0) {
    log?.info?.({ companyId, rebuilt }, "rebuild-fx-jes: rebuilt foreign-currency journal entries to SGD");
  }
  return rebuilt;
}
