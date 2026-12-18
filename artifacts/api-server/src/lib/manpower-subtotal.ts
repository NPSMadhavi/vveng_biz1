// A missing hours field uses the form's per-worker rate. Explicit zero stays zero.
export function manpowerSubtotal(details: any): number | undefined {
  const rows = details?.customerBillingRates;
  if (!Array.isArray(rows)) return undefined;
  let subtotal: number | undefined;
  for (const row of rows) {
    if (!row || row.type === "section" || !String(row.workers ?? "").trim()) continue;
    const hours = row.hours === "" || row.hours == null ? 1 : Number(row.hours) || 0;
    subtotal = (subtotal ?? 0) + (Number(row.workers) || 0) * hours * (Number(row.rate) || 0);
  }
  return subtotal;
}
