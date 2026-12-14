/** Recipient clean-up. Run: npx tsx src/lib/__tests__/veda-email-address.test.ts */
import assert from "node:assert/strict";
import { isEmailAddress, normalizeEmailAddress } from "../ai-agent-email-address.ts";

const cases: Array<[string, string]> = [
  ["isayipavankumar3 gmailx", "isayipavankumar3@gmail.com"],
  ["isayipavankumar3@gmailx", "isayipavankumar3@gmail.com"],
  ["Ravi12 at gmail dot com", "ravi12@gmail.com"],
  ["ravi@gmail", "ravi@gmail.com"],
  ["ravi@gmailcom", "ravi@gmail.com"],
  ["  Ravi@Example.co.uk ", "ravi@example.co.uk"],
  ["mailto:ap@acme.sg", "ap@acme.sg"],
];
for (const [said, address] of cases) {
  assert.equal(normalizeEmailAddress(said), address, said);
  assert.ok(isEmailAddress(normalizeEmailAddress(said)), said);
}
// Not an address: left as is, so the tool asks again instead of guessing.
assert.equal(isEmailAddress(normalizeEmailAddress("ravi")), false);
assert.equal(isEmailAddress(normalizeEmailAddress("the customer")), false);
console.log("veda-email-address: ok");
