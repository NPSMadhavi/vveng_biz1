export function hasBillingData(row: any) {
  const name = String(row.designation || row.category || "").trim();
  return !/^(?:ot\b|overtime\b)/i.test(name) ||
    [row.workers, row.hours, row.rate].some(value => Number(value) > 0);
}

// Older quotation forms stripped hours from nested billing rows. Only recover
// values belonging to a matching line, never infer hours from the daily schedule.
export function vendorQuotationDetails(details: any, items: any[] = []) {
  if (!details) return details;
  const lines = (items ?? []).filter(line => line.type !== "section");
  const rows = Array.isArray(details.customerBillingRates) && details.customerBillingRates.length
    ? details.customerBillingRates
    : [
        { category: "Normal Hour", rate: details.supplierRate || details.customerRate },
        { category: "OT 1.5x", rate: details.otSupplierRate || details.weekdayOtRate },
      ].filter(row => row.rate != null && row.rate !== "");
  if (!rows.length) return details;
  const present = (v: unknown) => String(v ?? "").trim() !== "";
  const label = (r: any) => String(r.designation || r.category || r.description || "").trim().toLowerCase();
  const billable = rows.filter((r: any) => r.type !== "section");
  const customerBillingRates = rows.map((row: any) => {
    if (row.type === "section") return row;
    const matches = lines.filter(line => label(row) && label(line) === label(row));
    const single = billable.length === 1;
    const normal = /^normal hours?$/.test(label(row));
    const line = matches.length === 1 && billable.filter((r: any) => label(r) === label(row)).length === 1
      ? matches[0] : single && lines.length === 1 ? lines[0] : undefined;
    const hours = [row.hours, line?.hours, single || normal ? details.hours : undefined].find(present);
    return { ...row, hours: String(hours ?? "") };
  });
  return { ...details, customerBillingRates };
}
