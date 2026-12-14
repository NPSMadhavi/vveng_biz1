import assert from "node:assert/strict";
import { humanizeForSpeech, speakCodes } from "../ai-agent-speak-style.ts";

// Ids and codes: digit by digit (tester report #38: "Asset 3056" was read as an amount).
assert.equal(speakCodes("Opened Asset 3056."), "Opened Asset 3 0 5 6.");
assert.equal(speakCodes("Employee ID: 10234"), "Employee ID: 1 0 2 3 4");
assert.equal(speakCodes("asset tag FA1056 is in use"), "asset tag FA 1 0 5 6 is in use");
assert.equal(speakCodes("Invoice INV-2026-0012 is paid"), "Invoice INV 2 0 2 6 0 0 1 2 is paid");
assert.equal(speakCodes("Order #4521 shipped"), "Order #4 5 2 1 shipped");
assert.equal(speakCodes("PO 7781 is approved"), "PO 7 7 8 1 is approved");
assert.equal(speakCodes("phone 9123 4567"), "phone 9 1 2 3 4 5 6 7");
assert.equal(speakCodes("UEN 201912345K"), "UEN 2 0 1 9 1 2 3 4 5 K");

// Amounts, counts, years, dates and units stay numbers.
for (const keep of [
  "Total income is 3056 for the year.",
  "You have 150 employees.",
  "Invoice total is $3056.",
  "Invoice 3,056.50 outstanding",
  "Invoice 3056.50 outstanding",
  "Growth of 120% this year",
  "In 2026 there were 12 orders.",
  "FY2026 income",
  "Due on 2026-12-09 at 10am",
  "A 30-day term",
  "Q1 results",
  "do 300 push-ups",
  "Open /payroll/ir8a/employers",
  "Email abc123@acme.com",
]) {
  assert.equal(speakCodes(keep), keep, keep);
}

// Applied on the way to the voice.
assert.equal(humanizeForSpeech("Opened **Asset 3056**."), "Opened Asset 3 0 5 6.");

console.log("veda-speak-codes ok");
