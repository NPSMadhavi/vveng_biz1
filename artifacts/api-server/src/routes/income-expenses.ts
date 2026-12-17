import { Router, type IRouter } from "express";
import { ensureAccountsSeeded } from "../lib/accounts-seed.js";
import { isSingaporeCountry } from "../lib/singapore.js";
import { db, companiesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  buildCashBankFlows,
  buildIncomeExpenseTransactions,
  summarizeTransactions,
} from "../lib/income-expenses.js";
import { hideJournalsForDeletedSources } from "../lib/journal-entry-remove.js";

const router: IRouter = Router();

function requireAuth(req: any, res: any): boolean {
  if (!req.session.userId) {
    res.status(401).json({ error: "Not authenticated" });
    return false;
  }
  return true;
}

function requireCompany(req: any, res: any): boolean {
  if (!req.session.companyId) {
    res.status(400).json({ error: "No company selected" });
    return false;
  }
  return true;
}

async function requireSingapore(req: any, res: any): Promise<boolean> {
  const companyId = req.session.companyId!;
  const [co] = await db
    .select({ country: companiesTable.country })
    .from(companiesTable)
    .where(eq(companiesTable.id, companyId))
    .limit(1);
  if (!isSingaporeCountry(co?.country)) {
    res.status(403).json({ error: "Income & Expenses is available for Singapore companies only." });
    return false;
  }
  return true;
}

function periodDates(req: any): { from: string | null; to: string | null } {
  return {
    from: (req.query.from as string) || null,
    to: (req.query.to as string) || null,
  };
}

async function prepare(companyId: number) {
  await ensureAccountsSeeded(companyId);
  await hideJournalsForDeletedSources(companyId).catch(() => undefined);
}

/** GET /api/income-expenses/dashboard */
router.get("/income-expenses/dashboard", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const { from, to } = periodDates(req);
  await prepare(companyId);

  const txns = await buildIncomeExpenseTransactions(companyId, from, to);
  const summary = summarizeTransactions(txns);
  const cashBank = await buildCashBankFlows(companyId, from, to, txns);

  // Previous period comparison (same length before `from`)
  let previous: { totalIncome: number; totalExpenses: number; netProfit: number } | null = null;
  if (from && to) {
    const fromD = new Date(from + "T00:00:00");
    const toD = new Date(to + "T00:00:00");
    const days = Math.max(1, Math.round((toD.getTime() - fromD.getTime()) / 86400000) + 1);
    const prevTo = new Date(fromD);
    prevTo.setDate(prevTo.getDate() - 1);
    const prevFrom = new Date(prevTo);
    prevFrom.setDate(prevFrom.getDate() - days + 1);
    const pf = prevFrom.toISOString().slice(0, 10);
    const pt = prevTo.toISOString().slice(0, 10);
    const prevTxns = await buildIncomeExpenseTransactions(companyId, pf, pt);
    const prevSum = summarizeTransactions(prevTxns);
    previous = {
      totalIncome: prevSum.totalIncome,
      totalExpenses: prevSum.totalExpenses,
      netProfit: prevSum.netProfit,
      period: { from: pf, to: pt },
    } as any;
  }

  res.json({
    currency: "SGD",
    period: { from, to },
    totalIncome: summary.totalIncome,
    totalExpenses: summary.totalExpenses,
    netProfit: summary.netProfit,
    ...cashBank,
    monthlySeries: summary.monthlySeries,
    incomeByCategory: summary.incomeByCategory,
    expenseByCategory: summary.expenseByCategory,
    incomeAccounts: summary.incomeAccounts,
    expenseAccounts: summary.expenseAccounts,
    paymentBreakdown: summary.paymentBreakdown,
    previous,
    transactionCount: txns.length,
  });
});

/** GET /api/income-expenses/transactions */
router.get("/income-expenses/transactions", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const { from, to } = periodDates(req);
  await prepare(companyId);

  const txns = await buildIncomeExpenseTransactions(companyId, from, to, {
    type: (req.query.type as any) || "all",
    category: (req.query.category as string) || "all",
    paymentMethod: (req.query.paymentMethod as string) || "all",
    sourceModule: (req.query.sourceModule as string) || "all",
    search: (req.query.search as string) || "",
  });

  const summary = summarizeTransactions(txns);
  res.json({
    currency: "SGD",
    period: { from, to },
    transactions: txns,
    totals: {
      totalIncome: summary.totalIncome,
      totalExpenses: summary.totalExpenses,
      netProfit: summary.netProfit,
    },
    filters: {
      sources: summary.sources,
      categories: summary.categories,
    },
  });
});

/** GET /api/income-expenses/summary — category + monthly for reports */
router.get("/income-expenses/summary", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const companyId = req.session.companyId!;
  const { from, to } = periodDates(req);
  await prepare(companyId);

  const txns = await buildIncomeExpenseTransactions(companyId, from, to);
  const summary = summarizeTransactions(txns);
  const cashBank = await buildCashBankFlows(companyId, from, to, txns);

  res.json({
    currency: "SGD",
    period: { from, to },
    ...summary,
    cashBank,
  });
});

export default router;
