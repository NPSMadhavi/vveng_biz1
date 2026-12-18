import type { QueryClient } from "@tanstack/react-query";
import {
  getListInvoicesQueryKey,
  getListPurchaseQuotationsQueryKey,
  getListPurchaseOrdersQueryKey,
  getListQuotationsQueryKey,
  getListDeliveryOrdersQueryKey,
  getListSalesOrdersQueryKey,
} from "@workspace/api-client-react";

export type DocumentListKind =
  | "invoices"
  | "purchase-quotations"
  | "purchase-orders"
  | "quotations"
  | "sales-orders"
  | "delivery-orders"
  | "proforma-invoices"
  | "vendor-proforma-invoices"
  | "vendor-invoices"
  | "credit-notes"
  | "debit-notes"
  | "grn";

const QUERY_KEYS: Record<DocumentListKind, readonly unknown[]> = {
  invoices: getListInvoicesQueryKey(),
  "purchase-quotations": getListPurchaseQuotationsQueryKey(),
  "purchase-orders": getListPurchaseOrdersQueryKey(),
  quotations: getListQuotationsQueryKey(),
  "sales-orders": getListSalesOrdersQueryKey(),
  "delivery-orders": getListDeliveryOrdersQueryKey(),
  "proforma-invoices": ["proforma-invoices"],
  "vendor-proforma-invoices": ["vendor-proforma-invoices"],
  "vendor-invoices": ["vendor-invoices"],
  "credit-notes": ["credit-notes"],
  "debit-notes": ["debit-notes"],
  grn: ["grns"],
};

/** Invalidate the list cache for a document module after create/update/delete. */
export function invalidateDocumentList(
  queryClient: QueryClient,
  kind: DocumentListKind,
): Promise<void> {
  const key = QUERY_KEYS[kind];
  if (kind === "credit-notes") {
    return Promise.all(["credit-notes", "journal-entries", "customer-statement", "ar-aging", "general-ledger", "trial-balance", "balance-sheet", "profit-loss"]
      .map(name => queryClient.invalidateQueries({ queryKey: [name] }))).then(() => undefined);
  }
  if (!key) return Promise.resolve();
  return queryClient.invalidateQueries({ queryKey: key }).then(() => undefined);
}
