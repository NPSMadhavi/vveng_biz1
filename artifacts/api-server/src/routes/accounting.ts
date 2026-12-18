import { cashBankMethods } from "../lib/income-expense-cash-lines.js";
import { ensurePaymentLedgerColumns, resolvePaymentLedger, paymentLedgerForRequest } from "../lib/payment-ledger.js";
import { Router, type IRouter } from "express";
import { db, pool, accountsTable, journalEntriesTable, journalLinesTable, companiesTable, invoicesTable, vendorInvoicesTable, vendorsTable, settingsTable, invoicePaymentsTable, vendorPaymentsTable, customerDepositsTable, expensesTable, incomeRecordsTable } from "@workspace/db";
import { eq, and, desc, sql, asc, inArray } from "drizzle-orm";
import { logAudit } from "../lib/audit.js";
import { DEFAULT_ACCOUNTS, ensureAccountsSeeded, ensureNamedAccount } from "../lib/accounts-seed.js";
import { getExchangeRateToSGD, getExchangeRateInfo } from "../lib/exchange-rate.js";
import { backfillExpenseJEs } from "../lib/expense-auto-post.js";
import { backfillAssetDepreciationJEs } from "../lib/asset-depreciation-auto-post.js";
import { backfillVendorInvoiceJEs, repointManpowerVendorCostOfServices } from "../lib/vendor-invoice-auto-post.js";
import { backfillPayrollJEs, toIsoDate } from "../lib/payroll-auto-post.js";
import { rebuildForeignCurrencyJEs } from "../lib/rebuild-fx-jes.js";
import { isSingaporeCountry, isIndiaCountry, isAccountingSupportedCountry } from "../lib/singapore.js";
import { assertPeriodWritable, findFyForDate } from "../lib/financial-year.js";
import { ensureIncomeSchema } from "./income.js";
import { ensureExpensesSchema } from "./expenses.js";
import { sanitizeErrorMessage, logServerError } from "../lib/safe-error.js";
import { logger } from "../lib/logger.js";
import { softDeleteById } from "../lib/soft-delete.js";
import { hideJournalsForDeletedSources } from "../lib/journal-entry-remove.js";
import { computeCustomerReceivables } from "../lib/ai-agent-customer-ar.js";
import {
  contributeToF5,
  emptyF5Contribution,
  taxCodeFromTreatment,
  evaluateBox5Purchase,
  contributesToBox5,
  contributesToBox7,
  isExemptSupplyText,
  shouldShowExpenseInGstF5,
  shouldShowIncomeInGstF5,
  shouldShowSalesInvoiceInGstF5,
  shouldShowVendorInvoiceInGstF5,
  isPayrollOrEmployeeExpense,
} from "@workspace/gst-sg";

const router: IRouter = Router();

function requireAuth(req: any, res: any): boolean {
  if (!req.session.userId) { res.status(401).json({ error: "Not authenticated" }); return false; }
  return true;
}

function requireCompany(req: any, res: any): boolean {
  if (!req.session.companyId) { res.status(400).json({ error: "No company selected" }); return false; }
  return true;
}

/** Match UI `canManage` (admin or accountant) — deploy sessions often use accountant role. */
function canManageAccounts(req: any): boolean {
  const role = String(req.session?.userRole || "").toLowerCase();
  return Boolean(req.session?.isAdmin)
    || role === "admin"
    || role === "administrator"
    || role === "accountant";
}

async function requireSingapore(req: any, res: any): Promise<boolean> {
  const companyId = req.session.companyId;
  if (!companyId) { res.status(400).json({ error: "No company selected" }); return false; }
  const [company] = await db.select().from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1);
  if (!company || !isAccountingSupportedCountry(company.country)) {
    res.status(403).json({ error: "Accounting features are only available for Singapore and India companies." });
    return false;
  }
  return true;
}

// ─── Chart of Accounts ──────────────────────────────────────────────────────

// Advisory only: negative balances never block posting a payment.
router.get("/payment-ledgers/balances", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;
  const companyId = req.session.companyId!;
  try {
    const accounts = await db.select().from(accountsTable)
      .where(eq(accountsTable.companyId, companyId));
    const kinds = cashBankMethods(accounts);
    if (!kinds.size) { res.json([]); return; }
    const totals = await db.select({
      accountId: journalLinesTable.accountId,
      balance: sql<string>`COALESCE(SUM(COALESCE(${journalLinesTable.debit}::numeric, 0) - COALESCE(${journalLinesTable.credit}::numeric, 0)), 0)`,
    }).from(journalLinesTable)
      .innerJoin(journalEntriesTable, eq(journalLinesTable.journalEntryId, journalEntriesTable.id))
      .where(and(
        eq(journalEntriesTable.companyId, companyId),
        eq(journalEntriesTable.status, "posted"),
        sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
        sql`${journalEntriesTable.reversalOfId} IS NULL`,
        sql`${journalEntriesTable.entryDate} <= CURRENT_DATE`,
        inArray(journalLinesTable.accountId, [...kinds.keys()]),
        // Carried-forward snapshots duplicate the historical movements already summed here.
        sql`COALESCE(${journalEntriesTable.refType}, '') <> 'fy_opening'`,
      )).groupBy(journalLinesTable.accountId);
    const balances = new Map(totals.map((row) => [row.accountId, Number(row.balance)]));
    res.json(accounts.filter((a) => kinds.has(a.id)).map((a) => ({
      id: a.id, code: a.code, name: a.name, kind: kinds.get(a.id),
      balance: Math.round((balances.get(a.id) ?? 0) * 100) / 100,
    })));
  } catch (err) {
    logger.error({ err }, "Unable to load cash/bank advisory balances");
    res.status(500).json({ error: "Unable to load cash/bank balances" });
  }
});

router.get("/accounts", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  try {
    await ensureAccountsSeeded(companyId);

    const accounts = await db.select()
      .from(accountsTable)
      .where(eq(accountsTable.companyId, companyId))
      .orderBy(asc(accountsTable.code));

    res.json(accounts);
  } catch (err: any) {
    res.status(500).json({
      error: err?.cause?.message || err?.message || "Failed to load accounts",
    });
  }
});

router.post("/accounts", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;
  if (!canManageAccounts(req)) { res.status(403).json({ error: "Admin or accountant only" }); return; }

  const companyId = req.session.companyId!;
  const { code, name, type, subType, description } = req.body;

  if (!code?.trim()) { res.status(400).json({ error: "Account code is required" }); return; }
  if (!name?.trim()) { res.status(400).json({ error: "Account name is required" }); return; }

  const typeKey = String(type || "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(typeKey)) {
    res.status(400).json({ error: "Invalid account type" });
    return;
  }

  try {
    await ensureAccountsSeeded(companyId);
    const [account] = await db.insert(accountsTable).values({
      companyId, code: code.trim(), name: name.trim(),
      type: typeKey, subType: subType || typeKey, description: description || null,
    }).returning();
    logAudit({ req, action: "create", entityType: "account", entityId: account.id, entityLabel: `${account.code} ${account.name}` });
    res.status(201).json(account);
  } catch (err: any) {
    if (err.code === "23505") {
      res.status(400).json({ error: `Account code "${code}" already exists for this company` });
    } else {
      res.status(500).json({
        error: err?.cause?.message || err?.message || "Failed to create account",
      });
    }
  }
});

router.put("/accounts/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;
  if (!canManageAccounts(req)) { res.status(403).json({ error: "Admin or accountant only" }); return; }

  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid account ID" }); return; }

  const [existing] = await db.select().from(accountsTable).where(eq(accountsTable.id, id));
  if (!existing) { res.status(404).json({ error: "Account not found" }); return; }

  const { name, subType, description, isActive } = req.body;
  const updates: any = {};
  if (name !== undefined) updates.name = name.trim();
  if (subType !== undefined) updates.subType = subType;
  if (description !== undefined) updates.description = description || null;
  if (isActive !== undefined) updates.isActive = Boolean(isActive);

  try {
    const [updated] = await db.update(accountsTable).set(updates).where(eq(accountsTable.id, id)).returning();
    logAudit({ req, action: "update", entityType: "account", entityId: id, entityLabel: `${updated.code} ${updated.name}` });
    res.json(updated);
  } catch {
    res.status(500).json({ error: "Failed to update account" });
  }
});

router.delete("/accounts/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;
  if (!canManageAccounts(req)) { res.status(403).json({ error: "Admin or accountant only" }); return; }

  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid account ID" }); return; }

  const [existing] = await db.select().from(accountsTable).where(eq(accountsTable.id, id));
  if (!existing) { res.status(404).json({ error: "Account not found" }); return; }
  if (existing.isSystem) { res.status(400).json({ error: "System accounts cannot be deleted. You can deactivate them instead." }); return; }

  const usedLines = await db.select({ id: journalLinesTable.id })
    .from(journalLinesTable)
    .where(eq(journalLinesTable.accountId, id))
    .limit(1);
  if (usedLines.length > 0) {
    res.status(400).json({ error: "This account has journal entries. Deactivate it instead of deleting." });
    return;
  }

  await db.delete(accountsTable).where(eq(accountsTable.id, id));
  logAudit({ req, action: "delete", entityType: "account", entityId: id, entityLabel: `${existing.code} ${existing.name}` });
  res.json({ success: true });
});

// ─── Journal Entries ─────────────────────────────────────────────────────────

router.get("/journal-entries", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const refTypeQuery = typeof req.query.refType === "string" ? req.query.refType : "";
  const refIdQuery = Number(req.query.refId);
  if (refTypeQuery && Number.isFinite(refIdQuery) && refIdQuery > 0) {
    const matched = await db.select().from(journalEntriesTable).where(and(
      eq(journalEntriesTable.companyId, companyId),
      eq(journalEntriesTable.refType, refTypeQuery),
      eq(journalEntriesTable.refId, refIdQuery),
      sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
    ));
    res.json(await attachJournalSourcePaths(matched));
    return;
  }
  try {
    await hideJournalsForDeletedSources(companyId);
    await repointManpowerVendorCostOfServices(companyId);
    await backfillVendorInvoiceJEs(companyId, req.session.userId!);
    await backfillExpenseJEs(companyId, req.session.userId!);
    await backfillPayrollJEs(companyId, req.session.userId!);
    await backfillAssetDepreciationJEs(companyId, req.session.userId!);
  } catch (err) {
    req.log?.warn?.({ err }, "accounting journal backfill failed");
  }

  try {
    // Heal legacy raw text dates like "Wed Sep 30" or "Sat Oct 31"
    await db.execute(sql`
      UPDATE journal_entries
      SET entry_date = '2026-09-30',
          description = REPLACE(description, 'Tue Sep 01 to Wed Sep 30', '2026-09-01 to 2026-09-30')
      WHERE company_id = ${companyId} AND entry_date ILIKE '%Sep 30%'
    `).catch(() => { });

    await db.execute(sql`
      UPDATE journal_entries
      SET entry_date = '2026-10-31',
          description = REPLACE(description, 'Thu Oct 01 to Sat Oct 31', '2026-10-01 to 2026-10-31')
      WHERE company_id = ${companyId} AND entry_date ILIKE '%Oct 31%'
    `).catch(() => { });

    await db.execute(sql`
      UPDATE journal_entries
      SET entry_date = '2026-08-31',
          description = REPLACE(description, 'Sat Aug 01 to Mon Aug 31', '2026-08-01 to 2026-08-31')
      WHERE company_id = ${companyId} AND entry_date ILIKE '%Aug 31%'
    `).catch(() => { });
  } catch (err) {
    req.log?.warn?.({ err }, "cleanup malformed entry_date failed");
  }

  // Soft-hide legacy VOID / reverse JEs so they never appear in statements again.
  await db.execute(sql`
    UPDATE journal_entries
    SET is_deleted = 1
    WHERE company_id = ${companyId}
      AND COALESCE(is_deleted, 0) = 0
      AND (
        reversal_of_id IS NOT NULL
        OR status = 'reversed'
        OR description ILIKE 'VOID —%'
        OR description ILIKE 'REVERSAL:%'
        OR description ILIKE 'REVERSAL —%'
      )
  `).catch(() => { });

  // Live posted originals only — no soft-deleted / VOID reverse rows.
  const entries = await db.select()
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, companyId),
      eq(journalEntriesTable.status, "posted"),
      sql`${journalEntriesTable.reversalOfId} IS NULL`,
      sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
    ))
    .orderBy(desc(journalEntriesTable.entryDate), desc(journalEntriesTable.id));

  for (const entry of entries) {
    const norm = toIsoDate(entry.entryDate);
    if (norm !== entry.entryDate) {
      entry.entryDate = norm;
      await db.update(journalEntriesTable)
        .set({ entryDate: norm })
        .where(eq(journalEntriesTable.id, entry.id))
        .catch(() => { });
    }
  }

  // Ensure most recent entries are strictly at the beginning (newest date first, then highest ID)
  entries.sort((a, b) => {
    const dA = toIsoDate(a.entryDate);
    const dB = toIsoDate(b.entryDate);
    if (dA !== dB) return dB.localeCompare(dA);
    return (b.id ?? 0) - (a.id ?? 0);
  });

  res.json(await attachJournalSourcePaths(entries));
});

router.get("/journal-entries/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [entry] = await db.select().from(journalEntriesTable).where(and(
    eq(journalEntriesTable.id, id),
    sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
  ));
  if (!entry) { res.status(404).json({ error: "Journal entry not found" }); return; }

  if (entry.companyId) {
    await repointManpowerVendorCostOfServices(entry.companyId).catch(() => undefined);
  }

  const lines = await db.select({
    line: journalLinesTable,
    account: accountsTable,
  })
    .from(journalLinesTable)
    .innerJoin(accountsTable, eq(journalLinesTable.accountId, accountsTable.id))
    .where(eq(journalLinesTable.journalEntryId, id));

  const [withPath] = await attachJournalSourcePaths([entry]);
  res.json({
    ...withPath,
    lines: lines.map(r => ({
      ...r.line,
      debit: parseFloat(r.line.debit ?? "0"),
      credit: parseFloat(r.line.credit ?? "0"),
      accountCode: r.account.code,
      accountName: r.account.name,
      accountType: r.account.type,
    })),
  });
});

router.post("/journal-entries", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const { entryDate, description, lines } = req.body as {
    entryDate: string;
    description: string;
    lines: Array<{ accountId: number; description?: string; debit: number; credit: number }>;
  };

  if (!entryDate) { res.status(400).json({ error: "Entry date is required" }); return; }
  const periodCheck = await assertPeriodWritable(companyId, entryDate);
  if (!periodCheck.ok) { res.status(periodCheck.status).json({ error: periodCheck.error }); return; }
  if (!description?.trim()) { res.status(400).json({ error: "Description is required" }); return; }
  if (!Array.isArray(lines) || lines.length < 2) {
    res.status(400).json({ error: "At least 2 journal lines are required" }); return;
  }

  const totalDebit = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const totalCredit = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  if (Math.abs(totalDebit - totalCredit) > 0.001) {
    res.status(400).json({ error: `Journal entry is not balanced. Debits: ${totalDebit.toFixed(2)}, Credits: ${totalCredit.toFixed(2)}` });
    return;
  }

  const accountIds = lines.map(l => l.accountId);
  const accounts = await db.select({ id: accountsTable.id })
    .from(accountsTable)
    .where(and(eq(accountsTable.companyId, companyId)));
  const validIds = new Set(accounts.map(a => a.id));
  const invalid = accountIds.find(id => !validIds.has(id));
  if (invalid) { res.status(400).json({ error: `Account ID ${invalid} not found for this company` }); return; }

  try {
    const [entry] = await db.insert(journalEntriesTable).values({
      companyId,
      entryDate,
      description: description.trim(),
      refType: "manual",
      status: "posted",
      createdBy: req.session.userId!,
    }).returning();

    await db.insert(journalLinesTable).values(
      lines.map(l => ({
        journalEntryId: entry.id,
        accountId: l.accountId,
        description: l.description || null,
        debit: l.debit > 0 ? l.debit.toFixed(2) : "0",
        credit: l.credit > 0 ? l.credit.toFixed(2) : "0",
      }))
    );

    logAudit({ req, action: "create", entityType: "journal_entry", entityId: entry.id, entityLabel: description });
    res.status(201).json({ ...entry, lines });
  } catch {
    res.status(500).json({ error: "Failed to create journal entry" });
  }
});

router.delete("/journal-entries/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;
  if (!req.session.isAdmin) { res.status(403).json({ error: "Admin only" }); return; }

  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [entry] = await db.select().from(journalEntriesTable).where(and(
    eq(journalEntriesTable.id, id),
    sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
  ));
  if (!entry) { res.status(404).json({ error: "Journal entry not found" }); return; }
  if (entry.refType !== "manual") {
    res.status(400).json({ error: "Auto-posted entries cannot be deleted. They are reversed automatically when the source document changes." });
    return;
  }
  const periodCheck = await assertPeriodWritable(req.session.companyId!, entry.entryDate);
  if (!periodCheck.ok) { res.status(periodCheck.status).json({ error: periodCheck.error }); return; }

  const ok = await softDeleteById(pool, "journal_entries", { id, companyId: entry.companyId ?? req.session.companyId! });
  if (!ok) { res.status(404).json({ error: "Journal entry not found" }); return; }
  logAudit({ req, action: "delete", entityType: "journal_entry", entityId: id, entityLabel: entry.description });
  res.json({ success: true });
});

// ─── Trial Balance ────────────────────────────────────────────────────────────

router.get("/trial-balance", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const fromDate = (req.query.from as string) || null;
  const toDate = (req.query.to as string) || null;

  await ensureAccountsSeeded(companyId);
  try {
    await hideJournalsForDeletedSources(companyId);
    await backfillAssetDepreciationJEs(companyId, req.session.userId!);
    // Ensure foreign-currency docs are posted to the ledger in SGD
    await rebuildForeignCurrencyJEs(companyId, req.session.userId!, req.log);
  } catch (err) {
    req.log?.warn?.({ err }, "trial balance depreciation/FX backfill failed");
  }

  const accounts = await db.select()
    .from(accountsTable)
    .where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.isActive, true)))
    .orderBy(asc(accountsTable.code));

  const entriesQuery = db.select({
    entryId: journalEntriesTable.id,
    entryDate: journalEntriesTable.entryDate,
  })
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, companyId),
      eq(journalEntriesTable.status, "posted"), sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
      sql`COALESCE(${journalEntriesTable.refType}, '') <> 'fy_opening'`,
      sql`COALESCE(${journalEntriesTable.refType}, '') <> 'ledger_ob_adjust'`,
      ...(fromDate ? [sql`${journalEntriesTable.entryDate} >= ${fromDate}`] : []),
      ...(toDate ? [sql`${journalEntriesTable.entryDate} <= ${toDate}`] : []),
    ));

  const entries = await entriesQuery;
  const entryIds = entries.map(e => e.entryId);

  async function sumLinesByAccount(ids: number[]) {
    const map: Record<number, { debit: number; credit: number }> = {};
    if (ids.length === 0) return map;
    const lines = await db.select()
      .from(journalLinesTable)
      .where(sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${ids.join(",")}]::int[]`)})`);
    for (const line of lines) {
      if (!map[line.accountId]) map[line.accountId] = { debit: 0, credit: 0 };
      map[line.accountId].debit += parseFloat(line.debit ?? "0");
      map[line.accountId].credit += parseFloat(line.credit ?? "0");
    }
    return map;
  }

  const linesByAccount = await sumLinesByAccount(entryIds);

  // Opening balance = posted activity before From date + fy_opening + ledger_ob_adjust on/before From date.
  const fy = await findFyForDate(companyId, fromDate || new Date().toISOString().split("T")[0]);
  const effectiveFrom = fromDate || fy?.startDate || null;
  let openingByAccount: Record<number, { debit: number; credit: number }> = {};
  if (effectiveFrom) {
    const obEntries = await db.select({ entryId: journalEntriesTable.id })
      .from(journalEntriesTable)
      .where(and(
        eq(journalEntriesTable.companyId, companyId),
        eq(journalEntriesTable.status, "posted"), sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
        sql`(
          (${journalEntriesTable.entryDate} < ${effectiveFrom} AND COALESCE(${journalEntriesTable.refType}, '') NOT IN ('fy_opening', 'ledger_ob_adjust'))
          OR (${journalEntriesTable.refType} = 'fy_opening' AND ${journalEntriesTable.entryDate} <= ${effectiveFrom})
          OR (${journalEntriesTable.refType} = 'ledger_ob_adjust' AND ${journalEntriesTable.entryDate} <= ${effectiveFrom})
        )`,
      ));
    openingByAccount = await sumLinesByAccount(obEntries.map(e => e.entryId));
  }

  const rows = accounts.map(a => {
    const totals = linesByAccount[a.id] ?? { debit: 0, credit: 0 };
    const ob = openingByAccount[a.id] ?? { debit: 0, credit: 0 };
    const openingBalance = ob.debit - ob.credit;
    const openingDebit = openingBalance > 0 ? +openingBalance.toFixed(2) : 0;
    const openingCredit = openingBalance < 0 ? +Math.abs(openingBalance).toFixed(2) : 0;
    const closingBalance = openingBalance + totals.debit - totals.credit;
    return {
      id: a.id,
      code: a.code,
      name: a.name,
      type: a.type,
      subType: a.subType,
      totalDebit: totals.debit,
      totalCredit: totals.credit,
      openingDebit,
      openingCredit,
      openingBalance: +openingBalance.toFixed(2),
      closingBalance: +closingBalance.toFixed(2),
      balance: +closingBalance.toFixed(2),
    };
  });

  const grandDebit = rows.reduce((s, r) => s + r.totalDebit, 0);
  const grandCredit = rows.reduce((s, r) => s + r.totalCredit, 0);
  const grandOpeningDebit = rows.reduce((s, r) => s + r.openingDebit, 0);
  const grandOpeningCredit = rows.reduce((s, r) => s + r.openingCredit, 0);
  const grandOpening = rows.reduce((s, r) => s + r.openingBalance, 0);
  const grandClosing = rows.reduce((s, r) => s + r.closingBalance, 0);

  res.json({
    fromDate: fromDate || null,
    toDate: toDate || null,
    currency: "SGD",
    rows,
    grandDebit,
    grandCredit,
    grandOpeningDebit: +grandOpeningDebit.toFixed(2),
    grandOpeningCredit: +grandOpeningCredit.toFixed(2),
    grandOpening: +grandOpening.toFixed(2),
    grandClosing: +grandClosing.toFixed(2),
    balanced: Math.abs(grandOpeningDebit - grandOpeningCredit) < 0.01 && Math.abs(grandDebit - grandCredit) < 0.01,
  });
});

// ─── Profit & Loss Statement ─────────────────────────────────────────────────

router.get("/profit-loss", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const fromDate = (req.query.from as string) || null;
  const toDate = (req.query.to as string) || null;

  await hideJournalsForDeletedSources(companyId).catch(() => undefined);
  await backfillVendorInvoiceJEs(companyId, req.session.userId!, req.log);
  await repointManpowerVendorCostOfServices(companyId);
  await ensureAccountsSeeded(companyId);
  try {
    await rebuildForeignCurrencyJEs(companyId, req.session.userId!, req.log);
  } catch (err) {
    req.log?.warn?.({ err }, "profit & loss FX rebuild failed");
  }

  // All revenue + expense accounts for this company
  const accounts = await db.select()
    .from(accountsTable)
    .where(and(
      eq(accountsTable.companyId, companyId),
      eq(accountsTable.isActive, true),
      sql`${accountsTable.type} IN ('revenue','expense')`,
    ))
    .orderBy(asc(accountsTable.code));

  // Live posted entries only — deleted vouchers are soft-removed (no VOID reverse JEs).
  const entries = await db.select({ entryId: journalEntriesTable.id })
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, companyId),
      eq(journalEntriesTable.status, "posted"), sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
      sql`COALESCE(${journalEntriesTable.refType}, '') NOT IN ('fy_opening', 'ledger_ob_adjust')`,
      ...(fromDate ? [sql`${journalEntriesTable.entryDate} >= ${fromDate}`] : []),
      ...(toDate ? [sql`${journalEntriesTable.entryDate} <= ${toDate}`] : []),
    ));

  const entryIds = entries.map(e => e.entryId);
  let linesByAccount: Record<number, { debit: number; credit: number }> = {};

  if (entryIds.length > 0) {
    const lines = await db.select()
      .from(journalLinesTable)
      .where(sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${entryIds.join(",")}]::int[]`)})`);
    for (const l of lines) {
      if (!linesByAccount[l.accountId]) linesByAccount[l.accountId] = { debit: 0, credit: 0 };
      linesByAccount[l.accountId].debit += parseFloat(l.debit ?? "0");
      linesByAccount[l.accountId].credit += parseFloat(l.credit ?? "0");
    }
  }

  function netAmount(acct: typeof accounts[0]) {
    const t = linesByAccount[acct.id] ?? { debit: 0, credit: 0 };
    // Revenue: positive = credit > debit
    // Expense: positive = debit > credit
    return acct.type === "revenue" ? t.credit - t.debit : t.debit - t.credit;
  }

  function mapAcct(acct: typeof accounts[0]) {
    return { code: acct.code, name: acct.name, subType: acct.subType, amount: parseFloat(netAmount(acct).toFixed(2)) };
  }

  const revenue = accounts.filter(a => a.type === "revenue" && a.subType === "sales").map(mapAcct);
  const otherIncome = accounts.filter(a => a.type === "revenue" && a.subType === "other_income").map(mapAcct);
  const otherRevenue = accounts.filter(a => a.type === "revenue" && a.subType !== "sales" && a.subType !== "other_income").map(mapAcct);
  const costOfSales = accounts.filter(a => a.type === "expense" && a.subType === "cost_of_sales").map(mapAcct);
  const operatingExpenses = accounts.filter(a => a.type === "expense" && a.subType === "operating_expense" && a.code !== "7300").map(mapAcct);
  const otherExpenses = accounts.filter(a => a.type === "expense" && a.subType !== "cost_of_sales" && a.subType !== "operating_expense" && a.code !== "7300").map(mapAcct);
  const incomeTaxAcct = accounts.find(a => a.code === "7300");

  const totalRevenue = revenue.reduce((s, a) => s + a.amount, 0);
  const totalOtherIncome = otherIncome.reduce((s, a) => s + a.amount, 0) + otherRevenue.reduce((s, a) => s + a.amount, 0);
  const totalCostOfSales = costOfSales.reduce((s, a) => s + a.amount, 0);
  const grossProfit = totalRevenue + totalOtherIncome - totalCostOfSales;
  const totalOperatingExpenses = operatingExpenses.reduce((s, a) => s + a.amount, 0) + otherExpenses.reduce((s, a) => s + a.amount, 0);
  const operatingProfit = grossProfit - totalOperatingExpenses;
  const incomeTax = incomeTaxAcct ? parseFloat(netAmount(incomeTaxAcct).toFixed(2)) : 0;
  // Matches balance-sheet period earnings: all revenue/expense accounts
  const netProfit = operatingProfit - incomeTax;

  res.json({
    period: { from: fromDate, to: toDate },
    currency: "SGD",
    revenue,
    otherIncome,
    totalRevenue: parseFloat((totalRevenue + totalOtherIncome).toFixed(2)),
    costOfSales,
    totalCostOfSales: parseFloat(totalCostOfSales.toFixed(2)),
    grossProfit: parseFloat(grossProfit.toFixed(2)),
    operatingExpenses,
    totalOperatingExpenses: parseFloat(totalOperatingExpenses.toFixed(2)),
    operatingProfit: parseFloat(operatingProfit.toFixed(2)),
    incomeTax: parseFloat(incomeTax.toFixed(2)),
    netProfit: parseFloat(netProfit.toFixed(2)),
  });
});

// ─── GST F5 Return (Singapore) ───────────────────────────────────────────────

router.get("/gst-f5", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  try {
    const companyId = req.session.companyId!;
    const fromDate = (req.query.from as string) || null;
    const toDate = (req.query.to as string) || null;

    await ensureAccountsSeeded(companyId);
    await ensureIncomeSchema();
    await ensureExpensesSchema();
    // Heal invoice GST classification columns (shared engine)
    await pool.query(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS gst_treatment text NOT NULL DEFAULT 'standard_rated'`).catch(() => undefined);
    await pool.query(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS gst_tax_code text NOT NULL DEFAULT 'SR'`).catch(() => undefined);

    const [company] = await db.select().from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1);
    const [settings] = await db.select().from(settingsTable).where(eq(settingsTable.companyId, companyId)).limit(1);
    const gstRate = parseFloat((settings as any)?.gstRate ?? "9");

    // ─ Sales invoices: classify by gstTreatment / tax code (legacy: tax>0 → SR) ─
    const invRows = await db.select({
      id: invoicesTable.id,
      invNumber: invoicesTable.invNumber,
      customerName: invoicesTable.customerName,
      issueDate: invoicesTable.issueDate,
      subtotal: invoicesTable.subtotal,
      discountAmount: invoicesTable.discountAmount,
      tax: invoicesTable.tax,
      totalAmount: invoicesTable.totalAmount,
      currency: invoicesTable.currency,
      exchangeRate: (invoicesTable as any).exchangeRate,
      status: invoicesTable.status,
      gstTreatment: (invoicesTable as any).gstTreatment,
      gstTaxCode: (invoicesTable as any).gstTaxCode,
    })
      .from(invoicesTable)
      .where(and(
        eq(invoicesTable.companyId, companyId),
        sql`COALESCE(${invoicesTable.isDeleted}, 0) = 0`,
        sql`${invoicesTable.status} NOT IN ('draft', 'void')`,
        ...(fromDate ? [sql`${invoicesTable.issueDate} >= ${fromDate}`] : []),
        ...(toDate ? [sql`${invoicesTable.issueDate} <= ${toDate}`] : []),
      ));

    function resolveInvoiceTreatment(r: { gstTreatment?: string | null; gstTaxCode?: string | null; tax?: string | null }) {
      const tax = parseFloat(r.tax ?? "0");
      const treatment = (r.gstTreatment || "").trim();
      const code = (r.gstTaxCode || "").trim();

      // Explicit non-SR treatments always map to Boxes 2 / 3 / out-of-scope
      if (treatment && treatment !== "standard_rated") {
        return { taxCode: taxCodeFromTreatment(treatment, "supply"), treatment };
      }
      if (code && code !== "SR") {
        return { taxCode: code, treatment: treatment || "standard_rated" };
      }

      // Standard-rated supplies: only when output GST was charged
      // (DB defaults gst_tax_code='SR' / gst_treatment='standard_rated' must NOT
      //  pull zero-tax invoices into Box 1)
      if (tax > 0) return { taxCode: "SR", treatment: "standard_rated" };
      return { taxCode: null, treatment: null };
    }

    let invF5 = emptyF5Contribution();
    for (const r of invRows) {
      const resolved = resolveInvoiceTreatment(r);
      if (!resolved.taxCode) continue;
      const fx = parseFloat(String(r.exchangeRate ?? "1")) || 1;
      const net = (parseFloat(r.subtotal ?? "0") - parseFloat(r.discountAmount ?? "0")) * fx;
      const gst = parseFloat(r.tax ?? "0") * fx;
      const part = contributeToF5({
        side: "supply",
        taxCode: resolved.taxCode as any,
        gstTreatment: resolved.treatment || undefined,
        netSgd: net,
        gstSgd: gst,
      });
      invF5 = {
        box1: invF5.box1 + part.box1,
        box2: invF5.box2 + part.box2,
        box3: invF5.box3 + part.box3,
        box5: invF5.box5 + part.box5,
        box6: invF5.box6 + part.box6,
        box7: invF5.box7 + part.box7,
        box9: invF5.box9 + part.box9,
        box13: invF5.box13 + part.box13,
        box14: invF5.box14 + part.box14,
        box15: invF5.box15 + part.box15,
        box16: invF5.box16 + part.box16,
        box17: invF5.box17 + part.box17,
      };
    }
    const invBox1 = invF5.box1;
    const invBox6 = invF5.box6;
    // Supporting details = every sales invoice that contributes to F5 by GST treatment (SR/ZR/Exempt)
    const invRowsForDetails = invRows.filter((r) => {
      const resolved = resolveInvoiceTreatment(r);
      return shouldShowSalesInvoiceInGstF5({
        gstTreatment: resolved.treatment,
        gstTaxCode: resolved.taxCode,
        gstAmount: parseFloat(r.tax ?? "0"),
      });
    });

    // ─ Box 1/2/3/6: confirmed income records (non-trade income) ─
    const incomeRows = await db.select({
      id: incomeRecordsTable.id,
      payerName: incomeRecordsTable.payerName,
      description: incomeRecordsTable.description,
      category: incomeRecordsTable.category,
      incomeDate: incomeRecordsTable.incomeDate,
      amount: incomeRecordsTable.amount,
      gstAmount: incomeRecordsTable.gstAmount,
      gstTreatment: incomeRecordsTable.gstTreatment,
      currency: incomeRecordsTable.currency,
      exchangeRate: (incomeRecordsTable as any).exchangeRate,
    })
      .from(incomeRecordsTable)
      .where(and(
        eq(incomeRecordsTable.companyId, companyId),
        sql`COALESCE(${incomeRecordsTable.isDeleted}, 0) = 0`,
        eq(incomeRecordsTable.status, "confirmed"),
        ...(fromDate ? [sql`${incomeRecordsTable.incomeDate} >= ${fromDate}`] : []),
        ...(toDate ? [sql`${incomeRecordsTable.incomeDate} <= ${toDate}`] : []),
      ));

    let incomeBox1 = 0, incomeBox2 = 0, incomeBox3 = 0, incomeBox6 = 0;
    for (const r of incomeRows) {
      const fx = parseFloat(parseFloat(r.exchangeRate ?? "1").toFixed(4)) || 1;
      const net = parseFloat(r.amount ?? "0") * fx;
      const gst = parseFloat(r.gstAmount ?? "0") * fx;
      const treatment = r.gstTreatment || "standard_rated";
      const exempt = treatment === "exempt" || isExemptSupplyText(r.category, r.description);
      if (treatment === "out_of_scope") continue; // not Boxes 1–3 (report in Box 13 if needed)
      if (exempt) incomeBox3 += net;
      else if (treatment === "zero_rated") incomeBox2 += net;
      else { incomeBox1 += net; incomeBox6 += gst; }
    }

    const box1 = invBox1 + incomeBox1;
    const box2 = invF5.box2 + incomeBox2;
    const box3 = invF5.box3 + incomeBox3;
    // IRAS F5 Box 4 = Total value of (1) + (2) + (3)
    const box4 = box1 + box2 + box3;
    const box6 = invBox6 + incomeBox6;

    // ─ Box 5 / Box 7: taxable purchases from vendor invoices & claimable expenses ─
    // IRAS F5:
    //   Box 5 = net value of taxable purchases (excl. GST; excludes non-GST suppliers & disallowed items)
    //   Box 7 = claimable input tax = GST on taxable purchases
    const viRows = await db.select({
      id: vendorInvoicesTable.id,
      piNumber: vendorInvoicesTable.piNumber,
      vendorName: vendorInvoicesTable.vendorName,
      piDate: vendorInvoicesTable.piDate,
      totalAmount: vendorInvoicesTable.totalAmount,
      gstAmount: vendorInvoicesTable.gstAmount,
      gstTreatment: vendorInvoicesTable.gstTreatment,
      currency: vendorInvoicesTable.currency,
      exchangeRate: (vendorInvoicesTable as any).exchangeRate,
    })
      .from(vendorInvoicesTable)
      .where(and(
        eq(vendorInvoicesTable.companyId, companyId),
        sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`,
        ...(fromDate ? [sql`COALESCE(${vendorInvoicesTable.piDate}, to_char(${vendorInvoicesTable.createdAt}, 'YYYY-MM-DD')) >= ${fromDate}`] : []),
        ...(toDate ? [sql`COALESCE(${vendorInvoicesTable.piDate}, to_char(${vendorInvoicesTable.createdAt}, 'YYYY-MM-DD')) <= ${toDate}`] : []),
      ));

    // Vendor invoices → Box 5 / 7 (SR + GST, OR zero-rated purchases still in Box 5)
    let viBox5 = 0, viBox7 = 0;
    for (const r of viRows) {
      const fx = parseFloat(String(r.exchangeRate ?? "1")) || 1;
      const gst = parseFloat(parseFloat(r.gstAmount ?? "0").toFixed(2));
      const net = parseFloat((parseFloat(r.totalAmount ?? "0") - parseFloat(r.gstAmount ?? "0")).toFixed(2));
      const rule = evaluateBox5Purchase({
        description: `${r.vendorName || ""}`,
        gstTreatment: r.gstTreatment,
        gstAmount: gst,
      });
      const treatment = r.gstTreatment || "standard_rated";
      if (treatment === "exempt" || treatment === "out_of_scope") continue;
      const include =
        contributesToBox5(rule.decision) ||
        (treatment === "standard_rated" && gst > 0) ||
        treatment === "zero_rated";
      if (!include) continue;
      viBox5 += net * fx;
      if (treatment !== "zero_rated" && rule.decision !== "include_zr" && gst > 0) {
        viBox7 += gst * fx;
      }
    }

    // Confirmed expenses — Box 5 via working-paper include/exclude ledger rules
    const allConfirmedExpenses = await db.select({
      id: expensesTable.id,
      vendorName: expensesTable.vendorName,
      description: expensesTable.description,
      category: expensesTable.category,
      expenseDate: expensesTable.expenseDate,
      amount: expensesTable.amount,
      gstAmount: expensesTable.gstAmount,
      gstTreatment: expensesTable.gstTreatment,
      gstClaimable: expensesTable.gstClaimable,
      currency: expensesTable.currency,
    })
      .from(expensesTable)
      .where(and(
        eq(expensesTable.companyId, companyId),
        sql`COALESCE(${expensesTable.isDeleted}, 0) = 0`,
        eq(expensesTable.status, "confirmed"),
        ...(fromDate ? [sql`${expensesTable.expenseDate} >= ${fromDate}`] : []),
        ...(toDate ? [sql`${expensesTable.expenseDate} <= ${toDate}`] : []),
      ));

    // Return all confirmed expenses for supporting details; Box 5 filter applied below
    const expenseRows = allConfirmedExpenses;

    let expenseBox5 = 0, expenseBox7 = 0;
    for (const r of expenseRows) {
      if (isPayrollOrEmployeeExpense({
        category: r.category,
        description: r.description,
        vendorName: r.vendorName,
      })) continue;
      const gst = parseFloat(r.gstAmount ?? "0");
      const net = parseFloat(r.amount ?? "0");
      const rule = evaluateBox5Purchase({
        category: r.category,
        description: r.description,
        gstTreatment: r.gstTreatment,
        gstAmount: gst,
      });
      if (rule.decision === "exclude") continue;
      const include =
        contributesToBox5(rule.decision) ||
        (gst > 0 && (!r.gstTreatment || r.gstTreatment === "standard_rated"));
      if (!include) continue;
      expenseBox5 += net;
      if (contributesToBox7(rule.decision, gst) || (gst > 0 && rule.decision !== "include_zr")) {
        expenseBox7 += gst;
      }
    }

    // Supporting details: only GST-relevant expenses/income (no salaries / CPF / employees)
    const expensesForGst = expenseRows.filter((r) =>
      shouldShowExpenseInGstF5({
        category: r.category,
        description: r.description,
        vendorName: r.vendorName,
        gstTreatment: r.gstTreatment,
        gstAmount: parseFloat(r.gstAmount ?? "0"),
      }),
    );
    const incomeForGst = incomeRows.filter((r) =>
      shouldShowIncomeInGstF5({
        category: r.category,
        description: r.description,
        gstTreatment: r.gstTreatment,
        gstAmount: parseFloat(r.gstAmount ?? "0"),
      }),
    );

    // Box 5 = net SR vendor invoices + GST-claimable expenses (total value of taxable purchases)
    const totalBox5 = viBox5 + expenseBox5;
    // Box 7 = input tax from SR vendor invoices + claimable expenses
    const totalBox7 = viBox7 + expenseBox7;
    const box8 = box6 - totalBox7;

    res.json({
      period: { from: fromDate, to: toDate },
      company: { name: company?.name, gstRegistrationNo: company?.registrationNo, address: company?.address },
      gstRate,
      box1: parseFloat(box1.toFixed(2)),
      box2: parseFloat(box2.toFixed(2)),
      box3: parseFloat(box3.toFixed(2)),
      box4: parseFloat(box4.toFixed(2)),
      box5: parseFloat(totalBox5.toFixed(2)),
      box6: parseFloat(box6.toFixed(2)),
      box7: parseFloat(totalBox7.toFixed(2)),
      box8: parseFloat(box8.toFixed(2)),
      invoices: invRowsForDetails.map(r => {
        const fx = parseFloat(String(r.exchangeRate ?? "1")) || 1;
        const net = parseFloat((parseFloat(r.subtotal ?? "0") - parseFloat(r.discountAmount ?? "0")).toFixed(2));
        const gst = parseFloat(parseFloat(r.tax ?? "0").toFixed(2));
        const tot = parseFloat(parseFloat(r.totalAmount ?? "0").toFixed(2));
        const resolved = resolveInvoiceTreatment(r);
        return {
          id: r.id,
          invNumber: r.invNumber,
          customerName: r.customerName,
          issueDate: r.issueDate,
          currency: r.currency ?? "SGD",
          exchangeRate: fx,
          status: r.status,
          gstTreatment: resolved.treatment || "standard_rated",
          gstTaxCode: resolved.taxCode || "SR",
          netAmount: net,
          gstAmount: gst,
          totalAmount: tot,
          netAmountSGD: parseFloat((net * fx).toFixed(2)),
          gstAmountSGD: parseFloat((gst * fx).toFixed(2)),
          totalAmountSGD: parseFloat((tot * fx).toFixed(2)),
        };
      }),
      vendorInvoices: viRows
        .filter((r) =>
          shouldShowVendorInvoiceInGstF5({
            vendorName: r.vendorName,
            gstTreatment: r.gstTreatment,
            gstAmount: parseFloat(r.gstAmount ?? "0"),
          }),
        )
        .map(r => {
        const fx = parseFloat(String(r.exchangeRate ?? "1")) || 1;
        const net = parseFloat((parseFloat(r.totalAmount ?? "0") - parseFloat(r.gstAmount ?? "0")).toFixed(2));
        const gst = parseFloat(parseFloat(r.gstAmount ?? "0").toFixed(2));
        const tot = parseFloat(parseFloat(r.totalAmount ?? "0").toFixed(2));
        return {
          id: r.id,
          piNumber: r.piNumber,
          vendorName: r.vendorName,
          piDate: r.piDate,
          currency: r.currency ?? "SGD",
          exchangeRate: fx,
          gstTreatment: r.gstTreatment ?? "standard_rated",
          netAmount: net,
          gstAmount: gst,
          totalAmount: tot,
          netAmountSGD: parseFloat((net * fx).toFixed(2)),
          gstAmountSGD: parseFloat((gst * fx).toFixed(2)),
          totalAmountSGD: parseFloat((tot * fx).toFixed(2)),
        };
      }),
      expenses: expensesForGst.map(r => ({
        id: r.id,
        vendorName: r.vendorName,
        description: r.description,
        category: r.category,
        expenseDate: r.expenseDate,
        amount: parseFloat(parseFloat(r.amount ?? "0").toFixed(2)),
        gstAmount: parseFloat(parseFloat(r.gstAmount ?? "0").toFixed(2)),
        gstTreatment: r.gstTreatment ?? "standard_rated",
        gstClaimable: !!r.gstClaimable,
        currency: r.currency,
      })),
      incomeRecords: incomeForGst.map(r => {
        const fx = parseFloat(r.exchangeRate ?? "1") || 1;
        return {
          id: r.id,
          payerName: r.payerName,
          description: r.description,
          category: r.category,
          incomeDate: r.incomeDate,
          amount: parseFloat(parseFloat(r.amount ?? "0").toFixed(2)),
          gstAmount: parseFloat(parseFloat(r.gstAmount ?? "0").toFixed(2)),
          amountSGD: parseFloat((parseFloat(r.amount ?? "0") * fx).toFixed(2)),
          gstAmountSGD: parseFloat((parseFloat(r.gstAmount ?? "0") * fx).toFixed(2)),
          gstTreatment: r.gstTreatment,
          currency: r.currency,
          exchangeRate: fx,
        };
      }),
    });
  } catch (err: any) {
    logServerError(logger, err, { where: "Failed to load GST F5 data" });
    res.status(500).json({ error: sanitizeErrorMessage(err, "Failed to load GST F5 data") });
  }
});

// ─── AR Aging Report ─────────────────────────────────────────────────────────

router.get("/ar-aging", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const asOf = (req.query.asOf as string) || new Date().toISOString().split("T")[0];
  const report = await computeCustomerReceivables(companyId, { asOf });
  res.json(report);
});

// ─── AP Aging Report ─────────────────────────────────────────────────────────

router.get("/ap-aging", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const asOf = (req.query.asOf as string) || new Date().toISOString().split("T")[0];
  const asOfMs = new Date(asOf + "T00:00:00").getTime();
  const rows = await db.select({
    id: vendorInvoicesTable.id, piNumber: vendorInvoicesTable.piNumber,
    vendorName: vendorInvoicesTable.vendorName, piDate: vendorInvoicesTable.piDate,
    dueDate: vendorInvoicesTable.dueDate, notes: vendorInvoicesTable.notes,
    totalAmount: vendorInvoicesTable.totalAmount, paidAmount: vendorInvoicesTable.paidAmount,
    status: vendorInvoicesTable.status,
    salesPerson: vendorInvoicesTable.salesPerson,
  })
    .from(vendorInvoicesTable)
    .where(and(
      eq(vendorInvoicesTable.companyId, companyId),
      sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`,
      sql`${vendorInvoicesTable.status} != 'paid'`,
      sql`COALESCE(${vendorInvoicesTable.piDate}, to_char(${vendorInvoicesTable.createdAt}::date, 'YYYY-MM-DD')) <= ${asOf}`,
    ));

  const byVendor: Record<string, { vendorName: string; salesPerson?: string; current: number; b1_30: number; b31_60: number; b61_90: number; b91plus: number; total: number; invoices: any[] }> = {};

  for (const vi of rows) {
    const name = vi.vendorName || "Unknown";
    const balance = parseFloat(vi.totalAmount ?? "0") - parseFloat(vi.paidAmount ?? "0");
    if (balance < 0.005) continue;
    const dueMs = new Date((vi.dueDate || vi.piDate || asOf) + "T00:00:00").getTime();
    const days = Math.floor((asOfMs - dueMs) / 86_400_000);
    const spMatch = (vi as any).salesPerson || vi.notes?.match(/sales\s*person:\s*([^\n;]+)/i)?.[1]?.trim();
    if (!byVendor[name]) byVendor[name] = { vendorName: name, salesPerson: spMatch || undefined, current: 0, b1_30: 0, b31_60: 0, b61_90: 0, b91plus: 0, total: 0, invoices: [] };
    if (!byVendor[name].salesPerson && spMatch) byVendor[name].salesPerson = spMatch;
    if (days <= 0) byVendor[name].current += balance;
    else if (days <= 30) byVendor[name].b1_30 += balance;
    else if (days <= 60) byVendor[name].b31_60 += balance;
    else if (days <= 90) byVendor[name].b61_90 += balance;
    else byVendor[name].b91plus += balance;
    byVendor[name].total += balance;
    byVendor[name].invoices.push({ id: vi.id, piNumber: vi.piNumber, piDate: vi.piDate, balance: +balance.toFixed(2), daysPastDue: days, status: vi.status, salesPerson: spMatch || undefined });
  }

  const vendors = Object.values(byVendor).sort((a, b) => b.total - a.total)
    .map(v => ({ ...v, current: +v.current.toFixed(2), b1_30: +v.b1_30.toFixed(2), b31_60: +v.b31_60.toFixed(2), b61_90: +v.b61_90.toFixed(2), b91plus: +v.b91plus.toFixed(2), total: +v.total.toFixed(2) }));

  const totals = vendors.reduce((s, v) => ({
    current: s.current + v.current, b1_30: s.b1_30 + v.b1_30, b31_60: s.b31_60 + v.b31_60,
    b61_90: s.b61_90 + v.b61_90, b91plus: s.b91plus + v.b91plus, total: s.total + v.total,
  }), { current: 0, b1_30: 0, b31_60: 0, b61_90: 0, b91plus: 0, total: 0 });

  res.json({ asOf, vendors, totals });
});

// ─── Balance Sheet ────────────────────────────────────────────────────────────

router.get("/balance-sheet", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const asOf = (req.query.asOf as string) || new Date().toISOString().split("T")[0];

  try {
    await hideJournalsForDeletedSources(companyId);
    await backfillVendorInvoiceJEs(companyId, req.session.userId!);
    await backfillExpenseJEs(companyId, req.session.userId!);
    await backfillPayrollJEs(companyId, req.session.userId!);
    await backfillAssetDepreciationJEs(companyId, req.session.userId!);
    await rebuildForeignCurrencyJEs(companyId, req.session.userId!, req.log);
  } catch (err) {
    req.log?.warn?.({ err }, "balance sheet journal/FX backfill failed");
  }

  await ensureAccountsSeeded(companyId);

  // Include inactive accounts too — dropping them drops one side of JEs and breaks A = L+E.
  const allAccounts = await db.select().from(accountsTable)
    .where(eq(accountsTable.companyId, companyId))
    .orderBy(asc(accountsTable.code));

  // Prefer FY-scoped BS when a financial year covers asOf:
  // opening JE for that year + in-year activity only (prior years already folded into openings).
  const fy = await findFyForDate(companyId, asOf);
  const entries = fy
    ? await db.select({ entryId: journalEntriesTable.id })
      .from(journalEntriesTable)
      .where(and(
        eq(journalEntriesTable.companyId, companyId),
        eq(journalEntriesTable.status, "posted"), sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
        sql`(
          (${journalEntriesTable.refType} = 'fy_opening' AND ${journalEntriesTable.refId} = ${fy.id})
          OR (
            COALESCE(${journalEntriesTable.refType}, '') <> 'fy_opening'
            AND ${journalEntriesTable.entryDate} >= ${fy.startDate}
            AND ${journalEntriesTable.entryDate} <= ${asOf}
          )
        )`,
      ))
    : await db.select({ entryId: journalEntriesTable.id })
      .from(journalEntriesTable)
      .where(and(
        eq(journalEntriesTable.companyId, companyId),
        eq(journalEntriesTable.status, "posted"), sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
        sql`COALESCE(${journalEntriesTable.refType}, '') <> 'fy_opening'`,
        sql`${journalEntriesTable.entryDate} <= ${asOf}`,
      ));

  const linesByAccount: Record<number, { debit: number; credit: number }> = {};
  if (entries.length > 0) {
    const ids = entries.map(e => e.entryId);
    const lines = await db.select().from(journalLinesTable)
      .where(sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${ids.join(",")}]::int[]`)})`);
    for (const l of lines) {
      if (!linesByAccount[l.accountId]) linesByAccount[l.accountId] = { debit: 0, credit: 0 };
      linesByAccount[l.accountId].debit += parseFloat(l.debit ?? "0");
      linesByAccount[l.accountId].credit += parseFloat(l.credit ?? "0");
    }
  }

  const bal = (a: typeof allAccounts[0]) => { const t = linesByAccount[a.id] ?? { debit: 0, credit: 0 }; return a.type === "asset" ? t.debit - t.credit : t.credit - t.debit; };
  const mapA = (a: typeof allAccounts[0]) => ({ code: a.code, name: a.name, subType: a.subType, amount: parseFloat(bal(a).toFixed(2)) });

  // Orphan journal lines (account deleted/missing) — keep as suspense so A = L + E still holds.
  const knownAccountIds = new Set(allAccounts.map(a => a.id));
  let orphanDebit = 0;
  let orphanCredit = 0;
  for (const [idStr, t] of Object.entries(linesByAccount)) {
    if (!knownAccountIds.has(Number(idStr))) {
      orphanDebit += t.debit;
      orphanCredit += t.credit;
    }
  }
  const orphanNet = orphanDebit - orphanCredit; // asset-style

  const [companyInfo] = await db.select({ country: companiesTable.country })
    .from(companiesTable)
    .where(eq(companiesTable.id, companyId))
    .limit(1);

  const isOpeningOffsetAcct = (a: typeof allAccounts[0]) =>
    a.code === "1090" || /opening balance offset/i.test(a.name || "");

  const assets = allAccounts
    .filter(a => a.type === "asset" && !isOpeningOffsetAcct(a))
    .map(mapA);
  if (Math.abs(orphanNet) > 0.005) {
    assets.push({
      code: "SUSP",
      name: "Suspense (unmapped journal lines)",
      subType: "current_asset",
      amount: parseFloat(orphanNet.toFixed(2)),
    });
  }
  const liabilities = allAccounts.filter(a => a.type === "liability").map(mapA);
  // Equity lines already include carried Retained Earnings (3100) from fy_opening.
  // Hide Current Year Earnings (3200) account row — YTD P&L is shown as Profit/(Loss) for the Period.
  // Exclude 1090 Opening Balance Offset (Cash & Bank) — never display it as Equity on the Balance Sheet.
  const isCurrentYearEarnings = (a: typeof allAccounts[0]) =>
    a.code === "3200" || /current year earnings/i.test(a.name || "");
  const equity = allAccounts
    .filter(a => a.type === "equity" && !isCurrentYearEarnings(a) && !isOpeningOffsetAcct(a))
    .map(mapA);

  const offsetAccount = allAccounts.find(isOpeningOffsetAcct);
  const offsetTotals = offsetAccount ? (linesByAccount[offsetAccount.id] ?? { debit: 0, credit: 0 }) : { debit: 0, credit: 0 };
  const unreconciledOpeningOffset = parseFloat((offsetTotals.credit - offsetTotals.debit).toFixed(2));
  if (Math.abs(unreconciledOpeningOffset) >= 0.01) {
    equity.push({
      code: offsetAccount?.code || "1090",
      name: "Opening Balance Equity (Unallocated)",
      subType: "retained_earnings",
      amount: unreconciledOpeningOffset,
    });
  }

  // Profit/(Loss) for the period = P&L (revenue − expense) + any balance sitting on 3200.
  // Prior-year profit is already inside equity 3100 via fy_opening — do not add it again.
  let retainedEarnings = allAccounts
    .filter(a => a.type === "revenue" || a.type === "expense" || (a.type === "equity" && isCurrentYearEarnings(a)))
    .reduce((s, a) => {
      const t = linesByAccount[a.id] ?? { debit: 0, credit: 0 };
      return s + (t.credit - t.debit);
    }, 0);

  const round2 = (n: number) => parseFloat(n.toFixed(2));
  const totalAssets = round2(assets.reduce((s, a) => s + a.amount, 0));
  const totalLiabilities = round2(liabilities.reduce((s, a) => s + a.amount, 0));
  const equityAccountsTotal = round2(equity.reduce((s, a) => s + a.amount, 0));

  // Identity: Assets = Liabilities + Equity BF + Profit/(Loss).
  // Absorb tiny rounding residuals (<= 0.05) from per-account 2-decimal rounding,
  // while surfacing any genuine discrepancy explicitly via reconciliationWarning.
  let totalEquity = round2(equityAccountsTotal + retainedEarnings);
  let totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquity);
  let difference = round2(totalAssets - totalLiabilitiesAndEquity);
  if (Math.abs(difference) > 0 && Math.abs(difference) <= 0.05) {
    retainedEarnings = round2(retainedEarnings + difference);
    totalEquity = round2(equityAccountsTotal + retainedEarnings);
    totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquity);
    difference = round2(totalAssets - totalLiabilitiesAndEquity);
  }
  const balanced = Math.abs(difference) < 0.01 && Math.abs(unreconciledOpeningOffset) < 0.01;

  let reconciliationWarning: string | null = null;
  if (Math.abs(unreconciledOpeningOffset) >= 0.01) {
    reconciliationWarning = `Unallocated Opening Balance Equity of ${Math.abs(unreconciledOpeningOffset).toFixed(2)}. Reconcile manual opening balances against Share Capital, Retained Earnings, or Liabilities.`;
  } else if (Math.abs(difference) >= 0.01) {
    reconciliationWarning = `Balance Sheet is out of balance by ${Math.abs(difference).toFixed(2)} (${difference > 0 ? "Assets exceed Liabilities & Equity" : "Liabilities & Equity exceed Assets"}).`;
  }

  res.json({
    asOf,
    currency: "SGD",
    isIndia: isIndiaCountry(companyInfo?.country),
    financialYearId: fy?.id ?? null,
    financialYearLabel: fy?.label ?? null,
    assets, totalAssets,
    liabilities, totalLiabilities,
    equity,
    retainedEarnings: round2(retainedEarnings),
    totalEquity,
    totalLiabilitiesAndEquity,
    balanced,
    difference,
    unreconciledOpeningOffset,
    reconciliationWarning,
  });
});

// ─── Backfill: post JEs for confirmed expenses missing one ────────────────────

router.post("/backfill-expense-jes", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const userId = req.session.userId!;

  const posted = await backfillExpenseJEs(companyId, userId);
  res.json({ posted, message: posted === 0 ? "All confirmed expenses already have journal entries." : `Posted ${posted} new journal entr${posted === 1 ? "y" : "ies"}.` });
});

// ─── Customer Statement ───────────────────────────────────────────────────────

router.get("/customer-statement", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const customer = (req.query.customer as string) || "";
  const fromDate = (req.query.from as string) || null;
  const toDate = (req.query.to as string) || null;

  const dateFilter = [
    sql`${invoicesTable.status} NOT IN ('draft', 'void')`,
    ...(fromDate ? [sql`${invoicesTable.issueDate} >= ${fromDate}`] : []),
    ...(toDate ? [sql`${invoicesTable.issueDate} <= ${toDate}`] : []),
  ];

  // Helper: sum confirmed payments per invoice id
  async function getPaidByInvoice(invoiceIds: number[]): Promise<Record<number, number>> {
    if (invoiceIds.length === 0) return {};
    const payRows = await db.execute<{ invoice_id: number; total: string }>(
      sql.raw(`SELECT invoice_id, SUM(amount) AS total FROM invoice_payments WHERE invoice_id = ANY(ARRAY[${invoiceIds.join(",")}]::int[]) GROUP BY invoice_id`)
    );
    const map: Record<number, number> = {};
    for (const r of payRows.rows) map[r.invoice_id] = parseFloat(r.total ?? "0");
    return map;
  }

  // Summary across all customers (for "no customer selected" overview)
  const allRows = await db.select({
    customerName: invoicesTable.customerName,
    id: invoicesTable.id,
    totalAmount: invoicesTable.totalAmount,
    status: invoicesTable.status,
  })
    .from(invoicesTable)
    .where(and(eq(invoicesTable.companyId, companyId), sql`COALESCE(${invoicesTable.isDeleted}, 0) = 0`, ...dateFilter))
    .orderBy(asc(invoicesTable.customerName));

  const allIds = allRows.map(r => r.id);
  const allPaid = await getPaidByInvoice(allIds);

  const summaryMap: Record<string, { billed: number; paid: number; invoices: number }> = Object.create(null);
  for (const r of allRows) {
    const name = r.customerName ?? "Unknown";
    if (!summaryMap[name]) summaryMap[name] = { billed: 0, paid: 0, invoices: 0 };
    const total = parseFloat(r.totalAmount ?? "0");
    summaryMap[name].billed += total;
    summaryMap[name].paid += (allPaid[r.id] ?? 0);
    summaryMap[name].invoices += 1;
  }
  const { rows: credits } = await pool.query(
    `SELECT ref_inv_number, customer_name, total_amount,
       COALESCE(NULLIF(issue_date,''), created_at::date::text) AS credit_date
     FROM credit_notes WHERE company_id=$1 AND status='confirmed' AND COALESCE(is_deleted,0)=0
       AND ($2::text IS NULL OR COALESCE(NULLIF(issue_date,''), created_at::date::text) >= $2)
       AND ($3::text IS NULL OR COALESCE(NULLIF(issue_date,''), created_at::date::text) <= $3)`,
    [companyId, fromDate, toDate],
  );
  const names = new Map(Object.keys(summaryMap).map(name => [name.trim().toLowerCase(), name]));
  for (const credit of credits) {
    const key = credit.customer_name.trim().toLowerCase();
    const name = names.get(key) ?? credit.customer_name;
    names.set(key, name);
    summaryMap[name] ??= { billed: 0, paid: 0, invoices: 0 };
    summaryMap[name].billed -= Number(credit.total_amount);
  }
  const customerSummary = Object.entries(summaryMap)
    .map(([name, s]) => ({ name, billed: +s.billed.toFixed(2), paid: +s.paid.toFixed(2), balance: +(s.billed - s.paid).toFixed(2), invoices: s.invoices }))
    .sort((a, b) => b.balance - a.balance);

  const customerNames = customerSummary.map(c => c.name);

  if (!customer) {
    res.json({ customer: "", customerNames, customerSummary, entries: [], totalBilled: 0, totalPaid: 0, balance: 0 });
    return;
  }

  const invRows = await db.select({
    id: invoicesTable.id, invNumber: invoicesTable.invNumber,
    issueDate: invoicesTable.issueDate, totalAmount: invoicesTable.totalAmount,
    status: invoicesTable.status, paymentTerms: invoicesTable.paymentTerms,
  })
    .from(invoicesTable)
    .where(and(
      eq(invoicesTable.companyId, companyId),
      sql`COALESCE(${invoicesTable.isDeleted}, 0) = 0`,
      sql`LOWER(${invoicesTable.customerName}) = LOWER(${customer})`,
      ...dateFilter,
    ))
    .orderBy(asc(invoicesTable.issueDate), asc(invoicesTable.id));

  const paidMap = await getPaidByInvoice(invRows.map(r => r.id));

  const customerCredits = credits.filter(c => c.customer_name.trim().toLowerCase() === customer.trim().toLowerCase());

  const byInvoice = new Map<string, number>();
  for (const credit of customerCredits) {
    const key = String(credit.ref_inv_number ?? "").trim().toUpperCase();
    byInvoice.set(key, (byInvoice.get(key) ?? 0) + Math.round(Number(credit.total_amount) * 100));
  }
  const entries = invRows.map(inv => {
    const key = inv.invNumber.trim().toUpperCase();
    const credit = key ? byInvoice.get(key) ?? 0 : 0;
    if (key) byInvoice.delete(key);
    const gross = Math.round(Number(inv.totalAmount) * 100);
    const paid = Math.round((paidMap[inv.id] ?? 0) * 100);
    return {
      id: inv.id, invNumber: inv.invNumber, issueDate: inv.issueDate,
      amount: gross / 100, creditAmount: credit / 100, totalAmount: (gross - credit) / 100,
      paidAmount: paid / 100, balance: (gross - credit - paid) / 100,
      status: inv.status, paymentTerms: inv.paymentTerms,
    };
  });
  const totalBilled = invRows.reduce((s, i) => s + parseFloat(i.totalAmount ?? "0"), 0)
    - customerCredits.reduce((sum, c) => sum + Number(c.total_amount), 0);
  const totalPaid = invRows.reduce((s, i) => s + (paidMap[i.id] ?? 0), 0);

  res.json({
    customer, customerNames, customerSummary: [],
    entries,
    unallocatedCredit: [...byInvoice.values()].reduce((sum, cents) => sum + cents, 0) / 100,
    totalBilled: +totalBilled.toFixed(2),
    totalPaid: +totalPaid.toFixed(2),
    balance: +(totalBilled - totalPaid).toFixed(2),
  });
});

export default router;

// ─── GST F7 (Amended Return) ─────────────────────────────────────────────────

router.get("/gst-f7", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  try {
    const companyId = req.session.companyId!;
    const fromDate = (req.query.from as string) || null;
    const toDate = (req.query.to as string) || null;
    const origFromDate = (req.query.origFrom as string) || null;
    const origToDate = (req.query.origTo as string) || null;

    await ensureAccountsSeeded(companyId);
    await ensureIncomeSchema();
    await ensureExpensesSchema();

    const [company] = await db.select().from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1);
    const [settings] = await db.select().from(settingsTable).where(eq(settingsTable.companyId, companyId)).limit(1);
    const gstRate = parseFloat((settings as any)?.gstRate ?? "9");

    const EXCLUDED_BOX5_PATTERN = /\b(salar|wage|cpf|medical|sports\s*club|family\s*benefit|personal|residential|disallowed\s*motor|bank\s*charge)\b/i;

    async function computeF5Boxes(fDate: string | null, tDate: string | null) {
      // Sales invoices — apply exchange rate so amounts are always in SGD
      const invRows = await db.select({
        subtotal: invoicesTable.subtotal,
        discountAmount: invoicesTable.discountAmount,
        tax: invoicesTable.tax,
        exchangeRate: invoicesTable.exchangeRate,
      })
        .from(invoicesTable)
        .where(and(
          eq(invoicesTable.companyId, companyId),
          sql`COALESCE(${invoicesTable.isDeleted}, 0) = 0`,
          sql`${invoicesTable.status} NOT IN ('draft','void')`,
          sql`CAST(${invoicesTable.tax} AS numeric) > 0`,
          ...(fDate ? [sql`${invoicesTable.issueDate} >= ${fDate}`] : []),
          ...(tDate ? [sql`${invoicesTable.issueDate} <= ${tDate}`] : []),
        ));
      const invBox1 = invRows.reduce((s, r) => {
        const fx = parseFloat(r.exchangeRate ?? "1") || 1;
        return s + (parseFloat(r.subtotal ?? "0") - parseFloat(r.discountAmount ?? "0")) * fx;
      }, 0);
      const invBox6 = invRows.reduce((s, r) => {
        const fx = parseFloat(r.exchangeRate ?? "1") || 1;
        return s + parseFloat(r.tax ?? "0") * fx;
      }, 0);

      // Confirmed income records (standard-rated, zero-rated, exempt)
      const incomeRows = await db.select({
        amount: incomeRecordsTable.amount,
        gstAmount: incomeRecordsTable.gstAmount,
        gstTreatment: incomeRecordsTable.gstTreatment,
        exchangeRate: (incomeRecordsTable as any).exchangeRate,
      })
        .from(incomeRecordsTable)
        .where(and(
          eq(incomeRecordsTable.companyId, companyId),
          sql`COALESCE(${incomeRecordsTable.isDeleted}, 0) = 0`,
          eq(incomeRecordsTable.status, "confirmed"),
          ...(fDate ? [sql`${incomeRecordsTable.incomeDate} >= ${fDate}`] : []),
          ...(tDate ? [sql`${incomeRecordsTable.incomeDate} <= ${tDate}`] : []),
        ));

      const incomeBox1 = incomeRows.filter(r => r.gstTreatment === "standard_rated").reduce((s, r) => {
        const fx = parseFloat(parseFloat(r.exchangeRate ?? "1").toFixed(4)) || 1;
        return s + parseFloat(r.amount ?? "0") * fx;
      }, 0);
      const box2 = incomeRows.filter(r => r.gstTreatment === "zero_rated").reduce((s, r) => {
        const fx = parseFloat(parseFloat(r.exchangeRate ?? "1").toFixed(4)) || 1;
        return s + parseFloat(r.amount ?? "0") * fx;
      }, 0);
      const box3 = incomeRows.filter(r => r.gstTreatment === "exempt").reduce((s, r) => {
        const fx = parseFloat(parseFloat(r.exchangeRate ?? "1").toFixed(4)) || 1;
        return s + parseFloat(r.amount ?? "0") * fx;
      }, 0);
      const incomeBox6 = incomeRows.filter(r => r.gstTreatment === "standard_rated").reduce((s, r) => {
        const fx = parseFloat(parseFloat(r.exchangeRate ?? "1").toFixed(4)) || 1;
        return s + parseFloat(r.gstAmount ?? "0") * fx;
      }, 0);

      const box1 = invBox1 + incomeBox1;
      const box4 = box1 + box2 + box3;
      const box6 = invBox6 + incomeBox6;

      // Vendor invoices — standard-rated taxable purchases with GST > 0 contribute to Box 5 & Box 7
      const viRows = await db.select({
        totalAmount: vendorInvoicesTable.totalAmount,
        gstAmount: vendorInvoicesTable.gstAmount,
        gstTreatment: vendorInvoicesTable.gstTreatment,
        exchangeRate: vendorInvoicesTable.exchangeRate,
      })
        .from(vendorInvoicesTable)
        .where(and(
          eq(vendorInvoicesTable.companyId, companyId),
          sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`,
          ...(fDate ? [sql`COALESCE(${vendorInvoicesTable.piDate}, to_char(${vendorInvoicesTable.createdAt},'YYYY-MM-DD')) >= ${fDate}`] : []),
          ...(tDate ? [sql`COALESCE(${vendorInvoicesTable.piDate}, to_char(${vendorInvoicesTable.createdAt},'YYYY-MM-DD')) <= ${tDate}`] : []),
        ));
      const viSR = viRows.filter(
        r => (!r.gstTreatment || r.gstTreatment === "standard_rated") && parseFloat(r.gstAmount ?? "0") > 0,
      );
      const viBox5 = viSR.reduce((s, r) => {
        const fx = parseFloat(r.exchangeRate ?? "1") || 1;
        const net = parseFloat(r.totalAmount ?? "0") - parseFloat(r.gstAmount ?? "0");
        return s + net * fx;
      }, 0);
      const viBox7 = viSR.reduce((s, r) => {
        const fx = parseFloat(r.exchangeRate ?? "1") || 1;
        return s + parseFloat(r.gstAmount ?? "0") * fx;
      }, 0);

      // Confirmed expenses with GST claimable → Box 5 (net) + Box 7 (GST)
      const allClaimableExpenses = await db.select({
        description: expensesTable.description,
        category: expensesTable.category,
        amount: expensesTable.amount,
        gstAmount: expensesTable.gstAmount,
      })
        .from(expensesTable)
        .where(and(
          eq(expensesTable.companyId, companyId),
          sql`COALESCE(${expensesTable.isDeleted}, 0) = 0`,
          eq(expensesTable.status, "confirmed"),
          eq(expensesTable.gstClaimable, true),
          sql`CAST(${expensesTable.gstAmount} AS numeric) > 0`,
          ...(fDate ? [sql`${expensesTable.expenseDate} >= ${fDate}`] : []),
          ...(tDate ? [sql`${expensesTable.expenseDate} <= ${tDate}`] : []),
        ));
      const expenseRows = allClaimableExpenses.filter(
        r => !EXCLUDED_BOX5_PATTERN.test(`${r.category ?? ""} ${r.description ?? ""}`),
      );
      const expenseBox5 = expenseRows.reduce((s, r) => s + parseFloat(r.amount ?? "0"), 0);
      const expenseBox7 = expenseRows.reduce((s, r) => s + parseFloat(r.gstAmount ?? "0"), 0);

      // Also include journal-line box7 contributions for manually-entered entries
      const [gstInputAcct] = await db.select().from(accountsTable)
        .where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.code, "1110"))).limit(1);
      let box7je = 0;
      if (gstInputAcct) {
        const entries = await db.select({ entryId: journalEntriesTable.id }).from(journalEntriesTable)
          .where(and(eq(journalEntriesTable.companyId, companyId), eq(journalEntriesTable.status, "posted"),
            sql`${journalEntriesTable.refType} IS NULL`,  // manual entries only — avoid double-counting
            ...(fDate ? [sql`${journalEntriesTable.entryDate} >= ${fDate}`] : []),
            ...(tDate ? [sql`${journalEntriesTable.entryDate} <= ${tDate}`] : []),
          ));
        const eIds = entries.map(e => e.entryId);
        if (eIds.length > 0) {
          const lines = await db.select().from(journalLinesTable)
            .where(and(eq(journalLinesTable.accountId, gstInputAcct.id), sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${eIds.join(",")}]::int[]`)})`));
          box7je = lines.reduce((s, l) => s + parseFloat(l.debit ?? "0"), 0);
        }
      }
      const box5 = viBox5 + expenseBox5;
      const box7 = viBox7 + expenseBox7 + box7je;
      return {
        box1: +box1.toFixed(2),
        box2: +box2.toFixed(2),
        box3: +box3.toFixed(2),
        box4: +box4.toFixed(2),
        box5: +box5.toFixed(2),
        box6: +box6.toFixed(2),
        box7: +box7.toFixed(2),
        box8: +(box6 - box7).toFixed(2),
      };
    }

    const [original, amended] = await Promise.all([
      computeF5Boxes(origFromDate, origToDate),
      computeF5Boxes(fromDate, toDate),
    ]);

    const delta = {
      box1: +(amended.box1 - original.box1).toFixed(2),
      box2: +(amended.box2 - original.box2).toFixed(2),
      box3: +(amended.box3 - original.box3).toFixed(2),
      box4: +(amended.box4 - original.box4).toFixed(2),
      box5: +(amended.box5 - original.box5).toFixed(2),
      box6: +(amended.box6 - original.box6).toFixed(2),
      box7: +(amended.box7 - original.box7).toFixed(2),
      box8: +(amended.box8 - original.box8).toFixed(2),
    };

    res.json({
      originalPeriod: { from: origFromDate, to: origToDate },
      amendedPeriod: { from: fromDate, to: toDate },
      company: { name: company?.name, gstRegistrationNo: company?.registrationNo, address: company?.address },
      gstRate,
      original,
      amended,
      delta,
    });
  } catch (err: any) {
    req.log?.error({ err }, "GST F7 failed");
    res.status(500).json({ error: err?.message || "Failed to load GST F7 data" });
  }
});

// ─── Vendor Statement ─────────────────────────────────────────────────────────

router.get("/vendor-statement", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;

  const companyId = req.session.companyId!;
  const vendor = (req.query.vendor as string) || "";
  const fromDate = (req.query.from as string) || null;
  const toDate = (req.query.to as string) || null;

  const dateFilter = [
    ...(fromDate ? [sql`COALESCE(${vendorInvoicesTable.piDate}, to_char(${vendorInvoicesTable.createdAt},'YYYY-MM-DD')) >= ${fromDate}`] : []),
    ...(toDate ? [sql`COALESCE(${vendorInvoicesTable.piDate}, to_char(${vendorInvoicesTable.createdAt},'YYYY-MM-DD')) <= ${toDate}`] : []),
  ];

  // Summary across all vendors (used for the "no vendor selected" overview table)
  const allRows = await db.select({
    vendorName: vendorInvoicesTable.vendorName,
    totalAmount: vendorInvoicesTable.totalAmount,
    paidAmount: vendorInvoicesTable.paidAmount,
    status: vendorInvoicesTable.status,
  })
    .from(vendorInvoicesTable)
    .where(and(eq(vendorInvoicesTable.companyId, companyId), sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`, ...dateFilter))
    .orderBy(asc(vendorInvoicesTable.vendorName));

  // Build summary grouped by vendor
  const summaryMap: Record<string, { billed: number; paid: number; invoices: number }> = {};
  for (const r of allRows) {
    const name = r.vendorName ?? "Unknown";
    if (!summaryMap[name]) summaryMap[name] = { billed: 0, paid: 0, invoices: 0 };
    const total = parseFloat(r.totalAmount ?? "0");
    const paid = parseFloat(r.paidAmount ?? "0");
    summaryMap[name].billed += total;
    summaryMap[name].paid += paid;
    summaryMap[name].invoices += 1;
  }
  const vendorSummary = Object.entries(summaryMap)
    .map(([name, s]) => ({ name, billed: +s.billed.toFixed(2), paid: +s.paid.toFixed(2), balance: +(s.billed - s.paid).toFixed(2), invoices: s.invoices }))
    .sort((a, b) => b.balance - a.balance);

  const vendorNames = vendorSummary.map(v => v.name);

  if (!vendor) {
    res.json({ vendor: "", vendorNames, vendorSummary, entries: [], totalBilled: 0, totalPaid: 0, balance: 0 });
    return;
  }

  const piRows = await db.select()
    .from(vendorInvoicesTable)
    .where(and(
      eq(vendorInvoicesTable.companyId, companyId),
      sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`,
      sql`LOWER(${vendorInvoicesTable.vendorName}) = LOWER(${vendor})`,
      ...dateFilter,
    ))
    .orderBy(asc(vendorInvoicesTable.piDate), asc(vendorInvoicesTable.id));

  const totalBilled = piRows.reduce((s, r) => s + parseFloat(r.totalAmount ?? "0"), 0);
  // Fix: use paidAmount column (not status=paid filter) so partial payments are included
  const totalPaid = piRows.reduce((s, r) => s + parseFloat(r.paidAmount ?? "0"), 0);

  res.json({
    vendor, vendorNames, vendorSummary: [],
    entries: piRows.map(r => ({
      id: r.id, piNumber: r.piNumber, piDate: r.piDate,
      amount: +parseFloat(r.totalAmount ?? "0").toFixed(2),
      paidAmount: +parseFloat(r.paidAmount ?? "0").toFixed(2),
      balance: +Math.max(0, parseFloat(r.totalAmount ?? "0") - parseFloat(r.paidAmount ?? "0")).toFixed(2),
      status: r.status, currency: r.currency,
    })),
    totalBilled: +totalBilled.toFixed(2),
    totalPaid: +totalPaid.toFixed(2),
    balance: +Math.max(0, totalBilled - totalPaid).toFixed(2),
  });
});

async function attachJournalSourcePaths<T extends { id: number; refType: string | null; refId: number | null }>(entries: T[]) {
  const invoiceIds = [...new Set(entries.filter((entry) => entry.refType === "invoice" && entry.refId).map((entry) => entry.refId as number))];
  const vendorIds = [...new Set(entries.filter((entry) => entry.refType === "vendor_invoice" && entry.refId).map((entry) => entry.refId as number))];
  const [invoiceRows, vendorRows] = await Promise.all([
    invoiceIds.length
      ? db.select({ id: invoicesTable.id, manpowerDetails: invoicesTable.manpowerDetails }).from(invoicesTable).where(inArray(invoicesTable.id, invoiceIds))
      : Promise.resolve([] as { id: number; manpowerDetails: unknown }[]),
    vendorIds.length
      ? db.select({ id: vendorInvoicesTable.id, manpowerDetails: vendorInvoicesTable.manpowerDetails }).from(vendorInvoicesTable).where(inArray(vendorInvoicesTable.id, vendorIds))
      : Promise.resolve([] as { id: number; manpowerDetails: unknown }[]),
  ]);
  const manpowerInvoices = new Set(invoiceRows.filter((row) => row.manpowerDetails).map((row) => row.id));
  const manpowerVendors = new Set(vendorRows.filter((row) => row.manpowerDetails).map((row) => row.id));
  return entries.map((entry) => ({
    ...entry,
    sourcePath: entry.refType === "invoice" && entry.refId
      ? `${manpowerInvoices.has(entry.refId) ? "/manpower/customers/tax-invoices" : "/invoices"}/${entry.refId}`
      : entry.refType === "vendor_invoice" && entry.refId
        ? `${manpowerVendors.has(entry.refId) ? "/manpower/suppliers/vendor-invoices" : "/vendor-invoices"}/${entry.refId}`
        : null,
  }));
}

function ledgerSourcePath(
  refType: string | null | undefined,
  refId: number | null | undefined,
  journalEntryId: number,
  linkedDocId: number | null,
  manpower = false,
): string {
  const docId = linkedDocId || refId || null;
  const invoicePath = manpower ? "/manpower/customers/tax-invoices" : "/invoices";
  const vendorPath = manpower ? "/manpower/suppliers/vendor-invoices" : "/vendor-invoices";
  switch (refType) {
    case "invoice":
      return docId ? `${invoicePath}/${docId}` : `/accounting/journal-entries/${journalEntryId}`;
    case "invoice_payment":
      return linkedDocId ? `${invoicePath}/${linkedDocId}` : `/accounting/journal-entries/${journalEntryId}`;
    case "vendor_invoice":
      return docId ? `${vendorPath}/${docId}` : `/accounting/journal-entries/${journalEntryId}`;
    case "vendor_payment":
      return linkedDocId ? `${vendorPath}/${linkedDocId}` : `/accounting/journal-entries/${journalEntryId}`;
    case "expense":
      return docId ? `/accounting/expenses/${docId}` : `/accounting/journal-entries/${journalEntryId}`;
    case "income_record":
      return docId ? `/accounting/income/${docId}` : `/accounting/journal-entries/${journalEntryId}`;
    case "payroll":
      return "/payroll";
    case "asset_disposal":
    case "asset_disposal_reversal":
      return docId ? `/assets/${docId}/edit` : "/assets/disposal";
    case "asset_depreciation":
      return docId ? `/assets/depreciation?assetId=${docId}` : `/accounting/journal-entries/${journalEntryId}`;
    default:
      return `/accounting/journal-entries/${journalEntryId}`;
  }
}

// ─── General Ledger ───────────────────────────────────────────────────────────

router.get("/general-ledger", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  try {
    await hideJournalsForDeletedSources(companyId);
    await repointManpowerVendorCostOfServices(companyId);
    await backfillAssetDepreciationJEs(companyId, req.session.userId!);
  } catch (err) {
    req.log?.warn?.({ err }, "general ledger depreciation backfill failed");
  }
  const parsedAccountId = req.query.accountId ? parseInt(req.query.accountId as string, 10) : NaN;
  const accountCode = String(req.query.accountCode || "").trim();
  let accountId = Number.isFinite(parsedAccountId) ? parsedAccountId : null;
  const fromDate = (req.query.from as string) || null;
  const toDate = (req.query.to as string) || null;

  await ensureAccountsSeeded(companyId);

  const accounts = await db.select()
    .from(accountsTable)
    .where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.isActive, true)))
    .orderBy(asc(accountsTable.code));

  if (!accountId && !accountCode) {
    res.json({ accounts: accounts.map(a => ({ id: a.id, code: a.code, name: a.name, type: a.type })), transactions: [], openingBalance: 0, closingBalance: 0 });
    return;
  }

  const account = accountId
    ? accounts.find(a => a.id === accountId)
    : accounts.find(a => a.code === accountCode);
  if (!account) { res.status(404).json({ error: "Account not found" }); return; }
  accountId = account.id;

  // Opening balance: all posted/reversed entries BEFORE fromDate
  // + ledger_ob_adjust for this account on fromDate (manual opening edit from Account Ledger)
  let openingDebit = 0, openingCredit = 0;
  {
    const obEntries = await db.select({ entryId: journalEntriesTable.id })
      .from(journalEntriesTable)
      .where(and(
        eq(journalEntriesTable.companyId, companyId),
        eq(journalEntriesTable.status, "posted"), sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
        fromDate
          ? sql`(
              (${journalEntriesTable.entryDate} < ${fromDate} AND COALESCE(${journalEntriesTable.refType}, '') NOT IN ('fy_opening', 'ledger_ob_adjust'))
              OR (${journalEntriesTable.refType} = 'ledger_ob_adjust' AND ${journalEntriesTable.entryDate} <= ${fromDate} AND ${journalEntriesTable.status} = 'posted')
              OR (${journalEntriesTable.refType} = 'fy_opening' AND ${journalEntriesTable.entryDate} <= ${fromDate} AND ${journalEntriesTable.status} = 'posted')
            )`
          : sql`TRUE`,
      ));
    const obIds = obEntries.map(e => e.entryId);
    if (obIds.length > 0) {
      const obLines = await db.select().from(journalLinesTable)
        .where(and(eq(journalLinesTable.accountId, accountId), sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${obIds.join(",")}]::int[]`)})`));
      openingDebit = obLines.reduce((s, l) => s + parseFloat(l.debit ?? "0"), 0);
      openingCredit = obLines.reduce((s, l) => s + parseFloat(l.credit ?? "0"), 0);
    }
  }
  const openingBalance = openingDebit - openingCredit;

  // Period entries (exclude FY opening + manual ledger opening adjustments)
  const entries = await db.select({
    entryId: journalEntriesTable.id,
    entryDate: journalEntriesTable.entryDate,
    reference: journalEntriesTable.refNumber,
    description: journalEntriesTable.description,
    refType: journalEntriesTable.refType,
    refId: journalEntriesTable.refId,
  })
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, companyId),
      eq(journalEntriesTable.status, "posted"), sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
      sql`COALESCE(${journalEntriesTable.refType}, '') <> 'fy_opening'`,
      sql`COALESCE(${journalEntriesTable.refType}, '') <> 'ledger_ob_adjust'`,
      ...(fromDate ? [sql`${journalEntriesTable.entryDate} >= ${fromDate}`] : []),
      ...(toDate ? [sql`${journalEntriesTable.entryDate} <= ${toDate}`] : []),
    ))
    .orderBy(asc(journalEntriesTable.entryDate), asc(journalEntriesTable.id));

  const entryIds = entries.map(e => e.entryId);
  let lines: any[] = [];
  if (entryIds.length > 0) {
    lines = await db.select().from(journalLinesTable)
      .where(and(eq(journalLinesTable.accountId, accountId), sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${entryIds.join(",")}]::int[]`)})`));
  }

  const linesByEntry: Record<number, typeof lines[0]> = {};
  for (const l of lines) linesByEntry[l.journalEntryId] = l;

  const invoicePaymentIds = [...new Set(entries.filter(e => e.refType === "invoice_payment" && e.refId).map(e => e.refId as number))];
  const vendorPaymentIds = [...new Set(entries.filter(e => e.refType === "vendor_payment" && e.refId).map(e => e.refId as number))];
  const [invoicePayments, vendorPayments] = await Promise.all([
    invoicePaymentIds.length
      ? db.select({ id: invoicePaymentsTable.id, invoiceId: invoicePaymentsTable.invoiceId })
        .from(invoicePaymentsTable)
        .where(inArray(invoicePaymentsTable.id, invoicePaymentIds))
      : Promise.resolve([] as { id: number; invoiceId: number }[]),
    vendorPaymentIds.length
      ? db.select({ id: vendorPaymentsTable.id, vendorInvoiceId: vendorPaymentsTable.vendorInvoiceId })
        .from(vendorPaymentsTable)
        .where(inArray(vendorPaymentsTable.id, vendorPaymentIds))
      : Promise.resolve([] as { id: number; vendorInvoiceId: number }[]),
  ]);
  const invoiceIdByPayment = new Map(invoicePayments.map(p => [p.id, p.invoiceId]));
  const vendorInvoiceIdByPayment = new Map(vendorPayments.map(p => [p.id, p.vendorInvoiceId]));
  const glInvoiceIds = [...new Set(entries.flatMap((entry) => {
    if (entry.refType === "invoice" && entry.refId) return [entry.refId];
    if (entry.refType === "invoice_payment" && entry.refId) {
      const invoiceId = invoiceIdByPayment.get(entry.refId);
      return invoiceId ? [invoiceId] : [];
    }
    return [];
  }))];
  const glVendorIds = [...new Set(entries.flatMap((entry) => {
    if (entry.refType === "vendor_invoice" && entry.refId) return [entry.refId];
    if (entry.refType === "vendor_payment" && entry.refId) {
      const vendorInvoiceId = vendorInvoiceIdByPayment.get(entry.refId);
      return vendorInvoiceId ? [vendorInvoiceId] : [];
    }
    return [];
  }))];
  const [glInvoices, glVendorInvoices] = await Promise.all([
    glInvoiceIds.length
      ? db.select({ id: invoicesTable.id, manpowerDetails: invoicesTable.manpowerDetails }).from(invoicesTable).where(inArray(invoicesTable.id, glInvoiceIds))
      : Promise.resolve([] as { id: number; manpowerDetails: unknown }[]),
    glVendorIds.length
      ? db.select({ id: vendorInvoicesTable.id, manpowerDetails: vendorInvoicesTable.manpowerDetails }).from(vendorInvoicesTable).where(inArray(vendorInvoicesTable.id, glVendorIds))
      : Promise.resolve([] as { id: number; manpowerDetails: unknown }[]),
  ]);
  const manpowerInvoiceIds = new Set(glInvoices.filter((row) => row.manpowerDetails).map((row) => row.id));
  const manpowerVendorIds = new Set(glVendorInvoices.filter((row) => row.manpowerDetails).map((row) => row.id));

  const voucherTypeLabel = (refType: string | null | undefined): string => {
    switch (refType) {
      case "invoice_payment":
      case "income":
      case "customer_deposit":
        return "Receipt";
      case "vendor_payment":
      case "expense":
      case "payroll":
        return "Payment";
      case "invoice":
        return "Sales";
      case "vendor_invoice":
        return "Purchase";
      case "contra":
        return "Contra";
      case "fy_opening":
      case "ledger_ob_adjust":
        return "Opening";
      default:
        return "Journal";
    }
  };

  let running = openingBalance;
  const transactions = entries
    .filter(e => linesByEntry[e.entryId])
    .map(e => {
      const l = linesByEntry[e.entryId];
      const debit = parseFloat(l.debit ?? "0");
      const credit = parseFloat(l.credit ?? "0");
      running += debit - credit;
      const linkedDocId = e.refType === "invoice_payment"
        ? invoiceIdByPayment.get(e.refId as number) ?? null
        : e.refType === "vendor_payment"
          ? vendorInvoiceIdByPayment.get(e.refId as number) ?? null
          : null;
      const sourceDocId = linkedDocId || ((e.refType === "invoice" || e.refType === "vendor_invoice") ? e.refId : null);
      const manpower = sourceDocId != null && (
        (e.refType === "invoice" || e.refType === "invoice_payment")
          ? manpowerInvoiceIds.has(sourceDocId)
          : manpowerVendorIds.has(sourceDocId)
      );
      return {
        journalEntryId: e.entryId,
        date: e.entryDate,
        reference: e.reference,
        voucherType: voucherTypeLabel(e.refType),
        description: e.description || l.description,
        debit: +debit.toFixed(2),
        credit: +credit.toFixed(2),
        balance: +running.toFixed(2),
        refType: e.refType,
        refId: e.refId,
        sourcePath: ledgerSourcePath(e.refType, e.refId, e.entryId, linkedDocId, manpower),
      };
    });

  const roundedOpening = +openingBalance.toFixed(2);
  res.json({
    account: { id: account.id, code: account.code, name: account.name, type: account.type, subType: account.subType },
    accounts: accounts.map(a => ({ id: a.id, code: a.code, name: a.name, type: a.type })),
    openingBalance: roundedOpening,
    openingDebit: roundedOpening > 0 ? roundedOpening : 0,
    openingCredit: roundedOpening < 0 ? +Math.abs(roundedOpening).toFixed(2) : 0,
    closingBalance: +running.toFixed(2),
    transactions,
  });
});

async function ensureOpeningBalanceOffsetAccount(companyId: number) {
  await ensureAccountsSeeded(companyId);
  let [equityAcct] = await db.select().from(accountsTable)
    .where(and(
      eq(accountsTable.companyId, companyId),
      sql`(${accountsTable.code} = '1090' OR lower(${accountsTable.name}) LIKE '%opening balance offset%')`,
    ))
    .limit(1);
  if (!equityAcct) {
    equityAcct = await ensureNamedAccount(companyId, {
      code: "1090",
      name: "Opening Balance Offset (Cash & Bank)",
      type: "equity",
      subType: "retained_earnings",
      isSystem: true,
    });
  } else if (equityAcct.type !== "equity") {
    const [updated] = await db.update(accountsTable)
      .set({ type: "equity", subType: "retained_earnings" })
      .where(eq(accountsTable.id, equityAcct.id))
      .returning();
    if (updated) equityAcct = updated;
  }
  return equityAcct;
}

/**
 * Set an account's opening balance as of `fromDate` by posting/replacing a balanced
 * `ledger_ob_adjust` journal entry against Opening Balance Offset (Equity 1090).
 */
async function upsertAccountOpeningBalance(params: {
  req: any;
  companyId: number;
  userId: number;
  accountId: number;
  fromDate: string;
  amount: number;
}) {
  const { req, companyId, userId, accountId, fromDate, amount } = params;
  const equityAcct = await ensureOpeningBalanceOffsetAccount(companyId);
  if (!equityAcct) throw Object.assign(new Error("Opening balance offset account (1090) not found"), { status: 400 });
  if (equityAcct.id === accountId) {
    throw Object.assign(new Error("Cannot set opening balance directly on Opening Balance Offset this way"), { status: 400 });
  }

  const [account] = await db.select().from(accountsTable)
    .where(and(eq(accountsTable.id, accountId), eq(accountsTable.companyId, companyId)))
    .limit(1);
  if (!account) throw Object.assign(new Error("Account not found"), { status: 404 });

  // Base opening before any ledger_ob_adjust on fromDate (includes fy_opening <= fromDate + prior activity < fromDate)
  const priorEntries = await db.select({ entryId: journalEntriesTable.id })
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, companyId),
      eq(journalEntriesTable.status, "posted"), sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
      sql`(
        (${journalEntriesTable.entryDate} < ${fromDate} AND COALESCE(${journalEntriesTable.refType}, '') NOT IN ('fy_opening', 'ledger_ob_adjust'))
        OR (${journalEntriesTable.refType} = 'fy_opening' AND ${journalEntriesTable.entryDate} <= ${fromDate})
        OR (${journalEntriesTable.refType} = 'ledger_ob_adjust' AND ${journalEntriesTable.entryDate} < ${fromDate})
      )`,
    ));
  const priorIds = priorEntries.map(e => e.entryId);
  let baseDebit = 0, baseCredit = 0;
  if (priorIds.length > 0) {
    const priorLines = await db.select().from(journalLinesTable)
      .where(and(
        eq(journalLinesTable.accountId, accountId),
        sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${priorIds.join(",")}]::int[]`)})`,
      ));
    baseDebit = priorLines.reduce((s, l) => s + parseFloat(l.debit ?? "0"), 0);
    baseCredit = priorLines.reduce((s, l) => s + parseFloat(l.credit ?? "0"), 0);
  }
  const baseOpening = baseDebit - baseCredit;
  const desired = Math.round(amount * 100) / 100;
  const diff = Math.round((desired - baseOpening) * 100) / 100;

  // Remove previous adjustment JEs for this account + fromDate
  const existing = await db.select({ id: journalEntriesTable.id })
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, companyId),
      eq(journalEntriesTable.refType, "ledger_ob_adjust"),
      eq(journalEntriesTable.refId, accountId),
      eq(journalEntriesTable.entryDate, fromDate),
      eq(journalEntriesTable.status, "posted"), sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
    ));
  for (const e of existing) {
    await db.update(journalEntriesTable)
      .set({ status: "reversed" })
      .where(eq(journalEntriesTable.id, e.id));
  }

  if (Math.abs(diff) >= 0.005) {
    const abs = Math.abs(diff);
    const acctDebit = diff > 0 ? abs : 0;
    const acctCredit = diff < 0 ? abs : 0;
    const [entry] = await db.insert(journalEntriesTable).values({
      companyId,
      entryDate: fromDate,
      description: `Opening balance adjustment — ${account.code} ${account.name}`,
      refType: "ledger_ob_adjust",
      refId: accountId,
      refNumber: `OB-${account.code}`,
      status: "posted",
      createdBy: userId,
    }).returning();

    await db.insert(journalLinesTable).values([
      {
        journalEntryId: entry.id,
        accountId,
        description: "Opening balance (Account Ledger)",
        debit: String(acctDebit.toFixed(2)),
        credit: String(acctCredit.toFixed(2)),
      },
      {
        journalEntryId: entry.id,
        accountId: equityAcct.id,
        description: `Offset — ${account.code}`,
        debit: String(acctCredit.toFixed(2)),
        credit: String(acctDebit.toFixed(2)),
      },
    ]);

    logAudit({
      req,
      action: "update",
      entityType: "ledger_opening_balance",
      entityId: accountId,
      entityLabel: `${account.code} ${account.name}`,
      details: { fromDate, amount: desired, diff, journalEntryId: entry.id },
    });
  }

  return desired;
}

/** Set Account Ledger opening balance for a period start (from date). Persists as balanced JE. */
router.put("/general-ledger/opening-balance", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;
  if (!canManageAccounts(req)) {
    res.status(403).json({ error: "Only admin or accountant can edit opening balance" });
    return;
  }

  const companyId = req.session.companyId!;
  const userId = req.session.userId!;
  const accountId = parseInt(String(req.body?.accountId ?? ""), 10);
  const fromDate = String(req.body?.from || "").trim();
  const amount = Number(req.body?.amount);

  if (!Number.isFinite(accountId) || accountId <= 0) {
    res.status(400).json({ error: "accountId is required" }); return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
    res.status(400).json({ error: "from date (YYYY-MM-DD) is required" }); return;
  }
  if (!Number.isFinite(amount)) {
    res.status(400).json({ error: "amount is required (debit − credit)" }); return;
  }

  const periodCheck = await assertPeriodWritable(companyId, fromDate);
  if (!periodCheck.ok) { res.status(periodCheck.status).json({ error: periodCheck.error }); return; }

  try {
    const desired = await upsertAccountOpeningBalance({ req, companyId, userId, accountId, fromDate, amount });
    res.json({ ok: true, accountId, from: fromDate, openingBalance: desired });
  } catch (err: any) {
    res.status(err?.status ?? 500).json({ error: err?.message ?? "Failed to update opening balance" });
  }
});

async function loadOpeningBalancesSnapshot(companyId: number, rawFrom: string) {
  await ensureAccountsSeeded(companyId);
  const todayStr = new Date().toISOString().split("T")[0];
  const fy = await findFyForDate(companyId, rawFrom && /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : todayStr);
  const fromDate = (/^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : null)
    || fy?.startDate
    || `${new Date().getFullYear()}-01-01`;

  const allAccounts = await db.select().from(accountsTable)
    .where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.isActive, true)))
    .orderBy(asc(accountsTable.code));

  const obEntries = await db.select({ entryId: journalEntriesTable.id })
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, companyId),
      eq(journalEntriesTable.status, "posted"), sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
      sql`(
        (${journalEntriesTable.entryDate} < ${fromDate} AND COALESCE(${journalEntriesTable.refType}, '') NOT IN ('fy_opening', 'ledger_ob_adjust'))
        OR (${journalEntriesTable.refType} = 'fy_opening' AND ${journalEntriesTable.entryDate} <= ${fromDate})
        OR (${journalEntriesTable.refType} = 'ledger_ob_adjust' AND ${journalEntriesTable.entryDate} <= ${fromDate})
      )`,
    ));
  const obIds = obEntries.map(e => e.entryId);
  const obByAcct: Record<number, { debit: number; credit: number }> = {};
  if (obIds.length > 0) {
    const lines = await db.select().from(journalLinesTable)
      .where(sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${obIds.join(",")}]::int[]`)})`);
    for (const l of lines) {
      if (!obByAcct[l.accountId]) obByAcct[l.accountId] = { debit: 0, credit: 0 };
      obByAcct[l.accountId].debit += parseFloat(l.debit ?? "0");
      obByAcct[l.accountId].credit += parseFloat(l.credit ?? "0");
    }
  }

  const isOffsetOrCurrentPl = (a: typeof allAccounts[0]) =>
    a.code === "1090" || /opening balance offset/i.test(a.name || "") ||
    a.code === "3200" || /current year earnings/i.test(a.name || "");

  const bsAccounts = allAccounts
    .filter(a => ["asset", "liability", "equity"].includes(a.type) && !isOffsetOrCurrentPl(a))
    .map(a => {
      const ob = obByAcct[a.id] ?? { debit: 0, credit: 0 };
      const openingBalance = +(ob.debit - ob.credit).toFixed(2);
      return {
        id: a.id,
        code: a.code,
        name: a.name,
        type: a.type,
        subType: a.subType,
        openingBalance,
        openingDebit: openingBalance > 0 ? openingBalance : 0,
        openingCredit: openingBalance < 0 ? +Math.abs(openingBalance).toFixed(2) : 0,
      };
    });

  const totalOpeningDebit = +bsAccounts.reduce((s, a) => s + a.openingDebit, 0).toFixed(2);
  const totalOpeningCredit = +bsAccounts.reduce((s, a) => s + a.openingCredit, 0).toFixed(2);
  const difference = +(totalOpeningDebit - totalOpeningCredit).toFixed(2);

  return {
    fromDate,
    accounts: bsAccounts,
    totalOpeningDebit,
    totalOpeningCredit,
    difference,
    balanced: Math.abs(difference) < 0.01,
  };
}

async function saveOpeningBalancesBatch(req: any, res: any) {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;
  if (!canManageAccounts(req)) {
    res.status(403).json({ error: "Only admin or accountant can edit opening balances" });
    return;
  }

  const companyId = req.session.companyId!;
  const userId = req.session.userId!;
  const fromDate = String(req.body?.from || "").trim();
  const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];

  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
    res.status(400).json({ error: "from date (YYYY-MM-DD) is required" }); return;
  }
  if (entries.length === 0) {
    res.status(400).json({ error: "entries array is required" }); return;
  }

  const periodCheck = await assertPeriodWritable(companyId, fromDate);
  if (!periodCheck.ok) { res.status(periodCheck.status).json({ error: periodCheck.error }); return; }

  try {
    const updated: Array<{ accountId: number; openingBalance: number }> = [];
    for (const item of entries) {
      const accountId = parseInt(String(item?.accountId ?? ""), 10);
      const amount = Number(item?.amount);
      if (!Number.isFinite(accountId) || accountId <= 0 || !Number.isFinite(amount)) {
        res.status(400).json({ error: "Each entry must have a valid accountId and numeric amount" });
        return;
      }
      const desired = await upsertAccountOpeningBalance({ req, companyId, userId, accountId, fromDate, amount });
      updated.push({ accountId, openingBalance: desired });
    }
    const snapshot = await loadOpeningBalancesSnapshot(companyId, fromDate);
    res.json({
      ok: true,
      from: fromDate,
      updated,
      totalOpeningDebit: snapshot.totalOpeningDebit,
      totalOpeningCredit: snapshot.totalOpeningCredit,
      difference: snapshot.difference,
      balanced: snapshot.balanced,
    });
  } catch (err: any) {
    res.status(err?.status ?? 500).json({ error: err?.message ?? "Failed to update opening balances" });
  }
}

/** List ALL Balance Sheet accounts (Assets, Liabilities, Equity) with opening balances & reconciliation totals. */
router.get("/accounting/opening-balances", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;
  const snap = await loadOpeningBalancesSnapshot(req.session.companyId!, String(req.query.from || "").trim());
  res.json(snap);
});

/** Batch-save opening balances for any Balance Sheet accounts as of `from`. */
router.put("/accounting/opening-balances", saveOpeningBalancesBatch);

/** List Cash & Bank accounts with their opening balances as of `from` (defaults to current FY start). */
router.get("/accounting/cash-bank-opening-balances", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;
  const snap = await loadOpeningBalancesSnapshot(req.session.companyId!, String(req.query.from || "").trim());
  const cashBankAccounts = snap.accounts.filter(a =>
    a.type === "asset" && (
      ["1000", "1010", "1020", "1030"].includes(a.code) ||
      /\b(cash|bank|petty)\b/i.test(a.name || "")
    )
  );
  res.json({ fromDate: snap.fromDate, accounts: cashBankAccounts });
});

/** Batch-save Cash & Bank opening balances as of `from`. */
router.put("/accounting/cash-bank-opening-balances", saveOpeningBalancesBatch);

// ─── Cash Flow Statement (Indirect Method) ────────────────────────────────────

router.get("/cash-flow", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const fromDate = (req.query.from as string) || null;
  const toDate = (req.query.to as string) || null;

  if (!fromDate || !toDate) {
    res.status(400).json({ error: "from and to dates are required" });
    return;
  }

  await ensureAccountsSeeded(companyId);
  await hideJournalsForDeletedSources(companyId).catch(() => undefined);
  try {
    await rebuildForeignCurrencyJEs(companyId, req.session.userId!, req.log);
  } catch (err) {
    req.log?.warn?.({ err }, "cash flow FX rebuild failed");
  }

  const accounts = await db.select()
    .from(accountsTable)
    .where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.isActive, true)))
    .orderBy(asc(accountsTable.code));

  const byCode = (code: string) => accounts.find(a => a.code === code);

  // ── Period entries (fromDate..toDate inclusive) ──────────────────────────
  const periodEntries = await db.select({ entryId: journalEntriesTable.id })
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, companyId),
      eq(journalEntriesTable.status, "posted"), sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
      sql`COALESCE(${journalEntriesTable.refType}, '') NOT IN ('fy_opening', 'ledger_ob_adjust')`,
      sql`${journalEntriesTable.entryDate} >= ${fromDate}`,
      sql`${journalEntriesTable.entryDate} <= ${toDate}`,
    ));
  const periodIds = periodEntries.map(e => e.entryId);

  // ── Pre-period entries (before fromDate + FY/manual opening on/before fromDate) — for opening cash balance ──────
  const preEntries = await db.select({ entryId: journalEntriesTable.id })
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, companyId),
      eq(journalEntriesTable.status, "posted"), sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
      sql`(
        (${journalEntriesTable.entryDate} < ${fromDate} AND COALESCE(${journalEntriesTable.refType}, '') NOT IN ('fy_opening', 'ledger_ob_adjust'))
        OR (COALESCE(${journalEntriesTable.refType}, '') IN ('fy_opening', 'ledger_ob_adjust') AND ${journalEntriesTable.entryDate} <= ${fromDate})
      )`,
    ));
  const preIds = preEntries.map(e => e.entryId);

  // Build debit/credit movement maps
  const periodMov: Record<number, { debit: number; credit: number }> = {};
  if (periodIds.length > 0) {
    const lines = await db.select().from(journalLinesTable)
      .where(sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${periodIds.join(",")}]::int[]`)})`);
    for (const l of lines) {
      if (!periodMov[l.accountId]) periodMov[l.accountId] = { debit: 0, credit: 0 };
      periodMov[l.accountId].debit += parseFloat(l.debit ?? "0");
      periodMov[l.accountId].credit += parseFloat(l.credit ?? "0");
    }
  }

  const preMov: Record<number, { debit: number; credit: number }> = {};
  if (preIds.length > 0) {
    const lines = await db.select().from(journalLinesTable)
      .where(sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${preIds.join(",")}]::int[]`)})`);
    for (const l of lines) {
      if (!preMov[l.accountId]) preMov[l.accountId] = { debit: 0, credit: 0 };
      preMov[l.accountId].debit += parseFloat(l.debit ?? "0");
      preMov[l.accountId].credit += parseFloat(l.credit ?? "0");
    }
  }

  // CF impact for a balance sheet account over the period.
  // credit − debit is positive for:
  //   assets:     asset decreased → cash inflow
  //   liabilities: liability increased → cash inflow
  //   equity:     equity increased → cash inflow
  const cfBs = (code: string): number => {
    const acct = byCode(code);
    if (!acct) return 0;
    const m = periodMov[acct.id] ?? { debit: 0, credit: 0 };
    return +(m.credit - m.debit).toFixed(2);
  };

  // Asset balance up to a given movement map (debit − credit for asset accounts)
  const assetBal = (code: string, mov: typeof preMov): number => {
    const acct = byCode(code);
    if (!acct) return 0;
    const m = mov[acct.id] ?? { debit: 0, credit: 0 };
    return +(m.debit - m.credit).toFixed(2);
  };

  // ── Net Profit ─────────────────────────────────────────────────────────────
  let totalRevenue = 0, totalExpense = 0, depreciation = 0;
  for (const acct of accounts) {
    const m = periodMov[acct.id] ?? { debit: 0, credit: 0 };
    if (acct.type === "revenue") {
      totalRevenue += m.credit - m.debit;
    } else if (acct.type === "expense") {
      const exp = m.debit - m.credit;
      if (acct.code === "6700") depreciation = exp;
      totalExpense += exp;
    }
  }
  const netProfit = +(totalRevenue - totalExpense).toFixed(2);
  const addBackDepreciation = +depreciation.toFixed(2);

  // ── Working Capital Changes ─────────────────────────────────────────────────
  const wc = {
    changeAR: cfBs("1100"),
    changeOtherReceivables: cfBs("1120"),
    changeGstInput: cfBs("1110"),
    changeInventory: cfBs("1200"),
    changePrepayments: cfBs("1300"),
    changeDeposits: cfBs("1400"),
    changeAP: cfBs("2000"),
    changeGstOutput: cfBs("2010"),
    changeAccruals: cfBs("2020"),
    changeStaffPayable: cfBs("2040"),
    changeCPF: cfBs("2050"),
  };
  const totalWC = +Object.values(wc).reduce((s, v) => s + v, 0).toFixed(2);
  const netOperating = +(netProfit + addBackDepreciation + totalWC).toFixed(2);

  // ── Investing Activities ────────────────────────────────────────────────────
  const investing = {
    equipment: cfBs("1500"),
    furniture: cfBs("1600"),
    renovation: cfBs("1700"),
  };
  const netInvesting = +Object.values(investing).reduce((s, v) => s + v, 0).toFixed(2);

  // ── Financing Activities ────────────────────────────────────────────────────
  const financing = {
    directorsLoan: cfBs("2100"),
    bankLoan: cfBs("2200"),
    shareCapital: cfBs("3000"),
  };
  const netFinancing = +Object.values(financing).reduce((s, v) => s + v, 0).toFixed(2);

  // ── Cash Reconciliation ─────────────────────────────────────────────────────
  const netChange = +(netOperating + netInvesting + netFinancing).toFixed(2);
  const cashCodes = ["1000", "1010", "1020", "1030"];
  const openingCash = +cashCodes.reduce((s, c) => s + assetBal(c, preMov), 0).toFixed(2);
  const closingCash = +(openingCash + netChange).toFixed(2);

  res.json({
    period: { from: fromDate, to: toDate },
    currency: "SGD",
    netProfit,
    addBackDepreciation,
    workingCapital: wc,
    totalWorkingCapitalChange: totalWC,
    netOperating,
    investing,
    netInvesting,
    financing,
    netFinancing,
    netChange,
    openingCash,
    closingCash,
  });
});

// ─── GST Input / Output Tax Listing ─────────────────────────────────────────

router.get("/gst-io-listing", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const fromDate = (req.query.from as string) || null;
  const toDate = (req.query.to as string) || null;

  if (!fromDate || !toDate) {
    res.status(400).json({ error: "from and to dates are required" });
    return;
  }

  try {
    const [company] = await db.select().from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1);
    const [settings] = await db.select().from(settingsTable).where(eq(settingsTable.companyId, companyId)).limit(1);
    const gstRate = parseFloat(settings?.gstRate ?? "9");

    // ── Output Tax: confirmed/paid invoices in period ──────────────────────
    const invRows = await db.select({
      id: invoicesTable.id,
      invNumber: invoicesTable.invNumber,
      customerName: invoicesTable.customerName,
      issueDate: invoicesTable.issueDate,
      createdAt: invoicesTable.createdAt,
      subtotal: invoicesTable.subtotal,
      discountAmount: invoicesTable.discountAmount,
      tax: invoicesTable.tax,
      totalAmount: invoicesTable.totalAmount,
      status: invoicesTable.status,
    }).from(invoicesTable).where(and(
      eq(invoicesTable.companyId, companyId),
      sql`COALESCE(${invoicesTable.isDeleted}, 0) = 0`,
      sql`${invoicesTable.status} NOT IN ('draft','void')`,
      sql`COALESCE(${invoicesTable.issueDate}, to_char(${invoicesTable.createdAt},'YYYY-MM-DD')) >= ${fromDate}`,
      sql`COALESCE(${invoicesTable.issueDate}, to_char(${invoicesTable.createdAt},'YYYY-MM-DD')) <= ${toDate}`,
    )).orderBy(asc(invoicesTable.issueDate), asc(invoicesTable.id));

    const outputLines = invRows.map(r => {
      const taxableAmt = +(parseFloat(r.subtotal ?? "0") - parseFloat(r.discountAmount ?? "0")).toFixed(2);
      const gstAmt = +parseFloat(r.tax ?? "0").toFixed(2);
      const totalAmt = +parseFloat(r.totalAmount ?? "0").toFixed(2);
      const date = r.issueDate ?? r.createdAt?.toISOString().slice(0, 10) ?? "";
      return {
        date, docNo: r.invNumber ?? "", party: r.customerName ?? "",
        taxType: gstAmt > 0 ? "SR" : "ZR" as "SR" | "ZR",
        taxableAmt, gstAmt, totalAmt, status: r.status ?? "",
      };
    });

    // ── Input Tax: vendor invoices in period ───────────────────────────────
    const viRows = await db.select({
      id: vendorInvoicesTable.id,
      piNumber: vendorInvoicesTable.piNumber,
      vendorName: vendorInvoicesTable.vendorName,
      piDate: vendorInvoicesTable.piDate,
      createdAt: vendorInvoicesTable.createdAt,
      totalAmount: vendorInvoicesTable.totalAmount,
      currency: vendorInvoicesTable.currency,
    }).from(vendorInvoicesTable).where(and(
      eq(vendorInvoicesTable.companyId, companyId),
      sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`,
      sql`COALESCE(${vendorInvoicesTable.piDate}, to_char(${vendorInvoicesTable.createdAt},'YYYY-MM-DD')) >= ${fromDate}`,
      sql`COALESCE(${vendorInvoicesTable.piDate}, to_char(${vendorInvoicesTable.createdAt},'YYYY-MM-DD')) <= ${toDate}`,
    )).orderBy(asc(vendorInvoicesTable.piDate), asc(vendorInvoicesTable.id));

    // Vendor GST status lookup
    const allVendors = await db.select({ name: vendorsTable.name, gstRegistered: vendorsTable.gstRegistered, country: vendorsTable.country })
      .from(vendorsTable).where(eq(vendorsTable.companyId, companyId));
    const vendorMap = new Map(allVendors.map(v => [v.name?.toLowerCase() ?? "", v]));

    const inputLines = viRows.map(r => {
      const totalAmt = +parseFloat(r.totalAmount ?? "0").toFixed(2);
      const date = r.piDate ?? r.createdAt?.toISOString().slice(0, 10) ?? "";
      const vendor = vendorMap.get((r.vendorName ?? "").toLowerCase());
      const isOverseas = vendor?.country && !isSingaporeCountry(vendor.country);
      const isReg = !!vendor?.gstRegistered;
      const hasGst = !isOverseas && isReg && (r.currency ?? "SGD") === "SGD";
      const gstAmt = hasGst ? +(totalAmt * gstRate / (100 + gstRate)).toFixed(2) : 0;
      const taxableAmt = hasGst ? +(totalAmt - gstAmt).toFixed(2) : totalAmt;
      const taxType = hasGst ? "TX" : (isOverseas ? "NR" : "EP");
      return { date, docNo: r.piNumber ?? "", party: r.vendorName ?? "", taxType, taxableAmt, gstAmt, totalAmt, currency: r.currency ?? "SGD" };
    });

    // ── Summary ────────────────────────────────────────────────────────────
    const srLines = outputLines.filter(l => l.taxType === "SR");
    const outputSR = srLines.reduce((s, l) => s + l.taxableAmt, 0);
    const outGst = srLines.reduce((s, l) => s + l.gstAmt, 0);
    const outputZR = outputLines.filter(l => l.taxType === "ZR").reduce((s, l) => s + l.taxableAmt, 0);
    const txLines = inputLines.filter(l => l.taxType === "TX");
    const inputTX = txLines.reduce((s, l) => s + l.taxableAmt, 0);
    const inGst = txLines.reduce((s, l) => s + l.gstAmt, 0);

    res.json({
      period: { from: fromDate, to: toDate },
      company: { name: company?.name ?? "", gstRegistrationNo: company?.registrationNo ?? "", address: company?.address ?? "" },
      gstRate,
      outputLines,
      inputLines,
      summary: {
        outputSR: +outputSR.toFixed(2),
        outputSRGst: +outGst.toFixed(2),
        outputZR: +outputZR.toFixed(2),
        inputTX: +inputTX.toFixed(2),
        inputTXGst: +inGst.toFixed(2),
        netGst: +(outGst - inGst).toFixed(2),
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to generate GST IO listing" });
  }
});

// ─── IRAS Audit File (IAF) ────────────────────────────────────────────────────

router.get("/iaf", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const fromDate = (req.query.from as string) || null;
  const toDate = (req.query.to as string) || null;

  if (!fromDate || !toDate) {
    res.status(400).json({ error: "from and to dates are required" });
    return;
  }

  try {
    await ensureAccountsSeeded(companyId);

    // ── Company + settings ───────────────────────────────────────────────────
    const [company] = await db.select().from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1);
    const [settings] = await db.select().from(settingsTable).where(eq(settingsTable.companyId, companyId)).limit(1);
    const gstRate = parseFloat(settings?.gstRate ?? "9");

    // ── SA: confirmed invoices in period ────────────────────────────────────
    const invoices = await db.select().from(invoicesTable)
      .where(and(
        eq(invoicesTable.companyId, companyId),
        sql`COALESCE(${invoicesTable.isDeleted}, 0) = 0`,
        sql`${invoicesTable.status} NOT IN ('draft','void')`,
        sql`COALESCE(${invoicesTable.issueDate}, TO_CHAR(${invoicesTable.createdAt}, 'YYYY-MM-DD')) >= ${fromDate}`,
        sql`COALESCE(${invoicesTable.issueDate}, TO_CHAR(${invoicesTable.createdAt}, 'YYYY-MM-DD')) <= ${toDate}`,
      ))
      .orderBy(asc(invoicesTable.issueDate));

    // ── PA: vendor invoices in period ────────────────────────────────────────
    const vendorInvs = await db.select().from(vendorInvoicesTable)
      .where(and(
        eq(vendorInvoicesTable.companyId, companyId),
        sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`,
        sql`COALESCE(${vendorInvoicesTable.piDate}, TO_CHAR(${vendorInvoicesTable.createdAt}, 'YYYY-MM-DD')) >= ${fromDate}`,
        sql`COALESCE(${vendorInvoicesTable.piDate}, TO_CHAR(${vendorInvoicesTable.createdAt}, 'YYYY-MM-DD')) <= ${toDate}`,
      ))
      .orderBy(asc(vendorInvoicesTable.piDate));

    // vendor GST lookup by name (best-effort)
    const allVendors = await db.select().from(vendorsTable).where(eq(vendorsTable.companyId, companyId));
    const vendorMap = new Map(allVendors.map(v => [v.name.toLowerCase().trim(), v]));

    // ── GA: posted journal entries + lines in period ────────────────────────
    const entries = await db.select().from(journalEntriesTable)
      .where(and(
        eq(journalEntriesTable.companyId, companyId),
        eq(journalEntriesTable.status, "posted"), sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
        sql`COALESCE(${journalEntriesTable.refType}, '') <> 'fy_opening'`,
        sql`${journalEntriesTable.entryDate} >= ${fromDate}`,
        sql`${journalEntriesTable.entryDate} <= ${toDate}`,
      ))
      .orderBy(asc(journalEntriesTable.entryDate));

    const entryIds = entries.map(e => e.id);
    let jLines: { journalEntryId: number; accountId: number; debit: string | null; credit: string | null; description: string | null }[] = [];
    if (entryIds.length > 0) {
      jLines = await db.select({
        journalEntryId: journalLinesTable.journalEntryId,
        accountId: journalLinesTable.accountId,
        debit: journalLinesTable.debit,
        credit: journalLinesTable.credit,
        description: journalLinesTable.description,
      }).from(journalLinesTable)
        .where(sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${entryIds.join(",")}]::int[]`)})`);
    }

    const accounts = await db.select().from(accountsTable).where(eq(accountsTable.companyId, companyId));
    const accountMap = new Map(accounts.map(a => [a.id, a]));
    const entryMap = new Map(entries.map(e => [e.id, e]));

    // ── Build IAF text ──────────────────────────────────────────────────────
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const pFrom = fromDate.replace(/-/g, "");
    const pTo = toDate.replace(/-/g, "");
    const gstRegNo = company.registrationNo || "NA";

    const safe = (s: string | null | undefined) => (s || "").replace(/[\|]/g, " ").replace(/\r?\n/g, " ").trim() || "NA";
    const fmtD = (d: string | null | undefined) => (d || "").replace(/-/g, "").slice(0, 8) || today;
    const fmtA = (n: number) => n.toFixed(2);
    const acctType = (t: string | null | undefined) => {
      switch (t) {
        case "asset": return "A";
        case "liability": return "L";
        case "equity": return "E";
        case "revenue": return "I";
        case "expense": return "X";
        default: return "A";
      }
    };

    const lines: string[] = [];
    lines.push(`AF|${today}|${safe(company.name)}|${safe(gstRegNo)}|${pFrom}|${pTo}|SGD|GST|`);

    // SA records
    let saCount = 0, saNet = 0, saGst = 0;
    for (const inv of invoices) {
      const docDate = fmtD(inv.issueDate ?? inv.createdAt?.toISOString().slice(0, 10) ?? null);
      const total = parseFloat(inv.totalAmount ?? "0");
      const gst = parseFloat(inv.tax ?? "0");
      const net = total - gst;
      const currency = inv.currency || "SGD";
      const txCode = gst > 0.005 ? "SR" : "ZR";
      lines.push(`SA|SI|${docDate}|${safe(inv.invNumber)}|${safe(inv.customerName)}|NA|${txCode}|${fmtA(net)}|${fmtA(gst)}|${fmtA(net)}|${fmtA(gst)}|${currency}|1.00|`);
      saCount++; saNet += net; saGst += gst;
    }

    // PA records
    let paCount = 0, paNet = 0, paGst = 0;
    for (const vi of vendorInvs) {
      const docDate = fmtD(vi.piDate ?? vi.createdAt?.toISOString().slice(0, 10) ?? null);
      const gross = parseFloat(vi.totalAmount ?? "0");
      const vendor = vendorMap.get(vi.vendorName.toLowerCase().trim());
      let net: number, gst: number, txCode: string, vendorGstNo: string;
      if (vendor?.gstRegistered) {
        net = gross / (1 + gstRate / 100);
        gst = gross - net;
        txCode = "SR";
        vendorGstNo = safe(vendor.gstNo);
      } else {
        net = gross; gst = 0;
        txCode = "NR";
        vendorGstNo = "NA";
      }
      lines.push(`PA|PI|${docDate}|${safe(vi.piNumber)}|${safe(vi.vendorName)}|${vendorGstNo}|${txCode}|${fmtA(net)}|${fmtA(gst)}|${fmtA(net)}|${fmtA(gst)}|SGD|1.00|`);
      paCount++; paNet += net; paGst += gst;
    }

    // GA records
    let gaCount = 0, totalDebit = 0, totalCredit = 0;
    for (const jl of jLines) {
      const entry = entryMap.get(jl.journalEntryId);
      const account = accountMap.get(jl.accountId);
      if (!entry || !account) continue;
      const debit = parseFloat(jl.debit ?? "0");
      const credit = parseFloat(jl.credit ?? "0");
      const docDate = fmtD(entry.entryDate);
      const desc = safe(jl.description || entry.description || "");
      lines.push(`GA|${docDate}|${safe(account.code)}|${safe(account.name)}|${safe(entry.refNumber ?? "")}|${desc}|${fmtA(debit)}|${fmtA(credit)}|${acctType(account.type)}|`);
      gaCount++; totalDebit += debit; totalCredit += credit;
    }

    // Footer summary
    lines.push(`AF|${saCount}|${fmtA(saNet)}|${fmtA(saGst)}|${paCount}|${fmtA(paNet)}|${fmtA(paGst)}|${gaCount}|${fmtA(totalDebit)}|${fmtA(totalCredit)}|`);

    res.json({
      saCount,
      paCount,
      gaCount,
      saNet: +saNet.toFixed(2),
      saGst: +saGst.toFixed(2),
      paNet: +paNet.toFixed(2),
      paGst: +paGst.toFixed(2),
      filename: `IAF_${gstRegNo}_${pFrom}_${pTo}.txt`,
      content: lines.join("\r\n"),
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to generate IAF" });
  }
});

// ─── AR: Open invoices for a customer ──────────────────────────────────────

router.get("/ar/customer-invoices", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  const companyId = req.session.companyId!;
  const customerName = (req.query.customerName as string) || "";
  if (!customerName.trim()) { res.status(400).json({ error: "customerName required" }); return; }

  const rows = await db.select({
    id: invoicesTable.id, invNumber: invoicesTable.invNumber,
    issueDate: invoicesTable.issueDate, totalAmount: invoicesTable.totalAmount,
    currency: invoicesTable.currency, paymentTerms: invoicesTable.paymentTerms, status: invoicesTable.status,
  })
    .from(invoicesTable)
    .where(and(
      eq(invoicesTable.companyId, companyId),
      sql`lower(${invoicesTable.customerName}) = lower(${customerName})`,
      sql`${invoicesTable.status} NOT IN ('draft', 'void', 'paid')`,
    ))
    .orderBy(asc(invoicesTable.issueDate), asc(invoicesTable.id));

  const result = await Promise.all(rows.map(async (inv) => {
    const payments = await db.select({ amount: invoicePaymentsTable.amount })
      .from(invoicePaymentsTable).where(eq(invoicePaymentsTable.invoiceId, inv.id));
    const paidAmount = payments.reduce((s, p) => s + parseFloat(p.amount ?? "0"), 0);
    const total = parseFloat(inv.totalAmount ?? "0");
    return {
      id: inv.id, invNumber: inv.invNumber, issueDate: inv.issueDate,
      totalAmount: +total.toFixed(2), paidAmount: +paidAmount.toFixed(2),
      outstanding: +Math.max(0, total - paidAmount).toFixed(2),
      currency: inv.currency, paymentTerms: inv.paymentTerms, status: inv.status,
    };
  }));

  res.json({ invoices: result });
});

// ─── AR: Customer deposit balance ──────────────────────────────────────────

router.get("/ar/customer-deposit", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  const companyId = req.session.companyId!;
  const customerName = (req.query.customerName as string) || "";
  if (!customerName.trim()) { res.status(400).json({ error: "customerName required" }); return; }

  const deposits = await db.select().from(customerDepositsTable)
    .where(and(
      eq(customerDepositsTable.companyId, companyId),
      sql`lower(${customerDepositsTable.customerName}) = lower(${customerName})`,
      eq(customerDepositsTable.status, "available"),
    ))
    .orderBy(asc(customerDepositsTable.paymentDate));

  const totalBalance = deposits.reduce((s, d) => {
    return s + parseFloat(d.totalAmount) - parseFloat(d.appliedAmount ?? "0");
  }, 0);

  res.json({
    deposits: deposits.map(d => ({
      id: d.id,
      totalAmount: parseFloat(d.totalAmount),
      appliedAmount: parseFloat(d.appliedAmount ?? "0"),
      available: parseFloat(d.totalAmount) - parseFloat(d.appliedAmount ?? "0"),
      currency: d.currency, paymentDate: d.paymentDate, bankRef: d.bankRef,
    })),
    totalBalance: +totalBalance.toFixed(2),
  });
});

// ─── AR: Bulk payment (knock-off) ──────────────────────────────────────────

router.post("/ar/bulk-payment", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;

  const companyId = req.session.companyId!;
  const userId = req.session.userId!;
  const { customerName, paymentDate, paymentMethod, paymentAccount, bankRef, totalAmount, allocations, notes } = req.body;

  if (!customerName || !paymentDate || !allocations || !Array.isArray(allocations)) {
    res.status(400).json({ error: "customerName, paymentDate, and allocations are required" }); return;
  }
  const arPeriod = await assertPeriodWritable(companyId, paymentDate);
  if (!arPeriod.ok) { res.status(arPeriod.status).json({ error: arPeriod.error }); return; }

  const totalNum = parseFloat(String(totalAmount || 0));
  const allocTotal = (allocations as any[]).reduce((s, a) => s + parseFloat(String(a.amount || 0)), 0);
  const excess = Math.max(0, totalNum - allocTotal);
  const isCash = (paymentMethod || "bank_transfer") === "cash";

  await ensureAccountsSeeded(companyId);
  await ensurePaymentLedgerColumns();
  const selectedLedger = await paymentLedgerForRequest(res, companyId, paymentMethod, paymentAccount);
  if (!selectedLedger) return;

  const [dep2035] = await db.select({ id: accountsTable.id }).from(accountsTable)
    .where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.code, "2035"))).limit(1);
  if (!dep2035) {
    await db.insert(accountsTable).values({
      companyId, code: "2035", name: "Customer Deposits / Advance Receipts",
      type: "liability" as any, subType: "current_liability", isActive: true, isSystem: false,
    });
  }

  const getAcct = async (code: string) => {
    const [a] = await db.select().from(accountsTable)
      .where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.code, code))).limit(1);
    return a ?? null;
  };

  const [cashAcct, arAcct, depositAcct] = await Promise.all([
    Promise.resolve(selectedLedger),
    getAcct("1100"),
    getAcct("2035"),
  ]);

  const [co] = await db.select({ country: companiesTable.country }).from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1);
  const isSgp = isSingaporeCountry(co?.country);

  const processedPayments: Array<{ paymentId: number; invoiceId: number; invNumber: string; amount: number }> = [];

  for (const alloc of allocations as any[]) {
    const invId = parseInt(String(alloc.invoiceId));
    const allocAmt = parseFloat(String(alloc.amount));
    if (isNaN(invId) || allocAmt <= 0.004) continue;

    const [inv] = await db.select().from(invoicesTable)
      .where(and(eq(invoicesTable.id, invId), eq(invoicesTable.companyId, companyId))).limit(1);
    if (!inv || inv.status === "void" || inv.status === "draft") continue;

    const [payment] = await db.insert(invoicePaymentsTable).values({
      companyId, invoiceId: invId, paymentDate,
      amount: allocAmt.toFixed(2),
      reference: bankRef || null,
      paymentMethod: paymentMethod || "bank_transfer",
      paymentAccount: String(selectedLedger.id),
      notes: notes || null,
      createdBy: userId,
    }).returning();

    const allPmts = await db.select({ amount: invoicePaymentsTable.amount })
      .from(invoicePaymentsTable).where(eq(invoicePaymentsTable.invoiceId, invId));
    const paidTotal = allPmts.reduce((s, p) => s + parseFloat(p.amount ?? "0"), 0);
    const invTotal = parseFloat(inv.totalAmount ?? "0");
    let newStatus = inv.status;
    if (paidTotal >= invTotal - 0.005) newStatus = "paid";
    else if (paidTotal > 0.004) newStatus = "partial";
    if (newStatus !== inv.status) {
      await db.update(invoicesTable).set({ status: newStatus }).where(eq(invoicesTable.id, invId));
    }

    processedPayments.push({ paymentId: payment.id, invoiceId: invId, invNumber: inv.invNumber, amount: allocAmt });
  }

  // Create customer deposit record for excess
  let depositRecord: any = null;
  if (excess > 0.004) {
    const [dep] = await db.insert(customerDepositsTable).values({
      companyId, customerName, currency: "SGD",
      totalAmount: excess.toFixed(2), appliedAmount: "0", status: "available",
      paymentDate, paymentMethod: paymentMethod || "bank_transfer",
      bankRef: bankRef || null,
      notes: `Excess from bulk payment${notes ? `: ${notes}` : ""}`,
      createdBy: userId,
    }).returning();
    depositRecord = dep;
  }

  // Post JE
  if (isSgp && cashAcct && arAcct && processedPayments.length > 0) {
    const invNumbers = processedPayments.map(p => p.invNumber).join(", ");
    const ref = bankRef ? ` (Ref: ${bankRef})` : "";

    if (isCash) {
      for (const p of processedPayments) {
        const desc = `Cash receipt — Invoice ${p.invNumber} — ${customerName}${ref}`;
        try {
          const [entry] = await db.insert(journalEntriesTable).values({
            companyId, entryDate: paymentDate, description: desc,
            refType: "invoice_payment", refId: p.paymentId, refNumber: p.invNumber,
            status: "posted", createdBy: userId,
          }).returning();
          await db.insert(journalLinesTable).values([
            { journalEntryId: entry.id, accountId: cashAcct.id, description: desc, debit: p.amount.toFixed(2), credit: "0.00" },
            { journalEntryId: entry.id, accountId: arAcct.id, description: desc, debit: "0.00", credit: p.amount.toFixed(2) },
          ]);
        } catch { }
      }
      if (excess > 0.004 && depositAcct && depositRecord) {
        const desc = `Cash receipt — Customer deposit — ${customerName}${ref}`;
        try {
          const [entry] = await db.insert(journalEntriesTable).values({
            companyId, entryDate: paymentDate, description: desc,
            refType: "customer_deposit", refId: depositRecord.id, refNumber: `DEP-${depositRecord.id}`,
            status: "posted", createdBy: userId,
          }).returning();
          await db.insert(journalLinesTable).values([
            { journalEntryId: entry.id, accountId: cashAcct.id, description: desc, debit: excess.toFixed(2), credit: "0.00" },
            { journalEntryId: entry.id, accountId: depositAcct.id, description: desc, debit: "0.00", credit: excess.toFixed(2) },
          ]);
          await db.update(customerDepositsTable).set({ journalEntryId: entry.id }).where(eq(customerDepositsTable.id, depositRecord.id));
        } catch { }
      }
    } else {
      const desc = `Payment received — ${customerName} — ${invNumbers}${ref}`;
      try {
        const [entry] = await db.insert(journalEntriesTable).values({
          companyId, entryDate: paymentDate, description: desc,
          refType: "invoice_payment", refId: processedPayments[0]?.paymentId ?? 0, refNumber: invNumbers,
          status: "posted", createdBy: userId,
        }).returning();
        const lines: any[] = [
          { journalEntryId: entry.id, accountId: cashAcct.id, description: desc, debit: totalNum.toFixed(2), credit: "0.00" },
        ];
        if (allocTotal > 0.004) {
          lines.push({ journalEntryId: entry.id, accountId: arAcct.id, description: `AR settlement — ${invNumbers}`, debit: "0.00", credit: allocTotal.toFixed(2) });
        }
        if (excess > 0.004 && depositAcct && depositRecord) {
          lines.push({ journalEntryId: entry.id, accountId: depositAcct.id, description: `Customer deposit — ${customerName}`, debit: "0.00", credit: excess.toFixed(2) });
          await db.update(customerDepositsTable).set({ journalEntryId: entry.id }).where(eq(customerDepositsTable.id, depositRecord.id));
        }
        await db.insert(journalLinesTable).values(lines);
      } catch { }
    }
  }

  logAudit({
    req, action: "ar:bulk-payment", entityType: "invoice", entityId: 0,
    entityLabel: `${customerName} — ${processedPayments.length} invoices`,
    details: { totalAmount: totalNum, allocated: allocTotal, excess }
  });

  res.json({
    processed: processedPayments.length,
    totalAllocated: +allocTotal.toFixed(2),
    excess: +excess.toFixed(2),
    depositId: depositRecord?.id ?? null,
    payments: processedPayments,
  });
});

// ─── AR: Apply existing customer credit to invoices ────────────────────────

router.post("/ar/apply-credit", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;

  const companyId = req.session.companyId!;
  const userId = req.session.userId!;
  const { depositId, applyDate, allocations } = req.body;

  if (!depositId || !allocations || !Array.isArray(allocations)) {
    res.status(400).json({ error: "depositId and allocations are required" }); return;
  }

  const [deposit] = await db.select().from(customerDepositsTable)
    .where(and(eq(customerDepositsTable.id, parseInt(String(depositId))), eq(customerDepositsTable.companyId, companyId))).limit(1);
  if (!deposit) { res.status(404).json({ error: "Deposit not found" }); return; }

  const available = parseFloat(deposit.totalAmount) - parseFloat(deposit.appliedAmount ?? "0");
  const applyTotal = (allocations as any[]).reduce((s, a) => s + parseFloat(String(a.amount || 0)), 0);

  if (applyTotal > available + 0.004) {
    res.status(400).json({ error: `Apply amount exceeds available balance of ${available.toFixed(2)}` }); return;
  }

  const date = applyDate || new Date().toISOString().split("T")[0];
  const processedPayments: Array<{ paymentId: number; invoiceId: number; invNumber: string; amount: number }> = [];

  for (const alloc of allocations as any[]) {
    const invId = parseInt(String(alloc.invoiceId));
    const allocAmt = parseFloat(String(alloc.amount));
    if (isNaN(invId) || allocAmt <= 0.004) continue;

    const [inv] = await db.select().from(invoicesTable)
      .where(and(eq(invoicesTable.id, invId), eq(invoicesTable.companyId, companyId))).limit(1);
    if (!inv || inv.status === "void" || inv.status === "draft") continue;

    const [payment] = await db.insert(invoicePaymentsTable).values({
      companyId, invoiceId: invId, paymentDate: date,
      amount: allocAmt.toFixed(2),
      reference: `DEP-${deposit.id}`,
      paymentMethod: "customer_deposit",
      notes: `Applied from customer credit (DEP-${deposit.id})`,
      createdBy: userId,
    }).returning();

    const allPmts = await db.select({ amount: invoicePaymentsTable.amount }).from(invoicePaymentsTable).where(eq(invoicePaymentsTable.invoiceId, invId));
    const paidTotal = allPmts.reduce((s, p) => s + parseFloat(p.amount ?? "0"), 0);
    const invTotal = parseFloat(inv.totalAmount ?? "0");
    let newStatus = inv.status;
    if (paidTotal >= invTotal - 0.005) newStatus = "paid";
    else if (paidTotal > 0.004) newStatus = "partial";
    if (newStatus !== inv.status) {
      await db.update(invoicesTable).set({ status: newStatus }).where(eq(invoicesTable.id, invId));
    }

    processedPayments.push({ paymentId: payment.id, invoiceId: invId, invNumber: inv.invNumber, amount: allocAmt });
  }

  const newApplied = parseFloat(deposit.appliedAmount ?? "0") + applyTotal;
  const newStatus = newApplied >= parseFloat(deposit.totalAmount) - 0.004 ? "exhausted" : "available";
  await db.update(customerDepositsTable)
    .set({ appliedAmount: newApplied.toFixed(2), status: newStatus })
    .where(eq(customerDepositsTable.id, deposit.id));

  // JE: DR 2035 / CR 1100 per invoice
  const [co] = await db.select({ country: companiesTable.country }).from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1);
  if (isSingaporeCountry(co?.country)) {
    await ensureAccountsSeeded(companyId);
    const getAcct = async (code: string) => {
      const [a] = await db.select().from(accountsTable).where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.code, code))).limit(1);
      return a ?? null;
    };
    const [depositAcct, arAcct] = await Promise.all([getAcct("2035"), getAcct("1100")]);
    if (depositAcct && arAcct) {
      for (const p of processedPayments) {
        const desc = `Credit applied — Invoice ${p.invNumber} — ${deposit.customerName} (DEP-${deposit.id})`;
        try {
          const [entry] = await db.insert(journalEntriesTable).values({
            companyId, entryDate: date, description: desc,
            refType: "invoice_payment", refId: p.paymentId, refNumber: p.invNumber,
            status: "posted", createdBy: userId,
          }).returning();
          await db.insert(journalLinesTable).values([
            { journalEntryId: entry.id, accountId: depositAcct.id, description: desc, debit: p.amount.toFixed(2), credit: "0.00" },
            { journalEntryId: entry.id, accountId: arAcct.id, description: desc, debit: "0.00", credit: p.amount.toFixed(2) },
          ]);
        } catch { }
      }
    }
  }

  res.json({ processed: processedPayments.length, totalApplied: +applyTotal.toFixed(2), remainingBalance: +(available - applyTotal).toFixed(2) });
});

// ─── AP: Bulk payment to vendor ────────────────────────────────────────────

router.post("/ap/bulk-payment", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;

  const companyId = req.session.companyId!;
  const userId = req.session.userId!;
  const { vendorName, paymentDate, paymentMethod, paymentAccount, bankRef, totalAmount, allocations, notes } = req.body;

  if (!vendorName || !paymentDate || !allocations || !Array.isArray(allocations)) {
    res.status(400).json({ error: "vendorName, paymentDate, and allocations are required" }); return;
  }
  const apPeriod = await assertPeriodWritable(companyId, paymentDate);
  if (!apPeriod.ok) { res.status(apPeriod.status).json({ error: apPeriod.error }); return; }

  const totalNum = parseFloat(String(totalAmount || 0));
  const isCash = (paymentMethod || "bank_transfer") === "cash";

  await ensureAccountsSeeded(companyId);
  await ensurePaymentLedgerColumns();
  const selectedLedger = await paymentLedgerForRequest(res, companyId, paymentMethod, paymentAccount);
  if (!selectedLedger) return;

  const getAcct = async (code: string) => {
    const [a] = await db.select().from(accountsTable)
      .where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.code, code))).limit(1);
    return a ?? null;
  };

  const [cashAcct, apAcct] = await Promise.all([
    Promise.resolve(selectedLedger),
    getAcct("2000"),
  ]);

  const [co] = await db.select({ country: companiesTable.country })
    .from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1);
  const isSgp = isSingaporeCountry(co?.country);

  const processedPayments: Array<{ paymentId: number; vendorInvoiceId: number; piNumber: string; amount: number }> = [];
  let totalPaid = 0;

  for (const alloc of allocations as any[]) {
    const piId = parseInt(String(alloc.vendorInvoiceId));
    const allocAmt = parseFloat(String(alloc.amount));
    if (isNaN(piId) || allocAmt <= 0.004) continue;

    const [pi] = await db.select().from(vendorInvoicesTable)
      .where(and(eq(vendorInvoicesTable.id, piId), eq(vendorInvoicesTable.companyId, companyId))).limit(1);
    if (!pi || pi.status === "paid") continue;

    const [payment] = await db.insert(vendorPaymentsTable).values({
      companyId, vendorInvoiceId: piId, paymentDate,
      amount: allocAmt.toFixed(2),
      reference: bankRef || null,
      paymentMethod: paymentMethod || "bank_transfer",
      paymentAccount: String(selectedLedger.id),
      notes: notes || null,
      createdBy: userId,
    }).returning();

    const allPmts = await db.select({ amount: vendorPaymentsTable.amount })
      .from(vendorPaymentsTable).where(eq(vendorPaymentsTable.vendorInvoiceId, piId));
    const paidTotal = allPmts.reduce((s, p) => s + parseFloat(p.amount ?? "0"), 0);
    const piTotal = parseFloat(pi.totalAmount ?? "0");
    let newStatus = pi.status;
    if (paidTotal >= piTotal - 0.005 && piTotal > 0) newStatus = "paid";
    else if (paidTotal > 0.004) newStatus = "partial";
    if (newStatus !== pi.status) {
      await db.update(vendorInvoicesTable)
        .set({ paidAmount: paidTotal.toFixed(2), status: newStatus })
        .where(eq(vendorInvoicesTable.id, piId));
    }

    processedPayments.push({ paymentId: payment.id, vendorInvoiceId: piId, piNumber: pi.piNumber, amount: allocAmt });
    totalPaid += allocAmt;
  }

  // Post JE
  if (isSgp && cashAcct && apAcct && processedPayments.length > 0) {
    const piNumbers = processedPayments.map(p => p.piNumber).join(", ");
    const ref = bankRef ? ` (Ref: ${bankRef})` : "";

    if (isCash) {
      for (const p of processedPayments) {
        const desc = `Cash payment — PI ${p.piNumber} — ${vendorName}${ref}`;
        try {
          const [entry] = await db.insert(journalEntriesTable).values({
            companyId, entryDate: paymentDate, description: desc,
            refType: "vendor_payment", refId: p.paymentId, refNumber: p.piNumber,
            status: "posted", createdBy: userId,
          }).returning();
          await db.insert(journalLinesTable).values([
            { journalEntryId: entry.id, accountId: apAcct.id, description: desc, debit: p.amount.toFixed(2), credit: "0.00" },
            { journalEntryId: entry.id, accountId: cashAcct.id, description: desc, debit: "0.00", credit: p.amount.toFixed(2) },
          ]);
        } catch { }
      }
    } else {
      const desc = `Payment to ${vendorName} — ${piNumbers}${ref}`;
      try {
        const [entry] = await db.insert(journalEntriesTable).values({
          companyId, entryDate: paymentDate, description: desc,
          refType: "vendor_payment", refId: processedPayments[0]?.paymentId ?? 0, refNumber: piNumbers,
          status: "posted", createdBy: userId,
        }).returning();
        await db.insert(journalLinesTable).values([
          { journalEntryId: entry.id, accountId: apAcct.id, description: `AP settlement — ${piNumbers}`, debit: totalPaid.toFixed(2), credit: "0.00" },
          { journalEntryId: entry.id, accountId: cashAcct.id, description: desc, debit: "0.00", credit: totalNum.toFixed(2) },
        ]);
      } catch { }
    }
  }

  logAudit({
    req, action: "ap:bulk-payment", entityType: "vendor_invoice", entityId: 0,
    entityLabel: `${vendorName} — ${processedPayments.length} PIs`,
    details: { totalPaid, pis: processedPayments.length }
  });

  res.json({ processed: processedPayments.length, totalPaid: +totalPaid.toFixed(2), payments: processedPayments });
});

// ─── AP: Open vendor invoices for a vendor ─────────────────────────────────

router.get("/ap/vendor-invoices", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  const companyId = req.session.companyId!;
  const vendorName = (req.query.vendorName as string) || "";
  if (!vendorName.trim()) { res.status(400).json({ error: "vendorName required" }); return; }

  const rows = await db.select()
    .from(vendorInvoicesTable)
    .where(and(
      eq(vendorInvoicesTable.companyId, companyId),
      sql`lower(${vendorInvoicesTable.vendorName}) = lower(${vendorName})`,
      sql`${vendorInvoicesTable.status} IN ('pending', 'partial')`,
    ))
    .orderBy(asc(vendorInvoicesTable.piDate), asc(vendorInvoicesTable.id));

  res.json({
    invoices: rows.map(r => ({
      id: r.id, piNumber: r.piNumber, piDate: r.piDate,
      totalAmount: parseFloat(r.totalAmount ?? "0"),
      paidAmount: parseFloat(r.paidAmount ?? "0"),
      outstanding: Math.max(0, parseFloat(r.totalAmount ?? "0") - parseFloat(r.paidAmount ?? "0")),
      currency: r.currency, status: r.status,
    })),
  });
});

// ─── Exchange Rate ────────────────────────────────────────────────────────────

/** GET /exchange-rate?currency=USD&date=2025-04-15
 *  Returns the exchange rate from `currency` to SGD on the given date (or latest). */
router.get("/exchange-rate", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const currency = ((req.query.currency as string) || "SGD").toUpperCase();
  const date = (req.query.date as string) || undefined;
  if (currency === "SGD") { res.json({ currency: "SGD", date: date || "latest", rateSGD: 1, roundedRateSGD: 1 }); return; }
  try {
    const { rate, resolvedDate } = await getExchangeRateInfo(currency, date);
    const rounded = Math.round(rate * 100) / 100;
    const roundedRateSGD = rounded >= 0.01 ? parseFloat(rounded.toFixed(2)) : parseFloat(rate.toFixed(6));
    res.json({
      currency,
      date: resolvedDate || date || "latest",
      rateSGD: parseFloat(rate.toFixed(6)),
      roundedRateSGD,
    });
  } catch (e: any) {
    res.status(502).json({ error: `Could not fetch exchange rate: ${e.message}` });
  }
});

/** POST /exchange-rate/backfill
 *  Auto-fills exchange rates for all existing non-SGD records in the current company
 *  that still have the default rate of 1.000000. */
router.post("/exchange-rate/backfill", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;

  try {
    const companyId = req.session.companyId!;
    await ensureIncomeSchema();
    await ensureExpensesSchema();
    let updated = 0; let failed = 0; const errors: string[] = [];

    // Vendor invoices
    const vis = await db.select({
      id: vendorInvoicesTable.id, currency: vendorInvoicesTable.currency,
      piDate: vendorInvoicesTable.piDate,
      exchangeRate: (vendorInvoicesTable as any).exchangeRate,
    }).from(vendorInvoicesTable).where(eq(vendorInvoicesTable.companyId, companyId));
    for (const vi of vis) {
      if ((vi.currency ?? "SGD") === "SGD") continue;
      if (parseFloat(vi.exchangeRate ?? "1") !== 1.0) continue; // already set
      try {
        const rate = await getExchangeRateToSGD(vi.currency!, vi.piDate || undefined);
        const rounded = Math.round(rate * 100) / 100;
        const finalRate = rounded >= 0.01 ? rounded : rate;
        await db.update(vendorInvoicesTable).set({ exchangeRate: finalRate.toFixed(finalRate >= 0.01 ? 2 : 6) } as any).where(eq(vendorInvoicesTable.id, vi.id));
        updated++;
      } catch (e: any) { failed++; errors.push(`VI #${vi.id}: ${e.message}`); }
    }

    // Sales invoices
    const invs = await db.select({
      id: invoicesTable.id, currency: invoicesTable.currency,
      issueDate: invoicesTable.issueDate,
      exchangeRate: (invoicesTable as any).exchangeRate,
    }).from(invoicesTable).where(eq(invoicesTable.companyId, companyId));
    for (const inv of invs) {
      if ((inv.currency ?? "SGD") === "SGD") continue;
      if (parseFloat(inv.exchangeRate ?? "1") !== 1.0) continue;
      try {
        const rate = await getExchangeRateToSGD(inv.currency!, inv.issueDate || undefined);
        const rounded = Math.round(rate * 100) / 100;
        const finalRate = rounded >= 0.01 ? rounded : rate;
        await db.update(invoicesTable).set({ exchangeRate: finalRate.toFixed(finalRate >= 0.01 ? 2 : 6) } as any).where(eq(invoicesTable.id, inv.id));
        updated++;
      } catch (e: any) { failed++; errors.push(`INV #${inv.id}: ${e.message}`); }
    }

    // Income records
    const incomes = await db.select({
      id: incomeRecordsTable.id, currency: incomeRecordsTable.currency,
      incomeDate: incomeRecordsTable.incomeDate,
      exchangeRate: (incomeRecordsTable as any).exchangeRate,
    }).from(incomeRecordsTable).where(eq(incomeRecordsTable.companyId, companyId));
    for (const inc of incomes) {
      if ((inc.currency ?? "SGD") === "SGD") continue;
      if (parseFloat(inc.exchangeRate ?? "1") !== 1.0) continue;
      try {
        const rate = await getExchangeRateToSGD(inc.currency!, inc.incomeDate || undefined);
        const rounded = Math.round(rate * 100) / 100;
        const finalRate = rounded >= 0.01 ? rounded : rate;
        await db.update(incomeRecordsTable).set({ exchangeRate: finalRate.toFixed(finalRate >= 0.01 ? 2 : 6) } as any).where(eq(incomeRecordsTable.id, inc.id));
        updated++;
      } catch (e: any) { failed++; errors.push(`INC #${inc.id}: ${e.message}`); }
    }

    res.json({ updated, failed, errors: errors.slice(0, 20) });
  } catch (err: any) {
    logServerError(logger, err, { where: "Failed to backfill exchange rates" });
    res.status(500).json({ error: sanitizeErrorMessage(err, "Failed to backfill exchange rates") });
  }
});
