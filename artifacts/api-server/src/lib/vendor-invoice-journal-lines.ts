import { toSgd } from "./exchange-rate.js";

export type VendorJournalLine = { accountId: number; debit: string; credit: string };

export function buildVendorInvoiceJournalLines(
  invoice: {
    totalAmount: number | string;
    gstAmount?: number | string;
    gstTreatment?: string;
    currency?: string | null;
    exchangeRate?: number | string | null;
  },
  accounts: { expense: number; payable: number; inputTax?: number },
): VendorJournalLine[] {
  const total = toSgd(invoice.totalAmount, invoice.currency, invoice.exchangeRate);
  const gst = toSgd(invoice.gstAmount ?? 0, invoice.currency, invoice.exchangeRate);
  const splitGst = (!invoice.gstTreatment || invoice.gstTreatment === "standard_rated") && gst > 0 && accounts.inputTax;
  return [
    { accountId: accounts.expense, debit: (splitGst ? total - gst : total).toFixed(2), credit: "0.00" },
    ...(splitGst ? [{ accountId: accounts.inputTax!, debit: gst.toFixed(2), credit: "0.00" }] : []),
    { accountId: accounts.payable, debit: "0.00", credit: total.toFixed(2) },
  ];
}

/** Compare both sides and accounts, so a GST/account edit is not mistaken for an unchanged total. */
export function vendorInvoiceJournalLinesMatch(
  actual: Array<{ accountId: number; debit: string | null; credit: string | null }>,
  expected: VendorJournalLine[],
): boolean {
  const key = (line: typeof actual[number]) => `${line.accountId}:${Number(line.debit || 0).toFixed(2)}:${Number(line.credit || 0).toFixed(2)}`;
  const expectedKeys = expected.map(key).sort();
  return actual.length === expected.length && actual.map(key).sort().every((value, index) => value === expectedKeys[index]);
}
