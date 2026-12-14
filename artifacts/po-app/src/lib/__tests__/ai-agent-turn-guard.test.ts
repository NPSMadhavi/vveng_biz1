/** Late events after an interrupt. Run: npx tsx src/lib/__tests__/veda-turn-guard.test.ts */
import assert from "node:assert/strict";
import { isDuplicateNotice, lateTurnEventAllowed } from "../ai-agent-turn-guard.ts";

assert.equal(lateTurnEventAllowed({ current: true, aborted: false }), true);
assert.equal(lateTurnEventAllowed({ current: false, aborted: false }), false, "a newer turn replaced it");
assert.equal(lateTurnEventAllowed({ current: true, aborted: true }), false, "interrupted / aborted");

const missing = "I couldn't find that page in BizOne.";
const trace = [
  { role: "user", content: "create a warehouse" },
  { role: "assistant", content: "" },
  { role: "assistant", content: missing },
];
assert.equal(isDuplicateNotice(trace, missing), true, "second identical notice is dropped");
assert.equal(isDuplicateNotice(trace, "You don't have access to Inventory."), false);
assert.equal(isDuplicateNotice([...trace, { role: "user", content: "create a warehouse" }], missing), false, "a new request may show it again");
assert.equal(isDuplicateNotice([], missing), false);
assert.equal(isDuplicateNotice([], "   "), true, "empty notice never shows");
console.log("veda-turn-guard tests passed");
