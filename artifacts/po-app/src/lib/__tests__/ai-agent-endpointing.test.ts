import assert from "node:assert/strict";
import { adaptiveEndpointMs, looksCutOff, ENDPOINT_COMPLETE_MS, ENDPOINT_CUT_OFF_MS } from "../ai-agent-voice-engine.ts";

assert.equal(ENDPOINT_COMPLETE_MS, 900);
assert.equal(ENDPOINT_CUT_OFF_MS, 1300);

// Complete commands and questions end after ~0.9 s.
for (const t of [
  "open invoices",
  "what's my balance?",
  "create a new quotation for Acme",
  "show me sales orders",
  "send the invoice to John",
  "open debit notes",
  "open credit note",
  "go to the dashboard.",
]) assert.equal(adaptiveEndpointMs(t), 900, t);

// Trailing off mid-thought waits ~1.3 s so fragment joining has time.
for (const t of [
  "open the",
  "Open the.",
  "send to",
  "debit",
  "open debit",
  "create a credit",
  "show me purchase",
  "create a",
  "go to",
  "open",
  "email the invoice to",
  "add Acme and",
  "the total for,",
  "hey",
]) assert.equal(adaptiveEndpointMs(t), 1300, t);

assert.equal(looksCutOff(""), false);
assert.equal(looksCutOff("   "), false);
console.log("veda-endpointing: ok");
