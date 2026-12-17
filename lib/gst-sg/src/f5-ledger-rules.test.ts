import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluateBox5Purchase,
  isExemptSupplyText,
  contributesToBox5,
  contributesToBox7,
  shouldShowExpenseInGstF5,
  shouldShowIncomeInGstF5,
  shouldShowSalesInvoiceInGstF5,
  shouldShowVendorInvoiceInGstF5,
  isPayrollOrEmployeeExpense,
} from "./f5-ledger-rules";

describe("F5 ledger rules from working paper", () => {
  it("Box 3: interest income is exempt", () => {
    assert.equal(isExemptSupplyText("interest_income", "Interest from UOB deposit"), true);
  });

  it("Box 3: commercial rental is NOT auto-exempt", () => {
    assert.equal(isExemptSupplyText("rental_income", "Commercial office rent"), false);
  });

  it("Box 3: residential rental is exempt", () => {
    assert.equal(isExemptSupplyText("rental_income", "Residential property rental"), true);
  });

  it("Box 5 include: office electricity at 9%", () => {
    const r = evaluateBox5Purchase({
      description: "Office Electricity",
      gstTreatment: "standard_rated",
      gstAmount: 9,
    });
    assert.equal(r.decision, "include_sr");
    assert.equal(contributesToBox5(r.decision), true);
    assert.equal(contributesToBox7(r.decision, 9), true);
  });

  it("Box 5 include: accounting fees", () => {
    const r = evaluateBox5Purchase({ description: "Accounting Fees", gstAmount: 45 });
    assert.equal(r.decision, "include_sr");
  });

  it("Box 5 include ZR: international freight with 0 GST", () => {
    const r = evaluateBox5Purchase({
      description: "International Freight Charges",
      gstTreatment: "zero_rated",
      gstAmount: 0,
    });
    assert.equal(r.decision, "include_zr");
    assert.equal(contributesToBox5(r.decision), true);
    assert.equal(contributesToBox7(r.decision, 0), false);
  });

  it("Box 5 exclude: employee salaries", () => {
    const r = evaluateBox5Purchase({ description: "Employee Salaries", gstAmount: 0 });
    assert.equal(r.decision, "exclude");
  });

  it("Box 5 exclude: CPF", () => {
    const r = evaluateBox5Purchase({ category: "staff_costs", description: "Employer CPF Contributions" });
    assert.equal(r.decision, "exclude");
  });

  it("Box 5 exclude: sports club", () => {
    const r = evaluateBox5Purchase({ description: "Sports Club Membership", gstAmount: 9 });
    assert.equal(r.decision, "exclude");
  });

  it("Box 5 exclude: non-GST registered supplier", () => {
    const r = evaluateBox5Purchase({
      description: "Office Stationery",
      gstAmount: 0,
      partyGstRegistered: false,
    });
    assert.equal(r.decision, "exclude");
  });

  it("Box 5 include import: laptop imports", () => {
    const r = evaluateBox5Purchase({ description: "Laptop Imports from overseas", gstAmount: 90 });
    assert.equal(r.decision, "include_import");
  });
});

describe("GST F5 supporting-details visibility", () => {
  it("hides payroll salary / CPF / employee expenses", () => {
    assert.equal(isPayrollOrEmployeeExpense({ description: "Payroll payment (Salaries) — Madhu" }), true);
    assert.equal(isPayrollOrEmployeeExpense({ vendorName: "Central Provident Fund Board (CPF)", description: "Payroll payment (CPF)" }), true);
    assert.equal(
      shouldShowExpenseInGstF5({
        vendorName: "Madhu",
        description: "Payroll payment (Salaries) — Madhu",
        gstAmount: 0,
        gstTreatment: "standard_rated",
      }),
      false,
    );
  });

  it("shows expense only when GST applied", () => {
    assert.equal(
      shouldShowExpenseInGstF5({
        vendorName: "Laptops",
        description: "Asset payment — FA1 (Laptops)",
        gstAmount: 16.51,
        gstTreatment: "standard_rated",
      }),
      true,
    );
    assert.equal(
      shouldShowExpenseInGstF5({
        description: "Office Stationery",
        gstAmount: 0,
        gstTreatment: "standard_rated",
      }),
      false,
    );
  });

  it("shows income only when GST applied or ZR/Exempt", () => {
    assert.equal(shouldShowIncomeInGstF5({ gstAmount: 18, gstTreatment: "standard_rated" }), true);
    assert.equal(shouldShowIncomeInGstF5({ gstAmount: 0, gstTreatment: "zero_rated" }), true);
    assert.equal(shouldShowIncomeInGstF5({ gstAmount: 0, gstTreatment: "exempt", category: "interest_income" }), true);
    assert.equal(shouldShowIncomeInGstF5({ gstAmount: 0, gstTreatment: "standard_rated" }), false);
  });

  it("shows sales invoices by GST treatment for F5 boxes", () => {
    assert.equal(shouldShowSalesInvoiceInGstF5({ gstAmount: 20, gstTreatment: "standard_rated" }), true);
    assert.equal(shouldShowSalesInvoiceInGstF5({ gstAmount: 0, gstTreatment: "zero_rated" }), true);
    assert.equal(shouldShowSalesInvoiceInGstF5({ gstAmount: 0, gstTreatment: "exempt" }), true);
    assert.equal(shouldShowSalesInvoiceInGstF5({ gstAmount: 0, gstTreatment: "standard_rated" }), false);
  });

  it("shows vendor invoices only when Box 5 relevant", () => {
    assert.equal(shouldShowVendorInvoiceInGstF5({ vendorName: "Shannu", gstAmount: 307.8, gstTreatment: "standard_rated" }), true);
    assert.equal(shouldShowVendorInvoiceInGstF5({ vendorName: "Freight", gstAmount: 0, gstTreatment: "zero_rated" }), true);
    assert.equal(shouldShowVendorInvoiceInGstF5({ vendorName: "Rent", gstAmount: 0, gstTreatment: "exempt" }), false);
    assert.equal(shouldShowVendorInvoiceInGstF5({ vendorName: "OS", gstAmount: 0, gstTreatment: "out_of_scope" }), false);
  });
});


it("None overrides stale GST codes, amounts, and automatic category classification", () => {
  assert.equal(evaluateBox5Purchase({ gstTreatment: "none", ledgerName: "Office rent", gstAmount: 9 }).decision, "exclude");
  assert.equal(shouldShowExpenseInGstF5({ gstTreatment: "none", description: "International freight", gstAmount: 9 }), false);
  assert.equal(shouldShowIncomeInGstF5({ gstTreatment: "none", category: "interest_income", gstAmount: 9 }), false);
  assert.equal(shouldShowSalesInvoiceInGstF5({ gstTreatment: "none", gstTaxCode: "ZR", gstAmount: 9 }), false);
  assert.equal(shouldShowVendorInvoiceInGstF5({ gstTreatment: "none", description: "Office rent", gstAmount: 9 }), false);
});
