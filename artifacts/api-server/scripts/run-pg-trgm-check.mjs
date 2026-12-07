/**
 * Check pg_trgm on master DB and report privilege needed if missing.
 * Also runs in-memory fuzzy ranking order test (exact > prefix > contains > fuzzy).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { fuzzyRankRecords } from "../src/lib/ai-agent-name-search.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
function loadEnv() {
  const out = {};
  for (const l of fs.readFileSync(path.join(__dirname, "../.env"), "utf8").split(/\r?\n/)) {
    if (!l || l.startsWith("#") || !l.includes("=")) continue;
    const i = l.indexOf("=");
    out[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"|"$/g, "");
  }
  return out;
}
const env = loadEnv();
const urls = [env.DATABASE_URL];
const testUrl = (() => {
  try {
    const u = new URL(env.DATABASE_URL);
    u.pathname = "/BizoneDB_veda_test";
    return u.toString();
  } catch { return null; }
})();
if (testUrl) urls.push(testUrl);

for (const url of urls) {
  const name = new URL(url).pathname.replace(/^\//, "");
  const p = new pg.Pool({ connectionString: url });
  try {
    const installed = await p.query(`SELECT extname FROM pg_extension WHERE extname='pg_trgm'`);
    const available = await p.query(`SELECT 1 FROM pg_available_extensions WHERE name='pg_trgm'`);
    console.log(`\n[${name}] pg_trgm installed=${installed.rowCount > 0} available=${available.rowCount > 0}`);
    if (installed.rowCount === 0) {
      try {
        await p.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
        console.log(`[${name}] CREATE EXTENSION succeeded`);
      } catch (err) {
        console.log(`[${name}] CREATE EXTENSION failed: ${err.message}`);
        console.log(`[${name}] Privilege needed: database owner or superuser (CREATE privilege on database). Ask DBA: CREATE EXTENSION pg_trgm;`);
      }
    }
  } catch (err) {
    console.log(`[${name}] skip: ${err.message}`);
  } finally {
    await p.end();
  }
}

// Fallback ranking order (no pg_trgm)
const rows = [
  { id: 1, name: "Madhavi" },
  { id: 2, name: "Madhavi MLA" },
  { id: 3, name: "Something Madhavi Extra" },
  { id: 4, name: "Madhvi" },
];
const ranked = fuzzyRankRecords("Madhavi", rows, (r) => ({ name: r.name }), 5);
const types = ranked.matches.map((m) => m.matchType);
console.log("\nfallback ranking types:", types.join(" > "));
const rank = (t) => (t === "exact" ? 0 : t === "prefix" || t === "partial" ? 1 : t === "contains" ? 2 : 3);
let orderOk = types.length >= 2 && types[0] === "exact";
for (let i = 1; i < types.length; i++) {
  if (rank(types[i]) < rank(types[i - 1])) orderOk = false;
}
console.log(orderOk ? "FALLBACK ORDER: PASS (exact before weaker)" : "FALLBACK ORDER: FAIL");
process.exit(orderOk ? 0 : 1);
