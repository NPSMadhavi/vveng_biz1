import type { InputTaxEligibility, ProductServiceCategory } from "./types";

export interface InputTaxAssessment {
  eligibility: InputTaxEligibility;
  reason: string;
  blocked: boolean;
  flags: string[];
}

const BLOCKED_CATEGORY_REASONS: Partial<Record<string, string>> = {
  private_personal: "Private / personal expense — input tax not claimable",
  motor_car_private: "Disallowed motor car expenses (private car) — blocked input tax",
  club_subscription: "Club subscription fees — generally blocked input tax",
  medical: "Medical expenses — input tax restricted under IRAS rules",
  entertainment: "Entertainment / domestic hospitality — often blocked or restricted",
  domestic_accommodation: "Domestic accommodation — generally blocked input tax",
};

const BLOCKED_TEXT_PATTERN =
  /\b(personal|private\s*use|family\s*benefit|sports\s*club|country\s*club|disallowed\s*motor|private\s*car|medical\s*expense|entertainment|domestic\s*accommodation)\b/i;

const PARTIAL_TEXT_PATTERN =
  /\b(partial\s*exempt|exempt\s*supply|mixed\s*supply|apportion)\b/i;

/**
 * Assess input-tax claimability for a purchase.
 * Never auto-allow merely because the supplier charged 9% GST.
 */
export function assessInputTax(opts: {
  category?: ProductServiceCategory | string;
  description?: string;
  partyGstRegistered?: boolean | null;
  hasTaxInvoice?: boolean | null;
  businessPurpose?: boolean | null;
  gstCharged?: boolean;
  taxCodeHint?: string;
}): InputTaxAssessment {
  const flags: string[] = [];
  const cat = (opts.category || "").toString();
  const text = `${cat} ${opts.description || ""}`;

  if (opts.taxCodeHint === "BL" || opts.taxCodeHint === "NR" || opts.taxCodeHint === "EP" || opts.taxCodeHint === "OP") {
    return {
      eligibility: "non_claimable",
      reason: `Tax code ${opts.taxCodeHint} does not allow input tax claim`,
      blocked: true,
      flags: ["tax_code_blocks_claim"],
    };
  }

  if (BLOCKED_CATEGORY_REASONS[cat]) {
    return {
      eligibility: "non_claimable",
      reason: BLOCKED_CATEGORY_REASONS[cat]!,
      blocked: true,
      flags: ["blocked_category"],
    };
  }

  if (BLOCKED_TEXT_PATTERN.test(text)) {
    return {
      eligibility: "non_claimable",
      reason: "Description/category indicates blocked or private expense",
      blocked: true,
      flags: ["blocked_text_match"],
    };
  }

  if (opts.businessPurpose === false) {
    return {
      eligibility: "non_claimable",
      reason: "Not incurred for business purposes",
      blocked: true,
      flags: ["not_business_purpose"],
    };
  }

  if (opts.hasTaxInvoice === false && opts.gstCharged) {
    flags.push("missing_tax_invoice");
    return {
      eligibility: "non_claimable",
      reason: "Valid supporting tax invoice required to claim input tax",
      blocked: true,
      flags,
    };
  }

  if (opts.partyGstRegistered === false && opts.gstCharged) {
    flags.push("supplier_not_gst_registered");
    return {
      eligibility: "non_claimable",
      reason: "Supplier not GST-registered — do not claim input tax",
      blocked: true,
      flags,
    };
  }

  if (PARTIAL_TEXT_PATTERN.test(text)) {
    flags.push("partial_exemption_review");
    return {
      eligibility: "partially_claimable",
      reason: "May relate to exempt/mixed supplies — apply partial exemption rules",
      blocked: false,
      flags,
    };
  }

  if (!opts.gstCharged) {
    return {
      eligibility: "non_claimable",
      reason: "No GST charged on this purchase",
      blocked: false,
      flags: ["no_gst_charged"],
    };
  }

  if (opts.partyGstRegistered == null || opts.hasTaxInvoice == null || opts.businessPurpose == null) {
    flags.push("insufficient_evidence");
    return {
      eligibility: "fully_claimable",
      reason: "Provisionally claimable — verify tax invoice, supplier GST status and business purpose",
      blocked: false,
      flags,
    };
  }

  return {
    eligibility: "fully_claimable",
    reason: "Eligible input tax subject to normal IRAS recovery conditions",
    blocked: false,
    flags,
  };
}

/** Hard exclusions that must never feed F5 Box 5 / Box 7 (IRAS). */
export function isExcludedFromTaxablePurchases(category?: string, description?: string): boolean {
  const text = `${category || ""} ${description || ""}`;
  return /\b(payroll\s*payment|employee\s*salar|staff\s*salar|salar(y|ies)|wages?\b|employer\s*cpf|cpf\s*contribution|central\s*provident\s*fund|\bcpf\b|staff\s*medical|medical\s*insurance|sports\s*club|country\s*club|family\s*benefit|private\s*(expense|use|car)|personal\s*expense|residential.*(rent|lease)|(rent|lease).*residential|disallowed\s*motor|bank\s*charg|overseas\s*hotel)\b/i.test(
    text,
  );
}
