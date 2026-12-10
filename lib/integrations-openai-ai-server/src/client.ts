import OpenAI from "openai";

function resolveApiKey() {
  return (
    process.env.AI_API_KEY ||
    process.env.VEDA_API_KEY ||
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY ||
    process.env.OPENAI_API_KEY ||
    ""
  ).trim();
}

function resolveBaseUrl() {
  const raw = (
    process.env.AI_API_URL ||
    process.env.VEDA_GATEWAY_URL ||
    process.env.AI_INTEGRATIONS_OPENAI_BASE_URL ||
    process.env.OPENAI_BASE_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  if (!raw) return "";
  return /\/v1$/i.test(raw) ? raw : `${raw}/v1`;
}

export function resolveConfiguredModel(): string {
  return (
    process.env.AI_CHAT_MODEL ||
    process.env.AI_MODEL ||
    process.env.VEDA_LLM_MODEL ||
    process.env.VEDA_MODEL ||
    process.env.OPENAI_MODEL ||
    ""
  ).trim();
}

export function resolveVisionModel(): string {
  const explicit = (process.env.AI_VISION_MODEL || "").trim();
  if (explicit) return explicit;
  if (process.env.AI_SUPPORTS_VISION === "true") {
    return resolveConfiguredModel();
  }
  return "";
}

let _client: OpenAI | null = null;
let _boundKey = "";
let _boundBase = "";

function getClient(): OpenAI {
  const apiKey = resolveApiKey();
  const baseURL = resolveBaseUrl();
  if (!baseURL) {
    throw new Error(
      "AI_API_URL (or OPENAI_BASE_URL) is not configured. Refusing to fall back to a hardcoded provider URL.",
    );
  }
  if (!apiKey) {
    throw new Error(
      "AI_API_KEY (or VEDA_API_KEY / OPENAI_API_KEY) is not configured.",
    );
  }
  if (!_client || _boundKey !== apiKey || _boundBase !== baseURL) {
    _client = new OpenAI({
      apiKey,
      baseURL,
      defaultHeaders: { "X-API-Key": apiKey },
    });
    _boundKey = apiKey;
    _boundBase = baseURL;
  }
  return _client;
}

/** Lazy OpenAI-compatible client — reads env at call time so .env loaded after process start still works. */
export const openai = new Proxy({} as OpenAI, {
  get(_target, prop, receiver) {
    const client = getClient();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export type AssistantChat = {
  client: OpenAI;
  model: string;
  /** True when chat is sent to a gateway URL (AI_API_URL / VEDA_GATEWAY_URL). */
  gateway: boolean;
};

/**
 * Assistant chat uses the configured AI URL, key, and model with zero hardcoded fallbacks.
 */
export function getAssistantChat(): AssistantChat {
  const model = resolveConfiguredModel();
  if (!model) {
    throw new Error("AI_MODEL (or AI_CHAT_MODEL / VEDA_LLM_MODEL) must be configured.");
  }
  const gateway = Boolean((process.env.AI_API_URL || process.env.VEDA_GATEWAY_URL || "").trim());
  return { client: getClient(), model, gateway };
}
