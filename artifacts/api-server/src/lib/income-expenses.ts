/**
 * Income & Expenses — derived only from posted journal entries.
 * Includes only actual Cash/Bank ledger movements across all posting sources.
 * Gross receipts/payments include GST; non-cash accruals never become report rows.
 */
import { db, accountsTable, journalEntriesTable, journalLinesTable } from "@workspace/db";
import { and, asc, eq, sql } from "drizzle-orm";
import { cashBankMethods, projectCashBankTransactions } from "./income-expense-cash-lines.js";

export type IeTxnType = "income" | "expense";
export type IePaymentMethod = "cash" | "bank" | "accrual" | "mixed";

export interface IeTransaction {
  id: string;
  journalEntryId: number;
  entryDate: string;
  reference: string;
  description: string;
  sourceModule: string;
  party: string;
  category: string;
  categoryCode: string;
  transactionType: IeTxnType;
  paymentMethod: IePaymentMethod;
  accountCode: string;
  accountName: string;
  incomeAmount: number;
  expenseAmount: number;
  netAmount: number;
  status: string;
  refType: string;
  refId: number | null;
}

export interface IeCategoryBucket {
  code: string;
  name: string;
  category: string;
  amount: number;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

async function loadPostedEntries(companyId: number, fromDate: string | null, toDate: string | null) {
  return db
    .select({
      id: journalEntriesTable.id,
      entryDate: journalEntriesTable.entryDate,
      description: journalEntriesTable.description,
      refType: journalEntriesTable.refType,
      refId: journalEntriesTable.refId,
      refNumber: journalEntriesTable.refNumber,
      status: journalEntriesTable.status,
    })
    .from(journalEntriesTable)
    .where(
      and(
        eq(journalEntriesTable.companyId, companyId),
        eq(journalEntriesTable.status, "posted"),
        sql`${journalEntriesTable.reversalOfId} IS NULL`,
        sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
        sql`COALESCE(${journalEntriesTable.refType}, '') NOT IN ('fy_opening', 'ledger_ob_adjust')`,
        ...(fromDate ? [sql`${journalEntriesTable.entryDate} >= ${fromDate}`] : []),
        ...(toDate ? [sql`${journalEntriesTable.entryDate} <= ${toDate}`] : []),
      ),
    )
    .orderBy(asc(journalEntriesTable.entryDate), asc(journalEntriesTable.id));
}

async function loadAccounts(companyId: number) {
  const rows = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.companyId, companyId));
  const byId = new Map(rows.map((a) => [a.id, a]));
  const byCode = new Map(rows.map((a) => [a.code, a]));
  return { rows, byId, byCode };
}

export async function buildIncomeExpenseTransactions(
  companyId: number,
  fromDate: string | null,
  toDate: string | null,
  filters?: {
    type?: "income" | "expense" | "all";
    category?: string;
    paymentMethod?: string;
    sourceModule?: string;
    search?: string;
  },
): Promise<IeTransaction[]> {
  const { rows: accounts } = await loadAccounts(companyId);
  const entries = await loadPostedEntries(companyId, fromDate, toDate);
  if (entries.length === 0) return [];

  const entryIds = entries.map((e) => e.id);
  const allLines = await db
    .select()
    .from(journalLinesTable)
    .where(sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${entryIds.join(",")}]::int[]`)})`);

  const out = projectCashBankTransactions(entries, allLines, accounts);

  const f = filters || {};
  return out.filter((r) => {
    if (f.type && f.type !== "all" && r.transactionType !== f.type) return false;
    if (f.category && f.category !== "all" && r.category !== f.category) return false;
    if (f.paymentMethod && f.paymentMethod !== "all" && r.paymentMethod !== f.paymentMethod) return false;
    if (f.sourceModule && f.sourceModule !== "all" && r.sourceModule !== f.sourceModule) return false;
    if (f.search) {
      const q = f.search.toLowerCase();
      const hay = `${r.reference} ${r.description} ${r.party} ${r.accountName} ${r.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export async function buildCashBankFlows(
  companyId: number,
  fromDate: string | null,
  toDate: string | null,
  transactions?: IeTransaction[],
): Promise<{
  cashReceived: number;
  bankReceived: number;
  cashPayments: number;
  bankPayments: number;
  openingBalance: number;
  closingBalance: number;
}> {
  const { rows: accounts } = await loadAccounts(companyId);
  const ids = [...cashBankMethods(accounts).keys()];
  let openingBalance = 0;
  if (ids.length) {
    const openingEntries = await db.select({ id: journalEntriesTable.id }).from(journalEntriesTable).where(and(
      eq(journalEntriesTable.companyId, companyId), eq(journalEntriesTable.status, "posted"),
      sql`${journalEntriesTable.reversalOfId} IS NULL`, sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
      sql`(${fromDate ? sql`${journalEntriesTable.entryDate} < ${fromDate}` : sql`FALSE`}
        OR (COALESCE(${journalEntriesTable.refType}, '') IN ('fy_opening', 'ledger_ob_adjust')
          ${toDate ? sql`AND ${journalEntriesTable.entryDate} <= ${toDate}` : sql``}))`,
    ));
    if (openingEntries.length) {
      const lines = await db.select().from(journalLinesTable).where(and(
        sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${openingEntries.map((entry) => entry.id).join(",")}]::int[]`)})`,
        sql`${journalLinesTable.accountId} = ANY(${sql.raw(`ARRAY[${ids.join(",")}]::int[]`)})`,
      ));
      for (const line of lines) openingBalance += (Number(line.debit) || 0) - (Number(line.credit) || 0);
    }
  }
  const txns = transactions ?? await buildIncomeExpenseTransactions(companyId, fromDate, toDate);
  const sum = (method: string, field: "incomeAmount" | "expenseAmount") => round2(txns.filter((row) => row.paymentMethod === method).reduce((total, row) => total + row[field], 0));
  const cashReceived = sum("cash", "incomeAmount"), bankReceived = sum("bank", "incomeAmount");
  const cashPayments = sum("cash", "expenseAmount"), bankPayments = sum("bank", "expenseAmount");
  return { cashReceived, bankReceived, cashPayments, bankPayments, openingBalance: round2(openingBalance),
    closingBalance: round2(openingBalance + cashReceived + bankReceived - cashPayments - bankPayments) };
}

export function summarizeTransactions(txns: IeTransaction[]) {
  const totalIncome = round2(txns.filter((t) => t.transactionType === "income").reduce((s, t) => s + t.incomeAmount, 0));
  const totalExpenses = round2(txns.filter((t) => t.transactionType === "expense").reduce((s, t) => s + t.expenseAmount, 0));
  const netProfit = round2(totalIncome - totalExpenses);

  const incomeByCategory = new Map<string, number>();
  const expenseByCategory = new Map<string, number>();
  const incomeAccounts = new Map<string, IeCategoryBucket>();
  const expenseAccounts = new Map<string, IeCategoryBucket>();

  for (const t of txns) {
    if (t.transactionType === "income") {
      incomeByCategory.set(t.category, round2((incomeByCategory.get(t.category) || 0) + t.incomeAmount));
      const key = t.accountCode;
      const cur = incomeAccounts.get(key) || { code: t.accountCode, name: t.accountName, category: t.category, amount: 0 };
      cur.amount = round2(cur.amount + t.incomeAmount);
      incomeAccounts.set(key, cur);
    } else {
      expenseByCategory.set(t.category, round2((expenseByCategory.get(t.category) || 0) + t.expenseAmount));
      const key = t.accountCode;
      const cur = expenseAccounts.get(key) || { code: t.accountCode, name: t.accountName, category: t.category, amount: 0 };
      cur.amount = round2(cur.amount + t.expenseAmount);
      expenseAccounts.set(key, cur);
    }
  }

  // Monthly series
  const monthly = new Map<string, { income: number; expense: number }>();
  for (const t of txns) {
    const m = t.entryDate.slice(0, 7);
    const cur = monthly.get(m) || { income: 0, expense: 0 };
    if (t.transactionType === "income") cur.income = round2(cur.income + t.incomeAmount);
    else cur.expense = round2(cur.expense + t.expenseAmount);
    monthly.set(m, cur);
  }
  const monthlySeries = [...monthly.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({
      month,
      income: v.income,
      expense: v.expense,
      net: round2(v.income - v.expense),
    }));

  const paymentBreakdown = {
    cashIncome: round2(txns.filter((t) => t.transactionType === "income" && t.paymentMethod === "cash").reduce((s, t) => s + t.incomeAmount, 0)),
    bankIncome: round2(txns.filter((t) => t.transactionType === "income" && t.paymentMethod === "bank").reduce((s, t) => s + t.incomeAmount, 0)),
    accrualIncome: round2(txns.filter((t) => t.transactionType === "income" && (t.paymentMethod === "accrual" || t.paymentMethod === "mixed")).reduce((s, t) => s + t.incomeAmount, 0)),
    cashExpense: round2(txns.filter((t) => t.transactionType === "expense" && t.paymentMethod === "cash").reduce((s, t) => s + t.expenseAmount, 0)),
    bankExpense: round2(txns.filter((t) => t.transactionType === "expense" && t.paymentMethod === "bank").reduce((s, t) => s + t.expenseAmount, 0)),
    accrualExpense: round2(txns.filter((t) => t.transactionType === "expense" && (t.paymentMethod === "accrual" || t.paymentMethod === "mixed")).reduce((s, t) => s + t.expenseAmount, 0)),
  };

  return {
    totalIncome,
    totalExpenses,
    netProfit,
    incomeByCategory: [...incomeByCategory.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
    expenseByCategory: [...expenseByCategory.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
    incomeAccounts: [...incomeAccounts.values()].filter((a) => Math.abs(a.amount) > 0.004).sort((a, b) => b.amount - a.amount),
    expenseAccounts: [...expenseAccounts.values()].filter((a) => Math.abs(a.amount) > 0.004).sort((a, b) => b.amount - a.amount),
    monthlySeries,
    paymentBreakdown,
    sources: [...new Set(txns.map((t) => t.sourceModule))].sort(),
    categories: [...new Set(txns.map((t) => t.category))].sort(),
  };
}
