import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const env = Object.fromEntries(fs.readFileSync(path.join(__dirname, "../.env"), "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#") && l.includes("=")).map((l) => {
  const i = l.indexOf("=");
  return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")];
}));
const p = new pg.Pool({ connectionString: env.DATABASE_URL });
const r = await p.query(`SELECT id, name, database_name FROM companies WHERE COALESCE(is_deleted,0)=0 ORDER BY id LIMIT 8`);
console.log(r.rows);
await p.end();
