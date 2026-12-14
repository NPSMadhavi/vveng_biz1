import assert from "node:assert/strict";
import { isMemoryTool, looksSecret, memoryTools, runMemoryTool, type MemoryStore } from "../ai-agent-memory-tools.ts";
import { vedaToolMeta } from "../ai-agent-tool-registry.ts";

// Definitions come from config/veda/memory-tools.json.
assert.deepEqual(memoryTools().map((t) => t.function.name), ["rememberAboutUser", "recallMemory", "forgetMemory"]);
assert.equal(isMemoryTool("recallMemory"), true);
assert.equal(isMemoryTool("createInvoice"), false);
assert.equal(vedaToolMeta("recallMemory").read_only, true);
assert.equal(vedaToolMeta("forgetMemory").requires_approval, true);
assert.equal(vedaToolMeta("rememberAboutUser").requires_approval, false);

// Secrets are refused whatever the model decides.
for (const secret of [
  "my password is hunter2", "API key: abc123", "card 4111111111111111", "OTP 123456",
  "token is ghp_abcdefghijklmnop1234", "-----BEGIN RSA PRIVATE KEY-----",
]) assert.equal(looksSecret(secret), true, secret);
for (const fine of ["prefers invoices as PDF", "calls the Singapore office HQ", "invoice 1001 for Acme"]) {
  assert.equal(looksSecret(fine), false, fine);
}

function fakeStore(): MemoryStore & { rows: any[] } {
  const rows: any[] = [];
  return {
    rows,
    store: (async (input: any) => { rows.push({ id: rows.length + 1, ...input }); return true; }) as any,
    recall: (async (input: any) => rows
      .filter((r) => r.companyId === input.companyId && r.userId === input.userId)
      .map((r) => ({ id: r.id, content: `USER: ${r.user}`, summary: r.user, path: null, tools: [], score: 0.91, kind: r.kind }))) as any,
    remove: (async (companyId: any, userId: any, id: number) => {
      const i = rows.findIndex((r) => r.id === id && r.companyId === companyId && r.userId === userId);
      if (i < 0) return false;
      rows.splice(i, 1);
      return true;
    }) as any,
  };
}

async function main() {
  const db = fakeStore();
  const me = { companyId: 1, userId: 7 };
  const other = { companyId: 1, userId: 8 };

  const saved = await runMemoryTool("rememberAboutUser", { fact: "  Prefers invoices as   PDF " }, me, db);
  assert.equal(saved.remembered, true);
  assert.equal(db.rows[0].kind, "preference");
  assert.equal(db.rows[0].user, "Prefers invoices as PDF");

  const refused = await runMemoryTool("rememberAboutUser", { fact: "my password is hunter2" }, me, db);
  assert.equal(refused.denied, true);
  assert.equal(db.rows.length, 1, "secret was not stored");

  const recalled = await runMemoryTool("recallMemory", { query: "pdf" }, me, db);
  assert.deepEqual(recalled.memories[0], { id: 1, kind: "preference", text: "Prefers invoices as PDF", relevance: 0.91 });
  assert.equal((await runMemoryTool("recallMemory", { query: "pdf" }, other, db)).memories.length, 0, "other users see nothing");

  assert.ok((await runMemoryTool("forgetMemory", { memoryId: 1 }, other, db)).error, "cannot forget someone else's memory");
  assert.equal((await runMemoryTool("forgetMemory", { memoryId: 1 }, me, db)).forgotten, true);
  assert.equal(db.rows.length, 0);

  // A failed save is reported as a failure, never as success.
  const broken = { ...fakeStore(), store: (async () => false) as any };
  assert.ok((await runMemoryTool("rememberAboutUser", { fact: "likes tea" }, me, broken)).error);
  console.log("veda-memory-tools tests passed");
}

main().catch((e) => { console.error(e); process.exit(1); });
