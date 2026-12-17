import { getTaxCode } from "./tax-codes";
import { assessInputTax, isExcludedFromTaxablePurchases } from "./input-tax";
import type {
  ClassificationResult,
  ClassifyTransactionInput,
  GstTaxCode,
  GstTreatment,
  PartyCountry,
  PlaceOfSupply,
  GoodsLocation,
} from "./types";

function normCountry(c?: string | PartyCountry): PartyCountry {
  if (!c) return "UNKNOWN";
  const u = String(c).trim().toUpperCase();
  if (u === "SG" || u === "SGP" || u === "SINGAPORE") return "SG";
  if (u === "UNKNOWN" || u === "") return "UNKNOWN";
  if (u === "OVERSEAS") return "OVERSEAS";
  // Any other ISO / country name → overseas
  return "OVERSEAS";
}

function isSgPlace(p?: PlaceOfSupply): boolean {
  return !p || p === "singapore";
}

function goodsInSingapore(g?: GoodsLocation): boolean {
  return !g || g === "singapore";
}

function resultFromCode(
  code: GstTaxCode,
  opts: {
    side: ClassificationResult["side"];
    standardRate: number;
    confidence: ClassificationResult["confidence"];
    explanation: string[];
    rulesApplied: string[];
    reviewFlags?: string[];
    overrideApplied?: boolean;
    inputOverride?: ReturnType<typeof assessInputTax>;
  },
): ClassificationResult {
  const def = getTaxCode(code)!;
  const rate = def.defaultRate === 9 ? opts.standardRate : def.defaultRate;
  const input = opts.inputOverride ?? {
    eligibility: def.inputTaxEligibility,
    reason: def.inputTaxEligibility === "fully_claimable"
      ? "Eligible under tax code rules"
      : "Not claimable under tax code rules",
    blocked: def.inputTaxEligibility === "non_claimable",
    flags: [] as string[],
  };

  const reviewFlags = [...(opts.reviewFlags || [])];
  if (input.flags.includes("insufficient_evidence") || input.flags.includes("partial_exemption_review")) {
    reviewFlags.push(...input.flags);
  }

  const needsManualReview =
    opts.confidence === "manual_review" ||
    opts.confidence === "low" ||
    reviewFlags.length > 0;

  return {
    taxCode: code,
    gstTreatment: def.gstTreatment,
    gstRate: rate,
    side: opts.side,
    inputTaxEligibility: input.eligibility,
    inputTaxReason: input.reason,
    f5: def.f5,
    confidence: needsManualReview && opts.confidence === "high" ? "medium" : opts.confidence,
    needsManualReview,
    reviewFlags: [...new Set(reviewFlags)],
    explanation: opts.explanation,
    rulesApplied: opts.rulesApplied,
    overrideApplied: !!opts.overrideApplied,
  };
}

const EXEMPT_SUPPLY_CATEGORIES = new Set([
  "services_financial",
  "interest_loan",
  "securities_shares",
  "investment_precious_metals",
  "services_rental_residential",
]);

const LOCAL_TAXABLE_SERVICE_CATEGORIES = new Set([
  "services_local",
  "services_it_software",
  "services_professional",
  "services_marketing",
  "services_rental_commercial",
]);

const LOCAL_TAXABLE_GOODS_CATEGORIES = new Set([
  "goods_general",
  "goods_food_beverage",
  "goods_construction",
]);

/**
 * Recommend GST classification from transaction facts.
 * Never classifies solely by customer country. Flags uncertain cases for review.
 */
export function classifyTransaction(input: ClassifyTransactionInput): ClassificationResult {
  const standardRate = Number.isFinite(input.standardRate) ? Number(input.standardRate) : 9;
  const side = input.side;
  const country = normCountry(input.partyCountry || (input.isOverseasParty ? "OVERSEAS" : "SG"));
  const explanation: string[] = [];
  const rulesApplied: string[] = [];
  const reviewFlags: string[] = [];

  // Authorized override
  if (input.overrideTaxCode) {
    if (!input.overrideReason?.trim()) {
      reviewFlags.push("override_missing_reason");
    }
    rulesApplied.push("manual_override");
    explanation.push(
      `Manual override to ${input.overrideTaxCode}${input.overrideReason ? `: ${input.overrideReason}` : ""}`,
    );
    return resultFromCode(input.overrideTaxCode, {
      side,
      standardRate,
      confidence: "high",
      explanation,
      rulesApplied,
      reviewFlags,
      overrideApplied: true,
    });
  }

  if (side === "supply") {
    return classifySupply(input, {
      standardRate,
      country,
      explanation,
      rulesApplied,
      reviewFlags,
    });
  }
  return classifyPurchase(input, {
    standardRate,
    country,
    explanation,
    rulesApplied,
    reviewFlags,
  });
}

function classifySupply(
  input: ClassifyTransactionInput,
  ctx: {
    standardRate: number;
    country: PartyCountry;
    explanation: string[];
    rulesApplied: string[];
    reviewFlags: string[];
  },
): ClassificationResult {
  const { standardRate, country, explanation, rulesApplied, reviewFlags } = ctx;
  const cat = (input.category || "other").toString();

  // Out-of-scope: goods never enter Singapore / overseas-to-overseas
  if (
    input.goodsLocation === "in_transit_outside_sg" ||
    (input.goodsLocation === "overseas" && input.placeOfSupply === "outside_singapore_goods") ||
    input.placeOfSupply === "outside_singapore_goods"
  ) {
    rulesApplied.push("out_of_scope_goods_location");
    explanation.push(
      "Goods / supply appear outside Singapore GST scope (do not treat as zero-rated merely because the customer is overseas).",
    );
    if (input.goodsLocation === "unknown" || input.placeOfSupply === "unknown") {
      reviewFlags.push("confirm_out_of_scope");
    }
    return resultFromCode("OS", {
      side: "supply",
      standardRate,
      confidence: reviewFlags.length ? "manual_review" : "high",
      explanation,
      rulesApplied,
      reviewFlags,
    });
  }

  // Exempt supplies — only for qualifying categories (never "all finance")
  if (EXEMPT_SUPPLY_CATEGORIES.has(cat)) {
    rulesApplied.push("exempt_category");
    if (cat === "services_rental_residential") {
      explanation.push("Qualifying residential property lease — generally exempt (verify statutory conditions).");
    } else if (cat === "interest_loan" || cat === "services_financial") {
      explanation.push("Qualifying financial service / interest — exempt only if statutory conditions are met.");
      reviewFlags.push("verify_financial_exemption");
    } else if (cat === "investment_precious_metals") {
      explanation.push("Qualifying investment precious metals — exempt if investment-grade conditions met.");
      reviewFlags.push("verify_ipm_exemption");
    } else {
      explanation.push("Category mapped to exempt supply — verify IRAS exemption conditions.");
      reviewFlags.push("verify_exemption");
    }
    return resultFromCode("ES33", {
      side: "supply",
      standardRate,
      confidence: reviewFlags.length ? "medium" : "high",
      explanation,
      rulesApplied,
      reviewFlags,
    });
  }

  // Commercial rental is standard-rated (explicit contrast to residential)
  if (cat === "services_rental_commercial") {
    rulesApplied.push("commercial_rental_sr");
    explanation.push("Commercial property rental is generally standard-rated at the prevailing GST rate.");
    return resultFromCode("SR", {
      side: "supply",
      standardRate,
      confidence: "high",
      explanation,
      rulesApplied,
      reviewFlags,
    });
  }

  // Zero-rated: export of goods with evidence, or qualifying international services
  const exportGoods =
    input.exportStatus === true ||
    cat === "goods_export" ||
    (LOCAL_TAXABLE_GOODS_CATEGORIES.has(cat) && country === "OVERSEAS" && input.exportStatus !== false);

  if (exportGoods && (cat.startsWith("goods_") || cat === "other" || !cat)) {
    rulesApplied.push("export_goods_zero_rated");
    if (input.hasExportEvidence === false) {
      reviewFlags.push("missing_export_evidence");
      explanation.push("Export indicated but export evidence missing — do not zero-rate until documents are available.");
      return resultFromCode("SR", {
        side: "supply",
        standardRate,
        confidence: "manual_review",
        explanation: [
          ...explanation,
          "Fallback: treat as standard-rated pending export proof (shipping docs, export declaration, commercial invoice).",
        ],
        rulesApplied,
        reviewFlags,
      });
    }
    if (input.hasExportEvidence == null) {
      reviewFlags.push("confirm_export_evidence");
    }
    explanation.push(
      "Export of goods from Singapore — zero-rated only if IRAS export conditions and supporting documents are satisfied.",
    );
    // Overseas customer alone is NOT enough — require exportStatus or goods_export
    if (!input.exportStatus && cat !== "goods_export") {
      reviewFlags.push("overseas_customer_not_automatic_zr");
      explanation.push("Customer is overseas but export status not confirmed — flagged for review.");
      return resultFromCode("ZR", {
        side: "supply",
        standardRate,
        confidence: "manual_review",
        explanation,
        rulesApplied,
        reviewFlags,
      });
    }
    return resultFromCode("ZR", {
      side: "supply",
      standardRate,
      confidence: reviewFlags.length ? "medium" : "high",
      explanation,
      rulesApplied,
      reviewFlags,
    });
  }

  if (cat === "services_international" || (input.exportStatus && cat.startsWith("services_"))) {
    rulesApplied.push("international_services_check");
    explanation.push(
      "Possible qualifying international service — verify exact IRAS category, contractual recipient, overseas establishment and place of use.",
    );
    reviewFlags.push("verify_international_services_conditions");
    if (country === "SG" && isSgPlace(input.placeOfSupply)) {
      explanation.push("Recipient/place appears Singapore — not zero-rated; classify as standard-rated.");
      return resultFromCode("SR", {
        side: "supply",
        standardRate,
        confidence: "high",
        explanation,
        rulesApplied,
        reviewFlags: [],
      });
    }
    return resultFromCode("ZR", {
      side: "supply",
      standardRate,
      confidence: "manual_review",
      explanation,
      rulesApplied,
      reviewFlags,
    });
  }

  // Never auto ZR solely because party is overseas
  if (country === "OVERSEAS" && !input.exportStatus && cat.startsWith("services_")) {
    rulesApplied.push("overseas_customer_local_service_guard");
    explanation.push(
      "Overseas customer does not automatically zero-rate a service. Classified standard-rated unless international-services conditions are proven.",
    );
    reviewFlags.push("confirm_not_international_service");
    return resultFromCode("SR", {
      side: "supply",
      standardRate,
      confidence: "medium",
      explanation,
      rulesApplied,
      reviewFlags,
    });
  }

  // Default local taxable supplies
  if (
    LOCAL_TAXABLE_GOODS_CATEGORIES.has(cat) ||
    LOCAL_TAXABLE_SERVICE_CATEGORIES.has(cat) ||
    goodsInSingapore(input.goodsLocation) && isSgPlace(input.placeOfSupply)
  ) {
    rulesApplied.push("standard_rated_local_supply");
    explanation.push(
      "Supply made in Singapore with no applicable zero-rating, exemption or out-of-scope relief — standard-rated.",
    );
    return resultFromCode("SR", {
      side: "supply",
      standardRate,
      confidence: cat === "other" ? "medium" : "high",
      explanation,
      rulesApplied,
      reviewFlags: cat === "other" ? ["confirm_category"] : [],
    });
  }

  rulesApplied.push("default_supply_sr");
  explanation.push("Insufficient specialised indicators — defaulting to standard-rated; please confirm category and place of supply.");
  reviewFlags.push("default_classification");
  return resultFromCode("SR", {
    side: "supply",
    standardRate,
    confidence: "manual_review",
    explanation,
    rulesApplied,
    reviewFlags,
  });
}

function classifyPurchase(
  input: ClassifyTransactionInput,
  ctx: {
    standardRate: number;
    country: PartyCountry;
    explanation: string[];
    rulesApplied: string[];
    reviewFlags: string[];
  },
): ClassificationResult {
  const { standardRate, country, explanation, rulesApplied, reviewFlags } = ctx;
  const cat = (input.category || "other").toString();

  // Blocked / disallowed input tax categories
  const blockedAssessment = assessInputTax({
    category: cat,
    description: input.description,
    partyGstRegistered: input.partyGstRegistered,
    hasTaxInvoice: input.hasTaxInvoice,
    businessPurpose: input.businessPurpose,
    gstCharged: true,
  });

  if (
    blockedAssessment.blocked &&
    (cat === "private_personal" ||
      cat === "motor_car_private" ||
      cat === "club_subscription" ||
      cat === "medical" ||
      cat === "entertainment" ||
      cat === "domestic_accommodation" ||
      blockedAssessment.flags.includes("blocked_category") ||
      blockedAssessment.flags.includes("blocked_text_match"))
  ) {
    rulesApplied.push("blocked_input_tax");
    explanation.push(blockedAssessment.reason);
    return resultFromCode("BL", {
      side: "purchase",
      standardRate,
      confidence: "high",
      explanation,
      rulesApplied,
      reviewFlags,
      inputOverride: blockedAssessment,
    });
  }

  if (isExcludedFromTaxablePurchases(cat, input.description)) {
    rulesApplied.push("excluded_box5_category");
    explanation.push("Category excluded from taxable purchases (e.g. salary/CPF/personal) — non-claimable for F5 Box 5/7.");
    return resultFromCode("NR", {
      side: "purchase",
      standardRate,
      confidence: "high",
      explanation,
      rulesApplied,
      reviewFlags,
      inputOverride: {
        eligibility: "non_claimable",
        reason: explanation[explanation.length - 1],
        blocked: true,
        flags: ["excluded_box5"],
      },
    });
  }

  // Customer accounting
  if (input.customerAccountingCandidate) {
    rulesApplied.push("customer_accounting_candidate");
    explanation.push("Prescribed goods / customer accounting candidate — validate supplier & customer eligibility; avoid duplicate GST.");
    reviewFlags.push("verify_customer_accounting");
    return resultFromCode("CA", {
      side: "purchase",
      standardRate,
      confidence: "manual_review",
      explanation,
      rulesApplied,
      reviewFlags,
    });
  }

  // Reverse charge — never automatic for every overseas service
  if (input.reverseChargeCandidate || (cat === "services_imported" && country === "OVERSEAS")) {
    rulesApplied.push("reverse_charge_check");
    if (!input.companyGstRegistered) {
      explanation.push("Company not GST-registered — reverse charge generally not applied.");
      return resultFromCode("OP", {
        side: "purchase",
        standardRate,
        confidence: "medium",
        explanation,
        rulesApplied,
        reviewFlags: ["confirm_rc_not_applicable"],
      });
    }
    explanation.push(
      "Imported services / LVG may be subject to reverse charge. Verify GST registration thresholds and RC rules before applying.",
    );
    reviewFlags.push("verify_reverse_charge_applicability");
    return resultFromCode("RC", {
      side: "purchase",
      standardRate,
      confidence: "manual_review",
      explanation,
      rulesApplied,
      reviewFlags,
      inputOverride: assessInputTax({
        category: cat,
        description: input.description,
        partyGstRegistered: true, // RC accounted by registrant
        hasTaxInvoice: input.hasTaxInvoice ?? true,
        businessPurpose: input.businessPurpose ?? true,
        gstCharged: true,
        taxCodeHint: "RC",
      }),
    });
  }

  // Import GST
  if (input.importStatus || cat === "import_goods") {
    rulesApplied.push("import_gst");
    explanation.push("Import of goods — classify as import GST (not zero-rated/out-of-scope by default).");
    return resultFromCode("IM", {
      side: "purchase",
      standardRate,
      confidence: "high",
      explanation,
      rulesApplied,
      reviewFlags,
      inputOverride: assessInputTax({
        category: cat,
        description: input.description,
        partyGstRegistered: true,
        hasTaxInvoice: input.hasTaxInvoice ?? true,
        businessPurpose: input.businessPurpose ?? true,
        gstCharged: true,
        taxCodeHint: "IM",
      }),
    });
  }

  if (cat === "import_lvg") {
    rulesApplied.push("import_lvg");
    explanation.push("Imported low-value goods — check LVG / reverse-charge / marketplace rules (Boxes 16–17).");
    reviewFlags.push("verify_lvg_rules");
    return resultFromCode("RC", {
      side: "purchase",
      standardRate,
      confidence: "manual_review",
      explanation,
      rulesApplied,
      reviewFlags,
    });
  }

  // Out-of-scope overseas purchase (not import into SG)
  if (country === "OVERSEAS" && input.placeOfSupply === "outside_singapore_goods") {
    rulesApplied.push("out_of_scope_purchase");
    explanation.push("Overseas purchase outside Singapore GST scope — do not auto-classify as zero-rated.");
    return resultFromCode("OP", {
      side: "purchase",
      standardRate,
      confidence: "high",
      explanation,
      rulesApplied,
      reviewFlags,
    });
  }

  // Exempt purchase categories
  if (EXEMPT_SUPPLY_CATEGORIES.has(cat)) {
    rulesApplied.push("exempt_purchase");
    explanation.push("Purchase of qualifying exempt supply — no GST; input claim generally not available.");
    reviewFlags.push("verify_exemption");
    return resultFromCode("EP", {
      side: "purchase",
      standardRate,
      confidence: "medium",
      explanation,
      rulesApplied,
      reviewFlags,
    });
  }

  // Zero-rated purchase
  if (input.exportStatus || cat === "goods_export" || cat === "services_international") {
    rulesApplied.push("zero_rated_purchase");
    explanation.push("Purchase appears zero-rated (0% GST charged) — no input GST to claim; value may still be taxable purchase.");
    return resultFromCode("ZP", {
      side: "purchase",
      standardRate,
      confidence: "medium",
      explanation,
      rulesApplied,
      reviewFlags: ["confirm_zero_rated_purchase"],
    });
  }

  // Non-GST-registered local supplier
  if (country === "SG" && input.partyGstRegistered === false) {
    rulesApplied.push("non_gst_supplier");
    explanation.push("Singapore supplier not GST-registered — no claimable input tax.");
    return resultFromCode("NR", {
      side: "purchase",
      standardRate,
      confidence: "high",
      explanation,
      rulesApplied,
      reviewFlags,
    });
  }

  // Standard-rated local purchase
  if (country === "SG" || country === "UNKNOWN") {
    rulesApplied.push("standard_rated_purchase");
    explanation.push(
      "Local taxable purchase — standard-rated; input tax claimable only with valid tax invoice, business purpose and eligibility.",
    );
    const inputAssess = assessInputTax({
      category: cat,
      description: input.description,
      partyGstRegistered: input.partyGstRegistered,
      hasTaxInvoice: input.hasTaxInvoice,
      businessPurpose: input.businessPurpose,
      gstCharged: true,
      taxCodeHint: "TX7",
    });
    if (inputAssess.blocked) {
      return resultFromCode("BL", {
        side: "purchase",
        standardRate,
        confidence: "high",
        explanation: [...explanation, inputAssess.reason],
        rulesApplied: [...rulesApplied, "input_tax_blocked"],
        reviewFlags,
        inputOverride: inputAssess,
      });
    }
    if (input.partyGstRegistered == null) {
      reviewFlags.push("confirm_supplier_gst_status");
    }
    return resultFromCode("TX7", {
      side: "purchase",
      standardRate,
      confidence: reviewFlags.length ? "medium" : "high",
      explanation,
      rulesApplied,
      reviewFlags,
      inputOverride: inputAssess,
    });
  }

  // Overseas supplier without RC/import flags
  rulesApplied.push("overseas_purchase_ambiguous");
  explanation.push(
    "Overseas supplier invoice — do not auto zero-rate or out-of-scope. Clarify import, reverse charge, or out-of-scope treatment.",
  );
  reviewFlags.push("overseas_purchase_needs_review");
  return resultFromCode("OP", {
    side: "purchase",
    standardRate,
    confidence: "manual_review",
    explanation,
    rulesApplied,
    reviewFlags,
  });
}

/** Map stored gstTreatment + side → default tax code (legacy documents). */
export function taxCodeFromTreatment(
  treatment: GstTreatment | string | null | undefined,
  side: "supply" | "purchase",
  opts?: { claimable?: boolean; gstAmount?: number },
): GstTaxCode {
  const t = (treatment || "standard_rated") as GstTreatment;
  if (side === "supply") {
    if (t === "zero_rated") return "ZR";
    if (t === "exempt") return "ES33";
    if (t === "none" || t === "out_of_scope") return "OS";
    return "SR";
  }
  if (t === "zero_rated") return "ZP";
  if (t === "exempt") return "EP";
  if (t === "none" || t === "out_of_scope") return "OP";
  if (opts?.claimable === false || !(opts?.gstAmount && opts.gstAmount > 0)) return "NR";
  return "TX7";
}

/** Treatment for UI dropdowns from tax code. */
export function treatmentFromTaxCode(code: GstTaxCode | string): GstTreatment {
  return getTaxCode(code)?.gstTreatment ?? "standard_rated";
}
