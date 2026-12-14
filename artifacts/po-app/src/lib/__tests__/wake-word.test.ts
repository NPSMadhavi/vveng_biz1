/**
 * Tester regression: the wake word. The configured name, its common speech-recognition
 * misspellings, also inside a longer sentence; ordinary words that only sound close do not wake.
 */
import assert from "node:assert/strict";
import { matchAssistantWake, setAssistantIdentity } from "../assistant-identity.ts";

const wakes = (text: string, followOn?: string) => {
  const r = matchAssistantWake(text);
  assert.equal(r.hit, true, `"${text}" should wake`);
  if (followOn !== undefined) assert.equal(r.followOn, followOn, `"${text}" command`);
};
const sleeps = (text: string) => assert.equal(matchAssistantWake(text).hit, false, `"${text}" should not wake`);

setAssistantIdentity({ agentName: "Veda" });
wakes("hey veda open payroll", "open payroll");
wakes("vida open payroll", "open payroll");
wakes("veeda show invoices", "show invoices");
wakes("okay beda how many employees", "how many employees");
wakes("hey vader");
wakes("I said veda open projects");
sleeps("open vendor details");
sleeps("vendor list please");
sleeps("the weather");

// The company's own name, its near spellings, and aliases set in Settings > AI Assistant.
setAssistantIdentity({ agentName: "Shekar" });
wakes("hey shekar open payroll", "open payroll");
wakes("sekar open projects", "open projects");
wakes("shikar show invoices", "show invoices");
sleeps("open the payroll page");
// Vowels swapped by speech recognition, no alias needed.
wakes("shaker open payroll", "open payroll");
wakes("hey shaker");
// Her name inside a request is data: the command keeps it.
wakes("open shekar traders", "open shekar traders");
wakes("close shekar", "close");
setAssistantIdentity({ agentName: "Veda" });
wakes("open agent list", "open agent list");
wakes("i said veda open projects", "open projects");
wakes("stop veda", "stop");

setAssistantIdentity({ agentName: "Veda" });
console.log("wake-word tests passed");
