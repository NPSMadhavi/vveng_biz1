export type VendorInvoiceLineItem = {
  lineId?: string;
  type: "item" | "section";
  sectionLabel: string;
  sectionAlign?: "left" | "center";
  partNumber: string;
  description: string;
  qty: number;
  hours?: string;
  hoursPerWorker?: boolean;
  unitPrice: number;
  discount: number;
  uom?: string;
  isFoc?: boolean;
  amount?: number;
  isStockItem?: boolean;
  stockItemId?: number;
  warehouseId?: number;
  warehouseName?: string;
  batchNo?: string;
  expiryDate?: string;
  manufacturingDate?: string;
};

const UOM_OPTIONS = ["Nos", "Pcs", "Set", "Lot", "Hr", "Day", "Month", "Yr", "Job", "kg", "m", "L", "Box", "Roll", "Pair", "Unit", "ls"];

export function getUomOptions() {
  return UOM_OPTIONS;
}

export function calcViLineAmount(
  qty: number,
  unitPrice: number,
  discount: number,
  isFoc?: boolean,
  hours?: number | string,
  uom?: string,
  hoursPerWorker = false,
): number {
  if (isFoc) return 0;
  const hrs = Number(hours) || 0;
  const u = String(uom || "").toLowerCase();
  const hourly = u.startsWith("hour") || u === "hr" || u === "hrs";
  // Prefer hours when billing is Hourly, or hours entered but billing left blank
  const useHours = hourly || (hrs > 0 && !u);
  const base = hoursPerWorker
    ? qty * (hours == null || String(hours).trim() === "" ? 1 : hrs)
    : useHours ? (hrs > 0 ? hrs : qty) : qty;
  return +(base * unitPrice - (base * unitPrice * discount) / 100).toFixed(2);
}

export function calcViSubtotal(items: VendorInvoiceLineItem[]): number {
  return +items
    .filter((i) => i.type !== "section")
    .reduce((s, i) => s + calcViLineAmount(i.qty, i.unitPrice, i.discount, i.isFoc, i.hours, i.uom, i.hoursPerWorker), 0)
    .toFixed(2);
}

export function stripHtml(html: string): string {
  return (html || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export function newViLineId(): string {
  return `vi-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function emptyViLineItem(): VendorInvoiceLineItem {
  return {
    lineId: newViLineId(),
    type: "item",
    sectionLabel: "",
    sectionAlign: "left",
    partNumber: "",
    description: "",
    qty: 1,
    hours: "",
    unitPrice: 0,
    discount: 0,
    uom: "",
    isFoc: false,
  };
}

export function emptyViSection(): VendorInvoiceLineItem {
  return {
    lineId: newViLineId(),
    type: "section",
    sectionLabel: "",
    sectionAlign: "left",
    partNumber: "",
    description: "",
    qty: 1,
    unitPrice: 0,
    discount: 0,
    uom: "",
    isFoc: false,
  };
}

export function mapDocItemToViLine(it: any): VendorInvoiceLineItem {
  if (it.type === "section") {
    return {
      lineId: it.lineId || newViLineId(),
      type: "section",
      sectionLabel: it.sectionLabel || stripHtml(it.description || "") || "Section",
      sectionAlign: it.sectionAlign === "center" ? "center" : "left",
      partNumber: "",
      description: "",
      qty: 1,
      unitPrice: 0,
      discount: 0,
      uom: "",
      isFoc: false,
    };
  }
  const qty = Number(it.qty) || 0;
  const hours = it.hours != null ? String(it.hours) : "";
  const unitPrice = Number(it.unitPrice) || 0;
  const discount = Number(it.discount) || 0;
  const isFoc = !!it.isFoc;
  const stockItemId = Number(it.stockItemId);
  const warehouseId = Number(it.warehouseId);
  const hasStock = Number.isFinite(stockItemId) && stockItemId > 0;
  return {
    lineId: it.lineId || newViLineId(),
    type: "item",
    sectionLabel: "",
    sectionAlign: "left",
    partNumber: String(it.partNumber || it.code || "").trim(),
    description: it.description || stripHtml(it.name || ""),
    qty,
    hours,
    hoursPerWorker: it.hoursPerWorker === true,
    unitPrice,
    discount,
    uom: it.uom || "",
    isFoc,
    amount: calcViLineAmount(qty, unitPrice, discount, isFoc, hours, it.uom || "", it.hoursPerWorker === true),
    isStockItem: hasStock || !!it.isStockItem,
    stockItemId: hasStock ? stockItemId : undefined,
    warehouseId: Number.isFinite(warehouseId) && warehouseId > 0 ? warehouseId : undefined,
    warehouseName: typeof it.warehouseName === "string" ? it.warehouseName : undefined,
    batchNo: typeof it.batchNo === "string" && it.batchNo.trim() ? it.batchNo.trim() : undefined,
    expiryDate: typeof it.expiryDate === "string" && it.expiryDate.trim() ? it.expiryDate.trim() : undefined,
    manufacturingDate: typeof it.manufacturingDate === "string" && it.manufacturingDate.trim() ? it.manufacturingDate.trim() : undefined,
  };
}

export function mapDocItemsToViLines(items: any[]): VendorInvoiceLineItem[] {
  const mapped = (items || []).map(mapDocItemToViLine);
  return mapped.length > 0 ? mapped : [emptyViLineItem()];
}

export function normalizeViItemsForApi(items: VendorInvoiceLineItem[]) {
  return (items || []).map((it) => {
    const stockItemId = Number(it.stockItemId);
    const warehouseId = Number(it.warehouseId);
    const hasStock = Number.isFinite(stockItemId) && stockItemId > 0;
    return {
      type: it.type || "item",
      sectionLabel: it.sectionLabel || "",
      sectionAlign: it.sectionAlign || "left",
      partNumber: String(it.partNumber || "").trim(),
      description: String(it.description || "").trim(),
      qty: Number(it.qty) || 0,
      hours: it.hours != null ? String(it.hours) : "",
      hoursPerWorker: it.hoursPerWorker === true,
      unitPrice: Number(it.unitPrice) || 0,
      discount: Number(it.discount) || 0,
      uom: it.uom || "",
      isFoc: !!it.isFoc,
      amount: it.type === "section" ? 0 : calcViLineAmount(it.qty, it.unitPrice, it.discount, it.isFoc, it.hours, it.uom, it.hoursPerWorker),
      isStockItem: hasStock || !!it.isStockItem,
      stockItemId: hasStock ? stockItemId : undefined,
      warehouseId: Number.isFinite(warehouseId) && warehouseId > 0 ? warehouseId : undefined,
      warehouseName: it.warehouseName || undefined,
      batchNo: it.batchNo || undefined,
      expiryDate: it.expiryDate || undefined,
      manufacturingDate: it.manufacturingDate || undefined,
    };
  });
}

export function computeViGstTotals(
  subtotal: number,
  gstTreatment: string,
  gstInclusive: boolean,
  gstRate = 9,
  discountAmount = 0,
) {
  const afterDiscount = Math.max(0, subtotal - discountAmount);
  const gstRateNum = gstTreatment === "standard_rated" ? gstRate : 0;
  if (gstRateNum === 0) {
    return { netAmount: afterDiscount, gstAmount: 0, totalAmount: afterDiscount, taxableAmount: afterDiscount };
  }
  if (gstInclusive) {
    const totalAmount = afterDiscount;
    const gstAmount = +(afterDiscount * gstRateNum / (100 + gstRateNum)).toFixed(2);
    const netAmount = +(afterDiscount - gstAmount).toFixed(2);
    return { netAmount, gstAmount, totalAmount, taxableAmount: afterDiscount };
  }
  const netAmount = afterDiscount;
  const gstAmount = +(afterDiscount * gstRateNum / 100).toFixed(2);
  const totalAmount = +(afterDiscount + gstAmount).toFixed(2);
  return { netAmount, gstAmount, totalAmount, taxableAmount: afterDiscount };
}
