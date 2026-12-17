/**
 * IRAS GST F5 ledger mapping rules (from working-paper reference).
 * Box 3 = Exempt supplies · Box 5 = Taxable purchases (incl. expenses & ZR purchases)
 */

export type Box5Decision =
  | "include_sr"          // Standard-rated 9% → Box 5 net + Box 7 GST
  | "include_zr"          // Zero-rated 0% → Box 5 net, Box 7 = 0
  | "include_import"      // Import / MES / IGDS → Box 5 (GST to Box 7 if paid)
  | "exclude"             // Must NOT enter Box 5
  | "check_eligibility";  // Conditional — flag for review

export interface Box5RuleResult {
  decision: Box5Decision;
  reason: string;
  defaultGstRate: number | null; // 9, 0, or null if depends
}

/** Box 3 – Exempt supplies (income / supply side). */
export const BOX3_EXEMPT_PARTICULARS: Array<{ label: string; pattern: RegExp }> = [
  { label: "Interest from Singapore Bank Deposits", pattern: /\b(bank\s*deposit|interest.*deposit|deposit\s*interest)\b/i },
  { label: "Interest received from loans to Singapore companies", pattern: /\b(loan\s*interest|interest.*loan)\b/i },
  { label: "Interest received on overdue trade debts", pattern: /\b(overdue|late\s*payment).*interest|interest.*(overdue|trade\s*debt)\b/i },
  { label: "Sale of Shares", pattern: /\b(sale|disposal)\s+of\s+shares?\b|\bshare\s+sale\b/i },
  { label: "Sale of Bonds / Debt Securities", pattern: /\b(bond|debt\s*securit)/i },
  { label: "Residential Property Rental Income", pattern: /\bresidential\b.*\b(rent|lease)\b|\b(rent|lease)\b.*\bresidential\b/i },
  { label: "Sale of Residential Property", pattern: /\b(sale|disposal)\b.*\bresidential\b|\bresidential\b.*\b(sale|property)\b/i },
  { label: "Foreign Exchange realised gain/loss", pattern: /\b(forex|foreign\s*exchange|fx\s*gain|fx\s*loss)\b/i },
  { label: "Sale of Investment Precious Metals (IPM)", pattern: /\b(investment\s*precious|ipm|investment.?grade\s*(gold|silver|platinum))\b/i },
  { label: "Qualifying Financial Services", pattern: /\b(financial\s*service|qualifying\s*financ)\b/i },
  { label: "Supply of qualifying Digital Payment Tokens", pattern: /\b(digital\s*payment\s*token|cryptocurrenc|bitcoin|stablecoin)\b/i },
];

/** Income category codes that map to Box 3 exempt. */
export const BOX3_EXEMPT_INCOME_CATEGORIES = new Set([
  "interest_income",
  "dividend_income", // often exempt / out — treat as exempt financial unless overridden
  "forex_gain",
  "rental_income", // only if residential — see isExemptSupplyText
]);

export function isExemptSupplyText(category?: string, description?: string): boolean {
  const cat = (category || "").toLowerCase();
  if (cat === "interest_income" || cat === "forex_gain") return true;
  if (cat === "rental_income") {
    // Commercial rental is SR; residential is exempt
    const text = `${category || ""} ${description || ""}`;
    if (/\bcommercial\b/i.test(text)) return false;
    if (/\bresidential\b/i.test(text)) return true;
    // Unknown rental type — do not auto-exempt
    return false;
  }
  const text = `${category || ""} ${description || ""}`;
  return BOX3_EXEMPT_PARTICULARS.some((p) => p.pattern.test(text));
}

/** Explicit Box 5 EXCLUSIONS (IRAS). */
const BOX5_EXCLUDE_PATTERNS: Array<{ reason: string; pattern: RegExp }> = [
  { reason: "Employee Salaries — GST not applicable", pattern: /\b(salar(y|ies)|staff\s*salar)\b/i },
  { reason: "Employee Wages — GST not applicable", pattern: /\bwages?\b/i },
  { reason: "Employer CPF Contributions — not a taxable purchase", pattern: /\bcpf\b/i },
  { reason: "Bank Charges that are exempt — exempt purchase", pattern: /\bbank\s*charg/i },
  { reason: "Residential Property Rental — exempt purchase", pattern: /\bresidential\b.*\b(rent|lease)\b|\b(rent|lease)\b.*\bresidential\b/i },
  { reason: "Private Personal Expenses — not business purchases", pattern: /\b(private|personal)\s*(expense|use|purchase)?\b|\bfamily\s*benefit/i },
  { reason: "Disallowed Motor Car Expenses — input tax disallowed", pattern: /\b(disallowed\s*motor|private\s*car|motor\s*car\s*(private|disallowed))\b/i },
  { reason: "Staff Medical Expenses — generally disallowed", pattern: /\b(staff\s*)?medical\s*(expense|claim|bill)?\b/i },
  { reason: "Staff Medical Insurance — generally disallowed", pattern: /\bmedical\s*insurance\b/i },
  { reason: "Sports Club Membership — input tax disallowed", pattern: /\b(sports\s*club|country\s*club|club\s*membership)\b/i },
  { reason: "Staff Family Benefits — input tax disallowed", pattern: /\bfamily\s*benefit/i },
  { reason: "Overseas Hotel Expenses — outside Singapore GST", pattern: /\boverseas\s*hotel\b/i },
];

/** Zero-rated purchases that still go into Box 5 (Box 7 = 0). */
const BOX5_ZERO_RATED_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: "International Freight Charges", pattern: /\b(international|overseas)\s*(freight|cargo|shipping)\b|\bfreight.*(export|international)\b/i },
  { label: "International Telephone Charges", pattern: /\b(international|idd|overseas)\s*(telephone|phone|call|telecom)\b/i },
  { label: "Business Travel Air Tickets (qualifying)", pattern: /\b(air\s*ticket|airfare|flight\s*ticket|international\s*flight)\b/i },
];

/** Import categories → Box 5 Include. */
const BOX5_IMPORT_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  {
    label: "Computer / Laptop / Server / Office Equipment Imports",
    pattern: /\b(laptop|computer|server|hardware|office\s*equipment)\s*imports?\b|\bimports?\s+of\s+(laptop|computer|server|hardware|office\s*equipment)s?\b/i,
  },
  { label: "MES imports", pattern: /\bmes\b|major\s*exporter\s*scheme\b/i },
  { label: "IGDS imports", pattern: /\bigds\b|import\s*gst\s*defer/i },
];

/** Standard-rated 9% expense ledgers that Include in Box 5. */
const BOX5_SR_INCLUDE_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  // A. Office
  { label: "Office Rent – Commercial", pattern: /\b(office\s*)?rent|commercial\s*(property\s*)?(rent|lease)|rental.*commercial\b/i },
  { label: "Office Electricity", pattern: /\belectricity|power\s*bill|utilities?\b/i },
  { label: "Office Water", pattern: /\bwater\s*(charg|bill|utilit)/i },
  { label: "Office Internet", pattern: /\binternet|broadband|fibre\b/i },
  { label: "Office Telephone", pattern: /\btelephone|phone\s*bill|mobile\s*bill\b/i },
  { label: "Office Maintenance", pattern: /\b(office\s*)?maintenance\b/i },
  { label: "Office Cleaning", pattern: /\bcleaning\b/i },
  { label: "Office Repair", pattern: /\brepair\b/i },
  { label: "Office Stationery", pattern: /\bstationer/i },
  { label: "Printing & Photocopying", pattern: /\bprint(ing)?|photocop/i },
  // B. IT & Software
  { label: "Laptop / Desktop / Accessories", pattern: /\b(laptop|desktop|monitor|keyboard|computer\s*accessor|server\s*purchase|it\s*hardware)\b/i },
  { label: "IT Hardware Maintenance", pattern: /\bit\s*hardware\s*maintenance|hardware\s*maintenance\b/i },
  { label: "Software / Cloud / M365 local", pattern: /\b(software\s*licen[cs]|cloud\s*host|microsoft\s*365|office\s*365|saas)\b/i },
  { label: "IT Technical Support", pattern: /\bit\s*(technical\s*)?support|tech\s*support\b/i },
  // C. Professional
  { label: "Accounting / Audit / Secretarial", pattern: /\b(accounting\s*fee|audit\s*fee|company\s*secretarial|secretarial\s*fee)\b/i },
  { label: "Legal / Tax / Business Consultancy", pattern: /\b(legal\s*fee|tax\s*consult|business\s*consult|consultancy)\b/i },
  { label: "Recruitment / Advertising / Marketing / Website", pattern: /\b(recruitment|advertis|marketing|website\s*develop)\b/i },
  // D. Manpower
  { label: "Uniform / Safety / Protective Equipment", pattern: /\b(uniform|safety\s*equipment|protective\s*equipment)\b/i },
  { label: "Employee Training", pattern: /\b(employee|staff)\s*training|training\s*service\b/i },
  { label: "Staff Transportation", pattern: /\bstaff\s*transport/i },
  { label: "Subcontractor / Manpower Agency", pattern: /\b(subcontractor|manpower\s*agency|placement\s*fee)\b/i },
  // E. Transport & other
  { label: "Taxi / Private Hire", pattern: /\b(taxi|grab|gojek|private\s*hire)\b/i },
  { label: "Courier / Local Freight", pattern: /\b(courier|local\s*freight)\b/i },
  { label: "Hotel Accommodation in Singapore", pattern: /\b(hotel|accommodation).*(singapore|local)|\bsingapore.*(hotel|accommodation)\b/i },
  { label: "Business Meals / Entertainment", pattern: /\b(business\s*meal|entertainment|staff\s*meal)\b/i },
];

/**
 * Decide whether an expense / purchase line belongs in F5 Box 5.
 */
export function evaluateBox5Purchase(opts: {
  category?: string;
  description?: string;
  ledgerName?: string;
  gstTreatment?: string | null;
  gstAmount?: number;
  partyGstRegistered?: boolean | null;
}): Box5RuleResult {
  const text = `${opts.ledgerName || ""} ${opts.category || ""} ${opts.description || ""}`;
  const treatment = (opts.gstTreatment || "standard_rated").toLowerCase();
  const gstAmt = Number(opts.gstAmount) || 0;

  // Non-GST registered supplier → exclude
  if (opts.partyGstRegistered === false) {
    return {
      decision: "exclude",
      reason: "Purchases from Non-GST Registered Suppliers — no claimable GST",
      defaultGstRate: null,
    };
  }

  for (const ex of BOX5_EXCLUDE_PATTERNS) {
    if (ex.pattern.test(text)) {
      return { decision: "exclude", reason: ex.reason, defaultGstRate: null };
    }
  }

  if (treatment === "none" || treatment === "exempt" || treatment === "out_of_scope") {
    return {
      decision: "exclude",
      reason: `GST treatment ${treatment} — not a taxable purchase for Box 5`,
      defaultGstRate: 0,
    };
  }

  // Zero-rated purchases still include in Box 5
  if (treatment === "zero_rated" || BOX5_ZERO_RATED_PATTERNS.some((p) => p.pattern.test(text))) {
    return {
      decision: "include_zr",
      reason: "Zero-rated purchase (0% GST) — include net in Box 5; Box 7 = 0",
      defaultGstRate: 0,
    };
  }

  for (const im of BOX5_IMPORT_PATTERNS) {
    if (im.pattern.test(text)) {
      return {
        decision: "include_import",
        reason: `${im.label} — include in Box 5 (import GST claimable if paid / MES-IGDS as applicable)`,
        defaultGstRate: 9,
      };
    }
  }

  // Accommodation — depends on supply
  if (/\baccommodation\s*services?\b/i.test(text) && !/\bsingapore\b/i.test(text) && !/\boverseas\b/i.test(text)) {
    return {
      decision: "check_eligibility",
      reason: "Accommodation Services — GST rate depends on supply; check Box 5 eligibility",
      defaultGstRate: null,
    };
  }

  // Explicit SR ledger include list OR standard_rated with GST
  const matchedSr = BOX5_SR_INCLUDE_PATTERNS.find((p) => p.pattern.test(text));
  if (matchedSr || treatment === "standard_rated") {
    if (gstAmt > 0 || matchedSr) {
      return {
        decision: "include_sr",
        reason: matchedSr
          ? `${matchedSr.label} — standard-rated 9%, include in Box 5`
          : "Standard-rated purchase with GST — include in Box 5",
        defaultGstRate: 9,
      };
    }
  }

  // Subcontractor if standard-rated
  if (/\bsubcontractor|manpower\s*agency\b/i.test(text)) {
    return {
      decision: treatment === "standard_rated" && gstAmt > 0 ? "include_sr" : "check_eligibility",
      reason: "Subcontractor / Manpower Agency — include if standard-rated",
      defaultGstRate: 9,
    };
  }

  if (gstAmt > 0 && treatment === "standard_rated") {
    return {
      decision: "include_sr",
      reason: "Standard-rated with GST charged — include in Box 5",
      defaultGstRate: 9,
    };
  }

  return {
    decision: "exclude",
    reason: "Does not meet Box 5 taxable purchase rules (no GST / not SR / excluded category)",
    defaultGstRate: null,
  };
}

/** Whether a Box5 decision contributes net to Box 5. */
export function contributesToBox5(decision: Box5Decision): boolean {
  return decision === "include_sr" || decision === "include_zr" || decision === "include_import";
}

/** Whether a Box5 decision contributes GST to Box 7. */
export function contributesToBox7(decision: Box5Decision, gstAmount: number): boolean {
  if (decision === "include_zr") return false;
  if (decision === "include_sr" || decision === "include_import") return gstAmount > 0;
  return false;
}

/** Payroll / employee costs — never list in GST F5 supporting details. */
export function isPayrollOrEmployeeExpense(opts: {
  category?: string;
  description?: string;
  vendorName?: string;
}): boolean {
  const text = `${opts.category || ""} ${opts.description || ""} ${opts.vendorName || ""}`;
  return /\b(payroll\s*payment|employee\s*salar|staff\s*salar|salar(y|ies)|wages?\b|employer\s*cpf|cpf\s*contribution|central\s*provident\s*fund|\bcpf\b)\b/i.test(
    text,
  );
}

/**
 * Expense should appear in GST F5 supporting details only when GST-relevant:
 * - Has GST charged, or
 * - Zero-rated / import purchase that still maps to Box 5
 * Never show payroll / salary / CPF rows.
 */
export function shouldShowExpenseInGstF5(opts: {
  category?: string;
  description?: string;
  vendorName?: string;
  gstTreatment?: string | null;
  gstAmount?: number;
}): boolean {
  if (isPayrollOrEmployeeExpense(opts)) return false;
  const gst = Number(opts.gstAmount) || 0;
  if (gst > 0) {
    const rule = evaluateBox5Purchase(opts);
    return rule.decision !== "exclude";
  }
  // Zero-rated / import purchases with 0 GST still belong in Box 5
  const rule = evaluateBox5Purchase(opts);
  return rule.decision === "include_zr" || rule.decision === "include_import";
}

/**
 * Income should appear in GST F5 only when GST-relevant:
 * - Output GST charged (SR), or
 * - Explicit zero-rated / exempt (Boxes 2 / 3)
 */
export function shouldShowIncomeInGstF5(opts: {
  category?: string;
  description?: string;
  gstTreatment?: string | null;
  gstAmount?: number;
}): boolean {
  const gst = Number(opts.gstAmount) || 0;
  const treatment = (opts.gstTreatment || "").toLowerCase();
  if (treatment === "none") return false;
  if (gst > 0) return true;
  if (treatment === "zero_rated" || treatment === "exempt") return true;
  if (isExemptSupplyText(opts.category, opts.description)) return true;
  return false;
}

/**
 * Sales invoice in supporting details when it contributes to F5 by GST treatment:
 * - Standard-rated with output GST (Box 1 + 6)
 * - Zero-rated (Box 2)
 * - Exempt (Box 3)
 */
export function shouldShowSalesInvoiceInGstF5(opts: {
  gstTreatment?: string | null;
  gstTaxCode?: string | null;
  gstAmount?: number;
}): boolean {
  const gst = Number(opts.gstAmount) || 0;
  const treatment = (opts.gstTreatment || "").toLowerCase();
  if (treatment === "none") return false;
  const code = (opts.gstTaxCode || "").toUpperCase();
  if (gst > 0) return true;
  if (treatment === "zero_rated" || treatment === "exempt") return true;
  if (code === "ZR" || code.startsWith("ES") || code === "ES33" || code === "ESN33") return true;
  return false;
}

/**
 * Vendor invoice in supporting details when it contributes to Box 5 / 7 by GST treatment.
 */
export function shouldShowVendorInvoiceInGstF5(opts: {
  vendorName?: string;
  description?: string;
  gstTreatment?: string | null;
  gstAmount?: number;
}): boolean {
  const treatment = (opts.gstTreatment || "standard_rated").toLowerCase();
  if (treatment === "none" || treatment === "exempt" || treatment === "out_of_scope") return false;
  const gst = Number(opts.gstAmount) || 0;
  const rule = evaluateBox5Purchase({
    description: `${opts.vendorName || ""} ${opts.description || ""}`.trim(),
    gstTreatment: opts.gstTreatment,
    gstAmount: gst,
  });
  if (rule.decision === "exclude") return false;
  if (contributesToBox5(rule.decision)) return true;
  if (treatment === "zero_rated") return true;
  if (treatment === "standard_rated" && gst > 0) return true;
  return false;
}
