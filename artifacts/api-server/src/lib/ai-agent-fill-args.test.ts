/** fillCurrentForm fields in every shape a model sends. Run: npx tsx src/lib/veda-fill-args.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NO_FIELDS_ERROR, normalizeFillFields } from "./ai-agent-fill-args.ts";

const want = { name: "Alex Tan", email: "alex@example.com" };

// The documented shape.
assert.deepEqual(normalizeFillFields({ fields: { ...want }, summary: "x" }), want);
// Fields as JSON text (each of these used to fill nothing).
assert.deepEqual(normalizeFillFields({ fields: JSON.stringify(want) }), want);
// A list of key/value pairs, under any of the usual names.
assert.deepEqual(normalizeFillFields({ fields: [{ key: "name", value: "Alex Tan" }, { name: "email", value: "alex@example.com" }] }), want);
assert.deepEqual(normalizeFillFields({ fields: [{ field: "name", value: "Alex Tan" }, { label: "email", value: "alex@example.com" }] }), want);
assert.deepEqual(normalizeFillFields({ fields: JSON.stringify([{ key: "name", value: "Alex Tan" }, { key: "email", value: "alex@example.com" }]) }), want);
// Values wrapped as {value: …}.
assert.deepEqual(normalizeFillFields({ fields: { name: { value: "Alex Tan" }, email: { value: "alex@example.com" } } }), want);
// Flat beside summary; "values"/"data" instead of "fields".
assert.deepEqual(normalizeFillFields({ ...want, summary: "Fill Alex" }), want);
assert.deepEqual(normalizeFillFields({ values: { ...want } }), want);
assert.deepEqual(normalizeFillFields({ data: JSON.stringify(want) }), want);
// Plain lists become one text value; numbers and booleans stay as they are.
assert.deepEqual(normalizeFillFields({ fields: { skills: ["Excel", "SQL"], salary: 4500, isActive: true } }),
  { skills: "Excel, SQL", salary: 4500, isActive: true });
// Nothing usable: empty, so the handler answers with NO_FIELDS_ERROR instead of "filled".
assert.deepEqual(normalizeFillFields({ fields: "not json", summary: "x" }), {});
assert.deepEqual(normalizeFillFields({ summary: "x" }), {});
assert.deepEqual(normalizeFillFields(null), {});
assert.match(NO_FIELDS_ERROR, /fillCurrentForm again/);

// The guidance no longer forbids made-up values for dummy data (the model refused or asked).
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
const prompt = readFileSync(new URL("../../config/veda/agent-system-prompt.md", import.meta.url), "utf8");
assert.ok(!/Never invent values\./.test(guidance), "no bare 'Never invent values.' left");
assert.match(guidance, /except for dummy, sample or test data/);
assert.match(guidance, /fill EVERY required field and every field a choice made required [^\n]*in ONE fillCurrentForm call/);
assert.match(prompt, /dummy, sample or test data, make up realistic values/);

console.log("veda-fill-args: all passed");
