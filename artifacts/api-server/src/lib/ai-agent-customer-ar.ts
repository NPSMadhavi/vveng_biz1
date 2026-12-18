/**
 * Customer-level receivables — same rules as GET /accounting/ar-aging
 * so Veda numbers match the AR aging report.
 */
import { pool } from "@workspace/db";

export type CustomerArBucket = {
  customerName: string;
  salesPerson?: string;
  current: number;
  b1_30: number;
  b31_60: number;
  b61_90: number;
  b91plus: number;
  total: number;
  invoices: Array<{
    id: number;
    invNumber: string | null;
    issueDate: string | null;
    amount: number;
    daysPastDue: number;
    salesPerson?: string;
  }>;
};

function termsDays(pt: string | null): number {
  const s = (pt ?? "").toLowerCase();
  if (s.includes("cod") || s.includes("advance")) return 0;
  if (s.includes("7")) return 7;
  if (s.includes("14")) return 14;
  return 30;
}

/** Shared AR aging by customer for a company (optional name filter). */
export async function computeCustomerReceivables(
  companyId: number,
  opts?: { asOf?: string; customerName?: string },
): Promise<{ asOf: string; customers: CustomerArBucket[]; totals: Omit<CustomerArBucket, "customerName" | "salesPerson" | "invoices"> }> {
  const asOf = opts?.asOf || new Date().toISOString().split("T")[0];
  const asOfMs = new Date(asOf + "T00:00:00").getTime();

  const params: any[] = [companyId, asOf];
  let nameFilter = "";
  if (opts?.customerName) {
    params.push(`%${opts.customerName.trim().toLowerCase()}%`);
    nameFilter = ` AND LOWER(COALESCE(customer_name, '')) LIKE $${params.length}`;
  }

  const { rows } = await pool.query(
    `SELECT id, inv_number, customer_name, issue_date, total_amount -
       COALESCE((SELECT SUM(p.amount) FROM invoice_payments p WHERE p.invoice_id=invoices.id
         AND p.company_id=invoices.company_id AND p.payment_date <= $2),0) AS total_amount,
       status, payment_terms, sales_person
     FROM invoices
     WHERE company_id = $1
       AND COALESCE(is_deleted, 0) = 0
       AND status NOT IN ('draft', 'void', 'cancelled', 'paid')
       AND COALESCE(issue_date, to_char(created_at::date, 'YYYY-MM-DD')) <= $2
       ${nameFilter}`,
    params,
  );

  const byCustomer: Record<string, CustomerArBucket> = Object.create(null);
  for (const inv of rows) {
    const name = inv.customer_name || "Unknown";
    const amount = parseFloat(inv.total_amount ?? "0");
    const dueMs = new Date((inv.issue_date || asOf) + "T00:00:00").getTime() + termsDays(inv.payment_terms) * 86_400_000;
    const days = Math.floor((asOfMs - dueMs) / 86_400_000);
    const sp = inv.sales_person || undefined;
    if (!byCustomer[name]) {
      byCustomer[name] = { customerName: name, salesPerson: sp, current: 0, b1_30: 0, b31_60: 0, b61_90: 0, b91plus: 0, total: 0, invoices: [] };
    }
    if (!byCustomer[name].salesPerson && sp) byCustomer[name].salesPerson = sp;
    if (days <= 0) byCustomer[name].current += amount;
    else if (days <= 30) byCustomer[name].b1_30 += amount;
    else if (days <= 60) byCustomer[name].b31_60 += amount;
    else if (days <= 90) byCustomer[name].b61_90 += amount;
    else byCustomer[name].b91plus += amount;
    byCustomer[name].total += amount;
    byCustomer[name].invoices.push({
      id: inv.id,
      invNumber: inv.inv_number,
      issueDate: inv.issue_date,
      amount,
      daysPastDue: days,
      salesPerson: sp,
    });
  }

  const credits = await pool.query(
    `SELECT customer_name, SUM(total_amount) AS amount FROM credit_notes
     WHERE company_id=$1 AND status='confirmed' AND COALESCE(is_deleted,0)=0
       AND COALESCE(NULLIF(issue_date,''),created_at::date::text) <= $2 ${nameFilter}
     GROUP BY customer_name`, params);
  for (const credit of credits.rows) {
    const name = Object.keys(byCustomer).find(n => n.trim().toLowerCase() === credit.customer_name.trim().toLowerCase())
      ?? credit.customer_name;
    const bucket = byCustomer[name] ??= { customerName: name, current: 0, b1_30: 0, b31_60: 0, b61_90: 0, b91plus: 0, total: 0, invoices: [] };
    bucket.current -= Number(credit.amount);
    bucket.total -= Number(credit.amount);
  }
  const customers = Object.values(byCustomer)
    .sort((a, b) => b.total - a.total)
    .map((c) => ({
      ...c,
      current: +c.current.toFixed(2),
      b1_30: +c.b1_30.toFixed(2),
      b31_60: +c.b31_60.toFixed(2),
      b61_90: +c.b61_90.toFixed(2),
      b91plus: +c.b91plus.toFixed(2),
      total: +c.total.toFixed(2),
    }));

  const totals = customers.reduce(
    (s, c) => ({
      current: s.current + c.current,
      b1_30: s.b1_30 + c.b1_30,
      b31_60: s.b31_60 + c.b31_60,
      b61_90: s.b61_90 + c.b61_90,
      b91plus: s.b91plus + c.b91plus,
      total: s.total + c.total,
    }),
    { current: 0, b1_30: 0, b31_60: 0, b61_90: 0, b91plus: 0, total: 0 },
  );

  return {
    asOf,
    customers,
    totals: {
      current: +totals.current.toFixed(2),
      b1_30: +totals.b1_30.toFixed(2),
      b31_60: +totals.b31_60.toFixed(2),
      b61_90: +totals.b61_90.toFixed(2),
      b91plus: +totals.b91plus.toFixed(2),
      total: +totals.total.toFixed(2),
    },
  };
}

/** "What does X owe?" — best single-customer match. */
export async function customerReceivablesForName(companyId: number, customerName: string, asOf?: string) {
  const report = await computeCustomerReceivables(companyId, { asOf, customerName });
  if (report.customers.length === 0) {
    return { found: false as const, asOf: report.asOf, query: customerName, spoken: `I couldn't find open receivables for ${customerName}.` };
  }
  // Prefer exact (case-insensitive) then first ranked
  const exact = report.customers.find((c) => c.customerName.toLowerCase() === customerName.trim().toLowerCase());
  const hit = exact || report.customers[0];
  const spoken = `${hit.customerName} owes SGD ${hit.total.toFixed(2)}`;
  return { found: true as const, asOf: report.asOf, query: customerName, customer: hit, spoken };
}
