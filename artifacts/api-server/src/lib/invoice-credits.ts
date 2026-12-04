import { db, creditNotesTable, invoicesTable, invoicePaymentsTable } from "@workspace/db";
import { and, eq, inArray, sql } from "drizzle-orm";

function normInvKey(invNumber: string | null | undefined): string {
  return String(invNumber || "").trim().toUpperCase();
}

/**
 * Returns total confirmed, non-deleted Credit Note amounts keyed by uppercase trimmed `refInvNumber`.
 */
export async function getCreditNoteTotalsByInvoice(
  companyId: number | undefined,
  invNumbers: string[],
): Promise<Record<string, number>> {
  const keys = Array.from(new Set(invNumbers.map(normInvKey).filter(Boolean)));
  if (keys.length === 0) return {};

  const conditions = [
    eq(creditNotesTable.status, "confirmed"),
    sql`COALESCE(${creditNotesTable.isDeleted}, 0) = 0`,
    sql`UPPER(TRIM(COALESCE(${creditNotesTable.refInvNumber}, ''))) IN (${sql.join(keys.map((k) => sql`${k}`), sql`, `)})`,
  ];
  if (companyId) conditions.push(eq(creditNotesTable.companyId, companyId));

  const rows = await db
    .select({
      refInvNumber: creditNotesTable.refInvNumber,
      totalAmount: creditNotesTable.totalAmount,
    })
    .from(creditNotesTable)
    .where(and(...conditions));

  const map: Record<string, number> = {};
  for (const r of rows) {
    const key = normInvKey(r.refInvNumber);
    if (!key) continue;
    map[key] = (map[key] ?? 0) + (parseFloat(String(r.totalAmount ?? "0")) || 0);
  }
  return map;
}

export async function getCreditNoteTotalForInvoice(
  companyId: number,
  invNumber: string,
): Promise<number> {
  const key = normInvKey(invNumber);
  if (!key) return 0;
  const map = await getCreditNoteTotalsByInvoice(companyId, [key]);
  return map[key] ?? 0;
}

export async function recomputeInvoiceStatusWithCredits(invoiceId: number): Promise<void> {
  const [inv] = await db.select().from(invoicesTable).where(eq(invoicesTable.id, invoiceId));
  if (!inv || inv.status === "void" || inv.status === "draft" || inv.status === "cancelled") return;

  const payments = await db
    .select()
    .from(invoicePaymentsTable)
    .where(eq(invoicePaymentsTable.invoiceId, invoiceId));
  const paidAmount = payments.reduce((s, p) => s + parseFloat(p.amount ?? "0"), 0);
  const creditNoteAmount = await getCreditNoteTotalForInvoice(inv.companyId, inv.invNumber);
  const totalAmount = parseFloat(inv.totalAmount ?? "0");
  const settledAmount = paidAmount + creditNoteAmount;

  let newStatus: string;
  if (totalAmount > 0 && settledAmount >= totalAmount - 0.005) newStatus = "paid";
  else if (settledAmount > 0.004) newStatus = "partial";
  else newStatus = inv.status === "sent" ? "sent" : "confirmed";

  if (newStatus !== inv.status) {
    await db.update(invoicesTable).set({ status: newStatus }).where(eq(invoicesTable.id, invoiceId));
  }
}

export async function syncInvoiceStatusByRefInvNumber(
  companyId: number,
  refInvNumber: string | null | undefined,
): Promise<void> {
  const key = normInvKey(refInvNumber);
  if (!key) return;
  const [inv] = await db
    .select({ id: invoicesTable.id })
    .from(invoicesTable)
    .where(
      and(
        eq(invoicesTable.companyId, companyId),
        sql`COALESCE(${invoicesTable.isDeleted}, 0) = 0`,
        sql`UPPER(TRIM(${invoicesTable.invNumber})) = ${key}`,
      ),
    );
  if (inv) {
    await recomputeInvoiceStatusWithCredits(inv.id);
  }
}
