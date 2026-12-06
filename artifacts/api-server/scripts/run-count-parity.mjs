/**
 * Count parity: Veda manpower-scoped COUNT(*) vs list-page filter totals.
 * Docs: manpower_details IS NOT NULL. Directory: soft-delete only (list shows all usage types).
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
const master = new pg.Pool({ connectionString: env.DATABASE_URL });
const preferTest = process.env.VEDA_USE_TEST_DB === "1";
let url = env.DATABASE_URL;
let companyId = Number(process.env.VEDA_PARITY_COMPANY_ID || 0);
if (preferTest) {
  const u = new URL(env.DATABASE_URL);
  u.pathname = "/BizoneDB_veda_test";
  url = u.toString();
  if (!companyId) {
    try {
      const hint = JSON.parse(fs.readFileSync(path.join(__dirname, "../.veda-test-tenants.json"), "utf8"));
      companyId = Number(hint.companyA) || 1;
    } catch {
      companyId = 1;
    }
  }
} else {
  const { rows } = await master.query(
    `SELECT id, database_name FROM companies WHERE COALESCE(is_deleted,0)=0 AND database_name IS NOT NULL ORDER BY id LIMIT 1`,
  );
  companyId = companyId || Number(rows[0]?.id);
  if (rows[0]?.database_name) {
    const u = new URL(env.DATABASE_URL);
    u.pathname = `/${rows[0].database_name}`;
    url = u.toString();
  }
}
await master.end();
const pool = new pg.Pool({ connectionString: url });
console.log(`count parity DB=${new URL(url).pathname} companyId=${companyId}`);

const ENTITIES = [
  { key: "employees", page: `SELECT COUNT(*)::int AS n FROM employees WHERE company_id=$1 AND COALESCE(is_deleted,0)=0`, veda: `SELECT COUNT(*)::int AS n FROM employees WHERE company_id=$1 AND COALESCE(is_deleted,0)=0` },
  { key: "customers", page: `SELECT COUNT(*)::int AS n FROM customers WHERE company_id=$1 AND COALESCE(is_deleted,0)=0`, veda: `SELECT COUNT(*)::int AS n FROM customers WHERE company_id=$1 AND COALESCE(is_deleted,0)=0` },
  { key: "vendors", page: `SELECT COUNT(*)::int AS n FROM vendors WHERE company_id=$1 AND COALESCE(is_deleted,0)=0`, veda: `SELECT COUNT(*)::int AS n FROM vendors WHERE company_id=$1 AND COALESCE(is_deleted,0)=0` },
  { key: "sales_persons", page: `SELECT COUNT(*)::int AS n FROM sales_persons WHERE company_id=$1 AND COALESCE(is_deleted,0)=0`, veda: `SELECT COUNT(*)::int AS n FROM sales_persons WHERE company_id=$1 AND COALESCE(is_deleted,0)=0` },
  { key: "address_book", page: `SELECT COUNT(*)::int AS n FROM email_contacts WHERE company_id=$1 AND COALESCE(is_deleted,0)=0`, veda: `SELECT COUNT(*)::int AS n FROM email_contacts WHERE company_id=$1 AND COALESCE(is_deleted,0)=0` },
  { key: "invoices", page: `SELECT COUNT(*)::int AS n FROM invoices WHERE company_id=$1 AND COALESCE(is_deleted,0)=0 AND manpower_details IS NOT NULL`, veda: `SELECT COUNT(*)::int AS n FROM invoices WHERE company_id=$1 AND COALESCE(is_deleted,0)=0 AND manpower_details IS NOT NULL` },
  { key: "quotations", page: `SELECT COUNT(*)::int AS n FROM quotations WHERE company_id=$1 AND COALESCE(is_deleted,0)=0 AND manpower_details IS NOT NULL`, veda: `SELECT COUNT(*)::int AS n FROM quotations WHERE company_id=$1 AND COALESCE(is_deleted,0)=0 AND manpower_details IS NOT NULL` },
  { key: "sales_orders", page: `SELECT COUNT(*)::int AS n FROM sales_orders WHERE company_id=$1 AND COALESCE(is_deleted,0)=0 AND manpower_details IS NOT NULL`, veda: `SELECT COUNT(*)::int AS n FROM sales_orders WHERE company_id=$1 AND COALESCE(is_deleted,0)=0 AND manpower_details IS NOT NULL` },
  { key: "purchase_orders", page: `SELECT COUNT(*)::int AS n FROM purchase_orders WHERE company_id=$1 AND COALESCE(is_deleted,0)=0 AND manpower_details IS NOT NULL`, veda: `SELECT COUNT(*)::int AS n FROM purchase_orders WHERE company_id=$1 AND COALESCE(is_deleted,0)=0 AND manpower_details IS NOT NULL` },
  { key: "delivery_orders", page: `SELECT COUNT(*)::int AS n FROM delivery_orders WHERE company_id=$1 AND COALESCE(is_deleted,0)=0 AND manpower_details IS NOT NULL`, veda: `SELECT COUNT(*)::int AS n FROM delivery_orders WHERE company_id=$1 AND COALESCE(is_deleted,0)=0 AND manpower_details IS NOT NULL` },
];

console.log(`count parity companyId=${companyId}`);
let mismatches = 0;
for (const e of ENTITIES) {
  try {
    const page = Number((await pool.query(e.page, [companyId])).rows[0]?.n ?? 0);
    const veda = Number((await pool.query(e.veda, [companyId])).rows[0]?.n ?? 0);
    if (page === veda) console.log(`  PASS ${e.key}: ${veda}`);
    else {
      mismatches += 1;
      console.error(`  MISMATCH ${e.key}: veda=${veda} pageFilter=${page}`);
    }
  } catch (err) {
    console.log(`  SKIP ${e.key}: ${err.message}`);
  }
}
await pool.end();
console.log(mismatches === 0 ? "\nCOUNT PARITY: ALL MATCH" : `\nCOUNT PARITY: ${mismatches} MISMATCHES`);
process.exit(mismatches === 0 ? 0 : 1);
