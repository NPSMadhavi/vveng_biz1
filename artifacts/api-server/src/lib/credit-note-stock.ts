/**
 * Credit Note (customer return) → warehouse STOCK IN.
 * Confirmed CN increases Sales Qty (sales return) in stock reports (not Adjust).
 */

import {
  db,
  stockItemsTable,
  stockMovementsTable,
  warehouseStockTable,
} from "@workspace/db";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import {
  syncDocumentWarehouseStock,
  type DocumentStockLine,
} from "./document-stock-sync.js";
import { resolveWarehouseId } from "./inventory-service.js";
import { creditNoteLineNeedsStock } from "./credit-note-stock-policy.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

type CnLine = {
  type?: string;
  itemType?: string;
  partNumber?: string;
  stockItemId?: number | null;
  warehouseId?: number | null;
  qty?: number;
};

function toQty(value: string | number | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function normalizeId(raw: unknown): number | undefined {
  if (raw == null || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function cleanPartNumber(raw: unknown): string {
  return String(raw ?? "").replace(/<[^>]*>/g, "").trim();
}

function lineKey(warehouseId: number, stockItemId: number): string {
  return `${warehouseId}:${stockItemId}`;
}

async function resolveStockItemId(
  tx: Tx,
  companyId: number,
  item: CnLine,
): Promise<number | null | undefined> {
  const direct = normalizeId(item.stockItemId);
  if (direct) {
    const [row] = await tx
      .select({ id: stockItemsTable.id, type: stockItemsTable.type })
      .from(stockItemsTable)
      .where(and(eq(stockItemsTable.companyId, companyId), eq(stockItemsTable.id, direct)));
    if (!row) return undefined;
    return row.type === "service" || row.type === "service_item" ? null : row.id;
  }

  const code = cleanPartNumber(item.partNumber);
  if (!code) return undefined;
  const [row] = await tx
    .select({ id: stockItemsTable.id, type: stockItemsTable.type })
    .from(stockItemsTable)
    .where(and(
      eq(stockItemsTable.companyId, companyId),
      ilike(stockItemsTable.code, code),
    ))
    .limit(1);
  if (!row) return undefined;
  return row.type === "service" || row.type === "service_item" ? null : row.id;
}

async function resolveLineWarehouse(
  tx: Tx,
  companyId: number,
  stockItemId: number,
  item: CnLine,
): Promise<number | undefined> {
  const direct = normalizeId(item.warehouseId);
  if (direct) return direct;

  const [withStock] = await tx
    .select({ warehouseId: warehouseStockTable.warehouseId })
    .from(warehouseStockTable)
    .where(and(
      eq(warehouseStockTable.companyId, companyId),
      eq(warehouseStockTable.stockItemId, stockItemId),
    ))
    .orderBy(desc(sql`${warehouseStockTable.quantity}::numeric`))
    .limit(1);
  if (withStock?.warehouseId) return withStock.warehouseId;

  return (await resolveWarehouseId(companyId)) || undefined;
}

export async function loadCreditNoteNetReturned(
  tx: Tx | typeof db,
  companyId: number,
  creditNoteId: number,
): Promise<DocumentStockLine[]> {
  const movements = await tx
    .select()
    .from(stockMovementsTable)
    .where(and(
      eq(stockMovementsTable.companyId, companyId),
      eq(stockMovementsTable.referenceId, creditNoteId),
      or(
        eq(stockMovementsTable.referenceType, "credit_note"),
        eq(stockMovementsTable.referenceType, "credit_note_reversal"),
      ),
    ));

  const net = new Map<string, DocumentStockLine>();
  for (const m of movements) {
    const warehouseId = Number(m.warehouseId);
    const stockItemId = Number(m.stockItemId);
    if (!warehouseId || !stockItemId) continue;
    const delta = toQty(m.quantityIn) - toQty(m.quantityOut);
    const key = lineKey(warehouseId, stockItemId);
    const existing = net.get(key);
    if (existing) existing.qty += delta;
    else net.set(key, { warehouseId, stockItemId, qty: delta });
  }

  return Array.from(net.values())
    .map((l) => ({ ...l, qty: Math.max(0, l.qty) }))
    .filter((l) => l.qty > 0.0005);
}

async function collectDesiredLines(
  tx: Tx,
  companyId: number,
  items: CnLine[],
  manpowerDetails?: unknown,
): Promise<{ lines: DocumentStockLine[]; hasUnresolvedStock: boolean }> {
  const map = new Map<string, DocumentStockLine>();
  let hasUnresolvedStock = false;

  for (const item of items || []) {
    if (!creditNoteLineNeedsStock(item, manpowerDetails)) continue;
    const qty = toQty(item.qty);
    if (qty <= 0) continue;

    const stockItemId = await resolveStockItemId(tx, companyId, item);
    if (stockItemId === null) continue; // Item Master service: no warehouse movement.
    if (!stockItemId) { hasUnresolvedStock = true; continue; }

    const warehouseId = await resolveLineWarehouse(tx, companyId, stockItemId, item);
    if (!warehouseId) {
      throw new Error(
        `Warehouse is required to receive return stock for "${cleanPartNumber(item.partNumber) || "item"}".`,
      );
    }

    const key = lineKey(warehouseId, stockItemId);
    const existing = map.get(key);
    if (existing) existing.qty += qty;
    else map.set(key, { warehouseId, stockItemId, qty });
  }

  return { lines: Array.from(map.values()), hasUnresolvedStock };
}

export async function syncCreditNoteStock(params: {
  companyId: number;
  creditNoteId: number;
  cnNumber: string;
  items: CnLine[];
  manpowerDetails?: unknown;
  userId?: number;
  username?: string;
}): Promise<void> {
  await db.transaction(async (tx) => {
    const { lines: desiredLines, hasUnresolvedStock } = await collectDesiredLines(tx, params.companyId, params.items, params.manpowerDetails);
    const previouslyApplied = await loadCreditNoteNetReturned(
      tx,
      params.companyId,
      params.creditNoteId,
    );

    if (desiredLines.length === 0 && previouslyApplied.length === 0) {
      if (hasUnresolvedStock) {
        throw new Error(
          "Could not update stock for credit note — select Item Master part numbers on each line.",
        );
      }
      return;
    }

    await syncDocumentWarehouseStock(tx, {
      companyId: params.companyId,
      direction: "in",
      documentKind: "credit_note",
      documentId: params.creditNoteId,
      documentNumber: params.cnNumber,
      desiredLines,
      previouslyApplied,
      allowWarehouseRemap: true,
      reference: `Credit Note ${params.cnNumber}`,
      userId: params.userId,
      username: params.username,
      applyReferenceType: "credit_note",
      reverseReferenceType: "credit_note_reversal",
      applyInTransactionType: "sales_return",
      reverseOutTransactionType: "goods_issue",
    });
  });
}

export async function reverseCreditNoteStock(params: {
  companyId: number;
  creditNoteId: number;
  cnNumber: string;
  userId?: number;
  username?: string;
}): Promise<void> {
  await db.transaction(async (tx) => {
    const previouslyApplied = await loadCreditNoteNetReturned(
      tx,
      params.companyId,
      params.creditNoteId,
    );
    if (previouslyApplied.length === 0) return;

    await syncDocumentWarehouseStock(tx, {
      companyId: params.companyId,
      direction: "in",
      documentKind: "credit_note",
      documentId: params.creditNoteId,
      documentNumber: params.cnNumber,
      desiredLines: [],
      previouslyApplied,
      allowWarehouseRemap: true,
      reference: `Credit Note ${params.cnNumber} voided`,
      userId: params.userId,
      username: params.username,
      applyReferenceType: "credit_note",
      reverseReferenceType: "credit_note_reversal",
      applyInTransactionType: "sales_return",
      reverseOutTransactionType: "goods_issue",
    });
  });
}
