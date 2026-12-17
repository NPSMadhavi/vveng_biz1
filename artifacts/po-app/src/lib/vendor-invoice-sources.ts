import { mapDocItemsToViLines, newViLineId } from "./vendor-invoice-items";

/** The vendor directory is shared by both invoice modules. */
export function filterInvoiceVendors<T extends { name?: string | null }>(vendors: T[], search: string): T[] {
  const query = search.trim().toLowerCase();
  return vendors.filter((vendor) => vendor.name?.trim() && (!query || vendor.name.toLowerCase().includes(query)));
}

/** Manpower POs keep their individual supplier lines in the billing table.
 * Their items array can contain only a generated summary of all designations.
 */
export function mapPurchaseOrderToViLines(po: any) {
  const details = po.manpowerDetails;
  const billingRows = Array.isArray(details?.customerBillingRates)
    ? details.customerBillingRates.filter((row: any) =>
        row.type === "section" || String(row.designation || "").trim()
          || row.workers != null || row.hours != null,
      )
    : [];
  if (billingRows.some((row: any) => row.type !== "section")) {
    return mapDocItemsToViLines(billingRows.map((row: any) => ({
      ...row,
      lineId: newViLineId(),
      description: row.description ?? row.designation,
      qty: row.workers ?? row.qty ?? 0,
      hours: row.hours ?? "",
      // Supplier billing rows use workers × hours × rate; retain each input.
      hoursPerWorker: true,
      unitPrice: row.rate ?? row.unitPrice ?? 0,
      uom: row.uom || details.billingType || "Hourly",
    })));
  }
  const items = po.items || [];
  // Older manpower POs saved one summary line instead of billing rows.
  // A designation per worker lets us recover the individual entries without
  // changing the headcount, shared rate, or total hours of that summary.
  if (details && items.length === 1 && items[0].type !== "section") {
    const item = items[0];
    const designations = String(item.description || "").split(",").map((value) => value.trim()).filter(Boolean);
    if (designations.length > 1 && designations.length === Number(item.qty)) {
      const totalHours = Number(item.hours) || 0;
      return mapDocItemsToViLines(designations.map((description) => ({
        ...item,
        lineId: newViLineId(),
        description,
        qty: 1,
        hours: totalHours > 0 && !item.hoursPerWorker
          ? String(totalHours / designations.length)
          : item.hours,
      })));
    }
  }
  return mapDocItemsToViLines(items.map((item: any) => ({ ...item, lineId: newViLineId() })));
}
