export type CreditBillingRow = {
  type?: string; sectionLabel?: string; designation?: string; category?: string;
  workers?: string | number; hours?: string | number; rate?: string | number;
  discount?: number; isFoc?: boolean;
};

export async function fetchCreditNoteInvoice(number: string, invoiceId?: number, fetcher: typeof fetch = fetch) {
  let id = invoiceId;
  if (!id) {
    const list = await fetcher("/api/invoices", { credentials: "include" });
    if (!list.ok) throw new Error("Could not load invoices");
    const rows = await list.json();
    id = rows.find((row: any) => String(row.invNumber || "").trim().toLowerCase() === number.trim().toLowerCase())?.id;
  }
  if (!id) throw new Error(`No invoice matching "${number}"`);
  const response = await fetcher(`/api/invoices/${id}`, { credentials: "include" });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || `Could not load invoice "${number}"`);
  }
  return response.json();
}

/** Invoice item hours are total hours; Customer Billing stores hours per worker. */
export function invoiceCreditBillingDetails(invoice: { manpowerDetails?: any; items?: any[] }) {
  const details = invoice.manpowerDetails || {};
  const stored: CreditBillingRow[] = Array.isArray(details.customerBillingRates) ? details.customerBillingRates : [];
  const hasBilling = stored.some((row) => row.type !== "section" && String(row.designation || row.category || "").trim());
  const rows: CreditBillingRow[] = hasBilling ? stored.map((row) => ({ ...row })) : (invoice.items || []).map((item) => {
    if (item.type === "section") return { type: "section", sectionLabel: item.sectionLabel || "" };
    const workers = Number(item.qty) || 0;
    const hours = item.hours == null || String(item.hours).trim() === "" ? "" : Number(item.hours) || 0;
    return {
      type: "item", designation: String(item.description || item.name || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
      workers: String(workers),
      hours: hours === "" ? "" : String(item.hoursPerWorker ? hours : workers > 0 ? hours / workers : hours),
      rate: String(item.unitPrice ?? 0), discount: Number(item.discount) || 0, isFoc: !!item.isFoc,
    };
  });
  return { ...details, customerBillingRates: rows.map((row) => ({ ...row, designation: row.designation || row.category || "" })) };
}

/** Credit-note accounting uses quantity × price, so carry billable units in its item quantity. */
export function creditBillingItems(rows: CreditBillingRow[]) {
  return rows.map((row) => {
    const section = row.type === "section";
    const workers = Number(row.workers) || 0;
    const hours = row.hours == null || String(row.hours).trim() === "" ? 1 : Number(row.hours) || 0;
    const qty = section ? 1 : workers * hours;
    const unitPrice = section ? 0 : Number(row.rate) || 0;
    const discount = Number(row.discount) || 0;
    return {
      type: section ? "section" as const : "item" as const,
      sectionLabel: row.sectionLabel || "", partNumber: "",
      description: section ? "" : row.designation || row.category || "",
      qty, unitPrice, discount, uom: section ? "" : "Hourly",
      amount: section || row.isFoc ? 0 : +(qty * unitPrice * (1 - discount / 100)).toFixed(2),
      isFoc: !!row.isFoc, itemImage: "", isStockItem: false,
    };
  });
}
