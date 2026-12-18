import { pool } from "@workspace/db";
import { buildIncomeExpenseTransactions, summarizeTransactions } from "../lib/income-expenses.js";

export interface MetricResult {
  value: number;
  currency: string;
  from: string;
  to: string;
  definition: string;
  includedStatuses: string[];
  asOf: string;
  basis: "accrual" | "cash";
  count?: number;
  opening?: number;
  income?: number;
  expenses?: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Get today's date (YYYY-MM-DD) in Asia/Singapore timezone. */
export function todaySingaporeIso(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Resolve a named period ("this_month", "last_month", "this_quarter", "this_fy", "all_time", "custom") in Asia/Singapore time. */
export function resolveMetricPeriodRange(
  period?: string,
  custom?: { from?: string; to?: string },
  now = new Date(),
): { from: string; to: string; label: string } {
  const todaySg = todaySingaporeIso(now);
  const [yStr, mStr] = todaySg.split("-");
  const year = Number(yStr);
  const month = Number(mStr); // 1..12

  const p = String(period || "this_month").toLowerCase().replace(/-/g, "_");
  if (p === "custom" && custom?.from && custom?.to) {
    return {
      from: String(custom.from).slice(0, 10),
      to: String(custom.to).slice(0, 10),
      label: `${String(custom.from).slice(0, 10)} to ${String(custom.to).slice(0, 10)}`,
    };
  }
  if (p === "all_time" || p === "all") {
    return { from: "1970-01-01", to: "2099-12-31", label: "all time" };
  }
  if (p === "last_month") {
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
    const mm = String(prevMonth).padStart(2, "0");
    return {
      from: `${prevYear}-${mm}-01`,
      to: `${prevYear}-${mm}-${String(lastDay).padStart(2, "0")}`,
      label: "last month",
    };
  }
  if (p === "this_quarter") {
    const qStartMonth = Math.floor((month - 1) / 3) * 3 + 1;
    const qEndMonth = qStartMonth + 2;
    const lastDay = new Date(Date.UTC(year, qEndMonth, 0)).getUTCDate();
    return {
      from: `${year}-${String(qStartMonth).padStart(2, "0")}-01`,
      to: `${year}-${String(qEndMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
      label: "this quarter",
    };
  }
  if (p === "this_fy" || p === "this_year" || p === "fy") {
    return {
      from: `${year}-01-01`,
      to: `${year}-12-31`,
      label: "this financial year",
    };
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  return {
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
    label: "this month",
  };
}

export async function metricScope(companyId: number, period: string, custom?: { from?: string; to?: string }, now = new Date()) {
  if (!Number.isSafeInteger(companyId) || companyId <= 0) throw Error("Company required");
  const key = period.replace(/-/g, "_");
  if (!["this_month","last_month","this_quarter","this_year","this_fy","fy","custom","all_time"].includes(key)) throw Error("Unsupported period");
  if (key === "custom" && (!custom?.from || !custom.to)) throw Error("Missing range");
  const range = resolveMetricPeriodRange(key, custom, now);
  const { rows: [company] } = await pool.query(
    `SELECT upper(country) country, upper(to_jsonb(c)->>'base_currency') currency,
       f.start_date, f.end_date
     FROM companies c LEFT JOIN financial_years f ON f.company_id=c.id AND f.status='active'
       AND coalesce(f.is_deleted,0)=0
     WHERE c.id=$1 AND coalesce(c.is_deleted,0)=0 ORDER BY f.start_date DESC LIMIT 1`, [companyId]);
  if (!company?.start_date || !company.end_date) throw Error("Active financial year required");
  const currencies: Record<string,string> = { SG:"SGD", SINGAPORE:"SGD", IN:"INR", INDIA:"INR", MY:"MYR", MALAYSIA:"MYR", US:"USD", GB:"GBP", AU:"AUD" };
  const currency = company.currency || currencies[company.country];
  if (!currency || !/^[A-Z]{3}$/.test(currency)) throw Error("Unknown base currency");
  if (["this_fy","fy","all_time"].includes(key)) {
    range.from = company.start_date;
    range.to = company.end_date;
  }
  for (const date of [range.from,range.to]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date).toISOString().slice(0,10)!==date) throw Error("Invalid date");
  }
  const from = range.from < company.start_date ? company.start_date : range.from;
  const to = range.to > company.end_date ? company.end_date : range.to;
  if (from > to) throw Error("Outside financial year");
  return { companyId, from, to, currency, fyStart: company.start_date as string,
    country: String(company.country || "").trim().toUpperCase() };
}

export type Scope = Omit<Awaited<ReturnType<typeof metricScope>>, "country"> & {
  country?: string;
  viewer: {userId:number;isAdmin:boolean;role:string};
};
const statuses = ["confirmed", "sent", "partial", "paid", "overdue", "posted", "pending"];
function result(s: Scope, value: number, definition: string, includedStatuses = statuses): MetricResult {
  if (!Number.isFinite(value)) throw Error("Invalid amount");
  return { value: round2(value), currency:s.currency, from:s.from, to:s.to, definition,
    includedStatuses, asOf:new Date().toISOString(), basis:"accrual" };
}

// Business dates are inclusive. Only missing dates fall back to the Singapore creation day.
// Some older tenants lack the invoice visibility columns. Only an admin or
// the verified creator may see such rows if privacy cannot be determined.
const visible = `AND ($6 OR (to_jsonb(i)->>'created_by')=$4::text OR
  ($5 AND to_jsonb(i) ? 'is_private' AND NOT coalesce((to_jsonb(i)->>'is_private')::boolean,false)))`;
function viewerParams(s: Scope) {
  return [s.companyId,s.from,s.to,s.viewer?.userId ?? null,s.viewer?.role !== "external",
    !!s.viewer?.isAdmin && s.viewer.role !== "external"];
}
const invoices = `FROM invoices i WHERE i.company_id=$1 AND coalesce(i.is_deleted,0)=0
  AND lower(i.status) NOT IN ('void','cancelled','canceled','draft')
  AND coalesce(nullif(i.issue_date,'')::date,(i.created_at AT TIME ZONE 'Asia/Singapore')::date) BETWEEN $2 AND $3 ${visible}`;
const bills = `FROM vendor_invoices b WHERE b.company_id=$1 AND coalesce(b.is_deleted,0)=0
  AND lower(b.status) NOT IN ('void','cancelled','canceled','draft')
  AND coalesce(nullif(b.pi_date,'')::date,(b.created_at AT TIME ZONE 'Asia/Singapore')::date) BETWEEN $2 AND $3`;

/** Document-based dashboard income uses invoice totals and non-void income entries. */
export async function getTotalIncome(s: Scope) {
  const {rows:[r]} = await pool.query(`SELECT
    coalesce((SELECT sum(i.total_amount) ${invoices}),0) +
    coalesce((SELECT sum(amount) FROM income_records WHERE company_id=$1 AND coalesce(is_deleted,0)=0
      AND lower(coalesce(status,'posted')) <> 'void'
      AND coalesce(nullif(income_date,'')::date,(created_at AT TIME ZONE 'Asia/Singapore')::date) BETWEEN $2 AND $3),0) total`,viewerParams(s));
  return result(s,Number(r.total),"invoice totals excluding drafts, cancellations and voids, plus non-void income entries");
}

export async function getTotalExpenses(s: Scope) {
  const {rows:[r]} = await pool.query(`SELECT
    coalesce((SELECT sum(b.total_amount) ${bills}),0) +
    coalesce((SELECT sum(amount) FROM expenses WHERE company_id=$1 AND coalesce(is_deleted,0)=0
      AND lower(coalesce(status,'posted')) <> 'void'
      AND coalesce(nullif(expense_date,'')::date,(created_at AT TIME ZONE 'Asia/Singapore')::date) BETWEEN $2 AND $3),0) total`,
    [s.companyId,s.from,s.to]);
  return result(s,Number(r.total),"non-void expenses and vendor bills excluding draft, cancelled and void");
}

export async function getNetProfit(s: Scope, income = getTotalIncome(s), expenses = getTotalExpenses(s)) {
  const [inc,exp] = await Promise.all([income,expenses]);
  return {...result(s,inc.value-exp.value,"total income minus total expenses"),income:inc.value,expenses:exp.value};
}

/** Singapore dashboard cards use posted cash/bank movements plus unposted drafts.
 * Keep these separate from invoice-based accrual reports. */
export async function dashboardTotals(s: Scope) {
  if (s.country !== "SG" && s.country !== "SINGAPORE") {
    const income = getTotalIncome(s);
    const expenses = getTotalExpenses(s);
    const [total_income, total_expenses, profit_loss] = await Promise.all([income, expenses, getNetProfit(s, income, expenses)]);
    return { total_income, total_expenses, profit_loss };
  }
  const [transactions, drafts] = await Promise.all([
    buildIncomeExpenseTransactions(s.companyId, s.from, s.to),
    pool.query(`SELECT
      coalesce((SELECT sum(amount) FROM income_records WHERE company_id=$1 AND coalesce(is_deleted,0)=0
        AND lower(status)='draft' AND coalesce(nullif(income_date,'')::date,
        (created_at AT TIME ZONE 'Asia/Singapore')::date) BETWEEN $2 AND $3),0) income,
      coalesce((SELECT sum(amount) FROM expenses WHERE company_id=$1 AND coalesce(is_deleted,0)=0
        AND lower(status)='draft' AND coalesce(nullif(expense_date,'')::date,
        (created_at AT TIME ZONE 'Asia/Singapore')::date) BETWEEN $2 AND $3),0) expenses`,
      [s.companyId, s.from, s.to]),
  ]);
  const posted = summarizeTransactions(transactions);
  const income = round2(posted.totalIncome + Number(drafts.rows[0].income));
  const expenses = round2(posted.totalExpenses + Number(drafts.rows[0].expenses));
  const card = (value: number): MetricResult => ({
    ...result(s, value, "posted cash and bank entries plus drafts", ["posted", "draft"]), basis: "cash",
  });
  return { total_income: card(income), total_expenses: card(expenses),
    profit_loss: { ...card(income - expenses), income, expenses } };
}

async function opening(s: Scope, kind: "customer"|"vendor") {
  if (s.from !== s.fyStart) return 0;
  const {rows:[r]} = await pool.query(`SELECT coalesce(sum(o.amount),0) total FROM ${kind}_opening_balances o
    JOIN financial_years f ON f.id=o.financial_year_id AND f.company_id=o.company_id
    WHERE o.company_id=$1 AND f.start_date=$2 AND coalesce(o.is_deleted,0)=0`,[s.companyId,s.from]);
  return Number(r.total);
}

export async function getOutstandingReceivables(s: Scope, overdueOnly = false) {
  const {rows:[r]} = await pool.query(`SELECT coalesce(sum(greatest(0,i.total_amount -
    coalesce((SELECT sum(p.amount) FROM invoice_payments p WHERE p.invoice_id=i.id AND p.company_id=i.company_id),0))),0) total
    ${invoices} AND lower(i.status)<>'paid' ${overdueOnly ? `AND (nullif(i.delivery_date,'')::date < (now() AT TIME ZONE 'Asia/Singapore')::date OR i.status='overdue')` : ''}`,viewerParams(s));
  if (overdueOnly) return result(s,Number(r.total),"open invoices past delivery date or marked overdue, less payments",statuses.filter(x=>x!=="paid"));
  const {rows:[credits]} = await pool.query(`SELECT coalesce(sum(i.total_amount),0) total
    FROM credit_notes i WHERE i.company_id=$1 AND i.status='confirmed' AND coalesce(i.is_deleted,0)=0
    AND coalesce(nullif(i.issue_date,'')::date,(i.created_at AT TIME ZONE 'Asia/Singapore')::date)
    BETWEEN $2 AND $3 ${visible}`,viewerParams(s));
  const carry = await opening(s,"customer");
  return {...result(s,Number(r.total)-Number(credits.total)+carry,"open invoices less payments and confirmed credits, plus applicable opening balances",
    statuses.filter(x=>x!=="paid")),opening:carry};
}

export async function getOutstandingPayables(s: Scope) {
  const {rows:[r]} = await pool.query(`SELECT coalesce(sum(greatest(0,b.total_amount-coalesce(b.paid_amount,0))),0) total
    ${bills} AND lower(b.status)<>'paid'`,[s.companyId,s.from,s.to]);
  const carry = await opening(s,"vendor");
  return {...result(s,Number(r.total)+carry,"open vendor bills less payments plus applicable opening balances",
    statuses.filter(x=>x!=="paid")),opening:carry};
}

export async function getCashBalance(s: Scope): Promise<MetricResult> {
  const {rows:[r]} = await pool.query(`SELECT coalesce(sum(coalesce(l.debit,0)-coalesce(l.credit,0)),0) total
    FROM journal_entries j JOIN journal_lines l ON l.journal_entry_id=j.id
    JOIN accounts a ON a.id=l.account_id AND a.company_id=j.company_id
    WHERE j.company_id=$1 AND j.status='posted' AND j.entry_date::date BETWEEN $2 AND $3
      AND coalesce(j.is_deleted,0)=0 AND coalesce(l.is_deleted,0)=0 AND coalesce(a.is_deleted,0)=0
      AND a.type='asset' AND (a.name ILIKE '%bank%' OR a.name ILIKE '%cash%' OR a.sub_type IN ('bank','cash'))`,
    [s.companyId,s.fyStart,s.to]);
  return {...result(s,Number(r.total),"posted cash and bank asset balances through the end date",["posted"]),basis:"cash"};
}

async function invoiceTax(s:Scope) {
  const {rows:[r]} = await pool.query(`SELECT
    coalesce((SELECT sum(i.total_amount-i.subtotal+coalesce(i.discount_amount,0)) ${invoices}),0) -
    coalesce((SELECT sum(b.gst_amount) ${bills}),0) total`,viewerParams(s));
  return result(s,Number(r.total),"invoice tax less recorded vendor bill GST");
}

async function payroll(s:Scope) {
  const {rows:[r]} = await pool.query(`SELECT coalesce(sum(gross_pay),0) gross, coalesce(sum(net_pay),0) net, count(*)::int cnt
    FROM payroll_records WHERE company_id=$1 AND coalesce(is_deleted,0)=0
    AND (pay_period_end AT TIME ZONE 'Asia/Singapore')::date BETWEEN $2 AND $3`,[s.companyId,s.from,s.to]);
  return {...result(s,Number(r.gross),"gross pay by pay period end",["non-deleted"]),netPay:round2(Number(r.net)),count:r.cnt};
}

export const metricFunctions = {
  overdue_invoices:(s:Scope)=>getOutstandingReceivables(s,true), gst_payable:invoiceTax, payroll_total:payroll,
  total_income:getTotalIncome, total_expenses:getTotalExpenses, profit_loss:getNetProfit,
  receivables_outstanding:getOutstandingReceivables, payables_outstanding:getOutstandingPayables, cash_balance:getCashBalance,
};
