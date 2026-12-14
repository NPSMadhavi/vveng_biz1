/** The last word of a turn matches what the tools did. Run: DATABASE_URL=... npx tsx src/lib/veda-turn-reply.test.ts */
import assert from "node:assert/strict";
import { emptyReplyText, honestReply } from "./ai-agent-turn-reply.ts";

// Empty model reply after tools.
assert.equal(emptyReplyText([]), "");
assert.equal(emptyReplyText([{ tool: "submitCurrentForm", ok: true }]), "Done.");
assert.equal(emptyReplyText([{ tool: "submitCurrentForm", ok: true }], "All done."), "All done.");
// The save failed: never "Done.", say what stopped it.
assert.equal(
  emptyReplyText([{ tool: "getScreenState", ok: true }, { tool: "submitCurrentForm", ok: false, error: "NOT saved: FIN Expiry is required" }]),
  "That didn't work: NOT saved: FIN Expiry is required",
);
assert.equal(emptyReplyText([{ tool: "sendDocumentEmail", ok: false }]), "That didn't work, so nothing was changed.");
// A failure that was fixed by a later step: done.
assert.equal(emptyReplyText([{ tool: "fillCurrentForm", ok: false, error: "x" }, { tool: "fillCurrentForm", ok: true }]), "Done.");

// Claims of a saved change with nothing saved are replaced.
const no = "Sorry, I didn't actually do that yet.";
const none = { screen: false, stored: false };
const filled = { screen: true, stored: false };
const saved = { screen: true, stored: true };
assert.equal(honestReply("Saved! Priya Sharma is now in your employee list.", none, no), no);
assert.equal(honestReply("Saved! Priya Sharma is now in your employee list.", filled, no), no);
assert.equal(honestReply("Saved! Priya Sharma is now in your employee list.", saved, no), "Saved! Priya Sharma is now in your employee list.");
// Questions and plain answers pass.
assert.equal(honestReply("Which department should I use?", none, no), "Which department should I use?");
assert.equal(honestReply("You have 12 employees.", none, no), "You have 12 employees.");
assert.equal(honestReply("", none, no), "");
// A read-back with field labels is not a claim.
const readBack = "Invoice INV13. Created: 10/12/2026. Updated: 11/12/2026. Status: Sent.";
assert.equal(honestReply("Employee EMP3. Created: 10/12/2026, Updated: 11/12/2026.", none, no), "Employee EMP3. Created: 10/12/2026, Updated: 11/12/2026.");
assert.equal(honestReply("Sent!", none, no), no);
assert.equal(honestReply("Done. Saved.", none, no), no);
void readBack;

console.log("veda-turn-reply tests passed");
