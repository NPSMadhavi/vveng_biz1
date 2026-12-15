/** Optional Veda runtime config. File values are defaults; env overrides them. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type VedaRuntimeConfig = {
  version?: number;
  agentName?: string;
  timezone?: string;
  currency?: string;
  engine?: {
    defaultTimeoutMs?: number;
    minTimeoutMs?: number;
    maxTimeoutMs?: number;
  };
  gateway?: {
    chatTimeoutMs?: number;
    toolTimeoutMs?: number;
    maxCompletionTokens?: number;
    maxToolIterations?: number;
    systemPromptMaxChars?: number;
    systemPromptClipChars?: number;
    systemPromptGatewayChars?: number;
    modelProbeTimeoutMs?: number;
    modelLookupTtlMs?: number;
    maxMessageChars?: number;
    preferredModelPattern?: string;
    defaultModel?: string;
    maxTokens?: number;
    temperature?: number;
    retryDelayMs?: number;
    sttTimeoutMs?: number;
    sttEngine?: string;
    ttsTimeoutMs?: number;
    ttsMaxChars?: number;
    ttsMaxChunks?: number;
    ttsMaxInputChars?: number;
    ttsModel?: string;
    ttsOpenaiVoice?: string;
    ttsDefaultVoice?: string;
    ttsProbeTimeoutMs?: number;
    ttsVoicesTtlMs?: number;
    ttsCircuitFails?: number;
    ttsCircuitWindowMs?: number;
    ttsCircuitCooldownMs?: number;
  };
  routing?: {
    engineIntents?: string[];
    bizoneKeywords?: string[];
  };
  /** Tool safety lists (see veda-tool-registry.ts). */
  tools?: {
    readOnly?: string[];
    requiresApproval?: string[];
    uiActions?: string[];
    /** Changes data but is harmless enough to run without asking (agent engine only). */
    noApproval?: string[];
    /** Still asked every time when the user has said "don't ask, just save" (see veda-save-access.ts). */
    askEvenWithSaveAccess?: string[];
    /** How long "don't ask, just save" lasts (hours, default 8, at most 24). */
    saveAccessHours?: number;
  };
  /** Phrases the browser handles itself (stop, pause, shutdown, closePanel, interrupt); see po-app voice-controls.ts. */
  voiceControls?: Record<string, string[]>;
  /** VEDA_BRAIN=engine settings (see veda-brain.ts). */
  brain?: {
    maxToolRounds?: number;
    messages?: Partial<Record<"askFallback" | "tooManySteps" | "lostConnection" | "doneFallback" | "notChanged" | "actNow" | "wordsNow" | "noWords" | "freshAnswer", string>>;
    /** Regex (case-insensitive) for a reply that claims a change was made. */
    changeClaimPattern?: string;
    /** Regex (case-insensitive) for a reply that announces an action ("I will open…") instead of doing it. */
    actionPromisePattern?: string;
    /** Words that mean yes / no when a run is waiting for the user's approval. */
  };
};

export type VedaGatewayConfig = {
  chatTimeoutMs: number;
  toolTimeoutMs: number;
  maxCompletionTokens: number;
  maxToolIterations: number;
  systemPromptMaxChars: number;
  systemPromptClipChars: number;
  systemPromptGatewayChars: number;
  modelProbeTimeoutMs: number;
  modelLookupTtlMs: number;
  maxMessageChars: number;
  preferredModelPattern: string;
  defaultModel: string;
  maxTokens: number;
  temperature: number;
  retryDelayMs: number;
  sttTimeoutMs: number;
  sttEngine: string;
  ttsTimeoutMs: number;
  ttsMaxChars: number;
  ttsMaxChunks: number;
  ttsMaxInputChars: number;
  ttsModel: string;
  ttsOpenaiVoice: string;
  ttsDefaultVoice: string;
  ttsProbeTimeoutMs: number;
  ttsVoicesTtlMs: number;
  ttsCircuitFails: number;
  ttsCircuitWindowMs: number;
  ttsCircuitCooldownMs: number;
};

function numberInRange(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "string" && value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
}

let cached: VedaRuntimeConfig | null = null;

function configDirs(): string[] {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const cwd = process.cwd();
  return [
    // Bundled dist (dist/config/veda) and source (src/lib -> api-server/config/veda).
    path.join(here, "config", "veda"),
    path.join(here, "..", "config", "veda"),
    path.join(here, "..", "..", "config", "veda"),
    // Run from the api-server package or from the monorepo root.
    path.join(cwd, "config", "veda"),
    path.join(cwd, "artifacts", "api-server", "config", "veda"),
  ];
}

function configCandidates(): string[] {
  return configDirs().map((dir) => path.join(dir, "agent-config.json"));
}

/** Read an optional UTF-8 text config (BOM-safe). Returns "" when missing/unreadable. */
export function readVedaTextConfig(fileName: string): string {
  if (!/^[\w.-]+$/.test(fileName)) return "";
  for (const dir of configDirs()) {
    const file = path.join(dir, fileName);
    try {
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        return fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").trim();
      }
    } catch {
      // ignore unreadable config; callers use their built-in fallback
    }
  }
  return "";
}

export function getVedaRuntimeConfig(): VedaRuntimeConfig {
  if (cached) return cached;
  cached = {};
  for (const file of configCandidates()) {
    try {
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
        if (parsed && typeof parsed === "object") {
          cached = parsed as VedaRuntimeConfig;
          break;
        }
      }
    } catch {
      // ignore malformed/missing config; callers fall back to existing behavior
    }
  }
  return cached;
}

export function vedaAgentName(fallback = "Assistant"): string {
  return String(process.env.VEDA_AGENT_NAME || getVedaRuntimeConfig().agentName || fallback).slice(0, 40);
}

export function vedaTimezone(fallback = "Asia/Singapore"): string {
  return String(process.env.VEDA_TIMEZONE || getVedaRuntimeConfig().timezone || fallback);
}

export function vedaCurrency(fallback = "SGD"): string {
  return String(process.env.VEDA_CURRENCY || getVedaRuntimeConfig().currency || fallback);
}

/** Gateway/LLM tuning. File values are defaults; env vars override them. */
export function vedaGatewayConfig(): VedaGatewayConfig {
  const g = getVedaRuntimeConfig().gateway || {};
  const env = process.env;
  return {
    chatTimeoutMs: numberInRange(env.VEDA_CHAT_TIMEOUT_MS ?? g.chatTimeoutMs, 180_000, 5_000, 600_000),
    toolTimeoutMs: numberInRange(env.VEDA_TOOL_TIMEOUT_MS ?? g.toolTimeoutMs, 240_000, 5_000, 900_000),
    maxCompletionTokens: numberInRange(env.VEDA_MAX_COMPLETION_TOKENS ?? g.maxCompletionTokens, 8_192, 64, 65_536),
    maxToolIterations: numberInRange(env.VEDA_MAX_TOOL_ITERATIONS ?? g.maxToolIterations, 5, 1, 20),
    systemPromptMaxChars: numberInRange(env.VEDA_SYSTEM_PROMPT_MAX_CHARS ?? g.systemPromptMaxChars, 24_000, 1_000, 200_000),
    systemPromptClipChars: numberInRange(env.VEDA_SYSTEM_PROMPT_CLIP_CHARS ?? g.systemPromptClipChars, 16_000, 1_000, 200_000),
    systemPromptGatewayChars: numberInRange(env.VEDA_SYSTEM_PROMPT_GATEWAY_CHARS ?? g.systemPromptGatewayChars, 12_000, 1_000, 200_000),
    modelProbeTimeoutMs: numberInRange(env.VEDA_MODEL_PROBE_TIMEOUT_MS ?? g.modelProbeTimeoutMs, 4_000, 250, 60_000),
    modelLookupTtlMs: numberInRange(env.VEDA_MODEL_LOOKUP_TTL_MS ?? g.modelLookupTtlMs, 30_000, 1_000, 3_600_000),
    maxMessageChars: numberInRange(env.VEDA_MAX_MESSAGE_CHARS ?? g.maxMessageChars, 20_000, 1_000, 1_000_000),
    // No built-in model name: VEDA_LLM_MODEL picks it, else the gateway's own list (see veda-gateway).
    preferredModelPattern: String(env.VEDA_MODEL_PATTERN || g.preferredModelPattern || ""),
    defaultModel: String(env.VEDA_DEFAULT_MODEL || g.defaultModel || ""),
    maxTokens: numberInRange(env.VEDA_MAX_TOKENS ?? g.maxTokens, 2_048, 64, 32_768),
    temperature: numberInRange(env.VEDA_TEMPERATURE ?? g.temperature, 0.2, 0, 2),
    retryDelayMs: numberInRange(env.VEDA_RETRY_DELAY_MS ?? g.retryDelayMs, 300, 0, 60_000),
    sttTimeoutMs: numberInRange(env.VEDA_STT_TIMEOUT_MS ?? g.sttTimeoutMs, 18_000, 1_000, 600_000),
    sttEngine: String(env.VEDA_STT_ENGINE || g.sttEngine || "fast-whisper"),
    ttsTimeoutMs: numberInRange(env.VEDA_TTS_TIMEOUT_MS ?? g.ttsTimeoutMs, 12_000, 1_000, 300_000),
    ttsMaxChars: numberInRange(env.VEDA_TTS_MAX_CHARS ?? g.ttsMaxChars, 12_000, 100, 100_000),
    ttsMaxChunks: numberInRange(env.VEDA_TTS_MAX_CHUNKS ?? g.ttsMaxChunks, 8, 1, 50),
    ttsMaxInputChars: numberInRange(env.VEDA_TTS_MAX_INPUT_CHARS ?? g.ttsMaxInputChars, 4_096, 100, 65_536),
    ttsModel: String(env.VEDA_TTS_MODEL || g.ttsModel || "tts-1"),
    ttsOpenaiVoice: String(env.VEDA_TTS_OPENAI_VOICE || g.ttsOpenaiVoice || "nova"),
    ttsDefaultVoice: String(env.VEDA_TTS_DEFAULT_VOICE || g.ttsDefaultVoice || "en-US-female"),
    ttsProbeTimeoutMs: numberInRange(env.VEDA_TTS_PROBE_TIMEOUT_MS ?? g.ttsProbeTimeoutMs, 8_000, 1_000, 300_000),
    ttsVoicesTtlMs: numberInRange(env.VEDA_TTS_VOICES_TTL_MS ?? g.ttsVoicesTtlMs, 60_000, 5_000, 3_600_000),
    ttsCircuitFails: numberInRange(env.VEDA_TTS_CIRCUIT_FAILS ?? g.ttsCircuitFails, 5, 1, 100),
    ttsCircuitWindowMs: numberInRange(env.VEDA_TTS_CIRCUIT_WINDOW_MS ?? g.ttsCircuitWindowMs, 30_000, 1_000, 3_600_000),
    ttsCircuitCooldownMs: numberInRange(env.VEDA_TTS_CIRCUIT_COOLDOWN_MS ?? g.ttsCircuitCooldownMs, 15_000, 1_000, 3_600_000),
  };
}
