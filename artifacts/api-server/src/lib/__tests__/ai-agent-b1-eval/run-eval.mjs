/**
 * B1 MOCK eval — structured entity registry, RBAC, and mode-aware route resolution ONLY.
 * Zero regex natural-language intent detection; fixtures specify the target structured action/entity
 * and for live LLM intent + tool selection evaluation use run-eval-live.mjs.
 *
 * Usage:
 *   npx tsx artifacts/api-server/src/lib/__tests__/ai-agent-b1-eval/run-eval.mjs
 */
import assert from "node:assert/strict";
import {
  canNavigateEntity,
  getEntity,
  openRecordPath,
  resolveEntityRoutes,
  resolveTransactionMode,
  SHELL_VISIBILITY,
} from "../../ai-agent-entity-registry.ts";
import { B1_FIXTURES } from "./fixtures.ts";

const mode = resolveTransactionMode({ generalSidebarEnabled: false });
assert.equal(mode, "manpower");

let passed = 0;
let failed = 0;
const failures = [];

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
    const { action, entity } = fix.expect;

    if (action === "ambiguous") {
      assert.equal(fix.expect.entity, undefined);
      return;
    }

    const entry = entity ? getEntity(entity) : null;
    assert.ok(entry, `missing registry entry for ${entity}`);

    if (action === "deny") {
      const nav = canNavigateEntity(
        entry,
        fix.id.includes("module") ? () => false : () => true,
        mode,
        SHELL_VISIBILITY,
      );
      assert.equal(nav.allowed, false, "expected navigate deny");
      return;
    }

    if (action === "navigate") {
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

    if (action === "open") {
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

    if (action === "count" || action === "list" || action === "search") {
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
