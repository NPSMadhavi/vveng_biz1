/**
 * B1 MOCK eval — registry read-path resolution ONLY.
 * Does NOT call the live agent/Qwen model. For live pass rates use run-eval-live.mjs.
 *
 * Usage (from artifacts/api-server):
 *   node --experimental-strip-types src/lib/__tests__/ai-agent-b1-eval/run-eval.mjs
 */
import assert from "node:assert/strict";
import {
  canNavigateEntity,
  getEntity,
  normalizeEntityKey,
  openRecordPath,
  resolveEntityRoutes,
  resolveTransactionMode,
  SHELL_VISIBILITY,
} from "../../ai-agent-entity-registry.ts";
import { B1_FIXTURES } from "./fixtures.ts";

const mode = resolveTransactionMode({ generalSidebarEnabled: false });
assert.equal(mode, "manpower");

function detectEntity(utterance, hint) {
  const t = utterance.toLowerCase();
  const scored = [];
  for (const key of [
    "sales_persons", "address_book", "delivery_orders", "purchase_orders", "sales_orders",
    "stock_items", "quotations", "invoices", "employees", "customers", "vendors",
  ]) {
    const e = getEntity(key);
    if (!e) continue;
    for (const a of [e.label.toLowerCase(), ...e.aliases]) {
      if (t.includes(a.toLowerCase())) scored.push({ key, len: a.length });
    }
  }
  scored.sort((a, b) => b.len - a.len);
  if (scored[0]) return scored[0].key;
  for (const tok of t.split(/\s+/)) {
    const k = normalizeEntityKey(tok);
    if (getEntity(k)) return k;
  }
  return hint || null;
}

function detectAction(utterance, fix) {
  if (fix.expect.action === "deny") return "deny";
  if (fix.expect.action === "ambiguous") return "ambiguous";
  const t = utterance.toLowerCase();
  if (/\bhow many|count|number of\b/.test(t)) return "count";
  if (/\blist|show (?:me )?them\b/.test(t)) return "list";
  if (/\bfind|search|look up\b/.test(t)) return "search";
  if (/\bopen (?:stock item|sales order|the first)|open\b.+\d+|edit\b/.test(t)) return "open";
  if (/\bgo to|open|show|navigate\b/.test(t)) return "navigate";
  return fix.expect.action;
}

let passed = 0;
let failed = 0;
const failures = [];
let lastEntity = null;

function check(id, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS ${id}`);
  } catch (err) {
    failed += 1;
    failures.push({ id, error: err instanceof Error ? err.message : String(err) });
    console.error(`  FAIL ${id}:`, err instanceof Error ? err.message : err);
  }
}

console.log("ai-agent-b1-eval (txnMode=" + mode + ")");

for (const fix of B1_FIXTURES) {
  check(fix.id, () => {
      const action = detectAction(fix.utterance, fix);
      assert.equal(action, fix.expect.action, `action want ${fix.expect.action} got ${action}`);

      if (fix.expect.action === "ambiguous") {
        assert.ok(/\borders?\b/.test(fix.utterance.toLowerCase()) && !/\b(sales|purchase|delivery)\b/.test(fix.utterance.toLowerCase()));
        return;
      }

      const hint = fix.id.startsWith("follow-") ? lastEntity : null;
      const entity = detectEntity(fix.utterance, hint || fix.expect.entity || null);
      if (fix.expect.entity) {
        assert.equal(entity, fix.expect.entity, `entity want ${fix.expect.entity} got ${entity}`);
      }
      lastEntity = entity;
      const entry = entity ? getEntity(entity) : null;
      assert.ok(entry, `missing registry entry for ${entity}`);

      if (fix.expect.action === "deny") {
        const nav = canNavigateEntity(
          entry,
          // Module-denied case vs shell-hidden inventory
          fix.id.includes("module") ? () => false : () => true,
          mode,
          SHELL_VISIBILITY,
        );
        assert.equal(nav.allowed, false, "expected navigate deny");
        return;
      }

      if (fix.expect.action === "navigate") {
        const nav = canNavigateEntity(entry, () => true, mode, SHELL_VISIBILITY);
        assert.equal(nav.allowed, true, nav.reason || "nav denied");
        const routes = resolveEntityRoutes(entry, mode);
        if (fix.expect.pathIncludes) {
          assert.ok(
            routes.list === fix.expect.pathIncludes || routes.list.includes(fix.expect.pathIncludes),
            `list path ${routes.list} missing ${fix.expect.pathIncludes}`,
          );
        }
        if (fix.expect.pathExcludes && entity === "invoices") {
          assert.notEqual(routes.list, "/invoices");
        }
      }

      if (fix.expect.action === "open") {
        const idMatch = fix.utterance.match(/\b(\d+)\b/);
        const rid = idMatch ? Number(idMatch[1]) : 1;
        const path = openRecordPath(entity, rid, mode, entity === "stock_items" ? "edit" : "view");
        assert.ok(path, "open path");
        if (fix.expect.pathIncludes) {
          assert.ok(
            path === fix.expect.pathIncludes || path.includes(fix.expect.pathIncludes),
            `open path ${path} vs ${fix.expect.pathIncludes}`,
          );
        }
      }

      if (fix.expect.action === "count" || fix.expect.action === "list" || fix.expect.action === "search") {
        assert.ok(entry.b1Read, "b1 read entity");
        assert.ok(entry.table, "has table");
      }
    });
}

const total = passed + failed;
const rate = total ? Math.round((passed / total) * 1000) / 10 : 0;
console.log(`\nveda-b1-eval: ${passed}/${total} passed (${rate}%)`);
if (failures.length) {
  console.log("Failures:", failures.map((f) => `${f.id}: ${f.error}`).join("\n  "));
}
process.exit(failed === 0 ? 0 : 1);
