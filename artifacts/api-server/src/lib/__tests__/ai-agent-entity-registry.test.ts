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
  SHELL_VISIBILITY,
} from "../ai-agent-entity-registry.ts";

describe("resolveTransactionMode", () => {
  it("defaults to manpower when General sidebar is hidden (current product)", () => {
    assert.equal(resolveTransactionMode({ generalSidebarEnabled: false }), "manpower");
    assert.equal(resolveTransactionMode({}), "manpower");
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
  it("blocks general invoice nav when general sidebar hidden", () => {
    const inv = getEntity("invoices")!;
    const denied = canNavigateEntity(inv, () => true, "general", SHELL_VISIBILITY);
    assert.equal(denied.allowed, false);
    const ok = canNavigateEntity(inv, () => true, "manpower", SHELL_VISIBILITY);
    assert.equal(ok.allowed, true);
  });
  it("denies stock navigate when inventory sidebar hidden", () => {
    const stock = getEntity("stock_items")!;
    assert.equal(canNavigateEntity(stock, () => true, "manpower", SHELL_VISIBILITY).allowed, false);
    assert.equal(canNavigateEntity(stock, () => true, "manpower", { ...SHELL_VISIBILITY, inventory: true }).allowed, true);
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
});
