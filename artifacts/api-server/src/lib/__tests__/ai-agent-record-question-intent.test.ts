import assert from "node:assert/strict";

/** Mirrors answerRecordQuestion list/count intent gates (no DB). */
function recordListIntent(text: string): { entity: string | null; wantsCount: boolean; wantsNames: boolean } {
  const q = text.split("\n")[0].trim()
    .replace(/^(?:ok|okay|alright|sure|yes|yeah)[,.]?\s+/i, "")
    .replace(/\b(?:in|at|for) (?:the|this|our|my) (?:company|system|organi[sz]ation|business)\b/gi, "");
  if (/\b(create|add|new|edit|update|delete|remove|save|open|go to|navigate|fill|send|email|search|find)\b/i.test(q)) {
    return { entity: null, wantsCount: false, wantsNames: false };
  }
  if (/\b(with|from|by|where|whose|joined|salary|department|designation|than|above|below|between|last|this|before|after|since)\b/i.test(q)
    && !/\b(?:do\s+we\s+have|we\s+have|have\s+we)\b/i.test(q)) {
    return { entity: null, wantsCount: false, wantsNames: false };
  }
  const entities = [
    [/\b(?:employees?|staff)\b/i, "employees"],
    [/\b(?:fixed\s+)?assets?\b/i, "assets"],
    [/\bcustomers?\b/i, "customers"],
  ] as const;
  const hit = entities.find(([re]) => re.test(q));
  if (!hit) return { entity: null, wantsCount: false, wantsNames: false };
  const wantsCount = /\b(how many|number of|count|total number|headcount)\b/i.test(q);
  const wantsNames =
    /\b(read|list|names?|who are|tell me (?:the|all)|all the)\b/i.test(q)
    || /\bwhat are\b/i.test(q)
    || /\b(?:which|what)\b.+\b(?:do we have|have we|are there|we have)\b/i.test(q)
    || /\bshow(?:\s+me)?\b/i.test(q)
    || /\b(?:do we have|we have|have we got)\b/i.test(q);
  return { entity: hit[1], wantsCount, wantsNames };
}

assert.deepEqual(recordListIntent("OK. What are the assets we have"), { entity: "assets", wantsCount: false, wantsNames: true });
assert.deepEqual(recordListIntent("What assets do we have?"), { entity: "assets", wantsCount: false, wantsNames: true });
assert.deepEqual(recordListIntent("Show me the assets"), { entity: "assets", wantsCount: false, wantsNames: true });
assert.deepEqual(recordListIntent("How many assets?"), { entity: "assets", wantsCount: true, wantsNames: false });
assert.deepEqual(recordListIntent("Create asset"), { entity: null, wantsCount: false, wantsNames: false });
assert.deepEqual(recordListIntent("Create an asset for Madhavi MLA"), { entity: null, wantsCount: false, wantsNames: false });

console.log("ai-agent-record-question-intent tests passed");
