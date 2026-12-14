/** A reply never says the same sentence twice. Run: npx tsx src/lib/veda-reply-dedupe.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dedupeReplySentences, replyNotYetSaid } from "./ai-agent-turn-reply.ts";

// From the stress test.
assert.equal(dedupeReplySentences("The invoice is now printing.The invoice is now printing."), "The invoice is now printing.");
assert.equal(dedupeReplySentences("The invoice is now printing. The invoice is now printing."), "The invoice is now printing.");
assert.equal(dedupeReplySentences("Opened INV-0012. The invoice is now printing.The invoice is now printing."), "Opened INV-0012. The invoice is now printing.");
// A missing space after a full stop is put back even with nothing repeated.
assert.equal(dedupeReplySentences("Saved.Anything else?"), "Saved. Anything else?");
// A whole line said twice.
assert.equal(dedupeReplySentences("The invoice is now printing.\nThe invoice is now printing."), "The invoice is now printing.");

// Left alone: numbers, lists with repeated values, short repeated words in a list, plain text.
assert.equal(dedupeReplySentences("Total is 1,500.00 SGD."), "Total is 1,500.00 SGD.");
const list = "Two invoices:\n- INV-1: Draft\n- INV-2: Draft";
assert.equal(dedupeReplySentences(list), list);
assert.equal(dedupeReplySentences("Done."), "Done.");
assert.equal(dedupeReplySentences(""), "");

// The fallback loop: words said with a tool call are not said again at the end.
assert.equal(replyNotYetSaid("The invoice is now printing.", ["The invoice is now printing."]), "");
assert.equal(replyNotYetSaid("The invoice is now printing. Anything else?", ["The invoice is now printing."]), "Anything else?");
assert.equal(replyNotYetSaid("Printed INV-0012.", ["Opening the invoice."]), "Printed INV-0012.");

// Every text the route writes goes through the cleanup.
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /const content = dedupeReplySentences\(said\);/);
assert.match(route, /text = dedupeReplySentences\(text\);/);
assert.match(route, /replyNotYetSaid\(navigationReply\(fallbackReply\(spoken\), \{ target: navTarget, openedLabel: openedPageLabel\(\) \}\), saidThisTurn\)/);
assert.match(route, /replyNotYetSaid\(spoken, saidThisTurn\)/);
console.log("veda-reply-dedupe: ok");
