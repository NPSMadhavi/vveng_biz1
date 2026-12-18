import { manpowerSubtotal } from "../lib/manpower-subtotal.js";
import { Router, type IRouter } from "express";
import { db, pool, purchaseOrdersTable, usersTable, vendorsTable, vendorInvoicesTable, customersTable } from "@workspace/db";
import { eq, desc, and, inArray, ilike, sql } from "drizzle-orm";
import { nextDocNumber } from "../lib/running-numbers.js";
import { autoCreateGrn, autoDeleteGrnIfEmpty, mergePurchaseOrderStockMeta, postPurchaseOrderWarehouseStock } from "./grn.js";
import { logAudit } from "../lib/audit.js";
import { applyVoucherAttachment, sendVoucherFile, VOUCHER_UPLOAD_FOLDERS } from "../lib/operations-upload.js";
import { softDeleteById } from "../lib/soft-delete.js";

declare module "express-session" {
  interface SessionData {
    userId?: number;
    companyId?: number;
    isAdmin?: boolean;
    userRole?: string;
    username?: string;
  }
}

const router: IRouter = Router();

async function ensureManpowerDetails(): Promise<void> {
  try {
    await pool.query(`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS manpower_details jsonb`);
    await pool.query(`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS terms_and_conditions text`);
    await pool.query(`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS authorised_signature text`);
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
  if (!req.session.companyId) {
    res.status(400).json({ error: "No company selected. Please select a company first." });
    return false;
  }
  return true;
}

async function upsertVendorByName(companyId: number, name: string, address?: string | null, contactPerson?: string | null, contactEmail?: string | null) {
  if (!name?.trim()) return;
  const existing = await db.select({ id: vendorsTable.id }).from(vendorsTable)
    .where(and(eq(vendorsTable.companyId, companyId), ilike(vendorsTable.name, name.trim())))
    .limit(1);
  if (existing.length === 0) {
    await db.insert(vendorsTable).values({
      companyId, name: name.trim(),
      address: address || null, contactPerson: contactPerson || null, contactEmail: contactEmail || null,
    });
  }
}

function parsePO(po: any) {
  return {
    ...po,
    subtotal: parseFloat(po.subtotal ?? "0"),
    tax: parseFloat(po.tax ?? "0"),
    totalAmount: parseFloat(po.totalAmount ?? "0"),
    createdAt: po.createdAt instanceof Date ? po.createdAt.toISOString() : po.createdAt,
  };
}

function visibilityFilter(docs: any[], userId: number, isAdmin: boolean, isExternal: boolean) {
  if (isExternal) return docs.filter(d => d.createdBy === userId);
  return docs.filter(d => !d.isPrivate || d.createdBy === userId || isAdmin);
}

async function withUsernames(docs: any[]): Promise<any[]> {
  const userIds = [...new Set(docs.map(d => d.createdBy))].filter(Boolean);
  let usernameMap: Record<number, string> = {};
  if (userIds.length > 0) {
    const users = await db.select({ id: usersTable.id, username: usersTable.username })
      .from(usersTable).where(inArray(usersTable.id, userIds));
    usernameMap = Object.fromEntries(users.map(u => [u.id, u.username]));
  }

  const customerIds = [...new Set(docs.map(d => d.customerId).filter(Boolean))] as number[];
  let customerMap: Record<number, string> = {};
  if (customerIds.length > 0) {
    const customers = await db.select({ id: customersTable.id, name: customersTable.name })
      .from(customersTable).where(inArray(customersTable.id, customerIds));
    customerMap = Object.fromEntries(customers.map(c => [c.id, c.name]));
  }

  return docs.map(d => ({
    ...d,
    createdByUsername: usernameMap[d.createdBy] || null,
    customerName: d.customerId ? (customerMap[d.customerId] || null) : null,
  }));
}

router.get("/purchase-orders/stats", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = req.session.companyId;
  const userId = req.session.userId!;
  const isAdmin = req.session.isAdmin ?? false;
  const isExternal = req.session.userRole === "external";

  const all = companyId
    ? await db.select().from(purchaseOrdersTable).where(and(eq(purchaseOrdersTable.companyId, companyId), sql`COALESCE(${purchaseOrdersTable.isDeleted}, 0) = 0`))
    : await db.select().from(purchaseOrdersTable).where(sql`COALESCE(${purchaseOrdersTable.isDeleted}, 0) = 0`);

  const visible = visibilityFilter(all, userId, isAdmin, isExternal);
  res.json({
    total: visible.length,
    confirmed: visible.filter(p => p.status === "confirmed").length,
    draft: visible.filter(p => p.status === "draft").length,
    cancelled: visible.filter(p => p.status === "cancelled").length,
    totalValue: visible.reduce((sum, p) => sum + parseFloat(p.totalAmount ?? "0"), 0),
  });
});

router.get("/purchase-orders", async (req, res): Promise<void> => {
  await ensureManpowerDetails();
  if (!requireAuth(req, res)) return;
  const companyId = req.session.companyId;
  const userId = req.session.userId!;
  const isAdmin = req.session.isAdmin ?? false;
  const isExternal = req.session.userRole === "external";
  const excludeLinked = req.query.excludeLinked === "true";

  const pos = companyId
    ? await db.select().from(purchaseOrdersTable).where(and(eq(purchaseOrdersTable.companyId, companyId), sql`COALESCE(${purchaseOrdersTable.isDeleted}, 0) = 0`)).orderBy(desc(purchaseOrdersTable.createdAt))
    : await db.select().from(purchaseOrdersTable).where(sql`COALESCE(${purchaseOrdersTable.isDeleted}, 0) = 0`).orderBy(desc(purchaseOrdersTable.createdAt));

  let visible = visibilityFilter(pos, userId, isAdmin, isExternal).map(parsePO);

  if (excludeLinked && companyId) {
    const vendorInvoices = await db.select({ poIds: vendorInvoicesTable.poIds, totalAmount: vendorInvoicesTable.totalAmount })
      .from(vendorInvoicesTable)
      .where(and(eq(vendorInvoicesTable.companyId, companyId), sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`));

    // Build map: PO id → total amount already invoiced (sum across all vendor invoices)
    const invoicedByPo = new Map<number, number>();
    for (const vi of vendorInvoices) {
      for (const poId of (vi.poIds as number[]) || []) {
        invoicedByPo.set(poId, (invoicedByPo.get(poId) || 0) + parseFloat(String(vi.totalAmount ?? "0")));
      }
    }

    // Only exclude POs that are FULLY invoiced (total invoiced >= PO amount − $0.01 tolerance)
    visible = visible.filter(po => {
      const invoiced = invoicedByPo.get(po.id) || 0;
      return invoiced < po.totalAmount - 0.005;
    });

    // Attach invoiced/remaining amounts so the dialog can show remaining balance
    visible = visible.map(po => ({
      ...po,
      invoicedAmount: invoicedByPo.get(po.id) || 0,
      remainingAmount: Math.max(0, po.totalAmount - (invoicedByPo.get(po.id) || 0)),
    }));
  }

  res.json(await withUsernames(visible));
});

router.post("/purchase-orders", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  await ensureManpowerDetails();
  if (!requireCompany(req, res)) return;
  const companyId = req.session.companyId!;

  const {
    vendorName, vendorAddress, vendorContact, vendorContactEmail,
    deliveryAddress, issueDate, deliveryDate, paymentTerms, quoteRefNo, notes,
    termsAndConditions, authorisedSignature,
    items, tax = 0, currency, isPrivate, status, customerId, customerPoRef, manpowerDetails,
  } = req.body;

  if (!vendorName || !items) { res.status(400).json({ error: "vendorName and items are required" }); return; }

  const itemsWithAmounts = (items as any[]).map((item: any) => ({
    ...item,
    amount: item.type === "section" || item.isFoc ? 0 : (Number(item.qty) || 0) * (Number(item.unitPrice) || 0) * (1 - (Number(item.discount) || 0) / 100),
  }));

  const subtotal = manpowerSubtotal(manpowerDetails) ?? itemsWithAmounts.reduce((sum: number, item: any) => sum + (item.amount || 0), 0);
  const taxAmount = (subtotal * (Number(tax) || 0)) / 100;
  const totalAmount = subtotal + taxAmount;

  const poNumber = await nextDocNumber("po", companyId);
  const attachment = await applyVoucherAttachment(req.body, VOUCHER_UPLOAD_FOLDERS.purchaseOrders);

  const [po] = await db.insert(purchaseOrdersTable).values({
    poNumber,
    companyId: req.session.companyId!,
    vendorName, vendorAddress, vendorContact, vendorContactEmail,
    deliveryAddress, issueDate: issueDate || new Date().toISOString().split("T")[0], deliveryDate, paymentTerms, quoteRefNo, notes,
    termsAndConditions: termsAndConditions || null,
    authorisedSignature: authorisedSignature || null,
    items: itemsWithAmounts,
    currency: currency || "SGD",
    isPrivate: isPrivate === true,
    customerId: customerId ? Number(customerId) : null,
    customerPoRef: customerPoRef || null,
    manpowerDetails: manpowerDetails && typeof manpowerDetails === "object" ? manpowerDetails : null,
    subtotal: subtotal.toFixed(2),
    tax: taxAmount.toFixed(2),
    totalAmount: totalAmount.toFixed(2),
    status: status || "draft",
    createdBy: req.session.userId!,
    ...attachment,
  }).returning();
  await upsertVendorByName(companyId, vendorName, vendorAddress, vendorContact, vendorContactEmail);

  if (po.status === "confirmed") {
    try {
      await autoCreateGrn(po, req.session.userId!);
      const withStock = await postPurchaseOrderWarehouseStock({
        po,
        userId: req.session.userId,
        username: req.session.username,
      });
      logAudit({ req, action: "create", entityType: "purchase_order", entityId: po.id, entityLabel: po.poNumber });
      res.status(201).json(parsePO(withStock));
      return;
    } catch (stockErr: any) {
      res.status(400).json({ error: stockErr?.message || "Failed to post purchase order stock" });
      return;
    }
  }

  logAudit({ req, action: "create", entityType: "purchase_order", entityId: po.id, entityLabel: po.poNumber });
  res.status(201).json(parsePO(po));
});

router.get("/purchase-orders/:id/attachment", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const [po] = await db.select().from(purchaseOrdersTable).where(eq(purchaseOrdersTable.id, id));
  if (!po) { res.status(404).json({ error: "Purchase order not found" }); return; }
  sendVoucherFile(res, po.attachmentPath, VOUCHER_UPLOAD_FOLDERS.purchaseOrders, po.attachmentName);
});

router.get("/purchase-orders/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [po] = await db.select().from(purchaseOrdersTable).where(and(eq(purchaseOrdersTable.id, id), sql`COALESCE(${purchaseOrdersTable.isDeleted}, 0) = 0`));
  if (!po) { res.status(404).json({ error: "Purchase order not found" }); return; }

  const userId = req.session.userId!;
  const isAdmin = req.session.isAdmin ?? false;
  const isExternal = req.session.userRole === "external";
  if (isExternal && po.createdBy !== userId) {
    res.status(403).json({ error: "Access denied" }); return;
  }
  if (po.isPrivate && po.createdBy !== userId && !isAdmin) {
    res.status(403).json({ error: "Access denied" }); return;
  }

  let customerName: string | null = null;
  if (po.customerId) {
    const [cust] = await db.select({ name: customersTable.name }).from(customersTable).where(eq(customersTable.id, po.customerId));
    customerName = cust?.name ?? null;
  }

  res.json({ ...parsePO(po), customerName });
});

router.put("/purchase-orders/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  await ensureManpowerDetails();
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const existing = await db.select().from(purchaseOrdersTable).where(eq(purchaseOrdersTable.id, id));
  if (existing.length === 0) { res.status(404).json({ error: "Purchase order not found" }); return; }

  const {
    vendorName, vendorAddress, vendorContact, vendorContactEmail,
    deliveryAddress, issueDate, deliveryDate, paymentTerms, quoteRefNo, notes,
    termsAndConditions, authorisedSignature,
    items, tax = 0, currency, isPrivate, status, customerId, customerPoRef, manpowerDetails,
  } = req.body;

  const itemsWithAmounts = (items as any[]).map((item: any) => ({
    ...item,
    amount: item.type === "section" || item.isFoc ? 0 : (Number(item.qty) || 0) * (Number(item.unitPrice) || 0) * (1 - (Number(item.discount) || 0) / 100),
  }));

  // Keep cube-picked stockItemId/warehouseId if the edit payload omitted them.
  const mergedItems = mergePurchaseOrderStockMeta(itemsWithAmounts, existing[0].items as any[]);

  const subtotal = manpowerSubtotal(manpowerDetails) ?? mergedItems.reduce((sum: number, item: any) => sum + (item.amount || 0), 0);
  const taxAmount = (subtotal * (Number(tax) || 0)) / 100;
  const totalAmount = subtotal + taxAmount;

  const updateData: any = {
    vendorName, vendorAddress, vendorContact, vendorContactEmail,
    deliveryAddress, issueDate, deliveryDate, paymentTerms, quoteRefNo, notes,
    items: mergedItems,
    subtotal: subtotal.toFixed(2),
    tax: taxAmount.toFixed(2),
    totalAmount: totalAmount.toFixed(2),
    customerId: customerId ? Number(customerId) : null,
    customerPoRef: customerPoRef || null,
    manpowerDetails: manpowerDetails !== undefined
      ? (manpowerDetails && typeof manpowerDetails === "object" ? manpowerDetails : null)
      : existing[0].manpowerDetails ?? null,
  };
  if (termsAndConditions !== undefined) updateData.termsAndConditions = termsAndConditions || null;
  if (authorisedSignature !== undefined) updateData.authorisedSignature = authorisedSignature || null;
  if (currency !== undefined) updateData.currency = currency;
  if (isPrivate !== undefined) updateData.isPrivate = isPrivate === true;
  if (status) updateData.status = status;
  Object.assign(updateData, await applyVoucherAttachment(req.body, VOUCHER_UPLOAD_FOLDERS.purchaseOrders, existing[0].attachmentPath));

  const previousStatus = existing[0].status;
  const [updated] = await db.update(purchaseOrdersTable).set(updateData).where(eq(purchaseOrdersTable.id, id)).returning();
  if (!updated) { res.status(404).json({ error: "Purchase order not found" }); return; }

  const newStatus = updateData.status ?? previousStatus;
  const prevHoldsStock = previousStatus === "confirmed" || previousStatus === "sent";
  const newHoldsStock = newStatus === "confirmed" || newStatus === "sent";

  if (prevHoldsStock && !newHoldsStock) {
    const result = await autoDeleteGrnIfEmpty(id);
    if (result.blocked) {
      await db.update(purchaseOrdersTable).set({ status: previousStatus }).where(eq(purchaseOrdersTable.id, id));
      res.status(409).json({
        error: `Cannot revert PO to ${newStatus}. Goods have already been received in GRN ${result.grnNumber}. Please void the GRN first.`,
      });
      return;
    }
  }

  if (newHoldsStock) {
    try {
      await autoCreateGrn(updated, req.session.userId!);
      const withStock = await postPurchaseOrderWarehouseStock({
        po: updated,
        userId: req.session.userId,
        username: req.session.username,
      });
      logAudit({ req, action: updateData.status && updateData.status !== existing[0].status ? `status:${updateData.status}` : "update", entityType: "purchase_order", entityId: id, entityLabel: updated.poNumber });
      res.json(parsePO(withStock));
      return;
    } catch (stockErr: any) {
      res.status(400).json({ error: stockErr?.message || "Failed to post purchase order stock" });
      return;
    }
  } else if (prevHoldsStock) {
    try {
      const withStock = await postPurchaseOrderWarehouseStock({
        po: updated,
        userId: req.session.userId,
        username: req.session.username,
      });
      logAudit({ req, action: updateData.status && updateData.status !== existing[0].status ? `status:${updateData.status}` : "update", entityType: "purchase_order", entityId: id, entityLabel: updated.poNumber });
      res.json(parsePO(withStock));
      return;
    } catch (stockErr: any) {
      res.status(400).json({ error: stockErr?.message || "Failed to reverse purchase order stock" });
      return;
    }
  }

  logAudit({ req, action: updateData.status && updateData.status !== existing[0].status ? `status:${updateData.status}` : "update", entityType: "purchase_order", entityId: id, entityLabel: updated.poNumber });
  res.json(parsePO(updated));
});

router.post("/purchase-orders/:id/mark-sent", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const companyId = req.session.companyId!;
  const [existing] = await db.select().from(purchaseOrdersTable).where(eq(purchaseOrdersTable.id, id));
  if (!existing) { res.status(404).json({ error: "Purchase order not found" }); return; }
  if (existing.companyId !== companyId) { res.status(403).json({ error: "Forbidden" }); return; }

  const sentTo: string[] = Array.isArray(req.body.sentTo) ? req.body.sentTo : [];
  const updateData: Record<string, any> = {};
  if (["draft", "confirmed"].includes(existing.status)) updateData.status = "sent";
  if (sentTo.length > 0) updateData.emailSentTo = sentTo.join(", ");

  if (Object.keys(updateData).length > 0) {
    await db.update(purchaseOrdersTable).set(updateData).where(eq(purchaseOrdersTable.id, id));
  }

  const [updated] = await db.select().from(purchaseOrdersTable).where(eq(purchaseOrdersTable.id, id));
  logAudit({ req, action: "mark-sent", entityType: "purchase_order", entityId: id, entityLabel: updated.poNumber });
  res.json(updated);
});

router.delete("/purchase-orders/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const isAdmin = req.session.isAdmin ?? false;
  if (!isAdmin) { res.status(403).json({ error: "Only administrators can delete purchase orders" }); return; }

  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [existing] = await db.select().from(purchaseOrdersTable).where(and(eq(purchaseOrdersTable.id, id), sql`COALESCE(${purchaseOrdersTable.isDeleted}, 0) = 0`));
  if (!existing) { res.status(404).json({ error: "Purchase order not found" }); return; }

  const grnResult = await autoDeleteGrnIfEmpty(id);
  if (grnResult.blocked) {
    res.status(409).json({
      error: `Cannot delete PO. Goods have already been received in GRN ${grnResult.grnNumber}. Please void the GRN first.`,
    });
    return;
  }

  if (existing.status === "confirmed") {
    await postPurchaseOrderWarehouseStock({
      po: { ...existing, status: "draft" },
      userId: req.session.userId,
      username: req.session.username,
    });
  }

  const ok = await softDeleteById(pool, "purchase_orders", { id, companyId: existing.companyId });
  if (!ok) { res.status(404).json({ error: "Purchase order not found" }); return; }

  logAudit({ req, action: "delete", entityType: "purchase_order", entityId: id, entityLabel: existing.poNumber });
  res.json({ success: true });
});

export default router;
