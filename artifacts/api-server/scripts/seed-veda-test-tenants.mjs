/**
 * Seeds a dedicated TEST database with two companies for tenant isolation.
 * Never touches production BizoneDB unless VEDA_TEST_DATABASE_URL points there (don't).
 *
 * Usage:
 *   node scripts/seed-veda-test-tenants.mjs
 *
 * Env:
 *   DATABASE_URL — admin connection (used to CREATE DATABASE if needed)
 *   VEDA_TEST_DATABASE_URL — optional override; default replaces db name with BizoneDB_veda_test
 */
import pg from "pg";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
function loadEnv() {
  const envPath = path.join(__dirname, "../.env");
  const out = {};
  for (const l of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    if (!l || l.startsWith("#") || !l.includes("=")) continue;
    const i = l.indexOf("=");
    out[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"|"$/g, "");
  }
  return out;
}

const env = loadEnv();
const baseUrl = env.DATABASE_URL;
if (!baseUrl) {
  console.error("DATABASE_URL missing");
  process.exit(1);
}

function withDbName(url, dbName) {
  const u = new URL(url);
  u.pathname = `/${dbName}`;
  return u.toString();
}

const TEST_DB = "BizoneDB_veda_test";
const testUrl = process.env.VEDA_TEST_DATABASE_URL || withDbName(baseUrl, TEST_DB);

async function ensureDb() {
  const admin = new pg.Client({ connectionString: withDbName(baseUrl, "postgres") });
  await admin.connect();
  try {
    const { rows } = await admin.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [TEST_DB]);
    if (!rows.length) {
      await admin.query(`CREATE DATABASE "${TEST_DB}"`);
      console.log("created", TEST_DB);
    } else {
      console.log("exists", TEST_DB);
    }
  } finally {
    await admin.end();
  }
}

async function seed() {
  await ensureDb();
  const p = new pg.Pool({ connectionString: testUrl });
  const c = await p.connect();
  try {
    await c.query(`
      CREATE TABLE IF NOT EXISTS companies (
        id serial PRIMARY KEY,
        name text NOT NULL,
        country text NOT NULL DEFAULT 'Singapore',
        business_type text,
        is_deleted int DEFAULT 0,
        created_at timestamptz DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS employees (
        id serial PRIMARY KEY, company_id int NOT NULL, name text, employee_id text,
        email text, status text DEFAULT 'active', is_deleted int DEFAULT 0, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS customers (
        id serial PRIMARY KEY, company_id int NOT NULL, name text, email text, phone text,
        usage_type text DEFAULT 'general', is_deleted int DEFAULT 0, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS vendors (
        id serial PRIMARY KEY, company_id int NOT NULL, name text, email text, phone text,
        usage_type text DEFAULT 'general', is_deleted int DEFAULT 0, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS sales_persons (
        id serial PRIMARY KEY, company_id int NOT NULL, name text, employment_code text,
        is_deleted int DEFAULT 0, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS email_contacts (
        id serial PRIMARY KEY, company_id int NOT NULL, name text, email text,
        is_deleted int DEFAULT 0, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS invoices (
        id serial PRIMARY KEY, company_id int NOT NULL, inv_number text, customer_name text,
        total_amount numeric, status text, issue_date text, payment_terms text, sales_person text,
        manpower_details jsonb, is_deleted int DEFAULT 0, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS quotations (
        id serial PRIMARY KEY, company_id int NOT NULL, qt_number text, customer_name text,
        total_amount numeric, status text, manpower_details jsonb, is_deleted int DEFAULT 0, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS sales_orders (
        id serial PRIMARY KEY, company_id int NOT NULL, so_number text, customer_name text,
        total_amount numeric, status text, manpower_details jsonb, is_deleted int DEFAULT 0, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS purchase_orders (
        id serial PRIMARY KEY, company_id int NOT NULL, po_number text, vendor_name text,
        total_amount numeric, status text, manpower_details jsonb, is_deleted int DEFAULT 0, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS delivery_orders (
        id serial PRIMARY KEY, company_id int NOT NULL, do_number text, customer_name text,
        status text, manpower_details jsonb, is_deleted int DEFAULT 0, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS stock_items (
        id serial PRIMARY KEY, company_id int NOT NULL, name text, code text, created_at timestamptz DEFAULT now()
      );
    `);

    await c.query(`DELETE FROM invoices; DELETE FROM quotations; DELETE FROM sales_orders;
      DELETE FROM purchase_orders; DELETE FROM delivery_orders; DELETE FROM employees;
      DELETE FROM customers; DELETE FROM vendors; DELETE FROM sales_persons; DELETE FROM email_contacts;
      DELETE FROM stock_items; DELETE FROM companies;`);

    // Stable ids so master eval login (company 1) and isolation (1 vs 2) stay aligned.
    await c.query(`ALTER SEQUENCE companies_id_seq RESTART WITH 1`);
    const cos = await c.query(
      `INSERT INTO companies (id, name, country) VALUES
         (1,'Veda Test Co A','Singapore'),
         (2,'Veda Test Co B','Singapore')
       RETURNING id, name`,
    );
    const a = cos.rows[0].id;
    const b = cos.rows[1].id;
    await c.query(`SELECT setval('companies_id_seq', 2, true)`);

    await c.query(`INSERT INTO employees (company_id, name, employee_id, status) VALUES
      ($1,'Alice A','EA1','active'), ($1,'Bob A','EA2','inactive'), ($1,'Madhavi Latha','EA3','active'),
      ($2,'Carol B','EB1','active')`, [a, b]);
    await c.query(`INSERT INTO customers (company_id, name, usage_type) VALUES
      ($1,'Acme A','manpower'), ($1,'Beta A','general'), ($1,'Acme Corp','manpower'),
      ($2,'Acme B','manpower')`, [a, b]);
    await c.query(`INSERT INTO vendors (company_id, name, usage_type) VALUES
      ($1,'Vendor A','manpower'), ($2,'Vendor B','general')`, [a, b]);
    await c.query(`INSERT INTO sales_persons (company_id, name) VALUES ($1,'SP A'), ($2,'SP B')`, [a, b]);
    await c.query(`INSERT INTO email_contacts (company_id, name, email) VALUES
      ($1,'Contact A','a@test.com'), ($2,'Contact B','b@test.com')`, [a, b]);
    await c.query(`INSERT INTO invoices (company_id, inv_number, customer_name, total_amount, status, issue_date, payment_terms, manpower_details) VALUES
      ($1,'INV-A1','Acme A',100,'confirmed', CURRENT_DATE::text, 'Net 30', '{}'::jsonb),
      ($1,'INV-A2','Beta A',50,'confirmed', CURRENT_DATE::text, 'Net 30', NULL),
      ($2,'INV-B1','Acme B',200,'confirmed', CURRENT_DATE::text, 'Net 30', '{}'::jsonb)`, [a, b]);
    await c.query(`INSERT INTO quotations (company_id, qt_number, customer_name, total_amount, status, manpower_details) VALUES
      ($1,'QT-A1','Acme A',10,'draft','{}'::jsonb), ($2,'QT-B1','Acme B',20,'draft','{}'::jsonb)`, [a, b]);
    await c.query(`ALTER SEQUENCE sales_orders_id_seq RESTART WITH 1`);
    await c.query(`INSERT INTO sales_orders (id, company_id, so_number, customer_name, total_amount, status, manpower_details) VALUES
      (5,$1,'SO-A1','Acme A',10,'confirmed','{}'::jsonb), (6,$2,'SO-B1','Acme B',20,'confirmed','{}'::jsonb)`, [a, b]);
    await c.query(`SELECT setval('sales_orders_id_seq', 6, true)`);
    await c.query(`INSERT INTO purchase_orders (company_id, po_number, vendor_name, total_amount, status, manpower_details) VALUES
      ($1,'PO-A1','Vendor A',10,'confirmed','{}'::jsonb), ($2,'PO-B1','Vendor B',20,'confirmed','{}'::jsonb)`, [a, b]);
    await c.query(`INSERT INTO delivery_orders (company_id, do_number, customer_name, status, manpower_details) VALUES
      ($1,'DO-A1','Acme A','confirmed','{}'::jsonb), ($2,'DO-B1','Acme B','confirmed','{}'::jsonb)`, [a, b]);
    await c.query(`INSERT INTO stock_items (company_id, name, code) VALUES ($1,'Item A','IA'), ($2,'Item B','IB')`, [a, b]);

    // Write env hint file for tests (no secrets)
    const hint = path.join(__dirname, "../.veda-test-tenants.json");
    fs.writeFileSync(hint, JSON.stringify({
      database: TEST_DB,
      testDatabaseUrlEnv: "VEDA_TEST_DATABASE_URL",
      companyA: a,
      companyB: b,
    }, null, 2));
    console.log(JSON.stringify({ ok: true, companyA: a, companyB: b, database: TEST_DB }, null, 2));
  } finally {
    c.release();
    await p.end();
  }
}

seed().catch((e) => { console.error(e); process.exit(1); });
