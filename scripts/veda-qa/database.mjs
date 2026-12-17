// Run the app's real operations handlers against transaction-local PostgreSQL tables.
import pg from "pg";
import express from "express";
import fs from "node:fs";
import assert from "node:assert/strict";
import { once } from "node:events";
const url = new URL(
  process.env.VEDA_QA_DATABASE_URL || process.env.DATABASE_URL,
);
assert.ok(
  ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname),
  "Local PostgreSQL required",
);
process.env.DATABASE_URL = "postgres://localhost:1/unused";
const { companyDbContext } = await import("@workspace/db");
// Background maintenance intervals registered at import should not keep this
// one-shot test alive. Let Node drain HTTP, PostgreSQL and loader handles.
const interval = globalThis.setInterval;
globalThis.setInterval = (...args) => interval(...args).unref();
const { default: router } =
  await import("../../artifacts/api-server/src/routes/operations/index.ts")
    .finally(() => { globalThis.setInterval = interval; });
const { OPERATIONS_TABLE_MIGRATIONS } =
  await import("../../artifacts/api-server/src/migrate-operations-tables.ts");
const [edit, create, asset] = JSON.parse(
  fs.readFileSync(process.argv[2], "utf8"),
);
const db = new pg.Client({ connectionString: url.href });
await db.connect();
const app = express();
app.use(express.json());
app.use((req, res, next) => {
  req.session = { companyId: 10, userId: 1 };
  companyDbContext.run(db, next);
});
app.use(router);
let server;
try {
  await db.query("BEGIN");
  await db.query("SET LOCAL search_path=pg_temp,pg_catalog");
  for (const table of ["assets", "licenses"]) {
    const ddl = OPERATIONS_TABLE_MIGRATIONS.find((s) =>
      s.startsWith("CREATE TABLE IF NOT EXISTS " + table + " ("),
    );
    await db.query(
      ddl.replace("CREATE TABLE IF NOT EXISTS", "CREATE TEMP TABLE"),
    );
    const temp = await db.query(
      "select relpersistence from pg_class where oid=$1::regclass",
      [table],
    );
    assert.equal(temp.rows[0].relpersistence, "t");
  }
  await db.query(
    "INSERT INTO assets(id,company_id,tag,type,category,serial,cost) VALUES (7,10,'FA7','Laptop','Equipment','SN7','100'),(8,11,'FA8','Other','Other','SN8','200')",
  );
  await db.query(
    "INSERT INTO licenses(id,company_id,name,license_key,type) VALUES (42,10,'Example','test-key','other')",
  );
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const request = async (path, method, data, expected) => {
    const res = await fetch(
      "http://127.0.0.1:" + server.address().port + path,
      {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      },
    );
    const body = await res.json();
    assert.equal(res.status, expected, body.error);
    return body;
  };
  await request("/assets/7", "PUT", asset, 200);
  await request("/assets/8", "PUT", asset, 404);
  assert.deepEqual(
    (await db.query("SELECT id,cost,tag FROM assets ORDER BY id")).rows,
    [
      { id: 7, cost: "2200", tag: "FA7" },
      { id: 8, cost: "200", tag: "FA8" },
    ],
  );
  await request("/licenses/42", "PUT", edit, 200);
  const created = await request("/licenses", "POST", create, 201);
  const records = await db.query(
    "SELECT id,renewal_cycle,status,seats FROM licenses ORDER BY id",
  );
  assert.deepEqual(records.rows, [
    { id: created.id, renewal_cycle: "yearly", status: "active", seats: 2 },
    { id: 42, renewal_cycle: "none", status: "revoked", seats: null },
  ]);
  console.log(
    "Verified license create/update, asset update and cross-company rejection in temporary tables",
  );
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await db.query("ROLLBACK");
  await db.end();
}
