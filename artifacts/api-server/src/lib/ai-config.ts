/**
 * Centralized AI provider configuration.
 * Reads all endpoints, credentials, models, speech settings, limits, and capabilities
 * from environment variables at call time with zero hardcoded provider/model fallbacks.
 */

export interface AiProviderConfig {
  apiUrl: string;
  apiRoot: string;
  chatCompletionsUrl: string;
  apiKey: string;
  agentEngineUrl: string;
  agentEngineApiKey: string;
  agentEngineTimeoutMs: number;
  brainMode: string;
  chatModel: string;
  visionModel: string;
  embedModel: string;
  sttProvider: string;
  sttModel: string;
  ttsProvider: string;
  ttsModel: string;
  ttsVoice: string;
  language: string;
  timeoutMs: number;
  maxTokens: number | undefined;
  contextLimit: number;
  llmContextLength: number;
  supportsStreaming: boolean;
  supportsTools: boolean;
  supportsVision: boolean;
  autoDiscoverModel: boolean;
  think: boolean;
  reasoningEffort: string;
  performanceEnabled: boolean;
  performanceLogging: boolean;
  benchmarkIterations: number;
  voiceStreaming: boolean;
  voiceSilenceMs: number;
  voiceAdaptiveEndpoint: boolean;
  cancelStaleRequests: boolean;
}

export interface PublicAiCapabilities {
  configured: boolean;
  chatModel: string | null;
  visionModel: string | null;
  embedModel: string | null;
  sttProvider: string | null;
  sttModel: string | null;
  ttsProvider: string | null;
  ttsModel: string | null;
  ttsVoice: string | null;
  language: string;
  timeoutMs: number;
  contextLimit: number;
  llmContextLength: number;
  supportsStreaming: boolean;
  supportsTools: boolean;
  supportsVision: boolean;
  voiceSilenceMs: number;
  voiceAdaptiveEndpoint: boolean;
  performanceEnabled: boolean;
}

function envStr(...keys: string[]): string {
  for (const key of keys) {
    const val = (process.env[key] || "").trim();
    if (val) return val;
  }
  return "";
}

function envInt(key: string, fallback: number, min: number, max: number): number {
  const raw = (process.env[key] || "").trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

function envOptionalInt(key: string, min: number, max: number): number | undefined {
  const raw = (process.env[key] || "").trim();
  if (!raw) return undefined;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

function envBool(key: string, defaultValue: boolean): boolean {
  const raw = (process.env[key] || "").trim().toLowerCase();
  if (!raw) return defaultValue;
  if (["1", "true", "yes", "on"].includes(raw)) return true;
  if (["0", "false", "no", "off"].includes(raw)) return false;
  return defaultValue;
}

export function normalizeApiUrl(rawUrl: string): {
  apiUrl: string;
  apiRoot: string;
  chatCompletionsUrl: string;
} {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) {
    return { apiUrl: "", apiRoot: "", chatCompletionsUrl: "" };
  }
  const apiRoot = trimmed.replace(/\/v1$/i, "");
  const chatCompletionsUrl = /\/v1$/i.test(trimmed)
    ? `${trimmed}/chat/completions`
    : `${apiRoot}/v1/chat/completions`;
  return { apiUrl: trimmed, apiRoot, chatCompletionsUrl };
}

function envIntKeys(keys: string[], fallback: number, min: number, max: number): number {
  for (const key of keys) {
    const raw = (process.env[key] || "").trim();
    if (!raw) continue;
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return Math.max(min, Math.min(max, Math.round(parsed)));
    }
  }
  return fallback;
}

function envBoolKeys(keys: string[], defaultValue: boolean): boolean {
  for (const key of keys) {
    const raw = (process.env[key] || "").trim().toLowerCase();
    if (!raw) continue;
    if (["1", "true", "yes", "on"].includes(raw)) return true;
    if (["0", "false", "no", "off"].includes(raw)) return false;
  }
  return defaultValue;
}

export function getAiConfig(): AiProviderConfig {
  const rawUrl = envStr(
    "VEDA_GATEWAY_URL",
    "AI_API_URL",
    "AI_INTEGRATIONS_OPENAI_BASE_URL",
    "OPENAI_BASE_URL",
  );
  const { apiUrl, apiRoot, chatCompletionsUrl } = normalizeApiUrl(rawUrl);
  const apiKey = envStr(
    "VEDA_API_KEY",
    "AI_API_KEY",
    "AI_INTEGRATIONS_OPENAI_API_KEY",
    "OPENAI_API_KEY",
  );

  const agentEngineUrl = envStr("AGENT_ENGINE_URL").replace(/\/+$/, "");
  const agentEngineApiKey = envStr("AGENT_ENGINE_API_KEY");
  const agentEngineTimeoutMs = envIntKeys(["AGENT_ENGINE_TIMEOUT_MS"], 180_000, 3_000, 600_000);
  const brainMode = envStr("VEDA_BRAIN") || "gateway";

  const chatModel = envStr("VEDA_LLM_MODEL", "AI_CHAT_MODEL", "AI_MODEL", "OPENAI_MODEL");
  const visionModel = envStr("VEDA_VISION_MODEL", "AI_VISION_MODEL");
  const embedModel = envStr("VEDA_EMBED_MODEL", "AI_EMBED_MODEL");

  const sttModel = envStr("VEDA_STT_ENGINE", "AI_STT_MODEL", "VEDA_STT_MODEL");
  const sttProvider = envStr("VEDA_STT_PROVIDER", "AI_STT_PROVIDER") || (apiUrl && sttModel ? "configured_gateway" : "");

  const ttsModel = envStr("VEDA_TTS_ENGINE", "AI_TTS_MODEL");
  const ttsVoice = envStr("VEDA_TTS_VOICE", "AI_TTS_VOICE");
  const ttsProvider = envStr("VEDA_TTS_PROVIDER", "AI_TTS_PROVIDER") || (apiUrl ? "configured_gateway" : "");

  const language = envStr("VEDA_LANGUAGE", "AI_LANGUAGE") || "en";
  const timeoutMs = envIntKeys(["VEDA_REQUEST_TIMEOUT_MS", "AI_TIMEOUT_MS"], 60_000, 5_000, 300_000);
  const maxTokens = envOptionalInt("AI_MAX_TOKENS", 64, 32_768);
  const contextLimit = envIntKeys(["VEDA_CONTEXT_LIMIT", "AI_CONTEXT_LIMIT"], 12, 2, 100);
  const llmContextLength = envIntKeys(["VEDA_LLM_CONTEXT_LENGTH", "OLLAMA_CONTEXT_LENGTH"], 32_768, 2_048, 131_072);

  const supportsStreaming = envBoolKeys(["VEDA_LLM_STREAMING", "AI_SUPPORTS_STREAMING"], true);
  const supportsTools = envBool("AI_SUPPORTS_TOOLS", true);
  const supportsVision = Boolean(visionModel) || envBool("AI_SUPPORTS_VISION", false);
  const autoDiscoverModel = envBool("AI_AUTO_DISCOVER_MODEL", false);
  const think = envBoolKeys(["VEDA_LLM_THINK", "AI_THINK"], false);
  const reasoningEffort = envStr("VEDA_REASONING_EFFORT");

  const performanceEnabled = envBoolKeys(["VEDA_PERFORMANCE_ENABLED"], true);
  const performanceLogging = envBoolKeys(["VEDA_PERFORMANCE_LOGGING"], false);
  const benchmarkIterations = envIntKeys(["VEDA_BENCHMARK_ITERATIONS"], 30, 1, 200);
  const voiceStreaming = envBoolKeys(["VEDA_VOICE_STREAMING"], true);
  const voiceSilenceMs = envIntKeys(["VEDA_VOICE_SILENCE_MS"], 550, 300, 3_000);
  const voiceAdaptiveEndpoint = envBoolKeys(["VEDA_VOICE_ADAPTIVE_ENDPOINT"], true);
  const cancelStaleRequests = envBoolKeys(["VEDA_CANCEL_STALE_REQUESTS"], true);

  return {
    apiUrl,
    apiRoot,
    chatCompletionsUrl,
    apiKey,
    agentEngineUrl,
    agentEngineApiKey,
    agentEngineTimeoutMs,
    brainMode,
    chatModel,
    visionModel,
    embedModel,
    sttProvider,
    sttModel,
    ttsProvider,
    ttsModel,
    ttsVoice,
    language,
    timeoutMs,
    maxTokens,
    contextLimit,
    llmContextLength,
    supportsStreaming,
    supportsTools,
    supportsVision,
    autoDiscoverModel,
    think,
    reasoningEffort,
    performanceEnabled,
    performanceLogging,
    benchmarkIterations,
    voiceStreaming,
    voiceSilenceMs,
    voiceAdaptiveEndpoint,
    cancelStaleRequests,
  };
}

export function isAiProviderConfigured(): boolean {
  const cfg = getAiConfig();
  return Boolean(cfg.apiUrl && (cfg.chatModel || cfg.autoDiscoverModel));
}

export function getPublicAiCapabilities(): PublicAiCapabilities {
  const cfg = getAiConfig();
  return {
    configured: Boolean(cfg.apiUrl && (cfg.chatModel || cfg.autoDiscoverModel)),
    chatModel: cfg.chatModel || null,
    visionModel: cfg.supportsVision ? (cfg.visionModel || cfg.chatModel || null) : null,
    embedModel: cfg.embedModel || null,
    sttProvider: cfg.sttProvider || null,
    sttModel: cfg.sttModel || null,
    ttsProvider: cfg.ttsProvider || null,
    ttsModel: cfg.ttsModel || null,
    ttsVoice: cfg.ttsVoice || null,
    language: cfg.language,
    timeoutMs: cfg.timeoutMs,
    contextLimit: cfg.contextLimit,
    llmContextLength: cfg.llmContextLength,
    supportsStreaming: cfg.supportsStreaming,
    supportsTools: cfg.supportsTools,
    supportsVision: cfg.supportsVision,
    voiceSilenceMs: cfg.voiceSilenceMs,
    voiceAdaptiveEndpoint: cfg.voiceAdaptiveEndpoint,
    performanceEnabled: cfg.performanceEnabled,
  };
}
