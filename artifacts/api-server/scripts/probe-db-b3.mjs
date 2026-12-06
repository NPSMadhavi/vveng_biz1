import pg from "pg";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.join(__dirname, "../.env");
const env = Object.fromEntries(
  fs.readFileSync(envPath, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#") && l.includes("=")).map((l) => {
    const i = l.indexOf("=");
    return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")];
  }),
);
const url = env.DATABASE_URL;
const p = new pg.Pool({ connectionString: url });
try {
  const cos = await p.query(`SELECT id, name FROM companies WHERE COALESCE(is_deleted, 0) = 0 ORDER BY id LIMIT 5`);
  console.log("companies", cos.rows);
  const trgm = await p.query(`SELECT extname FROM pg_extension WHERE extname = 'pg_trgm'`);
  console.log("pg_trgm", trgm.rows);
  const avail = await p.query(`SELECT 1 FROM pg_available_extensions WHERE name = 'pg_trgm'`);
  console.log("pg_trgm_available", avail.rowCount > 0);
} finally {
  await p.end();
}
