import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getEntity,
  normalizeEntityKey,
  openRecordPath,
  rewritePathForMode,
  scopeEntityToCurrentPath,
} from "../ai-agent-entity-registry.ts";
import { DATA_ENTITIES } from "../ai-agent-data-tools.ts";
import {
  asksPermissionToSave,
  saveNowMessage,
  shouldSaveInsteadOfAsking,
} from "../ai-agent-save-access.ts";
import { VEDA_TURN_RULES } from "../ai-agent-system-prompt.ts";

describe("QA matrix regression checks", () => {
  it("1. scopes vendor_invoices, purchase_quotations, and credit_notes to active module domain", () => {
    assert.equal(scopeEntityToCurrentPath("invoices", "/manpower/suppliers/vendor-invoices"), "vendor_invoices");
    assert.equal(
      openRecordPath("vendor_invoices", 2, "manpower", "edit"),
      "/manpower/suppliers/vendor-invoices/2/edit",
    );
    assert.equal(
      rewritePathForMode("/vendor-invoices/2/edit", "manpower"),
      "/manpower/suppliers/vendor-invoices/2/edit",
    );

    assert.equal(scopeEntityToCurrentPath("quotations", "/manpower/suppliers/quotations"), "purchase_quotations");
    assert.equal(
      openRecordPath("purchase_quotations", 5, "manpower", "view"),
      "/manpower/suppliers/quotations/5",
    );

    assert.equal(scopeEntityToCurrentPath("invoices", "/manpower/customers/credit-notes"), "credit_notes");
    assert.equal(
      openRecordPath("credit_notes", 1, "manpower", "edit"),
      "/manpower/customers/credit-notes/1/edit",
    );
  });

  it("2. registers projects in searchable and routable entities", () => {
    assert.ok(getEntity("projects"));
    assert.equal(normalizeEntityKey("project"), "projects");
    // Projects in the sidebar are organizations (asset_organizations), opened on their own page.
    assert.equal(normalizeEntityKey("organization"), "projects");
    assert.equal(DATA_ENTITIES.projects?.table, "asset_organizations");
    assert.equal(openRecordPath("projects", 10, "manpower", "edit"), "/projects/organizations-sites?vedaOrg=10");
    assert.equal(openRecordPath("projects", 10, "manpower", "view"), "/projects/organizations-sites?vedaOrg=10");
  });

  it("3. targets employees for payroll lookup and routes to /payroll", () => {
    assert.ok(getEntity("payroll"));
    assert.equal(DATA_ENTITIES.payroll?.table, "employees");
    assert.equal(openRecordPath("payroll", 38, "manpower", "edit"), "/payroll");
  });

  it("4. a change to one field touches only that field", () => {
    assert.match(VEDA_TURN_RULES, /change only the field the user named/i);
  });

  it("5. honors auto-save for 'Shall I save it now?'", () => {
    assert.equal(asksPermissionToSave("Shall I save it now?"), true);
    assert.equal(shouldSaveInsteadOfAsking({ kind: "answer", status: "completed", text: "Shall I save it now?" }, true), true);
    assert.match(saveNowMessage("create tax invoice"), /submitCurrentForm/);
  });

  it("6. includes loop-breaking rules for open forms, read-only fields, and empty dropdowns", () => {
    assert.match(VEDA_TURN_RULES, /already open[^\n]*submitCurrentForm[^\n]*not open it again with openForm/i);
    assert.match(VEDA_TURN_RULES, /read-only or computed is not typed into/i);
    assert.match(VEDA_TURN_RULES, /no options to pick[^\n]*not retried/i);
  });
});
