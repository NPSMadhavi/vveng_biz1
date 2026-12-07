import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { accessErrorMessage } from "../ai-agent-entity-registry.ts";

describe("accessErrorMessage", () => {
  it("hidden vs permission copy", () => {
    assert.equal(accessErrorMessage("Stock Items", "hidden"), "Stock Items isn't enabled for this company's setup");
    assert.equal(accessErrorMessage("Employees", "permission"), "You don't have access to Employees");
  });
});
