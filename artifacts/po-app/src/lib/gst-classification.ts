/**
 * Frontend re-exports of the shared Singapore GST classification engine.
 * Source of truth: @workspace/gst-sg
 */
export {
  classifyTransaction,
  listTaxCodes,
  getTaxCode,
  assessInputTax,
  isExcludedFromTaxablePurchases,
  contributeToF5,
  finalizeF5Boxes,
  taxCodeFromTreatment,
  treatmentFromTaxCode,
  GST_TREATMENTS,
  GST_CATEGORY_OPTIONS,
  GST_TAX_CODES,
} from "@workspace/gst-sg";

export type {
  ClassifyTransactionInput,
  ClassificationResult,
  GstTaxCode,
  GstTreatment,
  InputTaxEligibility,
  ProductServiceCategory,
  TaxCodeDefinition,
} from "@workspace/gst-sg";

/** Call API classify endpoint (server-side rules + audit-friendly). */
export async function classifyViaApi(
  input: import("@workspace/gst-sg").ClassifyTransactionInput,
): Promise<import("@workspace/gst-sg").ClassificationResult> {
  const res = await fetch("/api/gst/classify", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw new Error(e.error || "GST classification failed");
  }
  return res.json();
}
