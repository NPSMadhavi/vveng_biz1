/**
 * The standby banner says the same name as the header ("Shekar"), never a stray "Veda".
 * Run: npx tsx src/lib/__tests__/assistant-name-standby.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
};

const id = await import("../assistant-identity.ts");

// Settings loaded with the company's chosen name.
id.setAssistantScope(7, 1);
id.setAssistantIdentity({ agentName: "Shekar" });
assert.equal(id.standbyMessage(), 'Standing by. Say "Shekar" when you need me.');
assert.equal(id.getAssistantName(), id.displayAssistantName());

// An answer without a name keeps "Shekar" (it used to fall back to "Veda").
id.setAssistantIdentity({ continuousListening: true } as any);
assert.equal(id.getAssistantName(), "Shekar");
assert.equal(id.standbyMessage(), 'Standing by. Say "Shekar" when you need me.');

// The defaults applied while the settings reload: banner and header both keep the remembered name.
id.setAssistantIdentity(id.DEFAULT_ASSISTANT);
assert.equal(id.getAssistantName(), "Shekar");
assert.equal(id.displayAssistantName(), "Shekar");
assert.equal(id.standbyMessage(), 'Standing by. Say "Shekar" when you need me.');

// A user with no remembered name: header and banner agree (the neutral word), not "Veda" vs "Assistant".
id.setAssistantScope(9, 3);
id.setAssistantIdentity(id.DEFAULT_ASSISTANT);
id.startupIdentity();
assert.equal(id.standbyMessage(), `Standing by. Say "${id.displayAssistantName()}" when you need me.`);

// The panel's banner uses the shared line; the provider does not reset on a refreshed user object.
const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /content: standbyMessage\(\)/);
assert.doesNotMatch(panel, /Standing by\. Say "\$\{getAssistantName\(\)\}"/);
const ctx = readFileSync(new URL("../../contexts/ai-assistant-context.tsx", import.meta.url), "utf8");
assert.match(ctx, /\}, \[companyId, userId\]\);/);

console.log("assistant-name-standby: ok");
