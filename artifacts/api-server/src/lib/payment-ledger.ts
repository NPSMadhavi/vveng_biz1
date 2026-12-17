import { db, pool, companyDbContext, accountsTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { choosePaymentLedger } from "./payment-ledger-choice.js";

const healed = new WeakSet<object>();
export async function ensurePaymentLedgerColumns() {
  const current = companyDbContext.getStore() ?? pool;
  if (healed.has(current)) return;
  for (const table of ["invoice_payments", "vendor_payments", "income_records", "expenses"]) {
    await pool.query(`ALTER TABLE IF EXISTS ${table} ADD COLUMN IF NOT EXISTS payment_account text`);
  }
  healed.add(current);
}

export async function resolvePaymentLedger(companyId: number, method?: string | null, selection?: string | number | null) {
  const accounts = await db.select().from(accountsTable).where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.isActive, true)));
  return choosePaymentLedger(accounts, method, selection);
}

/** Validate before saving a payment, with a useful client error for a mismatched ledger. */
export async function paymentLedgerForRequest(res: any, companyId: number, method?: string | null, selection?: string | number | null) {
  try { return await resolvePaymentLedger(companyId, method, selection); }
  catch (error: any) { res.status(400).json({ error: error.message }); return null; }
}
