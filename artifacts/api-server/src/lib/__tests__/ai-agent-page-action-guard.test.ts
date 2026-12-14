/** pageAction only for what the user asked now. Run: npx tsx src/lib/__tests__/veda-page-action-guard.test.ts */
import assert from "node:assert/strict";
import { checkPageAction, notePageAction } from "../ai-agent-page-action-guard.ts";

const owner = "bizone:1:7";
const path = "/payroll/ir8a/employers";
const t0 = 1_000_000;

assert.equal(checkPageAction(owner, "export", "excel", path, "export this as excel", t0).ok, true);
notePageAction(owner, "export", "excel", path, t0);

// E-mail requests (and the misheard "import to that e-mail") do not export or import again.
for (const said of ["Import to that e-mail", "premsai688@gmail.com", "send it to premsai688 at gmail dot com", "email it to me"]) {
  for (const action of ["export", "import"]) {
    const r = checkPageAction(owner, action, "excel", path, said, t0 + 5_000);
    assert.equal(r.ok, false, `${action}: ${said}`);
  }
}
// The same export a moment later is not repeated…
assert.equal(checkPageAction(owner, "export", "excel", path, "ok", t0 + 10_000).ok, false);
// …unless asked again, or for another format, page or later on.
assert.equal(checkPageAction(owner, "export", "excel", path, "export it again", t0 + 10_000).ok, true);
assert.equal(checkPageAction(owner, "export", "pdf", path, "now as pdf", t0 + 10_000).ok, true);
assert.equal(checkPageAction(owner, "export", "excel", "/employees", "export employees", t0 + 10_000).ok, true);
assert.equal(checkPageAction(owner, "export", "excel", path, "export", t0 + 5 * 60_000).ok, true);
// Printing is never an e-mail question.
assert.equal(checkPageAction(owner, "print", undefined, path, "print it for my email records", t0).ok, true);
console.log("veda-page-action-guard tests passed");
