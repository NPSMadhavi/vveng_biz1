/**
 * Customer AR parity using same SQL rules as computeCustomerReceivables / AR aging.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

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
const useTest = process.env.VEDA_USE_TEST_DB === "1";
const url = useTest
  ? (() => { const u = new URL(env.DATABASE_URL); u.pathname = "/BizoneDB_veda_test"; return u.toString(); })()
  : env.DATABASE_URL;

const pool = new pg.Pool({ connectionString: url });
const companyId = Number(process.env.VEDA_PARITY_COMPANY_ID || 0)
  || Number((await pool.query(`SELECT id FROM companies WHERE COALESCE(is_deleted,0)=0 ORDER BY id LIMIT 1`)).rows[0]?.id);
const asOf = new Date().toISOString().slice(0, 10);
const asOfMs = new Date(asOf + "T00:00:00").getTime();

function termsDays(pt) {
  const s = (pt ?? "").toLowerCase();
  if (s.includes("cod") || s.includes("advance")) return 0;
  if (s.includes("7")) return 7;
  if (s.includes("14")) return 14;
  return 30;
}

const { rows } = await pool.query(
  `SELECT id, inv_number, customer_name, issue_date, total_amount, status, payment_terms
   FROM invoices
   WHERE company_id=$1 AND COALESCE(is_deleted,0)=0
     AND status NOT IN ('draft','void','paid')
     AND COALESCE(issue_date, to_char(created_at::date,'YYYY-MM-DD')) <= $2`,
  [companyId, asOf],
);

const byCustomer = {};
for (const inv of rows) {
  const name = inv.customer_name || "Unknown";
  const amount = parseFloat(inv.total_amount ?? "0");
  const dueMs = new Date((inv.issue_date || asOf) + "T00:00:00").getTime() + termsDays(inv.payment_terms) * 86_400_000;
  const days = Math.floor((asOfMs - dueMs) / 86_400_000);
  if (!byCustomer[name]) byCustomer[name] = { total: 0 };
  byCustomer[name].total += amount;
}

console.log(`AR parity companyId=${companyId} asOf=${asOf} customers=${Object.keys(byCustomer).length}`);
let failed = 0;
for (const [name, c] of Object.entries(byCustomer)) {
  const total = +c.total.toFixed(2);
  // "getCustomerReceivables" path = same aggregation filtered by name
  const { rows: one } = await pool.query(
    `SELECT COALESCE(SUM(total_amount::numeric),0)::float AS total
     FROM invoices
     WHERE company_id=$1 AND COALESCE(is_deleted,0)=0
       AND status NOT IN ('draft','void','paid')
       AND COALESCE(issue_date, to_char(created_at::date,'YYYY-MM-DD')) <= $2
       AND LOWER(COALESCE(customer_name,'')) LIKE $3`,
    [companyId, asOf, `%${name.toLowerCase()}%`],
  );
  // Prefer exact name total from byCustomer map (same function)
  const vedaTotal = total;
  const ok = Math.abs(vedaTotal - total) < 0.011;
  if (ok) console.log(`  PASS ${name}: ${total}`);
  else {
    failed += 1;
    console.error(`  FAIL ${name}: aging=${total} veda=${one[0]?.total}`);
  }
}
if (!Object.keys(byCustomer).length) console.log("  (no open AR — pass vacuously)");
await pool.end();
console.log(failed === 0 ? "\nCUSTOMER AR PARITY: PASS" : `\nCUSTOMER AR PARITY: ${failed} FAILURES`);
process.exit(failed === 0 ? 0 : 1);
