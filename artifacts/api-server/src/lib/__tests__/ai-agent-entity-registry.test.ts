import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  b1EntityKeys,
  canNavigateEntity,
  getEntity,
  normalizeEntityKey,
  openRecordPath,
  resolveEntityRoutes,
  resolveTransactionMode,
  rewritePathForMode,
  scopeEntityToCurrentPath,
  SHELL_VISIBILITY,
} from "../ai-agent-entity-registry.ts";
import { DATA_ENTITIES } from "../ai-agent-data-tools.ts";
import { getProductTxnMode } from "../product-txn-mode.ts";

// The routing rules, tested with every area switched on; which areas a product shows is its own setting.
const ALL_AREAS_ON = { ...SHELL_VISIBILITY, generalTransactions: true, manpowerTransactions: true, inventory: true };

describe("resolveTransactionMode", () => {
  it("uses general as the base module and manpower only when General is turned off", () => {
    assert.equal(resolveTransactionMode({ generalSidebarEnabled: false }), "manpower");
    assert.equal(resolveTransactionMode({}), getProductTxnMode());
    assert.equal(resolveTransactionMode({ generalSidebarEnabled: true }), "general");
  });
  it("honors explicit mode", () => {
    assert.equal(resolveTransactionMode({ explicitMode: "general" }), "general");
  });
});

describe("mode-aware routes", () => {
  it("maps invoices to manpower tax-invoices when mode=manpower", () => {
    const inv = getEntity("invoices")!;
    const routes = resolveEntityRoutes(inv, "manpower");
    assert.equal(routes.list, "/manpower/customers/tax-invoices");
    assert.match(openRecordPath("invoices", 42, "manpower", "edit") || "", /tax-invoices\/42\/edit/);
  });
  it("maps sales_orders and stock edit paths", () => {
    assert.match(openRecordPath("sales_orders", 7, "manpower", "view") || "", /manpower\/customers\/sales-orders\/7/);
    assert.equal(openRecordPath("stock_items", 9, "manpower", "view"), "/stock/9/edit");
  });
  it("allows general and manpower invoice nav while both sidebars are on", () => {
    const inv = getEntity("invoices")!;
    assert.equal(canNavigateEntity(inv, () => true, "general", ALL_AREAS_ON).allowed, true);
    assert.equal(canNavigateEntity(inv, () => true, "manpower", ALL_AREAS_ON).allowed, true);
    const hidden = canNavigateEntity(inv, () => true, "general", { ...ALL_AREAS_ON, generalTransactions: false });
    assert.equal(hidden.allowed, false);
  });
  it("allows stock navigate while inventory is on and blocks it when inventory is hidden", () => {
    const stock = getEntity("stock_items")!;
    assert.equal(canNavigateEntity(stock, () => true, "general", ALL_AREAS_ON).allowed, true);
    assert.equal(canNavigateEntity(stock, () => true, "manpower", { ...ALL_AREAS_ON, inventory: false }).allowed, false);
  });
  it("denies without module access", () => {
    const emp = getEntity("employees")!;
    assert.equal(canNavigateEntity(emp, () => false, "manpower").allowed, false);
  });
});

describe("aliases", () => {
  it("normalizes STT mishearings", () => {
    assert.equal(normalizeEntityKey("empolyee"), "employees");
    assert.equal(normalizeEntityKey("costumer"), "customers");
    assert.equal(normalizeEntityKey("delivary order"), "delivery_orders");
    assert.equal(normalizeEntityKey("sales perosns"), "sales_persons");
  });
  it("includes B1 entities", () => {
    const keys = b1EntityKeys();
    for (const k of [
      "employees", "customers", "vendors", "sales_persons", "address_book",
      "invoices", "quotations", "sales_orders", "purchase_orders", "delivery_orders", "stock_items",
    ]) {
      assert.ok(keys.includes(k), k);
    }
  });

  it("scopes vendor_invoices, purchase_quotations, and credit_notes to active module context", () => {
    assert.equal(
      openRecordPath("vendor_invoices", 2, "manpower", "edit"),
      "/manpower/suppliers/vendor-invoices/2/edit",
    );
    assert.equal(
      rewritePathForMode("/vendor-invoices/2/edit", "manpower"),
      "/manpower/suppliers/vendor-invoices/2/edit",
    );
    assert.equal(
      scopeEntityToCurrentPath("invoices", "/manpower/suppliers/vendor-invoices"),
      "vendor_invoices",
    );

    assert.equal(
      openRecordPath("purchase_quotations", 5, "manpower", "view"),
      "/manpower/suppliers/quotations/5",
    );
    assert.equal(
      rewritePathForMode("/purchase-quotations/5", "manpower"),
      "/manpower/suppliers/quotations/5",
    );
    assert.equal(
      scopeEntityToCurrentPath("quotations", "/manpower/suppliers/quotations"),
      "purchase_quotations",
    );

    assert.equal(
      openRecordPath("credit_notes", 1, "manpower", "edit"),
      "/manpower/customers/credit-notes/1/edit",
    );
    assert.equal(
      rewritePathForMode("/credit-notes/1/edit", "manpower"),
      "/manpower/customers/credit-notes/1/edit",
    );
    assert.equal(
      scopeEntityToCurrentPath("invoices", "/manpower/customers/credit-notes"),
      "credit_notes",
    );
  });

  it("registers projects as a searchable and navigable entity", () => {
    const entity = getEntity("projects");
    assert.ok(entity);
    assert.equal(normalizeEntityKey("project"), "projects");
    assert.equal(
      openRecordPath("projects", 10, "manpower", "edit"),
      "/projects/organizations-sites?vedaOrg=10",
    );
    assert.equal(canNavigateEntity(entity, () => true, "manpower", ALL_AREAS_ON).allowed, true);
  });

  it("targets employee records for payroll entity lookup and routes to /payroll", () => {
    const entity = getEntity("payroll");
    assert.ok(entity);
    assert.equal(openRecordPath("payroll", 38, "manpower", "edit"), "/payroll");
    assert.equal(DATA_ENTITIES.payroll?.table, "employees");
    assert.ok(DATA_ENTITIES.purchase_quotations);
    assert.ok(DATA_ENTITIES.credit_notes);
  });
});

it("resolves asset register and license edits in either transaction mode", () => {
  for (const mode of ["general", "manpower"] as const) {
    assert.equal(openRecordPath("assets", 42, mode, "edit"), "/assets/register/42/edit");
    assert.equal(openRecordPath("licenses", 42, mode, "edit"), "/licenses/42/edit");
    assert.equal(normalizeEntityKey("licence"), "licenses");
  }
});
