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
  agentName: "Veda",
  aliases: [],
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
    agentName: String(row?.agent_name || "Veda").slice(0, 40),
    aliases: aliases.map((item: unknown) => String(item)).slice(0, 12),
    speakingVoice: String(row?.speaking_voice || ""),
    voiceAccessMode: mode === "personal" || mode === "restricted" ? mode : "standard",
    continuousListening: row?.continuous_listening !== false,
    allowInterruptions: row?.allow_interruptions !== false,
  };
}

export async function getCompanyAssistant(companyId: number): Promise<AssistantConfig> {
  await ensureAiAssistantTables();
  const result = await pool.query(`SELECT * FROM company_ai_assistants WHERE company_id = $1`, [companyId]);
  return result.rows[0] ? asConfig(result.rows[0]) : { ...DEFAULTS };
}

export async function saveCompanyAssistant(companyId: number, userId: number, patch: Partial<AssistantConfig>): Promise<AssistantConfig> {
  await ensureAiAssistantTables();
  const current = await getCompanyAssistant(companyId);
  const next = { ...current, ...patch, agentName: String(patch.agentName || current.agentName || "Veda").slice(0, 40) };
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
  return next;
}

async function audit(companyId: number, userId: number | null, action: string, detail: string) {
  await pool.query(
    `INSERT INTO ai_assistant_audit (company_id, user_id, action, detail) VALUES ($1,$2,$3,$4)`,
    [companyId, userId, action, detail.slice(0, 300)],
  ).catch(() => undefined);
}

async function embedWav(wavBase64: string, enroll: boolean, replayKey: string) {
  const response = await fetch(`${SERVICE}/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ wavBase64, enroll, replayKey }),
  });
  const body = await response.json().catch(() => ({}));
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
