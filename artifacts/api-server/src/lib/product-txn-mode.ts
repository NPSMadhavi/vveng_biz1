/**
 * Single source of truth for product transaction mode + shell visibility.
 * Mirrored for the FE at: artifacts/po-app/src/lib/product-txn-mode.ts (keep identical).
 *
 * Currently always "manpower" (General sidebar is compiled out).
 * Add companies.transaction_mode only when General is re-enabled.
 */

export type ProductTxnMode = "general" | "manpower";

/** Product-wide txn mode until General is re-enabled in the shell. */
export const PRODUCT_TXN_MODE: ProductTxnMode = "manpower";

export function getProductTxnMode(): ProductTxnMode {
  return PRODUCT_TXN_MODE;
}

export type ProductShellVisibility = {
  generalTransactions: boolean;
  manpowerTransactions: boolean;
  inventory: boolean;
};

/** Shell visibility derived from product txn mode. Inventory stays hidden. */
export function getProductShellVisibility(mode: ProductTxnMode = getProductTxnMode()): ProductShellVisibility {
  return {
    generalTransactions: mode === "general",
    manpowerTransactions: mode === "manpower",
    inventory: false,
  };
}
