import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyTransaction, taxCodeFromTreatment } from "./classify";
import { contributeToF5, finalizeF5Boxes } from "./f5";

describe("Singapore GST classification scenarios", () => {
  it("Scenario 1: SG laptop sale to SG customer → SR 9%", () => {
    const r = classifyTransaction({
      side: "supply",
      category: "goods_general",
      partyCountry: "SG",
      placeOfSupply: "singapore",
      goodsLocation: "singapore",
    });
    assert.equal(r.taxCode, "SR");
    assert.equal(r.gstRate, 9);
    assert.deepEqual(r.f5.valueBoxes, [1]);
    assert.deepEqual(r.f5.gstBoxes, [6]);
  });

  it("Scenario 2: Export laptop to India with evidence → ZR 0%", () => {
    const r = classifyTransaction({
      side: "supply",
      category: "goods_export",
      partyCountry: "IN",
      exportStatus: true,
      hasExportEvidence: true,
      goodsLocation: "singapore",
    });
    assert.equal(r.taxCode, "ZR");
    assert.equal(r.gstRate, 0);
    assert.deepEqual(r.f5.valueBoxes, [2]);
  });

  it("Scenario 3: Local office equipment purchase from GST supplier → TX7", () => {
    const r = classifyTransaction({
      side: "purchase",
      category: "goods_general",
      partyCountry: "SG",
      partyGstRegistered: true,
      hasTaxInvoice: true,
      businessPurpose: true,
    });
    assert.equal(r.taxCode, "TX7");
    assert.equal(r.inputTaxEligibility, "fully_claimable");
    assert.ok(r.f5.valueBoxes.includes(5));
    assert.ok(r.f5.gstBoxes.includes(7));
  });

  it("Scenario 4: Overseas services → RC flagged for review (not auto)", () => {
    const r = classifyTransaction({
      side: "purchase",
      category: "services_imported",
      partyCountry: "US",
      companyGstRegistered: true,
      reverseChargeCandidate: true,
    });
    assert.equal(r.taxCode, "RC");
    assert.equal(r.needsManualReview, true);
    assert.ok(r.reviewFlags.includes("verify_reverse_charge_applicability"));
  });

  it("Scenario 5: China→Malaysia goods never enter SG → OS", () => {
    const r = classifyTransaction({
      side: "supply",
      category: "goods_general",
      partyCountry: "MY",
      goodsLocation: "in_transit_outside_sg",
      placeOfSupply: "outside_singapore_goods",
    });
    assert.equal(r.taxCode, "OS");
    assert.ok(r.f5.valueBoxes.includes(13));
    assert.ok(!r.f5.valueBoxes.includes(1));
    assert.ok(!r.f5.valueBoxes.includes(2));
  });

  it("Scenario 6: Commercial office rent → SR", () => {
    const r = classifyTransaction({
      side: "supply",
      category: "services_rental_commercial",
      partyCountry: "SG",
    });
    assert.equal(r.taxCode, "SR");
  });

  it("Scenario 7: Residential lease → Exempt", () => {
    const r = classifyTransaction({
      side: "supply",
      category: "services_rental_residential",
      partyCountry: "SG",
    });
    assert.equal(r.taxCode, "ES33");
    assert.deepEqual(r.f5.valueBoxes, [3]);
  });

  it("Scenario 8: Interest income → Exempt (verify)", () => {
    const r = classifyTransaction({
      side: "supply",
      category: "interest_loan",
      partyCountry: "SG",
    });
    assert.equal(r.taxCode, "ES33");
    assert.ok(r.reviewFlags.includes("verify_financial_exemption"));
  });

  it("Never zero-rates solely because customer is overseas", () => {
    const r = classifyTransaction({
      side: "supply",
      category: "services_it_software",
      partyCountry: "IN",
      placeOfSupply: "singapore",
      exportStatus: false,
    });
    assert.equal(r.taxCode, "SR");
  });

  it("Blocked private motor car purchase → BL non-claimable", () => {
    const r = classifyTransaction({
      side: "purchase",
      category: "motor_car_private",
      partyCountry: "SG",
      partyGstRegistered: true,
      hasTaxInvoice: true,
    });
    assert.equal(r.taxCode, "BL");
    assert.equal(r.inputTaxEligibility, "non_claimable");
  });

  it("F5 contribution maps SR supply and TX7 purchase", () => {
    const a = contributeToF5({ side: "supply", taxCode: "SR", netSgd: 1000, gstSgd: 90 });
    const b = contributeToF5({ side: "purchase", taxCode: "TX7", netSgd: 500, gstSgd: 45, claimable: true });
    const f = finalizeF5Boxes({
      box1: a.box1 + b.box1,
      box2: a.box2 + b.box2,
      box3: a.box3 + b.box3,
      box5: a.box5 + b.box5,
      box6: a.box6 + b.box6,
      box7: a.box7 + b.box7,
      box9: 0, box13: 0, box14: 0, box15: 0, box16: 0, box17: 0,
    });
    assert.equal(f.box1, 1000);
    assert.equal(f.box5, 500);
    assert.equal(f.box6, 90);
    assert.equal(f.box7, 45);
    assert.equal(f.box4, 1000);
    assert.equal(f.box8, 45);
  });

  it("Manual override requires reason flag when missing", () => {
    const r = classifyTransaction({
      side: "supply",
      overrideTaxCode: "ZR",
      category: "goods_general",
      partyCountry: "SG",
    });
    assert.equal(r.overrideApplied, true);
    assert.ok(r.reviewFlags.includes("override_missing_reason"));
  });
});


describe("Explicit None GST treatment", () => {
  it("never defaults None to standard tax or contributes stale GST to F5", () => {
    assert.equal(taxCodeFromTreatment("none", "supply"), "OS");
    assert.equal(taxCodeFromTreatment("none", "purchase", { gstAmount: 9, claimable: true }), "OP");
    for (const side of ["supply", "purchase"] as const) {
      const contribution = contributeToF5({ side, gstTreatment: "none", taxCode: side === "supply" ? "SR" : "TX7", netSgd: 100, gstSgd: 9, claimable: true });
      assert.ok(Object.values(contribution).every((amount) => amount === 0));
    }
  });
});
