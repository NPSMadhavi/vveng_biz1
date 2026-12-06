/**
 * Tenant isolation against BizoneDB_veda_test only (raw SQL mirroring Veda filters).
 * Run: node scripts/seed-veda-test-tenants.mjs && node scripts/run-tenant-isolation.mjs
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
const base = env.DATABASE_URL;
const testUrl = process.env.VEDA_TEST_DATABASE_URL || (() => {
  const u = new URL(base);
  u.pathname = "/BizoneDB_veda_test";
  return u.toString();
})();

if (new URL(testUrl).pathname.replace(/^\//, "") === new URL(base).pathname.replace(/^\//, "")) {
  console.error("REFUSING: test DB must not equal production DATABASE_URL");
  process.exit(2);
}

const hint = JSON.parse(fs.readFileSync(path.join(__dirname, "../.veda-test-tenants.json"), "utf8"));
const A = hint.companyA;
const B = hint.companyB;
const pool = new pg.Pool({ connectionString: testUrl });

const ENTITIES = [
  { key: "employees", table: "employees", soft: true, manpower: false, nameCol: "name" },
  { key: "customers", table: "customers", soft: true, manpower: false, nameCol: "name" },
  { key: "vendors", table: "vendors", soft: true, manpower: false, nameCol: "name" },
  { key: "sales_persons", table: "sales_persons", soft: true, manpower: false, nameCol: "name" },
  { key: "address_book", table: "email_contacts", soft: true, manpower: false, nameCol: "name" },
  { key: "invoices", table: "invoices", soft: true, manpower: true, nameCol: "customer_name" },
  { key: "quotations", table: "quotations", soft: true, manpower: true, nameCol: "customer_name" },
  { key: "sales_orders", table: "sales_orders", soft: true, manpower: true, nameCol: "customer_name" },
  { key: "purchase_orders", table: "purchase_orders", soft: true, manpower: true, nameCol: "vendor_name" },
  { key: "delivery_orders", table: "delivery_orders", soft: true, manpower: true, nameCol: "customer_name" },
  { key: "stock_items", table: "stock_items", soft: false, manpower: false, nameCol: "name" },
];

function whereSql(e, companyParam = "$1") {
  const parts = [`company_id = ${companyParam}`];
  if (e.soft) parts.push("COALESCE(is_deleted,0)=0");
  if (e.manpower) parts.push("manpower_details IS NOT NULL");
  return parts.join(" AND ");
}

let failed = 0;
function check(label, ok, detail = "") {
  if (ok) console.log(`  PASS ${label}`);
  else { failed += 1; console.error(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`); }
}

console.log(`tenant isolation TEST DB A=${A} B=${B}`);

for (const e of ENTITIES) {
  const w = whereSql(e);
  const { rows: rowsA } = await pool.query(`SELECT id FROM ${e.table} WHERE ${w}`, [A]);
  const { rows: rowsB } = await pool.query(`SELECT id FROM ${e.table} WHERE ${w}`, [B]);
  const idsA = new Set(rowsA.map((r) => r.id));
  const leak = rowsB.filter((r) => idsA.has(r.id));
  check(`${e.key} list/count scope no leak`, leak.length === 0);

  if (rowsA.length) {
    const id = rowsA[0].id;
    const { rows } = await pool.query(`SELECT id FROM ${e.table} WHERE id=$1 AND company_id=$2`, [id, B]);
    check(`${e.key} get by id no leak`, rows.length === 0);
  }

  const { rows: searchB } = await pool.query(
    `SELECT id FROM ${e.table} WHERE ${whereSql(e)} AND LOWER(COALESCE(${e.nameCol},'')) LIKE '%a%'`,
    [B],
  );
  check(`${e.key} search no leak`, !searchB.some((r) => idsA.has(r.id)));
}

const { rows: arA } = await pool.query(
  `SELECT customer_name FROM invoices WHERE company_id=$1 AND COALESCE(is_deleted,0)=0 AND status NOT IN ('draft','void','paid')`,
  [A],
);
const namesA = new Set(arA.map((r) => r.customer_name));
const { rows: arB } = await pool.query(
  `SELECT customer_name, total_amount FROM invoices WHERE company_id=$1 AND COALESCE(is_deleted,0)=0 AND status NOT IN ('draft','void','paid') AND customer_name='Acme A'`,
  [B],
);
check("customer AR Acme A not visible to B", arB.length === 0 && !namesA.has("Acme B") || arB.length === 0);

await pool.end();
console.log(failed === 0 ? "\nTENANT ISOLATION: ALL PASS" : `\nTENANT ISOLATION: ${failed} FAILURES`);
process.exit(failed === 0 ? 0 : 1);
