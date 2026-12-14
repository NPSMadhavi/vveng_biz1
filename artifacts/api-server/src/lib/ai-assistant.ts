import crypto from "crypto";
import pg from "pg";
import { companyDbContext, masterPool } from "@workspace/db";
import type { VoiceAccessMode } from "./ai-assistant-policy.js";
import { vedaAgentName } from "./ai-agent-config.js";

/**
 * Voice samples and speaker profiles use the dedicated voice database.
 */
function assistantDatabaseUrl(): string {
  const explicit = String(process.env.AI_ASSISTANT_DATABASE_URL || "").trim();
  if (!explicit) {
    throw new Error("AI_ASSISTANT_DATABASE_URL is required for voice storage.");
  }
  return explicit;
}

let assistantPool: pg.Pool | null = null;

function getAssistantPool(): pg.Pool {
  if (!assistantPool) assistantPool = new pg.Pool({ connectionString: assistantDatabaseUrl(), connectionTimeoutMillis: 1500 });
  return assistantPool;
}

export type AssistantConfig = {
  agentName: string;
  /** What wakes the assistant, e.g. "Hey Veda". Empty means "Hey <agentName>". */
  wakeWord: string;
  aliases: string[];
  speakingVoice: string;
  voiceAccessMode: VoiceAccessMode;
  continuousListening: boolean;
  allowInterruptions: boolean;
  /** How long the user may pause before their words are taken as finished (ms). */
  endOfSpeechMs: number;
};

export const END_OF_SPEECH_MIN_MS = 600;
export const END_OF_SPEECH_MAX_MS = 4000;
export const END_OF_SPEECH_DEFAULT_MS = 1400;

export function normalizeEndOfSpeechMs(value: unknown, fallback = END_OF_SPEECH_DEFAULT_MS): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.round(Math.min(END_OF_SPEECH_MAX_MS, Math.max(END_OF_SPEECH_MIN_MS, n)));
}

export const ASSISTANT_DEFAULTS: AssistantConfig = {
  // Read when used, so VEDA_AGENT_NAME / config agentName apply without a hardcoded name.
  get agentName() {
    return vedaAgentName();
  },
  wakeWord: "",
  aliases: [],
  speakingVoice: "",
  voiceAccessMode: "standard",
  continuousListening: true,
  allowInterruptions: true,
  endOfSpeechMs: END_OF_SPEECH_DEFAULT_MS,
};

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

const settingsReady = new WeakMap<pg.Pool, Promise<void>>();

function ensureAssistantSettingsTable(pool: pg.Pool): Promise<void> {
  const existing = settingsReady.get(pool);
  if (existing) return existing;
  const pending = pool.query(`
      CREATE TABLE IF NOT EXISTS company_ai_assistants (
        company_id INTEGER PRIMARY KEY,
        agent_name TEXT NOT NULL DEFAULT '',
        aliases JSONB NOT NULL DEFAULT '[]',
        speaking_voice TEXT NOT NULL DEFAULT '',
        voice_access_mode TEXT NOT NULL DEFAULT 'standard',
        continuous_listening BOOLEAN NOT NULL DEFAULT TRUE,
        allow_interruptions BOOLEAN NOT NULL DEFAULT TRUE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE company_ai_assistants ADD COLUMN IF NOT EXISTS wake_word TEXT NOT NULL DEFAULT '';
      ALTER TABLE company_ai_assistants ADD COLUMN IF NOT EXISTS end_of_speech_ms INTEGER NOT NULL DEFAULT 1400;
  `).then(() => undefined).catch((error: unknown) => {
    settingsReady.delete(pool);
    throw error;
  });
  settingsReady.set(pool, pending);
  return pending;
}

let ready: Promise<void> | null = null;

export function ensureAiAssistantTables(): Promise<void> {
  if (!ready) {
    const pending = getAssistantPool().query(`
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
      -- Voiceprints now live in the Speaker Recognition Engine. This table only maps a user
      -- to the engine's speaker_id; embedding_enc of older rows is cleared on re-enrolment.
      ALTER TABLE ai_speaker_profiles ADD COLUMN IF NOT EXISTS engine_speaker_id UUID;
      ALTER TABLE ai_speaker_profiles ADD COLUMN IF NOT EXISTS consent_at TIMESTAMPTZ;
      ALTER TABLE ai_speaker_profiles ALTER COLUMN embedding_enc DROP NOT NULL;
      -- Voice Match strictness chosen by the user on their own voice ("standard" | "strict").
      ALTER TABLE ai_speaker_profiles ADD COLUMN IF NOT EXISTS match_strictness TEXT NOT NULL DEFAULT 'standard';
      -- The engine's sealed voiceprint (engine SPEAKER_STORAGE=client): only the engine can open it,
      -- and only for this company and user. A row without one has no learnt voice.
      ALTER TABLE ai_speaker_profiles ADD COLUMN IF NOT EXISTS voiceprint_sealed TEXT;
      -- Explicit consent recorded with the samples; samples without it are never enrolled.
      ALTER TABLE ai_voice_samples ADD COLUMN IF NOT EXISTS consent_at TIMESTAMPTZ;
      ALTER TABLE ai_voice_samples ADD COLUMN IF NOT EXISTS retain_audio BOOLEAN NOT NULL DEFAULT FALSE;
      CREATE TABLE IF NOT EXISTS ai_assistant_audit (
        id SERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL,
        user_id INTEGER,
        action TEXT NOT NULL,
        detail TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `).then(() => undefined).catch((error: unknown) => {
      // Let the next request retry initialization after a database failure.
      ready = null;
      throw error;
    });
    ready = pending;
    return pending;
  }
  return ready;
}

function asConfig(row: any): AssistantConfig {
  const aliases = Array.isArray(row?.aliases) ? row.aliases : [];
  return {
    agentName: String(row?.agent_name || vedaAgentName()).slice(0, 40),
    wakeWord: String(row?.wake_word || "").slice(0, 60),
    aliases: aliases.map((item: unknown) => String(item)).slice(0, 12),
    // A voice since removed from the speech engine (Nicole) speaks as the default voice.
    speakingVoice: isRemovedSpeakingVoice(row?.speaking_voice) ? "" : String(row?.speaking_voice || ""),
    // The voice lock was removed: spoken commands are never blocked by voice, whatever was saved.
    voiceAccessMode: "standard",
    continuousListening: row?.continuous_listening !== false,
    allowInterruptions: row?.allow_interruptions !== false,
    endOfSpeechMs: normalizeEndOfSpeechMs(row?.end_of_speech_ms),
  };
}

/**
 * For built-in command matching only: the company's assistant name (or an alias) where the user
 * addresses her — at the start ("Nova, open invoices") or after stop/close — becomes "veda", the
 * word the fast paths already understand. Inside a sentence the name is data ("customer Nova Tech").
 * Same rule as canonicalAssistantText in the app (po-app/src/lib/assistant-identity.ts).
 */
export function canonicalAssistantText(raw: string, config: Pick<AssistantConfig, "agentName" | "aliases"> & { wakeWord?: string }): string {
  const text = String(raw || "");
  const core = String(config.wakeWord || "").toLowerCase().replace(/^(?:(?:hey|hi|hello|ok|okay|yo|oye)\s+)+/, "").trim();
  if (!text || (String(config.agentName || "").trim().toLowerCase() === "veda" && (!core || core === "veda"))) return text;
  const terms = [config.agentName, ...(config.aliases || []), core]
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

export async function getCompanyAssistant(companyId: number): Promise<AssistantConfig> {
  const pool = companyDbContext.getStore() ?? masterPool;
  await ensureAssistantSettingsTable(pool);
  const select = "SELECT * FROM company_ai_assistants WHERE company_id = $1";
  const result = await pool.query(select, [companyId]);
  if (result.rows[0]) return asConfig(result.rows[0]);

  // Copy an existing configuration once when upgrading from dedicated storage.
  if (process.env.AI_ASSISTANT_DATABASE_URL?.trim()) {
    const lookup = { text: select, values: [companyId], query_timeout: 1000 };
    const legacy = await getAssistantPool().query(lookup).catch(() => null);
    if (legacy?.rows[0]) {
      const config = asConfig(legacy.rows[0]);
      const inserted = await pool.query(
        `INSERT INTO company_ai_assistants
          (company_id, agent_name, wake_word, aliases, speaking_voice, voice_access_mode, continuous_listening, allow_interruptions, end_of_speech_ms)
         VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9)
         ON CONFLICT (company_id) DO NOTHING RETURNING *`,
        [companyId, config.agentName, config.wakeWord, JSON.stringify(config.aliases), config.speakingVoice,
          config.voiceAccessMode, config.continuousListening, config.allowInterruptions, config.endOfSpeechMs],
      );
      return asConfig(inserted.rows[0] ?? (await pool.query(select, [companyId])).rows[0]);
    }
  }
  return { ...ASSISTANT_DEFAULTS };
}

/**
 * The assistant's speaking voice as stored in company_ai_assistants.speaking_voice:
 * "" (default), "female", "male", or a TTS voice id such as "en-US-female-bella".
 * Anything else returns undefined, so the saved value is kept.
 */
/** Voices taken out of the speech engine: never offered, saved or spoken in. */
export const REMOVED_SPEAKING_VOICES: ReadonlySet<string> = new Set(["en-US-female-nicole"]);

export function isRemovedSpeakingVoice(value: unknown): boolean {
  return typeof value === "string" && REMOVED_SPEAKING_VOICES.has(value.trim());
}

export function normalizeSpeakingVoice(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const v = value.trim();
  if (isRemovedSpeakingVoice(v)) return undefined;
  if (v === "" || v === "default") return "";
  if (v === "female" || v === "male") return v;
  return /^[a-z]{2}-[A-Z]{2}-(?:fe)?male(?:-[a-z0-9]{1,30})?$/.test(v) ? v : undefined;
}

export async function saveCompanyAssistant(companyId: number, patch: Partial<AssistantConfig>): Promise<AssistantConfig> {
  const pool = companyDbContext.getStore() ?? masterPool;
  const current = await getCompanyAssistant(companyId);
  const next = {
    ...current,
    ...patch,
    speakingVoice: normalizeSpeakingVoice(patch.speakingVoice) ?? current.speakingVoice,
    agentName: String(patch.agentName || current.agentName || vedaAgentName()).slice(0, 40),
    endOfSpeechMs: normalizeEndOfSpeechMs(patch.endOfSpeechMs, current.endOfSpeechMs),
    wakeWord: String(patch.wakeWord ?? current.wakeWord ?? "").replace(/[^\p{L}\p{N} '\-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60),
  };
  await pool.query(
    `INSERT INTO company_ai_assistants
      (company_id, agent_name, aliases, speaking_voice, voice_access_mode, continuous_listening, allow_interruptions, wake_word, end_of_speech_ms, updated_at)
     VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7,$8,$9,NOW())
     ON CONFLICT (company_id) DO UPDATE SET
      agent_name = EXCLUDED.agent_name,
      wake_word = EXCLUDED.wake_word,
      aliases = EXCLUDED.aliases,
      speaking_voice = EXCLUDED.speaking_voice,
      voice_access_mode = EXCLUDED.voice_access_mode,
      continuous_listening = EXCLUDED.continuous_listening,
      allow_interruptions = EXCLUDED.allow_interruptions,
      end_of_speech_ms = EXCLUDED.end_of_speech_ms,
      updated_at = NOW()`,
    [companyId, next.agentName, JSON.stringify(next.aliases || []), next.speakingVoice || "", next.voiceAccessMode, next.continuousListening, next.allowInterruptions, next.wakeWord, next.endOfSpeechMs],
  );
  return next;
}

// Voice Match (3-sample voice recording, speaker enrolment and verification) was removed. The
// ai_assistant_* voice tables are left as they are; nothing reads or writes them any more.
