import { db, accountsTable, creditNotesTable, journalEntriesTable, journalLinesTable } from "@workspace/db";
import { and, eq, inArray } from "drizzle-orm";
import { ensureAccountsSeeded } from "./accounts-seed.js";
import { assertPeriodWritable } from "./financial-year.js";

type Note = typeof creditNotesTable.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function creditLines(note: Pick<Note, "totalAmount" | "tax">) {
  const total = Math.round(Number(note.totalAmount) * 100);
  const tax = Math.round(Number(note.tax) * 100);
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(tax) || total <= 0 || tax < 0 || tax > total)
    throw Object.assign(new Error("Invalid credit note total or tax"), { status: 400 });
  return [
    { code: "4000", cents: total - tax },
    { code: "2010", cents: tax },
    { code: "1100", cents: -total },
  ].filter(line => line.cents !== 0);
}

// The note write locks its row. A failure to post rolls back the note as well.
export async function saveCredit(companyId: number, userId: number, posting: boolean,
  write: (tx: Tx) => Promise<Note[]>) {
  if (posting) await ensureAccountsSeeded(companyId);
  return db.transaction(async tx => {
    const [note] = await write(tx);
    if (!note || note.companyId !== companyId)
      throw Object.assign(new Error("Credit note changed. Reload before saving."), { status: 409 });
    const active = note.status === "confirmed" && !note.isDeleted;
    const entries = await tx.select().from(journalEntriesTable).where(and(
      eq(journalEntriesTable.companyId, companyId), eq(journalEntriesTable.refType, "credit_note"),
      eq(journalEntriesTable.refId, note.id), eq(journalEntriesTable.isDeleted, 0),
    ));
    const entryDate = (note.issueDate || note.createdAt.toISOString()).slice(0, 10);
    for (const date of new Set([...entries.map(e => e.entryDate), ...(active ? [entryDate] : [])])) {
      const check = await assertPeriodWritable(companyId, date);
      if (!check.ok) throw Object.assign(new Error(check.error), { status: check.status });
    }
    if (entries.length) {
      await tx.update(journalEntriesTable).set({ isDeleted: 1, status: "reversed" })
        .where(inArray(journalEntriesTable.id, entries.map(e => e.id)));
    }
    if (!active) return note;
    const lines = creditLines(note);
    const accounts = await tx.select().from(accountsTable).where(and(
      eq(accountsTable.companyId, companyId), inArray(accountsTable.code, lines.map(l => l.code)),
    ));
    const description = `Credit Note ${note.cnNumber} - ${note.customerName}`;
    const [entry] = await tx.insert(journalEntriesTable).values({
      companyId, entryDate, description, refType: "credit_note", refId: note.id,
      refNumber: note.cnNumber, status: "posted", createdBy: userId,
    }).returning();
    await tx.insert(journalLinesTable).values(lines.map(({ code, cents }) => {
      const account = accounts.find(a => a.code === code);
      if (!account) throw new Error(`Missing credit note account ${code}`);
      return { journalEntryId: entry.id, accountId: account.id, description,
        debit: (Math.max(0, cents) / 100).toFixed(2), credit: (Math.max(0, -cents) / 100).toFixed(2) };
    }));
    return note;
  });
}
