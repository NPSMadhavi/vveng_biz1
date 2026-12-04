import { Pool } from "pg";
const pool = new Pool({ connectionString: "postgresql://postgres:Madhu2002@localhost:5432/bizone_madhuinfotech" });
async function run() {
  const cols = await pool.query("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'customer_supervisors' ORDER BY ordinal_position");
  console.log("Columns:", cols.rows);
  const rows = await pool.query("SELECT * FROM customer_supervisors ORDER BY id DESC LIMIT 10");
  console.log("Rows:", rows.rows);
  await pool.end();
}
run().catch(console.error);
