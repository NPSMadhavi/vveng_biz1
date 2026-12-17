import assert from "node:assert/strict";
import { creditNoteLineNeedsStock } from "./credit-note-stock-policy.ts";

assert.equal(creditNoteLineNeedsStock({ type: "item", qty: 10 }, { customerBillingRates: [] }), false);
assert.equal(creditNoteLineNeedsStock({ type: "item", qty: 10 }, {}), false);
assert.equal(creditNoteLineNeedsStock({ type: "service", qty: 10 }), false);
assert.equal(creditNoteLineNeedsStock({ itemType: "service_item", qty: 10 }), false);
assert.equal(creditNoteLineNeedsStock({ type: "section", qty: 1, stockItemId: 7 }), false);
assert.equal(creditNoteLineNeedsStock({ qty: 0, stockItemId: 7 }), false);
assert.equal(creditNoteLineNeedsStock({ qty: 2, stockItemId: 7 }, {}), true);
assert.equal(creditNoteLineNeedsStock({ qty: 2, partNumber: "PART-1" }, {}), true);
assert.equal(creditNoteLineNeedsStock({ qty: 2 }, null), true, "Goods returns still require Item Master references");
console.log("Credit note service/goods stock classification checks passed");
