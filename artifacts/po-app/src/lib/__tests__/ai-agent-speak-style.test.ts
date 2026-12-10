import assert from "node:assert/strict";
import { cleanForSpeech } from "../ai-agent-speak-style.ts";

{
  const r = cleanForSpeech("**Total income** is `SGD 19,552.50` — [View](https://example.com)");
  assert.equal(r, "Total income is SGD 19,552.50 —");
}

{
  const r = cleanForSpeech("### Summary\n• First item\n• Second item");
  assert.equal(r, "Summary First item Second item");
}

console.log("ai-agent-speak-style tests passed");
