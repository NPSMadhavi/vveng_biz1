import crypto from "crypto";
import { pool } from "@workspace/db";
import { decideVoiceAccess, type VoiceAccessMode } from "./ai-assistant-policy.js";

const SERVICE = (process.env.SPEAKER_SERVICE_URL || "http://127.0.0.1:8098").replace(/\/$/, "");

export type AssistantConfig = {
  agentName: string;
  aliases: string[];
  speakingVoice: string;
  voiceAccessMode: VoiceAccessMode;
  continuousListening: boolean;
  allowInterruptions: boolean;
};

const DEFAULTS: AssistantConfig = {
  agentName: "AI Agent",
  aliases: ["ai agent", "agent", "assistant"],
  speakingVoice: "",
  voiceAccessMode: "standard",
  continuousListening: true,
  allowInterruptions: true,
};

type Profile = {
  id: number;
  companyId: number;
  userId: number;
  displayName: string;
  embedding: number[];
  model: string;
};

const cache = new Map<string, Profile[]>();

function keyMaterial(): Buffer {
  return crypto.createHash("sha256").update(process.env.SESSION_SECRET || "bizone-ai-voice").digest();
}

export function encryptJson(value: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyMaterial(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, body]).toString("base64");
}

export function decryptJson<T>(payload: string): T {
  const raw = Buffer.from(payload, "base64");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const body = raw.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyMaterial(), iv);
  decipher.setAuthTag(tag);
  const text = Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
  return JSON.parse(text) as T;
}

let ready: Promise<void> | null = null;

export function ensureAiAssistantTables(): Promise<void> {
  if (!ready) {
    ready = pool.query(`
      CREATE TABLE IF NOT EXISTS company_ai_assistants (
        company_id INTEGER PRIMARY KEY,
        agent_name TEXT NOT NULL DEFAULT 'AI Agent',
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
    `).then(() => undefined);
  }
  return ready;
}

function asConfig(row: any): AssistantConfig {
  const aliases = Array.isArray(row?.aliases) ? row.aliases : [];
  const mode = row?.voice_access_mode;
  return {
    agentName: String(row?.agent_name || "AI Agent").slice(0, 40),
    aliases: aliases.map((item: unknown) => String(item)).slice(0, 12),
    speakingVoice: String(row?.speaking_voice || ""),
    voiceAccessMode: mode === "personal" || mode === "restricted" ? mode : "standard",
    continuousListening: row?.continuous_listening !== false,
    allowInterruptions: row?.allow_interruptions !== false,
  };
}

/**
 * For built-in command matching only: the company's assistant name (or an alias) where the user
 * addresses her — at the start ("Nova, open invoices") or after stop/close — becomes "veda", the
 * word the fast paths already understand. Inside a sentence the name is data ("customer Nova Tech").
 * Same rule as canonicalAssistantText in the app (po-app/src/lib/assistant-identity.ts).
 */
export function canonicalAssistantText(raw: string, config: Pick<AssistantConfig, "agentName" | "aliases">): string {
  const text = String(raw || "");
  if (!text || String(config.agentName || "").trim().toLowerCase() === "veda") return text;
  const terms = [config.agentName, ...(config.aliases || [])]
    .map((t) => String(t || "").trim())
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[-_\s]+/g, "[-_\\s]*"));
  if (!terms.length) return text;
  const name = `(?:${terms.join("|")})(?![\\p{L}\\p{N}])`;
  const lead = new RegExp(`^(\\s*(?:(?:hey|hi|hello|ok|okay|yo|oye|please)[,\\s]+)*)${name}`, "iu");
  let out = text;
  for (let i = 0; i < 3 && lead.test(out); i++) {
    out = out.replace(lead, "$1veda");
    const again = new RegExp(`^(\\s*(?:(?:hey|hi|hello|ok|okay|yo|oye|please)[,\\s]+)*(?:veda[,.!?\\s]+)+)${name}`, "iu");
    if (!again.test(out)) break;
    out = out.replace(again, "$1veda");
  }
  return out.replace(new RegExp(`(\\b(?:stop|close|hide|minimi[sz]e)\\s+)${name}`, "giu"), "$1veda");
}

const assistantConfigCache = new Map<number, { value: AssistantConfig; at: number }>();
const ASSISTANT_CFG_TTL_MS = 60_000;

export async function getCompanyAssistant(companyId: number): Promise<AssistantConfig> {
  const cached = assistantConfigCache.get(companyId);
  if (cached && Date.now() - cached.at < ASSISTANT_CFG_TTL_MS) {
    return cached.value;
  }
  await ensureAiAssistantTables();
  const result = await pool.query(`SELECT * FROM company_ai_assistants WHERE company_id = $1`, [companyId]);
  const val = result.rows[0] ? asConfig(result.rows[0]) : { ...DEFAULTS };
  assistantConfigCache.set(companyId, { value: val, at: Date.now() });
  return val;
}

export async function saveCompanyAssistant(companyId: number, userId: number, patch: Partial<AssistantConfig>): Promise<AssistantConfig> {
  await ensureAiAssistantTables();
  const current = await getCompanyAssistant(companyId);
  const next = { ...current, ...patch, agentName: String(patch.agentName || current.agentName || "AI Agent").slice(0, 40) };
  await pool.query(
    `INSERT INTO company_ai_assistants
      (company_id, agent_name, aliases, speaking_voice, voice_access_mode, continuous_listening, allow_interruptions, updated_at)
     VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7,NOW())
     ON CONFLICT (company_id) DO UPDATE SET
      agent_name = EXCLUDED.agent_name,
      aliases = EXCLUDED.aliases,
      speaking_voice = EXCLUDED.speaking_voice,
      voice_access_mode = EXCLUDED.voice_access_mode,
      continuous_listening = EXCLUDED.continuous_listening,
      allow_interruptions = EXCLUDED.allow_interruptions,
      updated_at = NOW()`,
    [companyId, next.agentName, JSON.stringify(next.aliases || []), next.speakingVoice || "", next.voiceAccessMode, next.continuousListening, next.allowInterruptions],
  );
  await audit(companyId, userId, "save_config", next.agentName);
  cache.delete(String(companyId));
  assistantConfigCache.delete(companyId);
  return next;
}

async function audit(companyId: number, userId: number | null, action: string, detail: string) {
  await pool.query(
    `INSERT INTO ai_assistant_audit (company_id, user_id, action, detail) VALUES ($1,$2,$3,$4)`,
    [companyId, userId, action, detail.slice(0, 300)],
  ).catch(() => undefined);
}

/** True when the speaker service answers at all (any HTTP reply below 500). */
export async function speakerEngineReady(): Promise<boolean> {
  try {
    const res = await fetch(`${SERVICE}/health`, { signal: AbortSignal.timeout(2_000) });
    return res.status < 500;
  } catch {
    return false;
  }
}

export const VOICE_ENGINE_MISSING =
  "Voice recognition is not running on the server, so the voice samples could not be saved. Ask your administrator to start the speaker service.";

async function embedWav(wavBase64: string, enroll: boolean, replayKey: string) {
  let response: Response;
  try {
    response = await fetch(`${SERVICE}/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wavBase64, enroll, replayKey }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    // Nothing listening at SPEAKER_SERVICE_URL (or it hung): say so instead of "fetch failed".
    throw Object.assign(new Error(VOICE_ENGINE_MISSING), { status: 503, code: "SPEAKER_SERVICE_UNAVAILABLE" });
  }
  const body: any = await response.json().catch(() => ({}));
  if (response.status === 404 || response.status >= 500) {
    throw Object.assign(new Error(VOICE_ENGINE_MISSING), { status: 503, code: "SPEAKER_SERVICE_UNAVAILABLE" });
  }
  if (!response.ok || !body?.ok) {
    const error = new Error(String(body?.error || "Speaker service rejected the sample."));
    (error as any).status = response.status || 503;
    (error as any).code = body?.code || "SPEAKER_SERVICE_UNAVAILABLE";
    throw error;
  }
  return body as { embedding: number[]; model: string; replay: boolean };
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom ? dot / denom : 0;
}

async function loadProfiles(companyId: number): Promise<Profile[]> {
  const hit = cache.get(String(companyId));
  if (hit) return hit;
  await ensureAiAssistantTables();
  const result = await pool.query(
    `SELECT id, company_id, user_id, display_name, embedding_enc, model FROM ai_speaker_profiles WHERE company_id = $1`,
    [companyId],
  );
  const profiles: Profile[] = result.rows.map((row) => ({
    id: row.id,
    companyId: row.company_id,
    userId: row.user_id,
    displayName: row.display_name,
    embedding: decryptJson<number[]>(row.embedding_enc),
    model: row.model,
  }));
  cache.set(String(companyId), profiles);
  return profiles;
}

const MAX_SAMPLE_BYTES = 2_000_000; // ~60 s of 16 kHz 16-bit mono

/** Duration in ms of a 16-bit mono WAV given as base64, or an error for anything else. */
function wavDurationMs(base64: string): number {
  const buf = Buffer.from(String(base64 || ""), "base64");
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw Object.assign(new Error("A voice sample is not a WAV recording."), { status: 400 });
  }
  if (buf.length > MAX_SAMPLE_BYTES) throw Object.assign(new Error("A voice sample is too long."), { status: 400 });
  const rate = buf.readUInt32LE(24) || 16000;
  const bytesPerSec = buf.readUInt32LE(28) || rate * 2;
  return Math.round(((buf.length - 44) / bytesPerSec) * 1000);
}

/** Store the user's three voice samples (encrypted), replacing any earlier ones. */
export async function saveVoiceSamples(opts: { companyId: number; userId: number; displayName: string; samples: string[] }) {
  const samples = Array.isArray(opts.samples) ? opts.samples.slice(0, 3) : [];
  if (samples.length < 3) throw Object.assign(new Error("Record three voice samples."), { status: 400 });
  const durations = samples.map(wavDurationMs);
  if (durations.some((ms) => ms < 3000)) throw Object.assign(new Error("Each voice sample must be at least 3 seconds."), { status: 400 });
  await ensureAiAssistantTables();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (let i = 0; i < samples.length; i++) {
      await client.query(
        `INSERT INTO ai_voice_samples (company_id, user_id, display_name, sample_no, audio_enc, duration_ms, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,NOW())
         ON CONFLICT (company_id, user_id, sample_no) DO UPDATE SET
           display_name = EXCLUDED.display_name, audio_enc = EXCLUDED.audio_enc,
           duration_ms = EXCLUDED.duration_ms, created_at = NOW()`,
        [opts.companyId, opts.userId, opts.displayName.slice(0, 80), i + 1, encryptJson(samples[i]), durations[i]],
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
  await audit(opts.companyId, opts.userId, "save_voice_samples", durations.join(","));
  return { saved: samples.length, durationsMs: durations };
}

/** The stored samples of one user (decrypted WAV base64, in order). */
export async function loadVoiceSamples(companyId: number, userId: number): Promise<string[]> {
  await ensureAiAssistantTables();
  const result = await pool.query(
    `SELECT audio_enc FROM ai_voice_samples WHERE company_id = $1 AND user_id = $2 ORDER BY sample_no`,
    [companyId, userId],
  );
  return result.rows.map((row) => decryptJson<string>(row.audio_enc));
}

/** One stored sample (1–3) of one user, or null. */
export async function loadVoiceSample(companyId: number, userId: number, sampleNo: number): Promise<string | null> {
  await ensureAiAssistantTables();
  const result = await pool.query(
    `SELECT audio_enc FROM ai_voice_samples WHERE company_id = $1 AND user_id = $2 AND sample_no = $3`,
    [companyId, userId, sampleNo],
  );
  return result.rows[0] ? decryptJson<string>(result.rows[0].audio_enc) : null;
}

/** Everyone in the company with stored samples, and whether the voice check has learnt them. */
export async function listVoices(companyId: number) {
  await ensureAiAssistantTables();
  const result = await pool.query(
    `SELECT s.user_id, MAX(s.display_name) AS display_name, COUNT(*)::int AS samples, MAX(s.created_at) AS recorded_at,
            BOOL_OR(p.id IS NOT NULL) AS enrolled, MAX(p.id) AS profile_id
       FROM ai_voice_samples s
       LEFT JOIN ai_speaker_profiles p ON p.company_id = s.company_id AND p.user_id = s.user_id
      WHERE s.company_id = $1
      GROUP BY s.user_id
      ORDER BY MAX(s.display_name)`,
    [companyId],
  );
  return result.rows.map((row) => ({
    userId: row.user_id,
    displayName: row.display_name,
    samples: row.samples,
    recordedAt: row.recorded_at,
    enrolled: Boolean(row.enrolled),
    profileId: row.profile_id ?? null,
  }));
}

/** Remove one user's stored samples and learnt voice (own voice, or any voice for an administrator). */
export async function deleteVoice(companyId: number, actorId: number, userId: number, isAdmin: boolean) {
  if (!isAdmin && userId !== actorId) {
    throw Object.assign(new Error("You can only remove your own voice."), { status: 403 });
  }
  await ensureAiAssistantTables();
  const a = await pool.query(`DELETE FROM ai_voice_samples WHERE company_id = $1 AND user_id = $2`, [companyId, userId]);
  const b = await pool.query(`DELETE FROM ai_speaker_profiles WHERE company_id = $1 AND user_id = $2`, [companyId, userId]);
  cache.delete(String(companyId));
  await audit(companyId, actorId, "delete_voice", String(userId));
  return (a.rowCount || 0) + (b.rowCount || 0) > 0;
}

export async function enrollSpeaker(opts: {
  companyId: number;
  userId: number;
  displayName: string;
  samples: string[];
  consentRetainAudio?: boolean;
}) {
  if (!Array.isArray(opts.samples) || opts.samples.length < 3) {
    const error = new Error("Record three voice samples.");
    (error as any).status = 400;
    throw error;
  }
  const vectors: number[][] = [];
  let model = "";
  for (const sample of opts.samples.slice(0, 3)) {
    const embedded = await embedWav(sample, true, `${opts.companyId}:${opts.userId}`);
    vectors.push(embedded.embedding);
    model = embedded.model;
  }
  const dim = vectors[0].length;
  const mean = Array.from({ length: dim }, (_, i) => vectors.reduce((sum, vec) => sum + (vec[i] || 0), 0) / vectors.length);
  const norm = Math.hypot(...mean) || 1;
  const embedding = mean.map((value) => value / norm);
  const keep = Boolean(opts.consentRetainAudio);
  await ensureAiAssistantTables();
  await pool.query(
    `INSERT INTO ai_speaker_profiles
      (company_id, user_id, display_name, embedding_enc, model, sample_count, consent_retain_audio, audio_enc, updated_at)
     VALUES ($1,$2,$3,$4,$5,3,$6,$7,NOW())
     ON CONFLICT (company_id, user_id) DO UPDATE SET
      display_name = EXCLUDED.display_name,
      embedding_enc = EXCLUDED.embedding_enc,
      model = EXCLUDED.model,
      consent_retain_audio = EXCLUDED.consent_retain_audio,
      audio_enc = EXCLUDED.audio_enc,
      updated_at = NOW()`,
    [
      opts.companyId,
      opts.userId,
      opts.displayName.slice(0, 80),
      encryptJson(embedding),
      model,
      keep,
      keep ? encryptJson(opts.samples) : null,
    ],
  );
  cache.delete(String(opts.companyId));
  await audit(opts.companyId, opts.userId, "enroll", model);
  return { ok: true, model, status: "Enrolled" };
}

export async function listSpeakers(companyId: number) {
  await ensureAiAssistantTables();
  const result = await pool.query(
    `SELECT id, user_id, display_name, model, updated_at FROM ai_speaker_profiles WHERE company_id = $1 ORDER BY display_name`,
    [companyId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    displayName: row.display_name,
    model: row.model,
    updatedAt: row.updated_at,
    status: "Enrolled",
  }));
}

export async function deleteSpeaker(companyId: number, actorId: number, profileId: number, isAdmin: boolean) {
  await ensureAiAssistantTables();
  const existing = await pool.query(
    `SELECT user_id FROM ai_speaker_profiles WHERE id = $1 AND company_id = $2`,
    [profileId, companyId],
  );
  const owner = existing.rows[0]?.user_id;
  if (!owner) return false;
  if (!isAdmin && owner !== actorId) {
    const error = new Error("You can only remove your own voice profile.");
    (error as any).status = 403;
    throw error;
  }
  await pool.query(`DELETE FROM ai_speaker_profiles WHERE id = $1 AND company_id = $2`, [profileId, companyId]);
  cache.delete(String(companyId));
  await audit(companyId, actorId, "delete_speaker", String(profileId));
  return true;
}

export async function verifySpeaker(opts: { companyId: number; userId: number; wavBase64: string }) {
  const config = await getCompanyAssistant(opts.companyId);
  let serviceUp = true;
  let embedded: { embedding: number[]; model: string; replay: boolean } | null = null;
  try {
    embedded = await embedWav(opts.wavBase64, false, `${opts.companyId}:${opts.userId}:verify`);
  } catch {
    serviceUp = false;
  }
  const profiles = serviceUp ? await loadProfiles(opts.companyId) : [];
  let best: Profile | null = null;
  let score = 0;
  if (embedded) {
    for (const profile of profiles) {
      if (profile.model !== embedded.model) continue;
      const similarity = cosine(profile.embedding, embedded.embedding);
      if (similarity > score) {
        score = similarity;
        best = profile;
      }
    }
  }
  const verified = Boolean(best && score >= 0.72);
  const decision = decideVoiceAccess({
    mode: config.voiceAccessMode,
    serviceUp,
    verified,
    replay: Boolean(embedded?.replay),
    speakerUserId: best?.userId ?? null,
    currentUserId: opts.userId,
  });
  if (!decision.allow) {
    await audit(opts.companyId, opts.userId, "verify_reject", decision.code);
  }
  return {
    ...decision,
    status: decision.allow ? "Speaker Verified" : decision.code === "REPLAY_REJECTED" ? "Unauthorized Speaker" : "Unauthorized Speaker",
    score: Number(score.toFixed(3)),
  };
}
