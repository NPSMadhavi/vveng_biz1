/**
 * Ensures a TEST-only login that points at BizoneDB_veda_test (company id 1).
 * Does not print the password or cookie. Password is set via env VEDA_EVAL_PASSWORD
 * (required, no default) and email via VEDA_EVAL_EMAIL (default veda.eval@test.local).
 *
 * Safe: only touches company id 1 / the eval user; does not remap production tenants.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import bcrypt from "bcryptjs";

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
const email = (process.env.VEDA_EVAL_EMAIL || "veda.eval@test.local").toLowerCase();
const password = process.env.VEDA_EVAL_PASSWORD;
if (!password) { console.error("Set VEDA_EVAL_PASSWORD first."); process.exit(1); }
const TEST_DB = "BizoneDB_veda_test";
const COMPANY_ID = 1;

const master = new pg.Pool({ connectionString: env.DATABASE_URL });

await master.query(`
  INSERT INTO companies (id, name, country, email, slug, database_name, business_type, created_at)
  VALUES ($1, 'Veda Eval Co', 'Singapore', $2, 'veda-eval', $3, 'manpower', now())
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    database_name = EXCLUDED.database_name,
    slug = EXCLUDED.slug,
    email = EXCLUDED.email
`, [COMPANY_ID, email, TEST_DB]);

// Ensure serial doesn't collide later
await master.query(`SELECT setval(pg_get_serial_sequence('companies','id'), GREATEST((SELECT MAX(id) FROM companies), 26))`).catch(() => undefined);

const hash = await bcrypt.hash(password, 10);
const existing = await master.query(
  `SELECT id FROM users WHERE lower(username)=$1 OR lower(coalesce(email,''))=$1 LIMIT 1`,
  [email],
);
let userId;
if (existing.rows[0]) {
  userId = existing.rows[0].id;
  await master.query(
    `UPDATE users SET username=$2, email=$2, company_id=$3, database_name=$4, role='admin', is_active=true
     WHERE id=$1`,
    [userId, email, COMPANY_ID, TEST_DB],
  );
} else {
  const ins = await master.query(
    `INSERT INTO users (username, role, email, full_name, is_active, company_id, database_name)
     VALUES ($1, 'admin', $1, 'Veda Eval', true, $2, $3)
     RETURNING id`,
    [email, COMPANY_ID, TEST_DB],
  );
  userId = ins.rows[0].id;
}

await master.query(`
  INSERT INTO login_credentials (user_id, password_hash, updated_at)
  VALUES ($1, $2, now())
  ON CONFLICT (user_id) DO UPDATE SET password_hash=EXCLUDED.password_hash, updated_at=now()
`, [userId, hash]);

// Active license so module-guard does not 403 agent chat during live eval.
const plan = await master.query(`SELECT id, name, modules FROM superadmin_plans WHERE code = 'sg_trial' LIMIT 1`);
const planId = plan.rows[0]?.id ?? null;
const planType = plan.rows[0]?.name || "Trial / Evaluation";
const modules = plan.rows[0]?.modules ?? ["*"];
const existingLic = await master.query(
  `SELECT id FROM superadmin_licenses WHERE company_id=$1 ORDER BY id DESC LIMIT 1`,
  [COMPANY_ID],
);
const expiry = new Date();
expiry.setFullYear(expiry.getFullYear() + 1);
const expiryDate = expiry.toISOString().slice(0, 10);
const purchaseDate = new Date().toISOString().slice(0, 10);
if (existingLic.rows[0]) {
  await master.query(
    `UPDATE superadmin_licenses
     SET status='Active', payment_status='Paid', expiry_date=$2, expires_at=$3, is_renewable=TRUE,
         plan_id=$4, plan_type=$5, enabled_modules=$6, notes='Veda eval license', updated_at=now()
     WHERE id=$1`,
    [existingLic.rows[0].id, expiryDate, expiry.toISOString(), planId, planType, JSON.stringify(modules)],
  );
} else {
  const key = `BIZ-EVAL-${COMPANY_ID}-${Date.now()}`;
  await master.query(
    `INSERT INTO superadmin_licenses (
      license_key, company_id, plan_id, plan_type, purchase_date, expiry_date, expires_at,
      is_renewable, status, payment_status, max_users, enabled_modules, notes
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,'Active','Paid',10,$8,'Veda eval license')`,
    [key, COMPANY_ID, planId, planType, purchaseDate, expiryDate, expiry.toISOString(), JSON.stringify(modules)],
  );
}

console.log(`eval login ready userId=${userId} companyId=${COMPANY_ID} db=${TEST_DB} email=${email}`);
await master.end();
