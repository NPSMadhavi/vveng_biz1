/**
 * The assistant's name survives a reload (no "Veda" flash). Run: npx tsx src/lib/__tests__/assistant-name-memory.test.ts
 */
import assert from "node:assert/strict";

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
};

const id = await import("../assistant-identity.ts");

// First visit, nothing remembered: a neutral word while loading, never "Veda".
id.setAssistantScope(7, 1);
assert.equal(id.startupIdentity().agentName, "");
assert.equal(id.displayAssistantName(""), id.LOADING_ASSISTANT_NAME);
assert.notEqual(id.displayAssistantName(""), "Veda");

// Settings load ("Shekar" for user 7 in company 1): remembered for next time.
id.setAssistantIdentity({ agentName: "Shekar" });
assert.equal(id.displayAssistantName(), "Shekar");
assert.equal(id.rememberedAgentName(), "Shekar");

// Reload: the built-in defaults are applied first, but the name shown is the remembered one.
id.setAssistantIdentity(id.DEFAULT_ASSISTANT);
assert.equal(id.assistantIdentityLoaded(), false);
const start = id.startupIdentity();
assert.equal(start.agentName, "Shekar");
assert.equal(id.displayAssistantName(start.agentName), "Shekar");
assert.equal(id.getAssistantName(), "Shekar", "wake words use the remembered name before settings load");

// Another company keeps its own name ("Maya"); switching back shows Shekar again.
id.setAssistantScope(7, 2);
assert.equal(id.rememberedAgentName(), "");
id.setAssistantIdentity({ agentName: "Maya" });
assert.equal(id.rememberedAgentName("7:2"), "Maya");
assert.equal(id.rememberedAgentName("7:1"), "Shekar");

// A different user in company 1 does not see user 7's name.
assert.equal(id.rememberedAgentName("8:1"), "");
console.log("assistant-name-memory tests passed");
