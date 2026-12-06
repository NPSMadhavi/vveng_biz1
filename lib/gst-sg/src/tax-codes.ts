import type { TaxCodeDefinition } from "./types";

/** Canonical Singapore GST tax-code catalogue with F5 mapping. */
export const GST_TAX_CODES: Record<string, TaxCodeDefinition> = {
  SR: {
    code: "SR",
    label: "Standard-Rated Supply (9%)",
    side: "supply",
    gstTreatment: "standard_rated",
    defaultRate: 9,
    inputTaxEligibility: "non_claimable",
    f5: {
      valueBoxes: [1],
      gstBoxes: [6],
      notes: ["Net taxable supplies → Box 1; output GST → Box 6"],
    },
    description:
      "Taxable supplies of goods/services made in Singapore at the prevailing GST rate, where no zero-rating, exemption or out-of-scope rule applies.",
  },
  ZR: {
    code: "ZR",
    label: "Zero-Rated Supply (0%)",
    side: "supply",
    gstTreatment: "zero_rated",
    defaultRate: 0,
    inputTaxEligibility: "non_claimable",
    f5: {
      valueBoxes: [2],
      gstBoxes: [],
      notes: ["Zero-rated supplies → Box 2; no output GST"],
    },
    description:
      "Exports of goods and qualifying international services that meet IRAS statutory zero-rating conditions. Requires supporting evidence.",
  },
  ES33: {
    code: "ES33",
    label: "Exempt Supply",
    side: "supply",
    gstTreatment: "exempt",
    defaultRate: 0,
    inputTaxEligibility: "non_claimable",
    f5: {
      valueBoxes: [3],
      gstBoxes: [],
      notes: ["Exempt supplies → Box 3; related input tax generally restricted"],
    },
    description:
      "Qualifying exempt supplies (e.g. certain financial services, residential property, investment precious metals). Not all financial/property deals are exempt.",
  },
  OS: {
    code: "OS",
    label: "Out-of-Scope Supply",
    side: "supply",
    gstTreatment: "out_of_scope",
    defaultRate: 0,
    inputTaxEligibility: "non_claimable",
    f5: {
      valueBoxes: [13],
      gstBoxes: [],
      notes: ["Outside Singapore GST scope; report revenue in Box 13 where required — not Boxes 1–3"],
    },
    description:
      "Supplies outside the scope of Singapore GST (e.g. overseas-to-overseas goods that never enter Singapore). Do not treat as zero-rated merely because the customer is overseas.",
  },
  TX7: {
    code: "TX7",
    label: "Standard-Rated Purchase (Claimable)",
    side: "purchase",
    gstTreatment: "standard_rated",
    defaultRate: 9,
    inputTaxEligibility: "fully_claimable",
    f5: {
      valueBoxes: [5],
      gstBoxes: [7],
      notes: ["Taxable purchases net → Box 5; eligible input GST → Box 7"],
    },
    description:
      "Local taxable purchases from GST-registered suppliers for business use, with valid tax invoice and claimable input tax.",
  },
  ZP: {
    code: "ZP",
    label: "Zero-Rated Purchase",
    side: "purchase",
    gstTreatment: "zero_rated",
    defaultRate: 0,
    inputTaxEligibility: "non_claimable",
    f5: {
      valueBoxes: [5],
      gstBoxes: [],
      notes: ["Eligible taxable purchase value may enter Box 5; no input GST charged"],
    },
    description: "Purchases of zero-rated supplies. No GST charged, so no input tax to claim.",
  },
  EP: {
    code: "EP",
    label: "Exempt Purchase",
    side: "purchase",
    gstTreatment: "exempt",
    defaultRate: 0,
    inputTaxEligibility: "non_claimable",
    f5: {
      valueBoxes: [],
      gstBoxes: [],
      notes: ["Exempt purchases: no GST; input recovery generally not available"],
    },
    description: "Purchases of exempt supplies (qualifying financial services, residential property, IPM).",
  },
  NR: {
    code: "NR",
    label: "Non-Registered / Non-Claimable Purchase",
    side: "purchase",
    gstTreatment: "standard_rated",
    defaultRate: 0,
    inputTaxEligibility: "non_claimable",
    f5: {
      valueBoxes: [],
      gstBoxes: [],
      notes: ["Supplier not GST-registered or input tax not claimable"],
    },
    description: "Purchases from non-GST-registered suppliers, or taxable purchases where input tax is not recoverable.",
  },
  OP: {
    code: "OP",
    label: "Out-of-Scope Purchase",
    side: "purchase",
    gstTreatment: "out_of_scope",
    defaultRate: 0,
    inputTaxEligibility: "non_claimable",
    f5: {
      valueBoxes: [],
      gstBoxes: [],
      notes: ["Outside Singapore GST scope — excluded from Boxes 5 & 7"],
    },
    description: "Purchases outside Singapore GST scope (e.g. overseas purchases not subject to Singapore GST).",
  },
  IM: {
    code: "IM",
    label: "Import GST",
    side: "purchase",
    gstTreatment: "standard_rated",
    defaultRate: 9,
    inputTaxEligibility: "fully_claimable",
    f5: {
      valueBoxes: [5],
      gstBoxes: [7],
      notes: ["Import GST paid to Singapore Customs; claimable subject to normal rules"],
    },
    description: "Import of goods into Singapore with import GST paid. Do not confuse with zero-rated or out-of-scope.",
  },
  IGDS: {
    code: "IGDS",
    label: "Import GST Deferment Scheme",
    side: "purchase",
    gstTreatment: "standard_rated",
    defaultRate: 9,
    inputTaxEligibility: "fully_claimable",
    f5: {
      valueBoxes: [5, 9],
      gstBoxes: [7],
      notes: ["IGDS / MES / A3PL imports map to Box 9 where applicable; net still Box 5"],
    },
    description: "Imports under Import GST Deferment Scheme / MES / A3PL — report in Box 9 as applicable.",
  },
  RC: {
    code: "RC",
    label: "Reverse Charge",
    side: "both",
    gstTreatment: "standard_rated",
    defaultRate: 9,
    inputTaxEligibility: "fully_claimable",
    f5: {
      valueBoxes: [1, 5, 14],
      gstBoxes: [6, 7],
      notes: [
        "Reverse charge: Box 14 value; also Box 1 (as supply) and Box 5 (as purchase)",
        "Output GST → Box 6; eligible input → Box 7 (subject to recovery rules)",
      ],
    },
    description:
      "Imported services / imported LVG subject to reverse charge. Not automatic for every overseas invoice — verify GST registration and RC rules.",
  },
  CA: {
    code: "CA",
    label: "Customer Accounting",
    side: "both",
    gstTreatment: "standard_rated",
    defaultRate: 9,
    inputTaxEligibility: "fully_claimable",
    f5: {
      valueBoxes: [1, 5],
      gstBoxes: [6, 7],
      notes: ["Customer accounting for prescribed goods — avoid double GST accounting"],
    },
    description: "Customer accounting for prescribed goods. Supplier and customer eligibility must be validated.",
  },
  BL: {
    code: "BL",
    label: "Blocked / Disallowed Input Tax",
    side: "purchase",
    gstTreatment: "standard_rated",
    defaultRate: 9,
    inputTaxEligibility: "non_claimable",
    f5: {
      valueBoxes: [],
      gstBoxes: [],
      notes: ["GST may have been charged but input tax is blocked under IRAS rules"],
    },
    description:
      "Purchases where GST was charged but input tax is disallowed (private use, blocked motor car, club fees, etc.).",
  },
};

export function getTaxCode(code: string): TaxCodeDefinition | undefined {
  return GST_TAX_CODES[code];
}

export function listTaxCodes(side?: "supply" | "purchase"): TaxCodeDefinition[] {
  return Object.values(GST_TAX_CODES).filter(
    (c) => !side || c.side === side || c.side === "both",
  );
}
