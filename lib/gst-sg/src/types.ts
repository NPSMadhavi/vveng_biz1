/** Shared Singapore GST classification types (IRAS-aligned). */

export const GST_TREATMENTS = [
  "none",
  "standard_rated",
  "zero_rated",
  "exempt",
  "out_of_scope",
] as const;
export type GstTreatment = (typeof GST_TREATMENTS)[number];

export const GST_SIDES = ["supply", "purchase"] as const;
export type GstSide = (typeof GST_SIDES)[number];

export const INPUT_TAX_ELIGIBILITY = [
  "fully_claimable",
  "partially_claimable",
  "non_claimable",
] as const;
export type InputTaxEligibility = (typeof INPUT_TAX_ELIGIBILITY)[number];

export const CLASSIFICATION_CONFIDENCE = [
  "high",
  "medium",
  "low",
  "manual_review",
] as const;
export type ClassificationConfidence = (typeof CLASSIFICATION_CONFIDENCE)[number];

/** IRAS-style tax codes used in BizOne SG. */
export type GstTaxCode =
  | "SR" // Standard-rated supply 9%
  | "ZR" // Zero-rated supply
  | "ES33" // Exempt supply
  | "OS" // Out-of-scope supply
  | "TX7" // Standard-rated purchase (claimable input)
  | "ZP" // Zero-rated purchase
  | "EP" // Exempt purchase
  | "NR" // Non-registered / non-claimable purchase
  | "OP" // Out-of-scope purchase
  | "IM" // Import GST (goods)
  | "IGDS" // Import GST Deferment Scheme
  | "RC" // Reverse charge (imported services / LVG)
  | "CA" // Customer accounting (prescribed goods)
  | "BL"; // Blocked / disallowed input tax

export type F5Box =
  | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
  | 9 | 10 | 11 | 12 | 13 | 14
  | 15 | 16 | 17;

export type PlaceOfSupply =
  | "singapore"
  | "overseas"
  | "outside_singapore_goods"
  | "unknown";

export type GoodsLocation =
  | "singapore"
  | "overseas"
  | "in_transit_outside_sg"
  | "unknown";

export type PartyCountry = "SG" | "OVERSEAS" | "UNKNOWN";

export type ProductServiceCategory =
  | "goods_general"
  | "goods_food_beverage"
  | "goods_construction"
  | "goods_export"
  | "services_local"
  | "services_it_software"
  | "services_professional"
  | "services_marketing"
  | "services_rental_commercial"
  | "services_rental_residential"
  | "services_financial"
  | "services_international"
  | "services_imported"
  | "interest_loan"
  | "securities_shares"
  | "investment_precious_metals"
  | "private_personal"
  | "motor_car_private"
  | "club_subscription"
  | "medical"
  | "entertainment"
  | "domestic_accommodation"
  | "import_goods"
  | "import_lvg"
  | "marketplace"
  | "other";

export interface ClassifyTransactionInput {
  side: GstSide;
  /** High-level transaction kind */
  transactionType?:
    | "sales_invoice"
    | "purchase_bill"
    | "vendor_invoice"
    | "credit_note"
    | "debit_note"
    | "income"
    | "expense"
    | "fixed_asset"
    | "inventory"
    | "other";
  category?: ProductServiceCategory | string;
  description?: string;
  partyCountry?: PartyCountry | string;
  partyGstRegistered?: boolean | null;
  placeOfSupply?: PlaceOfSupply;
  goodsLocation?: GoodsLocation;
  /** True when goods/services are exported and export evidence will be maintained */
  exportStatus?: boolean;
  importStatus?: boolean;
  /** Imported services / LVG potentially subject to reverse charge */
  reverseChargeCandidate?: boolean;
  customerAccountingCandidate?: boolean;
  /** Company (buyer) is GST-registered */
  companyGstRegistered?: boolean;
  /** Prevailing standard rate (default 9) */
  standardRate?: number;
  /** Explicit override tax code from authorized user */
  overrideTaxCode?: GstTaxCode;
  overrideReason?: string;
  /** Soft flags from UI */
  isOverseasParty?: boolean;
  hasExportEvidence?: boolean | null;
  hasTaxInvoice?: boolean | null;
  businessPurpose?: boolean | null;
}

export interface F5BoxMapping {
  /** Net taxable / reported value boxes */
  valueBoxes: F5Box[];
  /** Output / input GST boxes */
  gstBoxes: F5Box[];
  notes: string[];
}

export interface ClassificationResult {
  taxCode: GstTaxCode;
  gstTreatment: GstTreatment;
  gstRate: number;
  side: GstSide;
  inputTaxEligibility: InputTaxEligibility;
  inputTaxReason: string | null;
  f5: F5BoxMapping;
  confidence: ClassificationConfidence;
  needsManualReview: boolean;
  reviewFlags: string[];
  explanation: string[];
  rulesApplied: string[];
  overrideApplied: boolean;
}

export interface TaxCodeDefinition {
  code: GstTaxCode;
  label: string;
  side: GstSide | "both";
  gstTreatment: GstTreatment;
  defaultRate: number;
  inputTaxEligibility: InputTaxEligibility;
  f5: F5BoxMapping;
  description: string;
}
