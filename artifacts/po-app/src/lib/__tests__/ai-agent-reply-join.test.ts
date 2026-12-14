/** Reply pieces are shown and spoken once. Run: npx tsx src/lib/__tests__/veda-reply-join.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { joinReplyChunk } from "../ai-agent-reply-join.ts";

const run = (pieces: string[]) => {
  let full = "";
  const spoken: string[] = [];
  for (const p of pieces) {
    const j = joinReplyChunk(full, p);
    full = j.full;
    if (j.added) spoken.push(j.added);
  }
  return { full, spoken };
};

// From the stress test: the same sentence came in twice and was glued ("printing.The").
const dup = run(["The invoice is now printing.", "The invoice is now printing."]);
assert.equal(dup.full, "The invoice is now printing.");
assert.deepEqual(dup.spoken, ["The invoice is now printing."], "spoken once");

// Two different sentences get a space between them.
assert.equal(run(["Opened INV-0012.", "The invoice is now printing."]).full, "Opened INV-0012. The invoice is now printing.");
// Streamed words are joined as they come.
assert.equal(run(["The invoice", " is now", " printing."]).full, "The invoice is now printing.");
// A short word that only looks like the end is kept ("It is done." + " Done." is said).
assert.equal(run(["It is done.", " Done."]).full, "It is done. Done.");
// Numbers are not split.
assert.equal(run(["Total 1,500", ".00 SGD."]).full, "Total 1,500.00 SGD.");

const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /const joined = joinReplyChunk\(full, chunk\);/);
assert.match(panel, /speaker\?\.push\(joined\.added\)/);
console.log("veda-reply-join: ok");
