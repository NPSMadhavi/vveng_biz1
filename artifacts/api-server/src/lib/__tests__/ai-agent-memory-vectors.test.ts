import assert from "node:assert/strict";
import {
  cosineSimilarity,
  filterMemoryHitsForQuery,
  formatMemoryHitsForPrompt,
  localEmbed,
} from "../ai-agent-memory-vectors.ts";

const a = localEmbed("What are the assets we have");
const b = localEmbed("Show me the assets");
const c = localEmbed("Create an invoice for Acme");
assert.equal(a.length, 256);
assert.ok(cosineSimilarity(a, b) > cosineSimilarity(a, c), "asset questions should match each other more than invoice create");
assert.ok(cosineSimilarity(a, b) > 0.2);

const block = formatMemoryHitsForPrompt([
  {
    id: 1,
    content: "USER: what assets do we have\nASSISTANT: There are 3 assets.\nTOOLS: countRecords, listRecords",
    summary: "what assets do we have",
    path: "/assets",
    tools: ["countRecords", "listRecords"],
    score: 0.81,
    kind: "turn",
  },
]);
assert.match(block, /Similar past requests/);
assert.match(block, /countRecords/);
assert.match(block, /Do NOT copy old people/);

const filtered = filterMemoryHitsForQuery("what assets do we have", [
  {
    id: 9,
    content: "USER: open madhavi\nASSISTANT: Opened Madhavi.",
    summary: "open madhavi",
    path: "/employees/1",
    tools: ["searchEmployees"],
    score: 0.95,
    kind: "turn",
  },
  {
    id: 10,
    content: "USER: assets list\nASSISTANT: 2 assets.",
    summary: "assets list",
    path: "/assets",
    tools: ["listRecords"],
    score: 0.6,
    kind: "command_success",
  },
]);
assert.equal(filtered.length, 1);
assert.match(filtered[0].summary || "", /assets/i);

console.log("ai-agent-memory-vectors tests passed");
