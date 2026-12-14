/**
 * Sales history for the model to reason over: what was quoted and invoiced, to whom, at what price.
 * Veda uses it to suggest ("Acme usually takes 50 units at 12.50, last quoted on 3 Nov; cost is
 * 9.80, 120 in stock") when creating a quotation or invoice. This only gathers and totals facts from
 * the records; the model decides what to suggest and says which records it used.
 */

export type HistoryDoc = {
  kind: "quotation" | "invoice";
  number: string;
  customerName: string;
  date: string; // YYYY-MM-DD
  status: string;
  currency: string;
  paymentTerms?: string | null;
  items: unknown;
};

export type StockFact = { code: string; name: string; listPrice: number; cost: number; inStock: number; uom: string };

type Line = {
  date: string; doc: string; kind: HistoryDoc["kind"]; customer: string; item: string; partNumber: string;
  qty: number; unitPrice: number; currency: string; status: string;
};

const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const words = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Line items stored with a document, whatever names the screen used for their fields. */
export function linesOf(doc: HistoryDoc): Line[] {
  const items = Array.isArray(doc.items) ? doc.items : [];
  const out: Line[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const it = raw as Record<string, unknown>;
    const item = String(it.description ?? it.name ?? it.itemName ?? it.item ?? "").trim();
    const partNumber = String(it.partNumber ?? it.code ?? it.itemCode ?? "").trim();
    if (!item && !partNumber) continue;
    const qty = num(it.qty ?? it.quantity);
    let unitPrice = num(it.unitPrice ?? it.rate ?? it.price);
    if (!unitPrice && qty) unitPrice = num(it.amount) / qty;
    out.push({
      date: doc.date, doc: doc.number, kind: doc.kind, customer: doc.customerName, item, partNumber,
      qty, unitPrice: round2(unitPrice), currency: doc.currency, status: doc.status,
    });
  }
  return out;
}

/** Every word of the search appears in the item's name or code ("steel pipe" finds "Steel Pipe 2in"). */
export function matchesItem(line: { item: string; partNumber: string }, query: string): boolean {
  const q = words(query).split(" ").filter(Boolean);
  if (!q.length) return true;
  const hay = `${words(line.item)} ${words(line.partNumber)}`;
  return q.every((w) => hay.includes(w));
}

function mostCommon(values: string[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) || 0) + 1);
  let best: string | null = null;
  let n = 0;
  for (const [v, c] of counts) if (c > n) { best = v; n = c; }
  return best;
}

/**
 * Lines, per-item totals and the customer's usual terms, newest first. `stock` adds list price,
 * cost and quantity on hand for the items found.
 */
export function summarizeSalesHistory(docs: HistoryDoc[], opts: { item?: string; stock?: StockFact[]; maxLines?: number } = {}) {
  const lines = docs.flatMap(linesOf)
    .filter((l) => !opts.item || matchesItem(l, opts.item))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const byItem = new Map<string, Line[]>();
  for (const l of lines) {
    const key = words(l.partNumber) || words(l.item);
    if (!byItem.has(key)) byItem.set(key, []);
    byItem.get(key)!.push(l);
  }
  const stockFor = (l: Line) => (opts.stock || []).find((s) =>
    (l.partNumber && words(s.code) === words(l.partNumber)) || words(s.name) === words(l.item));

  const items = [...byItem.values()].map((ls) => {
    const prices = ls.map((l) => l.unitPrice).filter((p) => p > 0);
    const last = ls[0];
    const stock = stockFor(last);
    return {
      item: last.item, partNumber: last.partNumber || undefined,
      timesQuoted: ls.filter((l) => l.kind === "quotation").length,
      timesInvoiced: ls.filter((l) => l.kind === "invoice").length,
      lastPrice: last.unitPrice, lastDate: last.date, lastDoc: last.doc,
      minPrice: prices.length ? Math.min(...prices) : 0,
      maxPrice: prices.length ? Math.max(...prices) : 0,
      avgPrice: prices.length ? round2(prices.reduce((a, b) => a + b, 0) / prices.length) : 0,
      usualQty: Number(mostCommon(ls.map((l) => String(l.qty)).filter((q) => q !== "0")) || 0),
      totalQty: ls.reduce((a, l) => a + l.qty, 0),
      currency: last.currency,
      ...(stock ? { listPrice: stock.listPrice, cost: stock.cost, inStock: stock.inStock, uom: stock.uom } : {}),
    };
  }).sort((a, b) => b.timesQuoted + b.timesInvoiced - (a.timesQuoted + a.timesInvoiced)).slice(0, 15);

  const customers = [...new Set(docs.map((d) => d.customerName).filter(Boolean))];
  return {
    documents: { quotations: docs.filter((d) => d.kind === "quotation").length, invoices: docs.filter((d) => d.kind === "invoice").length },
    customers: customers.slice(0, 10),
    usualPaymentTerms: mostCommon(docs.map((d) => String(d.paymentTerms || "").trim())),
    usualCurrency: mostCommon(docs.map((d) => d.currency)),
    items,
    recentLines: lines.slice(0, opts.maxLines ?? 20),
    // Items asked about that were never sold but are in the item master.
    ...(opts.item && !lines.length && opts.stock?.length ? { stockOnly: opts.stock.slice(0, 5) } : {}),
    note: lines.length || opts.stock?.length
      ? "Facts from this company's records. Suggest from them (usual items, quantities, prices, terms, margin over cost, stock); say which records you used, and that the user decides."
      : "No matching quotations or invoices in this period.",
  };
}
