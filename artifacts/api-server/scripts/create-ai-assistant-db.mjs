import fs from "fs";
import path from "path";
import pg from "pg";

const envPath = path.resolve("artifacts/api-server/src/.env");
const text = fs.readFileSync(envPath, "utf8");
const match = text.match(/DATABASE_URL=["']?([^"'\r\n]+)/);
if (!match) throw new Error("DATABASE_URL missing");

const DB_NAME = "bizone_ai_assistant";
const main = new URL(match[1]);
const admin = new URL(main.toString());
admin.pathname = "/postgres";

const client = new pg.Client({ connectionString: admin.toString() });
await client.connect();
const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [DB_NAME]);
if (exists.rowCount === 0) {
  await client.query(`CREATE DATABASE ${DB_NAME}`);
  console.log("created database", DB_NAME);
} else {
  console.log("database already exists", DB_NAME);
}
await client.end();

const appName = main.pathname.replace(/^\//, "");
const app = new pg.Client({ connectionString: main.toString() });
await app.connect();
const onApp = await app.query(
  `SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename IN ('company_ai_assistants','ai_speaker_profiles','ai_voice_samples','ai_assistant_audit')`,
);
console.log("assistant tables on app database", appName + ":", onApp.rows.map((row) => row.tablename).join(", ") || "none");
await app.end();

const aiUrl = new URL(main.toString());
aiUrl.pathname = `/${DB_NAME}`;
if (!text.includes("AI_ASSISTANT_DATABASE_URL=")) {
  fs.appendFileSync(
    envPath,
    `\n# Assistant settings and voice samples. Separate from the application database.\nAI_ASSISTANT_DATABASE_URL="${aiUrl.toString()}"\n`,
  );
  console.log("wrote AI_ASSISTANT_DATABASE_URL");
} else {
  console.log("AI_ASSISTANT_DATABASE_URL already set");
}

const ai = new pg.Client({ connectionString: aiUrl.toString() });
await ai.connect();
await ai.query(`
  CREATE TABLE IF NOT EXISTS company_ai_assistants (
    company_id INTEGER PRIMARY KEY,
    agent_name TEXT NOT NULL DEFAULT 'Veda',
    aliases JSONB NOT NULL DEFAULT '[]',
    speaking_voice TEXT NOT NULL DEFAULT '',
    voice_access_mode TEXT NOT NULL DEFAULT 'standard',
    continuous_listening BOOLEAN NOT NULL DEFAULT TRUE,
    allow_interruptions BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS ai_speaker_profiles (
    id SERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    display_name TEXT NOT NULL,
    embedding_enc TEXT NOT NULL,
    model TEXT NOT NULL,
    sample_count INTEGER NOT NULL DEFAULT 3,
    consent_retain_audio BOOLEAN NOT NULL DEFAULT FALSE,
    audio_enc TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS ai_voice_samples (
    id SERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    display_name TEXT NOT NULL,
    sample_no INTEGER NOT NULL,
    audio_enc TEXT NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, user_id, sample_no)
  );
  CREATE TABLE IF NOT EXISTS ai_assistant_audit (
    id SERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL,
    user_id INTEGER,
    action TEXT NOT NULL,
    detail TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
`);
const created = await ai.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`);
console.log("tables in", DB_NAME + ":", created.rows.map((row) => row.tablename).join(", "));
await ai.end();
