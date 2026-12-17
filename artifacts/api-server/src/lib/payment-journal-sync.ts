import { db, journalEntriesTable, journalLinesTable } from "@workspace/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { assertPeriodWritable } from "./financial-year.js";
import { vendorInvoiceJournalLinesMatch, type VendorJournalLine } from "./vendor-invoice-journal-lines.js";

export async function syncPaymentJournal(input: {
  companyId: number; refType: string; refId: number; refNumber: string;
  entryDate: string; description: string; userId: number; lines: VendorJournalLine[];
}) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${input.companyId}::integer, hashtext(${`${input.refType}:${input.refId}`}))`);
    const entries = await tx.select().from(journalEntriesTable).where(and(
      eq(journalEntriesTable.companyId, input.companyId), eq(journalEntriesTable.refType, input.refType), eq(journalEntriesTable.refId, input.refId),
      sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`, sql`${journalEntriesTable.reversalOfId} IS NULL`, eq(journalEntriesTable.status, "posted"),
    ));
    const existing = entries[0];
    const lines = existing ? await tx.select().from(journalLinesTable).where(eq(journalLinesTable.journalEntryId, existing.id)) : [];
    if (entries.length === 1 && existing.entryDate === input.entryDate && existing.description === input.description
      && existing.refNumber === input.refNumber && vendorInvoiceJournalLinesMatch(lines, input.lines)) return existing.id;
    for (const date of new Set([input.entryDate, ...entries.map((entry) => entry.entryDate)])) {
      const period = await assertPeriodWritable(input.companyId, date);
      if (!period.ok) throw new Error(period.error);
    }
    const values = { companyId: input.companyId, refType: input.refType, refId: input.refId, refNumber: input.refNumber, entryDate: input.entryDate, description: input.description, status: "posted" };
    let id = existing?.id;
    if (existing) {
      await tx.update(journalEntriesTable).set(values).where(eq(journalEntriesTable.id, id));
      await tx.delete(journalLinesTable).where(eq(journalLinesTable.journalEntryId, id));
    } else {
      const [created] = await tx.insert(journalEntriesTable).values({ ...values, createdBy: input.userId }).returning(); id = created.id;
    }
    await tx.insert(journalLinesTable).values(input.lines.map((line) => ({ ...line, journalEntryId: id!, description: input.description })));
    if (entries.length > 1) await tx.update(journalEntriesTable).set({ isDeleted: 1, status: "reversed" }).where(inArray(journalEntriesTable.id, entries.slice(1).map((entry) => entry.id)));
    return id!;
  });
}
