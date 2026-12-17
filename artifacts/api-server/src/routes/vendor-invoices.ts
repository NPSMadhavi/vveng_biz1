import { ensurePaymentLedgerColumns, paymentLedgerForRequest } from "../lib/payment-ledger.js";
import { Router, type IRouter } from "express";
import { db, pool, vendorInvoicesTable, vendorPaymentsTable, usersTable } from "@workspace/db";
import { logAudit } from "../lib/audit.js";
import { eq, and, desc, inArray, sql } from "drizzle-orm";
import {
  postVendorInvoiceJE,
  reverseVendorInvoiceJE,
  postPaymentJE,
  reversePaymentJE,
} from "../lib/vendor-invoice-auto-post.js";
import { nextDocNumber } from "../lib/running-numbers.js";
import { assertPeriodWritable } from "../lib/financial-year.js";
import {
  reverseVendorInvoiceStock,
  syncVendorInvoiceStock,
} from "../lib/vendor-invoice-stock.js";
import { syncVendorInvoicePurchasePrices, recomputePriceLotsAfterVendorInvoiceRemoved } from "../lib/stock-purchase-price.js";
import { applyVoucherAttachment, sendVoucherFile, VOUCHER_UPLOAD_FOLDERS } from "../lib/operations-upload.js";
import { ensureCompanyDocumentTables } from "../lib/company-database.js";
import { ensureAccountsSeeded } from "../lib/accounts-seed.js";
import { softDeleteById } from "../lib/soft-delete.js";

declare module "express-session" {
  interface SessionData {
    userId?: number;
    companyId?: number;
    isAdmin?: boolean;
    userRole?: string;
  }
}

const router: IRouter = Router();
router.use("/vendor-invoices", async (_req, _res, next) => { try { await ensurePaymentLedgerColumns(); next(); } catch (error) { next(error); } });

async function ensureManpowerDetails(): Promise<void> {
  try {
    await pool.query(`ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS manpower_details jsonb`);
  } catch (error: any) {
    if (error?.code === "42P01") return;
    throw error;
  }
}

function requireAuth(req: any, res: any): boolean {
  if (!req.session.userId) { res.status(401).json({ error: "Not authenticated" }); return false; }
  return true;
}

function requireCompany(req: any, res: any): boolean {
  if (!req.session.companyId) { res.status(400).json({ error: "No company selected" }); return false; }
  return true;
}

function parsePI(doc: any) {
  return {
    ...doc,
    totalAmount: parseFloat(doc.totalAmount ?? "0"),
    paidAmount: parseFloat(doc.paidAmount ?? "0"),
    balance: parseFloat(doc.totalAmount ?? "0") - parseFloat(doc.paidAmount ?? "0"),
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : doc.createdAt,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : doc.updatedAt,
  };
}

function calcViLineAmount(
  qty: number,
  unitPrice: number,
  discount: number,
  hours?: number | string,
  uom?: string,
  hoursPerWorker = false,
): number {
  const hrs = Number(hours) || 0;
  const u = String(uom || "").toLowerCase();
  const hourly = u.startsWith("hour") || u === "hr" || u === "hrs";
  // Prefer hours when billing is Hourly, or hours were entered but billing left blank
  const useHours = hourly || (hrs > 0 && !u);
  const base = hoursPerWorker
    ? qty * (hours == null || String(hours).trim() === "" ? 1 : hrs)
    : useHours ? (hrs > 0 ? hrs : qty) : qty;
  return +(base * unitPrice - (base * unitPrice * discount) / 100).toFixed(2);
}

function normalizeViItems(items: any[]) {
  return (items || []).map((it) => {
    const stockItemId = Number(it.stockItemId);
    const warehouseId = Number(it.warehouseId);
    const partNumber = String(it.partNumber || "").replace(/<[^>]*>/g, "").trim();
    // Part number alone is enough — stock sync resolves Item Master + default warehouse.
    const hasStockLink =
      (Number.isFinite(stockItemId) && stockItemId > 0)
      || partNumber.length > 0
      || it.isStockItem === true;
    const qty = Number(it.qty) || 0;
    const unitPrice = Number(it.unitPrice) || 0;
    const discount = Number(it.discount) || 0;
    const hours = it.hours != null && String(it.hours).trim() !== "" ? String(it.hours) : "";
    const uom = it.uom || "";
    return {
      type: it.type || "item",
      sectionLabel: it.sectionLabel || "",
      sectionAlign: it.sectionAlign === "center" ? "center" : "left",
      partNumber,
      description: String(it.description || "").trim(),
      qty,
      hours,
      hoursPerWorker: it.hoursPerWorker === true,
      unitPrice,
      discount,
      uom,
      isFoc: !!it.isFoc,
      amount: it.type === "section" || it.isFoc ? 0 : calcViLineAmount(qty, unitPrice, discount, hours, uom, it.hoursPerWorker === true),
      isStockItem: hasStockLink,
      stockItemId: Number.isFinite(stockItemId) && stockItemId > 0 ? stockItemId : undefined,
      warehouseId: Number.isFinite(warehouseId) && warehouseId > 0 ? warehouseId : undefined,
      warehouseName: typeof it.warehouseName === "string" ? it.warehouseName : undefined,
    };
  });
}

async function recalcPI(piId: number, companyId: number): Promise<void> {
  const payments = await db.select().from(vendorPaymentsTable)
    .where(and(eq(vendorPaymentsTable.vendorInvoiceId, piId), eq(vendorPaymentsTable.companyId, companyId)));
  const paidAmount = payments.reduce((s, p) => s + parseFloat(p.amount ?? "0"), 0);
  const [pi] = await db.select({ totalAmount: vendorInvoicesTable.totalAmount })
    .from(vendorInvoicesTable).where(eq(vendorInvoicesTable.id, piId));
  const total = parseFloat(pi?.totalAmount ?? "0");
  let status = "pending";
  if (paidAmount >= total && total > 0) status = "paid";
  else if (paidAmount > 0) status = "partial";
  await db.update(vendorInvoicesTable)
    .set({ paidAmount: paidAmount.toFixed(2), status, updatedAt: new Date() })
    .where(eq(vendorInvoicesTable.id, piId));
}

router.get("/vendor-invoices", async (req, res): Promise<void> => {
  await ensureManpowerDetails();
  if (!requireAuth(req, res)) return;
  const companyId = req.session.companyId;
  if (!companyId) { res.status(400).json({ error: "No company selected" }); return; }

  const poId = req.query.poId ? parseInt(req.query.poId as string) : undefined;

  let rows = await db.select().from(vendorInvoicesTable)
    .where(and(eq(vendorInvoicesTable.companyId, companyId), sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`))
    .orderBy(desc(vendorInvoicesTable.createdAt));

  if (poId) {
    rows = rows.filter(r => ((r.poIds as number[]) || []).includes(poId));
  }

  const userIds = [...new Set(rows.map(r => r.createdBy))].filter(Boolean);
  let usernameMap: Record<number, string> = {};
  if (userIds.length > 0) {
    const users = await db.select({ id: usersTable.id, username: usersTable.username })
      .from(usersTable).where(inArray(usersTable.id, userIds));
    usernameMap = Object.fromEntries(users.map(u => [u.id, u.username]));
  }

  res.json(rows.map(r => ({ ...parsePI(r), createdByUsername: usernameMap[r.createdBy] || null })));
});

router.post("/vendor-invoices", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  await ensureManpowerDetails();
  if (!requireCompany(req, res)) return;
  const companyId = req.session.companyId!;
  const userId = req.session.userId!;

    const { piNumber, piDate, vendorName, poIds, poNumbers, currency, totalAmount, notes, expenseAccountId,
      gstTreatment, gstRate, gstAmount, gstInclusive, exchangeRate, paymentTerms, dueDate,
      plannedPaymentDate, remindersEnabled, reminderStartAfterDay, reminderEmails, salesPerson, items, manpowerDetails,
      customerNote, deliveryInstructions, termsAndConditions, authorisedSignature, discountAmount } = req.body;
  if (!vendorName?.trim()) { res.status(400).json({ error: "Vendor name is required" }); return; }
  if (!totalAmount || isNaN(Number(totalAmount)) || Number(totalAmount) <= 0) {
    res.status(400).json({ error: "Valid total amount is required" }); return;
  }
  const resolvedPiDate = piDate || new Date().toISOString().split("T")[0];
  const periodCheck = await assertPeriodWritable(companyId, resolvedPiDate);
  if (!periodCheck.ok) { res.status(periodCheck.status).json({ error: periodCheck.error }); return; }

  const resolvedPiNumber = (typeof piNumber === "string" && piNumber.trim())
    ? piNumber.trim()
    : await nextDocNumber("pi", companyId);

  const parsedExpenseAccountId = (() => {
    if (expenseAccountId == null || expenseAccountId === "" || expenseAccountId === "none") return null;
    const n = typeof expenseAccountId === "number" ? expenseAccountId : parseInt(String(expenseAccountId), 10);
    return Number.isFinite(n) ? n : null;
  })();

  const netAmount = Math.max(0, parseFloat(String(totalAmount)) - parseFloat(String(gstAmount ?? "0")));
  const normalizedItems = normalizeViItems(items);

  try {
    // Older Westcon/tenant DBs often lack vendor_invoices / accounts / journals.
    await ensureCompanyDocumentTables(pool);
    await ensureAccountsSeeded(companyId);

    const attachment = await applyVoucherAttachment(req.body, VOUCHER_UPLOAD_FOLDERS.vendorInvoice);
    const [doc] = await db.insert(vendorInvoicesTable).values({
      companyId,
      piNumber: resolvedPiNumber,
      piDate: resolvedPiDate,
      paymentTerms: paymentTerms || "30 Days Net",
      dueDate: dueDate || null,
      plannedPaymentDate: plannedPaymentDate || null,
      remindersEnabled: !!remindersEnabled,
      reminderStartAfterDay: reminderStartAfterDay == null || reminderStartAfterDay === "" ? null : Number(reminderStartAfterDay),
      reminderEmails: Array.isArray(reminderEmails) ? reminderEmails : [],
      vendorName: vendorName.trim(),
      poIds: Array.isArray(poIds) ? poIds : [],
      poNumbers: poNumbers || null,
      currency: currency || "SGD",
      totalAmount: parseFloat(totalAmount).toFixed(2),
      paidAmount: "0",
      status: "pending",
      notes: notes || null,
      customerNote: customerNote || null,
      deliveryInstructions: deliveryInstructions || null,
      termsAndConditions: termsAndConditions || null,
      authorisedSignature: authorisedSignature || null,
      discountAmount: parseFloat(String(discountAmount ?? "0")).toFixed(2),
      expenseAccountId: parsedExpenseAccountId,
      salesPerson: salesPerson || null,
      manpowerDetails: manpowerDetails && typeof manpowerDetails === "object" ? manpowerDetails : null,
      items: normalizedItems,
      subtotal: netAmount.toFixed(2),
      tax: parseFloat(String(gstAmount ?? "0")).toFixed(2),
      gstTreatment: gstTreatment || "standard_rated",
      gstRate: parseFloat(String(gstRate ?? "9")).toFixed(2),
      gstAmount: parseFloat(String(gstAmount ?? "0")).toFixed(2),
      gstInclusive: !!gstInclusive,
      exchangeRate: parseFloat(String(exchangeRate ?? "1")).toFixed(6) as any,
      createdBy: userId,
      ...attachment,
    }).returning();

    logAudit({ req, action: "create", entityType: "vendor_invoice", entityId: doc.id, entityLabel: doc.piNumber });

    // Side-effects must not turn a successful insert into a failed create response
    // (deploy tenants often hit incomplete JE/WMS schema — invoice already exists).
    const warnings: string[] = [];
    try {
      await postVendorInvoiceJE(
        {
          id: doc.id, companyId, piNumber: doc.piNumber, vendorName: doc.vendorName,
          piDate: doc.piDate, totalAmount: parseFloat(totalAmount),
          gstAmount: parseFloat(String(gstAmount ?? "0")),
          gstTreatment: gstTreatment || "standard_rated",
          expenseAccountId: doc.expenseAccountId,
          items: normalizedItems,
          currency: doc.currency,
          exchangeRate: (doc as any).exchangeRate,
        },
        userId,
        req.log,
      );
    } catch (jeErr: any) {
      const msg = jeErr?.message || "Journal entry failed";
      warnings.push(msg);
      req.log?.warn?.({ err: jeErr }, "Vendor invoice journal post failed on create");
    }

    try {
      await syncVendorInvoiceStock({
        companyId,
        vendorInvoiceId: doc.id,
        piNumber: doc.piNumber,
        items: normalizedItems,
        // Always post VI qty into warehouse / Item Master (never skip).
        skipBecauseOfPo: false,
        userId,
      });
    } catch (stockErr: any) {
      const msg = stockErr?.message || "Stock update failed";
      warnings.push(msg);
      req.log?.warn?.({ err: stockErr }, "Vendor invoice stock sync failed on create");
    }

    try {
      await syncVendorInvoicePurchasePrices({
        companyId,
        vendorInvoiceId: doc.id,
        piNumber: doc.piNumber,
        piDate: doc.piDate,
        items: normalizedItems,
        userId,
      });
    } catch (priceErr: any) {
      req.log?.warn?.({ err: priceErr }, "Vendor invoice purchase-price sync failed on create");
    }

    const [withStock] = await db.select().from(vendorInvoicesTable).where(eq(vendorInvoicesTable.id, doc.id));
    res.status(201).json({
      ...parsePI(withStock ?? doc),
      ...(warnings.length ? { warnings } : {}),
    });
  } catch (err: any) {
    const message = err?.cause?.message || err?.message || "Failed to create vendor invoice";
    res.status(500).json({ error: message });
  }
});

router.get("/vendor-invoices/:id/attachment", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const [doc] = await db.select().from(vendorInvoicesTable).where(eq(vendorInvoicesTable.id, id));
  if (!doc) { res.status(404).json({ error: "Vendor invoice not found" }); return; }
  sendVoucherFile(res, doc.attachmentPath, VOUCHER_UPLOAD_FOLDERS.vendorInvoice, doc.attachmentName);
});

router.get("/vendor-invoices/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [doc] = await db.select().from(vendorInvoicesTable).where(and(eq(vendorInvoicesTable.id, id), sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`));
  if (!doc) { res.status(404).json({ error: "Vendor invoice not found" }); return; }

  const payments = await db.select().from(vendorPaymentsTable)
    .where(eq(vendorPaymentsTable.vendorInvoiceId, id))
    .orderBy(desc(vendorPaymentsTable.createdAt));

  res.json({ ...parsePI(doc), payments: payments.map(p => ({
    ...p,
    amount: parseFloat(p.amount ?? "0"),
    createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : p.createdAt,
  })) });
});

router.put("/vendor-invoices/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  await ensureManpowerDetails();
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [existing] = await db.select().from(vendorInvoicesTable).where(eq(vendorInvoicesTable.id, id));
  if (!existing) { res.status(404).json({ error: "Vendor invoice not found" }); return; }

    const { piNumber, piDate, vendorName, poIds, poNumbers, currency, totalAmount, notes,
      gstTreatment, gstRate, gstAmount, gstInclusive, exchangeRate, paymentTerms, dueDate,
      plannedPaymentDate, remindersEnabled, reminderStartAfterDay, reminderEmails, salesPerson, items, manpowerDetails,
      customerNote, deliveryInstructions, termsAndConditions, authorisedSignature, discountAmount, expenseAccountId } = req.body;
  const existingPeriod = await assertPeriodWritable(existing.companyId, String(existing.piDate || "").slice(0, 10));
  if (!existingPeriod.ok) { res.status(existingPeriod.status).json({ error: existingPeriod.error }); return; }
  if (piDate) {
    const nextPeriod = await assertPeriodWritable(existing.companyId, String(piDate).slice(0, 10));
    if (!nextPeriod.ok) { res.status(nextPeriod.status).json({ error: nextPeriod.error }); return; }
  }
  const updates: any = { updatedAt: new Date() };
  if (piNumber !== undefined) updates.piNumber = piNumber.trim();
  if (piDate !== undefined) updates.piDate = piDate;
  if (paymentTerms !== undefined) updates.paymentTerms = paymentTerms || "30 Days Net";
  if (dueDate !== undefined) updates.dueDate = dueDate || null;
  if (plannedPaymentDate !== undefined) updates.plannedPaymentDate = plannedPaymentDate || null;
  if (remindersEnabled !== undefined) updates.remindersEnabled = !!remindersEnabled;
  if (reminderStartAfterDay !== undefined) updates.reminderStartAfterDay = reminderStartAfterDay === "" || reminderStartAfterDay == null ? null : Number(reminderStartAfterDay);
  if (reminderEmails !== undefined) updates.reminderEmails = Array.isArray(reminderEmails) ? reminderEmails : [];
  if (vendorName !== undefined) updates.vendorName = vendorName.trim();
  if (poIds !== undefined) updates.poIds = poIds;
  if (poNumbers !== undefined) updates.poNumbers = poNumbers;
  if (currency !== undefined) updates.currency = currency;
  if (totalAmount !== undefined) updates.totalAmount = parseFloat(totalAmount).toFixed(2);
  if (items !== undefined) updates.items = normalizeViItems(items);
  if (totalAmount !== undefined || gstAmount !== undefined) {
    const resolvedTotal = totalAmount !== undefined ? parseFloat(String(totalAmount)) : parseFloat(String(existing.totalAmount ?? "0"));
    const resolvedGst = gstAmount !== undefined ? parseFloat(String(gstAmount)) : parseFloat(String(existing.gstAmount ?? "0"));
    const net = Math.max(0, resolvedTotal - resolvedGst);
    updates.subtotal = net.toFixed(2);
    updates.tax = resolvedGst.toFixed(2);
  }
  if (notes !== undefined) updates.notes = notes || null;
  if (customerNote !== undefined) updates.customerNote = customerNote || null;
  if (deliveryInstructions !== undefined) updates.deliveryInstructions = deliveryInstructions || null;
  if (termsAndConditions !== undefined) updates.termsAndConditions = termsAndConditions || null;
  if (authorisedSignature !== undefined) updates.authorisedSignature = authorisedSignature || null;
  if (discountAmount !== undefined) updates.discountAmount = parseFloat(String(discountAmount)).toFixed(2);
  if (gstTreatment !== undefined) updates.gstTreatment = gstTreatment;
  if (gstRate !== undefined) updates.gstRate = parseFloat(gstRate).toFixed(2);
  if (gstAmount !== undefined) updates.gstAmount = parseFloat(gstAmount).toFixed(2);
  if (gstInclusive !== undefined) updates.gstInclusive = !!gstInclusive;
  if (exchangeRate !== undefined) updates.exchangeRate = parseFloat(exchangeRate).toFixed(6);
  if (salesPerson !== undefined) updates.salesPerson = salesPerson || null;
  updates.manpowerDetails = manpowerDetails !== undefined
    ? (manpowerDetails && typeof manpowerDetails === "object" ? manpowerDetails : null)
    : existing.manpowerDetails ?? null;
  if (expenseAccountId !== undefined) {
    updates.expenseAccountId = expenseAccountId === null || expenseAccountId === "" || expenseAccountId === "none"
      ? null
      : Number(expenseAccountId);
  }
  Object.assign(updates, await applyVoucherAttachment(req.body, VOUCHER_UPLOAD_FOLDERS.vendorInvoice, existing.attachmentPath));

  await db.update(vendorInvoicesTable).set(updates).where(eq(vendorInvoicesTable.id, id));
  await recalcPI(id, existing.companyId);
  const [updated] = await db.select().from(vendorInvoicesTable).where(eq(vendorInvoicesTable.id, id));

  if (items !== undefined && updated) {
    try {
      await syncVendorInvoiceStock({
        companyId: existing.companyId,
        vendorInvoiceId: id,
        piNumber: updated.piNumber,
        items: (updated.items as any[]) || [],
        // Always post VI qty into warehouse / Item Master (never skip).
        skipBecauseOfPo: false,
        userId: req.session.userId,
      });
    } catch (stockErr: any) {
      req.log?.warn?.({ err: stockErr }, "Vendor invoice stock sync failed on update");
      res.status(400).json({ error: stockErr?.message || "Failed to update stock for vendor invoice" });
      return;
    }
  }

  if (updated && (items !== undefined || piDate !== undefined)) {
    try {
      await syncVendorInvoicePurchasePrices({
        companyId: existing.companyId,
        vendorInvoiceId: id,
        piNumber: updated.piNumber,
        piDate: updated.piDate,
        items: (updated.items as any[]) || [],
        userId: req.session.userId,
      });
    } catch (priceErr: any) {
      req.log?.warn?.({ err: priceErr }, "Vendor invoice purchase-price sync failed on update");
    }
  }

  logAudit({ req, action: "update", entityType: "vendor_invoice", entityId: id, entityLabel: updated?.piNumber });
  if (updated && req.session.userId) {
    try {
      await postVendorInvoiceJE(
        {
          id: updated.id,
          companyId: updated.companyId,
          piNumber: updated.piNumber,
          vendorName: updated.vendorName,
          piDate: updated.piDate,
          totalAmount: updated.totalAmount,
          gstAmount: updated.gstAmount,
          gstTreatment: updated.gstTreatment ?? undefined,
          expenseAccountId: updated.expenseAccountId,
          items: (updated.items as Array<{ stockItemId?: number | null }> | null) ?? null,
          currency: updated.currency,
          exchangeRate: (updated as any).exchangeRate,
        },
        req.session.userId,
        req.log,
      );
    } catch (jeErr: any) {
      req.log?.warn?.({ err: jeErr }, "Vendor invoice journal post failed on update");
    }
  }
  res.json(parsePI(updated));
});

router.delete("/vendor-invoices/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const role = String(req.session.userRole || "").toLowerCase();
  const canDelete =
    (req.session.isAdmin ?? false) ||
    role === "admin" ||
    role === "administrator" ||
    role === "accountant";
  if (!canDelete) {
    res.status(403).json({ error: "Only administrators or accountants can delete vendor invoices." });
    return;
  }
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const userId = req.session.userId!;
  const companyId = req.session.companyId;

  try {
    await ensureCompanyDocumentTables(pool);
  } catch {
    /* best-effort — delete should still proceed */
  }

  const [toDelete] = await db.select().from(vendorInvoicesTable).where(
    companyId
      ? and(eq(vendorInvoicesTable.id, id), eq(vendorInvoicesTable.companyId, companyId), sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`)
      : and(eq(vendorInvoicesTable.id, id), sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`),
  );
  if (!toDelete) { res.status(404).json({ error: "Not found" }); return; }
  const deletePeriod = await assertPeriodWritable(toDelete.companyId, String(toDelete.piDate || "").slice(0, 10));
  if (!deletePeriod.ok) { res.status(deletePeriod.status).json({ error: deletePeriod.error }); return; }

  // JE reverse is non-fatal (missing journals/accounts on incomplete tenants).
  try {
    await reverseVendorInvoiceJE(id, toDelete.companyId, toDelete.piNumber, toDelete.vendorName, userId, req.log);
  } catch (jeErr: any) {
    req.log?.warn?.({ err: jeErr }, "Vendor invoice JE reverse failed on delete (continuing)");
  }

  try {
    await reverseVendorInvoiceStock({
      companyId: toDelete.companyId,
      vendorInvoiceId: id,
      piNumber: toDelete.piNumber,
      userId,
    });
  } catch (stockErr: any) {
    // Incomplete WMS schema must not block deleting the invoice document.
    req.log?.warn?.({ err: stockErr }, "Vendor invoice stock reverse failed on delete (continuing)");
  }

  const affectedStockIds = [
    ...new Set(
      ((toDelete.items as any[]) || [])
        .map((it) => Number(it.stockItemId))
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ];

  const ok = await softDeleteById(pool, "vendor_invoices", { id, companyId: toDelete.companyId });
  if (!ok) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  try {
    await recomputePriceLotsAfterVendorInvoiceRemoved({
      companyId: toDelete.companyId,
      vendorInvoiceId: id,
      stockItemIds: affectedStockIds,
      userId,
    });
  } catch (priceErr: any) {
    req.log?.warn?.({ err: priceErr }, "Vendor invoice purchase-price recompute failed on delete");
  }

  logAudit({ req, action: "delete", entityType: "vendor_invoice", entityId: id, entityLabel: toDelete.piNumber });
  res.json({ success: true });
});

router.get("/vendor-invoices/:id/payments", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const payments = await db.select().from(vendorPaymentsTable)
    .where(eq(vendorPaymentsTable.vendorInvoiceId, id))
    .orderBy(desc(vendorPaymentsTable.createdAt));

  res.json(payments.map(p => ({
    ...p,
    amount: parseFloat(p.amount ?? "0"),
    createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : p.createdAt,
  })));
});

router.post("/vendor-invoices/:id/payments", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  const companyId = req.session.companyId!;
  const userId = req.session.userId!;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [existing] = await db.select().from(vendorInvoicesTable).where(and(eq(vendorInvoicesTable.id, id), eq(vendorInvoicesTable.companyId, req.session.companyId!)));
  if (!existing) { res.status(404).json({ error: "Vendor invoice not found" }); return; }

  const { paymentDate, amount, reference, paymentMethod, paymentAccount, notes } = req.body;
  if (!paymentDate) { res.status(400).json({ error: "Payment date is required" }); return; }
  if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) {
    res.status(400).json({ error: "Valid payment amount is required" }); return;
  }

  const selectedLedger = await paymentLedgerForRequest(res, companyId, paymentMethod, paymentAccount);
  if (!selectedLedger) return;
  const [payment] = await db.insert(vendorPaymentsTable).values({
    companyId,
    vendorInvoiceId: id,
    paymentDate,
    amount: parseFloat(amount).toFixed(2),
    reference: reference || null,
    paymentMethod: paymentMethod || "bank_transfer",
    paymentAccount: String(selectedLedger.id),
    notes: notes || null,
    createdBy: userId,
  }).returning();

  await recalcPI(id, companyId);
  const [updatedPI] = await db.select().from(vendorInvoicesTable).where(and(eq(vendorInvoicesTable.id, id), eq(vendorInvoicesTable.companyId, req.session.companyId!)));

  await postPaymentJE(
    {
      id: payment.id, vendorInvoiceId: id, companyId, paymentDate, amount: parseFloat(amount), reference: reference || null,
      currency: existing.currency, exchangeRate: (existing as any).exchangeRate,
    },
    existing.piNumber,
    existing.vendorName,
    userId,
    req.log,
  );

  logAudit({ req, action: "payment:add", entityType: "vendor_invoice", entityId: id, entityLabel: updatedPI?.piNumber, details: { amount: payment.amount, reference: payment.reference } });
  res.status(201).json({
    payment: { ...payment, amount: parseFloat(payment.amount ?? "0") },
    vendorInvoice: parsePI(updatedPI),
  });
});

router.put("/vendor-invoices/:id/payments/:paymentId", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const id = parseInt(req.params.id);
  const paymentId = parseInt(req.params.paymentId);
  if (isNaN(id) || isNaN(paymentId)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [existing] = await db.select().from(vendorInvoicesTable).where(eq(vendorInvoicesTable.id, id));
  if (!existing) { res.status(404).json({ error: "Vendor invoice not found" }); return; }

  const [oldPayment] = await db.select().from(vendorPaymentsTable).where(and(eq(vendorPaymentsTable.id, paymentId), eq(vendorPaymentsTable.vendorInvoiceId, id), eq(vendorPaymentsTable.companyId, req.session.companyId!))).limit(1);
  if (!oldPayment) { res.status(404).json({ error: "Payment not found" }); return; }
  const { paymentDate, amount, reference, paymentMethod, paymentAccount, notes } = req.body;
  const selectedLedger = await paymentLedgerForRequest(res, oldPayment.companyId, paymentMethod ?? oldPayment.paymentMethod, paymentAccount !== undefined ? paymentAccount : oldPayment.paymentAccount);
  if (!selectedLedger) return;
  const updates: any = { updatedAt: new Date() };
  if (paymentDate !== undefined) updates.paymentDate = paymentDate;
  if (amount !== undefined) updates.amount = parseFloat(amount).toFixed(2);
  if (reference !== undefined) updates.reference = reference || null;
  if (paymentMethod !== undefined) updates.paymentMethod = paymentMethod;
  updates.paymentAccount = String(selectedLedger.id);
  if (notes !== undefined) updates.notes = notes || null;

  await db.update(vendorPaymentsTable).set(updates).where(eq(vendorPaymentsTable.id, paymentId));
  const [savedPayment] = await db.select().from(vendorPaymentsTable).where(eq(vendorPaymentsTable.id, paymentId));
  const [sourceInvoice] = await db.select().from(vendorInvoicesTable).where(and(eq(vendorInvoicesTable.id, id), eq(vendorInvoicesTable.companyId, oldPayment.companyId)));
  if (savedPayment && sourceInvoice) await postPaymentJE({
    ...savedPayment, currency: sourceInvoice.currency, exchangeRate: (sourceInvoice as any).exchangeRate,
  }, sourceInvoice.piNumber, sourceInvoice.vendorName, req.session.userId!, req.log);

  await recalcPI(id, existing.companyId);
  const [updatedPI] = await db.select().from(vendorInvoicesTable).where(eq(vendorInvoicesTable.id, id));
  logAudit({ req, action: "payment:update", entityType: "vendor_invoice", entityId: id, entityLabel: existing.piNumber, details: { amount: updates.amount, reference: updates.reference } });
  res.json({ success: true, vendorInvoice: parsePI(updatedPI) });
});

router.delete("/vendor-invoices/:id/payments/:paymentId", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const role = String(req.session.userRole || "").toLowerCase();
  const canDelete =
    (req.session.isAdmin ?? false) ||
    role === "admin" ||
    role === "administrator" ||
    role === "accountant";
  if (!canDelete) {
    res.status(403).json({ error: "Only administrators or accountants can delete payments." });
    return;
  }
  const id = parseInt(req.params.id);
  const paymentId = parseInt(req.params.paymentId);
  const userId = req.session.userId!;

  const [existing] = await db.select().from(vendorInvoicesTable).where(eq(vendorInvoicesTable.id, id));
  if (!existing) { res.status(404).json({ error: "Not found" }); return; }

  await reversePaymentJE(paymentId, existing.companyId, existing.piNumber, existing.vendorName, userId, req.log);

  await db.delete(vendorPaymentsTable).where(eq(vendorPaymentsTable.id, paymentId));
  await recalcPI(id, existing.companyId);
  logAudit({ req, action: "payment:delete", entityType: "vendor_invoice", entityId: id, entityLabel: existing.piNumber });
  res.json({ success: true });
});

export default router;
