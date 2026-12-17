export function creditNoteLineNeedsStock(
  line: { type?: string; itemType?: string; qty?: number; stockItemId?: number | null; partNumber?: string },
  manpowerDetails?: unknown,
): boolean {
  if (["section", "service", "service_item"].includes(line.type || "")
    || ["service", "service_item"].includes(line.itemType || "")
    || !(Number(line.qty) > 0)) return false;
  const manpower = manpowerDetails != null && typeof manpowerDetails === "object";
  const hasStockReference = Number(line.stockItemId) > 0 || !!String(line.partNumber || "").replace(/<[^>]*>/g, "").trim();
  return !manpower || hasStockReference;
}
