/**
 * Veda AI Gateway client.
 *
 * Gateway API (Central AI Platform Gateway, same as the other apps):
 *   POST {VEDA_GATEWAY_URL}/api/v1/chat
 *     body: { message, system_prompt? } → { response }
 *     header: X-API-Key from VEDA_API_KEY
 *   GET  {VEDA_GATEWAY_URL}/api/v1/models
 * Model: VEDA_LLM_MODEL (for example qwen3.5:9b). The gateway selects that model.
 * If /api/v1/chat is missing, fall back to OpenAI /v1/chat/completions, then Ollama /api/chat.
 */
import { vedaGatewayConfig } from "./ai-agent-config.js";

export function isVedaGatewayConfigured(): boolean {
  return Boolean((process.env.VEDA_GATEWAY_URL || "").trim());
}

function gatewayBase(): string {
  return (process.env.VEDA_GATEWAY_URL || "").trim().replace(/\/$/, "");
}

function gatewayHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const key = (process.env.VEDA_API_KEY || "").trim();
  if (key) {
    headers.Authorization = `Bearer ${key}`;
    headers["X-API-Key"] = key;
  }
  return headers;
}

function textFromGatewayBody(raw: string): string {
  let parsed: any = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    return raw.trim();
  }
  if (!parsed || typeof parsed === "string") return String(parsed || raw || "").trim();
  const choice = parsed?.choices?.[0];
  const text =
    (typeof choice?.message?.content === "string" && choice.message.content) ||
    (typeof choice?.text === "string" && choice.text) ||
    (typeof parsed?.message?.content === "string" && parsed.message.content) ||
    (typeof parsed?.response === "string" && parsed.response) ||
    (typeof parsed?.message === "string" && parsed.message) ||
    (typeof parsed?.content === "string" && parsed.content) ||
    (typeof parsed?.text === "string" && parsed.text) ||
    "";
  return String(text).trim();
}

export function sanitizeGatewayError(err: unknown): string {
  const key = (process.env.VEDA_API_KEY || "").trim();
  let raw = err instanceof Error ? err.message : String(err || "");
  if (key) raw = raw.split(key).join("[redacted]");
  raw = raw.replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
  return raw;
}

/** Soft user-facing AI failure. Never exposes gateway/API details, stacks, or "ran into an issue". */
export function publicAiError(err: unknown): string {
  const raw = sanitizeGatewayError(err);
  if (raw) console.warn("[veda-gateway] error:", raw, err instanceof GatewayCallError ? { kind: err.kind, status: err.status ?? null, url: urlForLog(err.url), cause: err.rootCause || null } : {});
  return AI_UNREACHABLE;
}

/** The only thing said when the model cannot be reached (after one retry): nothing is guessed or done in its place. */
export const AI_UNREACHABLE = "I couldn't reach the AI service right now. Please try again in a moment.";

let modelLookup: Promise<string> | null = null;
let modelLookupAt = 0;

function configuredModelName(): string {
  return (process.env.VEDA_LLM_MODEL || process.env.VEDA_MODEL || "").trim();
}

/** VEDA_LLM_MODEL, otherwise VEDA_MODEL, otherwise the gateway's first model (or the first matching VEDA_MODEL_PATTERN). */
export function ensureGatewayModel(): Promise<string> {
  const configured = configuredModelName();
  if (configured) return Promise.resolve(configured);
  if (!modelLookup || Date.now() - modelLookupAt > vedaGatewayConfig().modelLookupTtlMs) {
    modelLookupAt = Date.now();
    modelLookup = discoverGatewayModel();
  }
  return modelLookup;
}

async function readJson(url: string): Promise<{ status: number; body: any } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), vedaGatewayConfig().modelProbeTimeoutMs);
  try {
    const res = await fetch(url, { headers: gatewayHeaders(), signal: controller.signal });
    const raw = await res.text();
    let body: any = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
    return { status: res.status, body };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function discoverGatewayModel(): Promise<string> {
  const cfg = vedaGatewayConfig();
  const base = gatewayBase();
  if (!base) return cfg.defaultModel;
  const root = base.replace(/\/v1$/i, "");
  const names: string[] = [];
  const platform = await readJson(`${root}/api/v1/models`);
  if (Array.isArray(platform?.body?.models)) {
    for (const row of platform.body.models) {
      const name = row?.name || row?.model || row?.id;
      if (name) names.push(String(name));
    }
  }
  const models = await readJson(`${root}/v1/models`);
  if (Array.isArray(models?.body?.data)) {
    for (const row of models.body.data) {
      if (row?.id) names.push(String(row.id));
    }
  }
  if (names.length === 0) {
    const tags = await readJson(`${base.replace(/\/v1$/i, "")}/api/tags`);
    if (Array.isArray(tags?.body?.models)) {
      for (const row of tags.body.models) {
        if (row?.name) names.push(String(row.name));
      }
    }
  }
  let preferred: RegExp | null = null;
  try {
    preferred = cfg.preferredModelPattern ? new RegExp(cfg.preferredModelPattern, "i") : null;
  } catch {
    preferred = null;
  }
  const chosen = (preferred ? names.find((name) => preferred!.test(name)) : undefined) || names[0] || cfg.defaultModel;
  if (names.length > 0 && !configuredModelName()) process.env.VEDA_LLM_MODEL = chosen;
  return chosen;
}

/** Log gateway reachability without the API key. */
export async function logGatewayStatus(log?: { info?: Function; warn?: Function }): Promise<void> {
  const base = gatewayBase();
  const hasKey = Boolean((process.env.VEDA_API_KEY || "").trim());
  if (!base) {
    log?.warn?.({}, "[ai] VEDA_GATEWAY_URL is not set; the assistant has no Qwen gateway");
    return;
  }
  const model = await ensureGatewayModel();
  const root = base.replace(/\/v1$/i, "");
  const platform = await readJson(`${root}/api/v1/models`);
  const health = !platform || platform.status === 404 ? await readJson(`${root}/health`) : null;
  const probe = platform && platform.status !== 404 ? platform : health;
  if (!probe) {
    log?.warn?.({ model }, "[ai] Qwen gateway is configured but not reachable");
    return;
  }
  if (probe.status === 401 || probe.status === 403) {
    log?.warn?.({ status: probe.status, model }, "[ai] Qwen gateway rejected the API key");
    return;
  }
  log?.info?.({ status: probe.status, model, apiKey: hasKey ? "configured" : "missing" }, "[ai] Qwen gateway reachable");
  startTtsVoicesRefresh();
}

function clipGatewayMessage(text: string): string {
  const limit = vedaGatewayConfig().maxMessageChars;
  const trimmed = text.trim();
  if (trimmed.length <= limit) return trimmed;
  return trimmed.slice(trimmed.length - limit);
}

/** Why a call to the model failed: what the server log and the retry go by. */
export type GatewayFailureKind = "timeout" | "network" | "http" | "empty" | "cancelled";

export class GatewayCallError extends Error {
  kind: GatewayFailureKind;
  status?: number;
  url: string;
  rootCause?: string;
  constructor(message: string, kind: GatewayFailureKind, url: string, status?: number, rootCause?: string) {
    super(message);
    this.name = "GatewayCallError";
    this.kind = kind;
    this.url = url;
    this.status = status;
    this.rootCause = rootCause;
  }
}

/**
 * Worth one more try: the request never got through (network), the model took too long (timeout),
 * the model server sent nothing, or a proxy in between failed (500/502/503/504). Not a refused key,
 * a bad request or the user cancelling.
 */
export function isTransientGatewayError(err: unknown): boolean {
  if (!(err instanceof GatewayCallError)) return false;
  if (err.kind === "network" || err.kind === "timeout" || err.kind === "empty") return true;
  return err.kind === "http" && [500, 502, 503, 504].includes(Number(err.status));
}

/** The address without its query, for the log: says whether the gateway, llama-server or the tunnel failed. */
function urlForLog(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return url.split("?")[0];
  }
}

function logGatewayFailure(err: GatewayCallError, attempt: number, elapsedMs: number, willRetry: boolean): void {
  console.warn("[veda-gateway] chat call failed", {
    attempt,
    willRetry,
    kind: err.kind,
    status: err.status ?? null,
    url: urlForLog(err.url),
    cause: err.rootCause || null,
    elapsedMs,
    detail: sanitizeGatewayError(err).slice(0, 240),
  });
}

/**
 * Simple chat completion against the AI gateway. Returns plain text.
 * A network error, timeout, empty reply or 500/502/503/504 is tried once more (with its own time
 * limit) before the turn fails; every failure is logged with its address, status and cause.
 */
export async function vedaChat(
  message: string,
  opts?: { timeoutMs?: number; systemPrompt?: string; think?: boolean; retries?: number; signal?: AbortSignal },
): Promise<string> {
  const base = gatewayBase();
  if (!base) {
    throw new Error("VEDA_GATEWAY_URL is not configured");
  }

  // qwen3.5:9b on the Ubuntu box often needs 1–2+ minutes on a cold start.
  const cfg = vedaGatewayConfig();
  const timeoutMs = opts?.timeoutMs ?? cfg.chatTimeoutMs;
  const model = await ensureGatewayModel();
  const root = base.replace(/\/v1$/i, "");
  const rawMessage = clipGatewayMessage(message);
  if (!rawMessage) throw new Error("AI gateway returned an empty response");
  const disableThink = opts?.think !== true;
  const userMessage =
    disableThink && !/\/no_think\b/i.test(rawMessage)
      ? `${rawMessage}\n/no_think`
      : rawMessage;
  const completionsUrl = /\/v1$/i.test(base) ? `${base}/chat/completions` : `${root}/v1/chat/completions`;
  const systemPrompt = (opts?.systemPrompt || "").trim();
  const messages = systemPrompt
    ? [{ role: "system", content: systemPrompt }, { role: "user", content: userMessage }]
    : [{ role: "user", content: userMessage }];

  const cancelled = (url: string) =>
    new GatewayCallError("AI gateway request cancelled by the user", "cancelled", url);

  /** One attempt, with its own time limit. The user's cancel (barge-in, browser left) closes it at once. */
  const attempt = async (): Promise<string> => {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    const onCancel = () => controller.abort();
    if (opts?.signal?.aborted) controller.abort();
    opts?.signal?.addEventListener("abort", onCancel, { once: true });
    const post = async (url: string, body: unknown): Promise<Response> => {
      try {
        return await fetch(url, {
          method: "POST",
          headers: gatewayHeaders(),
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch (e: any) {
        if (opts?.signal?.aborted) throw cancelled(url);
        if (timedOut || e?.name === "AbortError") {
          throw new GatewayCallError(`AI gateway timed out after ${timeoutMs} ms`, "timeout", url);
        }
        const cause = String(e?.cause?.code || e?.cause?.message || e?.code || "").slice(0, 80);
        throw new GatewayCallError(`AI gateway network error: ${String(e?.message || e).slice(0, 160)}`, "network", url, undefined, cause);
      }
    };
    try {
      // Prefer the Central AI Platform chat endpoint first (fastest on the LAN gateway).
      const platformBody: Record<string, unknown> = { message: userMessage, model, think: !disableThink };
      if (systemPrompt) platformBody.system_prompt = systemPrompt;
      // The gateway stops the model at the same moment this call gives up. Without it the gateway
      // waited its own 300 s, so a call the app had left kept its place in the GPU's queue.
      platformBody.timeout_sec = Math.min(600, Math.max(5, Math.ceil(timeoutMs / 1000)));
      let url = `${root}/api/v1/chat`;
      let res = await post(url, platformBody);
      // Only fall back when the primary route is missing — avoid extra round-trips on success.
      if (res.status === 404 || res.status === 405) {
        url = completionsUrl;
        res = await post(url, { model, messages, max_tokens: cfg.maxTokens, temperature: cfg.temperature, think: !disableThink });
      }
      if (res.status === 404 || res.status === 405) {
        url = `${root}/api/chat`;
        res = await post(url, {
          model,
          messages,
          stream: false,
          think: !disableThink,
          options: { temperature: cfg.temperature, num_predict: cfg.maxTokens },
        });
      }
      let raw: string;
      try {
        raw = await res.text();
      } catch (e: any) {
        if (opts?.signal?.aborted) throw cancelled(url);
        if (timedOut) throw new GatewayCallError(`AI gateway timed out after ${timeoutMs} ms`, "timeout", url, res.status);
        throw new GatewayCallError(`AI gateway connection dropped: ${String(e?.message || e).slice(0, 160)}`, "network", url, res.status);
      }
      if (!res.ok) {
        throw new GatewayCallError(`AI gateway ${res.status}: ${raw.slice(0, 200)}`, "http", url, res.status);
      }
      const text = textFromGatewayBody(raw);
      if (!text.trim()) throw new GatewayCallError("AI gateway returned an empty response", "empty", url, res.status);
      return text.trim();
    } finally {
      clearTimeout(timer);
      opts?.signal?.removeEventListener("abort", onCancel);
    }
  };

  const retries = Math.max(0, opts?.retries ?? 1);
  for (let n = 0; ; n++) {
    const started = Date.now();
    try {
      return await attempt();
    } catch (err) {
      if (!(err instanceof GatewayCallError) || err.kind === "cancelled") throw err;
      const willRetry = n < retries && isTransientGatewayError(err) && !opts?.signal?.aborted;
      logGatewayFailure(err, n + 1, Date.now() - started, willRetry);
      if (!willRetry) throw err;
      await new Promise((r) => setTimeout(r, cfg.retryDelayMs));
      if (opts?.signal?.aborted) throw cancelled(err.url);
    }
  }
}

/** Speech to text on the same gateway: POST /api/v1/stt/transcribe, field "file" (fast-whisper). */
export async function vedaTranscribe(audio: Buffer, filename = "audio.webm"): Promise<string> {
  const base = gatewayBase();
  if (!base) throw new Error("VEDA_GATEWAY_URL is not configured");
  const root = base.replace(/\/v1$/i, "");
  const engine = (process.env.VEDA_STT_ENGINE || vedaGatewayConfig().sttEngine).trim();
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)]), filename);
  if (engine) {
    form.append("engine", engine);
    form.append("model", engine);
  }
  const headers = gatewayHeaders();
  delete headers["Content-Type"];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), vedaGatewayConfig().sttTimeoutMs);
  try {
    const res = await fetch(`${root}/api/v1/stt/transcribe`, {
      method: "POST",
      headers,
      body: form,
      signal: controller.signal,
    });
    const raw = await res.text();
    // Audio Whisper could not decode: nothing was said that can be read (not a server fault).
    if (res.status === 422) return "";
    if (!res.ok) {
      // Busy GPU / restarting STT / gateway hiccup: the browser retries once.
      throw Object.assign(new Error(publicAiError(new Error(`AI gateway ${res.status}`))), {
        sttRetryable: res.status === 502 || res.status === 503 || res.status === 504 || res.status === 429,
      });
    }
    const text = textFromGatewayBody(raw);
    if (!text.trim()) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && "text" in parsed) return "";
      } catch { /* fall through */ }
      throw new Error("AI gateway returned an empty response");
    }
    return text.trim();
  } finally {
    clearTimeout(timer);
  }
}

/** Local BCP-47 → base code (kept here to avoid test/runtime import coupling). */
function mapLanguageCode(tag: string): string {
  const raw = String(tag || "en").trim().toLowerCase().replace(/_/g, "-");
  if (!raw) return "en";
  const base = raw.split("-")[0];
  if (raw.startsWith("en")) return "en";
  if (raw.startsWith("hi")) return "hi";
  if (raw.startsWith("te")) return "te";
  if (raw.startsWith("ta")) return "ta";
  if (raw.startsWith("bn") || raw.startsWith("be")) return "bn";
  if (raw.startsWith("zh") || raw.startsWith("cmn")) return "zh";
  if (["en", "hi", "te", "ta", "bn", "zh"].includes(base)) return base;
  return base || "en";
}

export type VedaSpeakErrorCode =
  | "NOT_CONFIGURED"
  | "INVALID_TEXT"
  | "CIRCUIT_OPEN"
  | "UPSTREAM_HTTP"
  | "UPSTREAM_TIMEOUT"
  | "EMPTY_AUDIO"
  | "NETWORK"
  | "GATEWAY_AUTH";

/** Structured failure reasons returned by /api/agent/speak. */
export type TtsFailReason =
  | "circuit_open"
  | "upstream_5xx"
  | "timeout"
  | "network"
  | "bad_input"
  | "gateway_auth";

export type ParsedTtsDetail = {
  message: string;
  code?: string;
  requestId?: string;
  retryable?: boolean;
  raw: unknown;
};

/** Parse TTS/gateway `detail` whether string, list, or object. */
export function parseTtsDetail(rawBody: string): ParsedTtsDetail {
  let parsed: any = null;
  try {
    parsed = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    return { message: sanitizeGatewayError(rawBody).slice(0, 500), raw: rawBody };
  }
  const detail = parsed?.detail !== undefined ? parsed.detail : parsed;
  if (typeof detail === "string") {
    return {
      message: sanitizeGatewayError(detail).slice(0, 500),
      code: typeof parsed?.code === "string" ? parsed.code : undefined,
      requestId: typeof parsed?.requestId === "string" ? parsed.requestId : undefined,
      retryable: typeof parsed?.retryable === "boolean" ? parsed.retryable : undefined,
      raw: detail,
    };
  }
  if (Array.isArray(detail)) {
    const msgs = detail
      .map((row) => (typeof row?.msg === "string" ? row.msg : typeof row === "string" ? row : ""))
      .filter(Boolean);
    return {
      message: sanitizeGatewayError(msgs.join("; ") || "validation error").slice(0, 500),
      code: "validation_error",
      raw: detail,
    };
  }
  if (detail && typeof detail === "object") {
    return {
      message: sanitizeGatewayError(String(detail.message || detail.msg || JSON.stringify(detail))).slice(0, 500),
      code: typeof detail.code === "string" ? detail.code : undefined,
      requestId: typeof detail.requestId === "string" ? detail.requestId : undefined,
      retryable: typeof detail.retryable === "boolean" ? detail.retryable : undefined,
      raw: detail,
    };
  }
  return { message: sanitizeGatewayError(rawBody).slice(0, 500), raw: parsed };
}

export function classifyTtsStatus(status: number): TtsFailReason {
  if (status === 401 || status === 403) return "gateway_auth";
  if (status >= 400 && status < 500) return "bad_input";
  return "upstream_5xx";
}

export function ttsFailReason(err: VedaSpeakError): TtsFailReason {
  if (err.reason) return err.reason;
  if (err.code === "CIRCUIT_OPEN") return "circuit_open";
  if (err.code === "UPSTREAM_TIMEOUT") return "timeout";
  if (err.code === "NETWORK") return "network";
  if (err.code === "GATEWAY_AUTH") return "gateway_auth";
  if (err.code === "INVALID_TEXT" || err.code === "EMPTY_AUDIO") return "bad_input";
  if (err.upstreamStatus != null) return classifyTtsStatus(err.upstreamStatus);
  return "upstream_5xx";
}

/** Only 5xx / timeout / network count toward the breaker. */
export function countsTowardTtsBreaker(err: VedaSpeakError): boolean {
  const reason = ttsFailReason(err);
  return reason === "upstream_5xx" || reason === "timeout" || reason === "network";
}

export class VedaSpeakError extends Error {
  code: VedaSpeakErrorCode;
  reason: TtsFailReason;
  retryable: boolean;
  upstreamStatus?: number;
  requestId: string;
  detail?: string;
  upstreamRequestId?: string;

  constructor(
    code: VedaSpeakErrorCode,
    message: string,
    opts?: {
      retryable?: boolean;
      upstreamStatus?: number;
      requestId?: string;
      detail?: string;
      reason?: TtsFailReason;
      upstreamRequestId?: string;
    },
  ) {
    super(message);
    this.name = "VedaSpeakError";
    this.code = code;
    this.retryable = Boolean(opts?.retryable);
    this.upstreamStatus = opts?.upstreamStatus;
    this.requestId = opts?.requestId || `tts-${Date.now().toString(36)}`;
    this.detail = opts?.detail;
    this.upstreamRequestId = opts?.upstreamRequestId;
    this.reason = opts?.reason || "upstream_5xx";
  }
}

// ── Circuit breaker: 5 consecutive infra fails within 30s → open 15s; half-open probe "Ready" ──
type BreakerState = "closed" | "open" | "half_open";
let breakerState: BreakerState = "closed";
let ttsFailTimestamps: number[] = [];
let ttsCircuitOpenUntil = 0;
let halfOpenProbeInFlight = false;
const TTS_CFG = vedaGatewayConfig();
const TTS_CIRCUIT_FAILS = TTS_CFG.ttsCircuitFails;
const TTS_CIRCUIT_WINDOW_MS = TTS_CFG.ttsCircuitWindowMs;
const TTS_CIRCUIT_COOLDOWN_MS = TTS_CFG.ttsCircuitCooldownMs;

function logBreaker(from: BreakerState, to: BreakerState, reason: string) {
  console.warn("[veda-gateway][tts][breaker]", { from, to, reason, openUntil: ttsCircuitOpenUntil || null });
}

export function getTtsBreakerState(): BreakerState {
  if (breakerState === "open" && Date.now() >= ttsCircuitOpenUntil) {
    breakerState = "half_open";
    logBreaker("open", "half_open", "cooldown_elapsed");
  }
  return breakerState;
}

export function isTtsCircuitOpen(): boolean {
  const s = getTtsBreakerState();
  return s === "open";
}

export function noteTtsSuccess(reason = "upstream_200"): void {
  ttsFailTimestamps = [];
  halfOpenProbeInFlight = false;
  if (breakerState !== "closed") {
    const from = breakerState;
    breakerState = "closed";
    ttsCircuitOpenUntil = 0;
    logBreaker(from, "closed", reason);
  }
}

export function noteTtsFailure(reason: TtsFailReason): void {
  if (reason === "bad_input" || reason === "gateway_auth" || reason === "circuit_open") return;
  const now = Date.now();
  ttsFailTimestamps = ttsFailTimestamps.filter((t) => now - t < TTS_CIRCUIT_WINDOW_MS);
  ttsFailTimestamps.push(now);
  if (breakerState === "half_open") {
    breakerState = "open";
    ttsCircuitOpenUntil = now + TTS_CIRCUIT_COOLDOWN_MS;
    halfOpenProbeInFlight = false;
    logBreaker("half_open", "open", reason);
    return;
  }
  if (ttsFailTimestamps.length >= TTS_CIRCUIT_FAILS && breakerState === "closed") {
    breakerState = "open";
    ttsCircuitOpenUntil = now + TTS_CIRCUIT_COOLDOWN_MS;
    logBreaker("closed", "open", `${reason}_x${ttsFailTimestamps.length}`);
  }
}

/** Test helper — reset breaker state. */
export function resetTtsBreakerForTests(): void {
  breakerState = "closed";
  ttsFailTimestamps = [];
  ttsCircuitOpenUntil = 0;
  halfOpenProbeInFlight = false;
}

// ── Available voices cache (GET /api/v1/tts/voices) ──
export type TtsVoiceInfo = {
  voiceId: string;
  languageCode: string;
  engine: string;
  gender: string;
  displayName: string;
  available: boolean;
};

let voicesCache: TtsVoiceInfo[] = [];
let voicesCacheAt = 0;
let voicesRefreshTimer: ReturnType<typeof setInterval> | null = null;
const VOICES_TTL_MS = TTS_CFG.ttsVoicesTtlMs;

export function getCachedAvailableVoices(): TtsVoiceInfo[] {
  return voicesCache.filter((v) => v.available);
}

export async function refreshTtsVoicesCache(): Promise<TtsVoiceInfo[]> {
  const base = gatewayBase();
  if (!base) return voicesCache;
  const root = base.replace(/\/v1$/i, "");
  try {
    const res = await fetch(`${root}/api/v1/tts/voices?only_available=true`, {
      headers: gatewayHeaders(),
      signal: AbortSignal.timeout(TTS_CFG.ttsProbeTimeoutMs),
    });
    if (!res.ok) {
      console.warn("[veda-gateway][tts] voices refresh failed", { status: res.status });
      return voicesCache;
    }
    const body: any = await res.json().catch(() => null);
    const rows = Array.isArray(body?.voices) ? body.voices : [];
    voicesCache = rows
      .map((row: any) => ({
        voiceId: String(row.voice_id || row.id || ""),
        languageCode: mapLanguageCode(String(row.language_code || row.language || "en")),
        engine: String(row.engine || "unknown"),
        gender: String(row.gender || "").toLowerCase(),
        displayName: String(row.display_name || row.voice_id || ""),
        // Gateway only_available=true still returns available:false rows — require true
        available: row.available === true,
      }))
      .filter((v: TtsVoiceInfo) => v.voiceId);
    voicesCacheAt = Date.now();
    console.info("[veda-gateway][tts] voices cached", {
      total: voicesCache.length,
      available: voicesCache.filter((v) => v.available).length,
      engines: [...new Set(voicesCache.filter((v) => v.available).map((v) => v.engine))],
    });
  } catch (e) {
    console.warn("[veda-gateway][tts] voices refresh error", sanitizeGatewayError(e));
  }
  return voicesCache;
}

export function startTtsVoicesRefresh(): void {
  if (voicesRefreshTimer) return;
  void refreshTtsVoicesCache();
  voicesRefreshTimer = setInterval(() => {
    void refreshTtsVoicesCache();
  }, VOICES_TTL_MS);
  if (typeof voicesRefreshTimer === "object" && voicesRefreshTimer && "unref" in voicesRefreshTimer) {
    (voicesRefreshTimer as NodeJS.Timeout).unref?.();
  }
}

/** Pick an available voice for language, or undefined to omit (gateway/Piper default). */
export function selectAvailableVoice(language: string, requested?: string): string | undefined {
  const lang = mapLanguageCode(language);
  const avail = getCachedAvailableVoices();
  if (requested) {
    const hit = avail.find((v) => v.voiceId === requested);
    if (hit) return hit.voiceId;
    // Requested voice is down: another available voice of the same language AND gender
    // ("en-US-male" or "en-US-female-bella" → a working voice of that gender), before any voice of the language.
    const gender = /-female(?:-|$)/i.test(requested) ? "female" : /-male(?:-|$)/i.test(requested) ? "male" : "";
    const sameGender = gender && avail.find((v) => v.languageCode === lang && v.gender === gender);
    if (sameGender) return sameGender.voiceId;
  }
  const byLang = avail.find((v) => v.languageCode === lang);
  return byLang?.voiceId;
}

type TtsPayload = { text: string; language: string; voice?: string };

export type VedaSpeakResult = {
  audio: Buffer;
  mimeType: string;
  voice: string | null;
  language: string;
  requestId: string;
  engine: string | null;
  latencyMs: number;
  retries: number;
  skipped?: boolean;
};

async function synthesizeOnce(
  root: string,
  payload: TtsPayload,
  timeoutMs: number,
  requestId: string,
): Promise<VedaSpeakResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = Date.now();
  const body: Record<string, string> = { text: payload.text, language: payload.language };
  if (payload.voice) body.voice = payload.voice;
  try {
    const res = await fetch(`${root}/api/v1/tts/synthesize`, {
      method: "POST",
      headers: gatewayHeaders(),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - t0;
    const engineHdr = res.headers.get("x-tts-engine");
    const voiceHdr = res.headers.get("x-tts-voice");
    const langHdr = res.headers.get("x-tts-language");

    if (!res.ok) {
      const raw = await res.text().catch(() => "");
      const parsed = parseTtsDetail(raw);
      const reason = classifyTtsStatus(res.status);
      console.warn("[veda-gateway][tts]", {
        requestId,
        reason,
        upstreamStatus: res.status,
        upstreamCode: parsed.code || null,
        upstreamRequestId: parsed.requestId || null,
        message: parsed.message,
        latencyMs,
        languageSent: payload.language,
        voiceSent: payload.voice || null,
        // Note: gateway currently passes 400/422/500 through unchanged (verified).
      });
      const code: VedaSpeakErrorCode =
        reason === "gateway_auth" ? "GATEWAY_AUTH" : reason === "bad_input" ? "INVALID_TEXT" : "UPSTREAM_HTTP";
      throw new VedaSpeakError(code, parsed.message || `Gateway TTS HTTP ${res.status}`, {
        retryable: reason === "upstream_5xx",
        upstreamStatus: res.status,
        requestId,
        detail: parsed.message,
        reason,
        upstreamRequestId: parsed.requestId,
      });
    }

    const mimeType = res.headers.get("content-type") || "audio/wav";
    const audio = Buffer.from(await res.arrayBuffer());
    if (!audio.length) {
      throw new VedaSpeakError("EMPTY_AUDIO", "Gateway returned empty audio", {
        requestId,
        retryable: false,
        reason: "bad_input",
        upstreamStatus: 200,
      });
    }
    console.info("[veda-gateway][tts]", {
      requestId,
      status: res.status,
      latencyMs,
      bytes: audio.length,
      languageSent: payload.language,
      voiceSent: payload.voice || null,
      engineReturned: engineHdr,
      voiceReturned: voiceHdr,
      languageReturned: langHdr,
      mimeType,
    });
    return {
      audio,
      mimeType,
      voice: voiceHdr || payload.voice || null,
      language: langHdr || payload.language,
      requestId,
      engine: engineHdr,
      latencyMs,
      retries: 0,
    };
  } catch (e) {
    if (e instanceof VedaSpeakError) throw e;
    const aborted = (e as any)?.name === "AbortError";
    const reason: TtsFailReason = aborted ? "timeout" : "network";
    console.warn("[veda-gateway][tts]", {
      requestId,
      reason,
      upstreamStatus: null,
      latencyMs: Date.now() - t0,
      languageSent: payload.language,
      voiceSent: payload.voice || null,
      detail: sanitizeGatewayError(e),
    });
    throw new VedaSpeakError(aborted ? "UPSTREAM_TIMEOUT" : "NETWORK", aborted ? "Gateway TTS timeout" : sanitizeGatewayError(e), {
      retryable: true,
      requestId,
      detail: sanitizeGatewayError(e),
      reason,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function halfOpenProbe(root: string): Promise<boolean> {
  if (halfOpenProbeInFlight) return false;
  halfOpenProbeInFlight = true;
  const requestId = `tts-probe-${Date.now().toString(36)}`;
  try {
    const voice = selectAvailableVoice("en");
    const payload: TtsPayload = { text: "Ready", language: "en" };
    if (voice) payload.voice = voice;
    await synthesizeOnce(root, payload, TTS_CFG.ttsProbeTimeoutMs, requestId);
    noteTtsSuccess("half_open_probe_ok");
    return true;
  } catch (e) {
    const reason = e instanceof VedaSpeakError ? ttsFailReason(e) : "network";
    if (countsTowardTtsBreaker(e instanceof VedaSpeakError ? e : new VedaSpeakError("NETWORK", "probe", { reason: "network" }))) {
      noteTtsFailure(reason === "bad_input" ? "upstream_5xx" : reason);
    } else {
      // Probe text issues shouldn't reopen — treat as infra miss
      noteTtsFailure("network");
    }
    return false;
  } finally {
    halfOpenProbeInFlight = false;
  }
}

/**
 * Synthesize one speakable chunk via gateway POST /api/v1/tts/synthesize.
 * Sends voice only when it appears in the available-voices cache; otherwise language only.
 * Retries once (~300ms) on 5xx/timeout/network. 400/422 → bad_input (no breaker).
 */
export async function vedaSpeak(
  text: string,
  opts?: { voice?: string; language?: string; timeoutMs?: number; requestId?: string },
): Promise<VedaSpeakResult> {
  const requestId = opts?.requestId || `tts-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const base = gatewayBase();
  if (!base) {
    throw new VedaSpeakError("NOT_CONFIGURED", "VEDA_GATEWAY_URL is not configured", {
      requestId,
      reason: "network",
      retryable: false,
    });
  }

  const state = getTtsBreakerState();
  const root = base.replace(/\/v1$/i, "");
  if (state === "open") {
    console.warn("[veda-gateway][tts]", { requestId, reason: "circuit_open", upstreamStatus: null });
    throw new VedaSpeakError("CIRCUIT_OPEN", "TTS circuit open — use browser fallback", {
      retryable: true,
      requestId,
      reason: "circuit_open",
    });
  }
  if (state === "half_open") {
    const ok = await halfOpenProbe(root);
    if (!ok) {
      throw new VedaSpeakError("CIRCUIT_OPEN", "TTS circuit open — probe failed", {
        retryable: true,
        requestId,
        reason: "circuit_open",
      });
    }
  }

  if (Date.now() - voicesCacheAt > VOICES_TTL_MS) void refreshTtsVoicesCache();

  const language = mapLanguageCode(opts?.language || "en");
  const voice = selectAvailableVoice(language, opts?.voice);
  const clean = String(text || "").replace(/\s+/g, " ").trim().slice(0, 2000);
  if (!clean) {
    throw new VedaSpeakError("INVALID_TEXT", "Speak text is empty", {
      requestId,
      reason: "bad_input",
      retryable: false,
    });
  }

  const payload: TtsPayload = { text: clean, language };
  if (voice) payload.voice = voice;
  const timeoutMs = opts?.timeoutMs ?? TTS_CFG.ttsTimeoutMs;

  let retries = 0;
  try {
    try {
      const result = await synthesizeOnce(root, payload, timeoutMs, requestId);
      noteTtsSuccess();
      return { ...result, retries };
    } catch (e) {
      const err = e as VedaSpeakError;
      if (err instanceof VedaSpeakError && err.retryable) {
        retries = 1;
        await new Promise((r) => setTimeout(r, TTS_CFG.retryDelayMs));
        const result = await synthesizeOnce(root, payload, timeoutMs, requestId);
        noteTtsSuccess();
        return { ...result, retries };
      }
      throw e;
    }
  } catch (e) {
    if (e instanceof VedaSpeakError && countsTowardTtsBreaker(e)) {
      noteTtsFailure(ttsFailReason(e));
    }
    throw e;
  }
}

/** Soft readiness probe (uses speakable "Ready"; never punctuation). */
export async function probeTtsEngines(): Promise<{
  ok: boolean;
  circuitOpen: boolean;
  engines: Record<string, { ok: boolean; latencyMs?: number; error?: string }>;
  voicesAvailable: number;
}> {
  const engines: Record<string, { ok: boolean; latencyMs?: number; error?: string }> = {
    piper: { ok: false },
    kokoro: { ok: false },
    indic_parler: { ok: false },
  };
  if (!gatewayBase()) return { ok: false, circuitOpen: false, engines, voicesAvailable: 0 };
  if (isTtsCircuitOpen()) return { ok: false, circuitOpen: true, engines, voicesAvailable: getCachedAvailableVoices().length };
  await refreshTtsVoicesCache();
  for (const v of getCachedAvailableVoices()) {
    if (!engines[v.engine]) engines[v.engine] = { ok: false };
    engines[v.engine].ok = true;
  }
  const root = gatewayBase().replace(/\/v1$/i, "");
  const requestId = `tts-health-${Date.now().toString(36)}`;
  try {
    const voice = selectAvailableVoice("en");
    const payload: TtsPayload = { text: "Ready", language: "en" };
    if (voice) payload.voice = voice;
    const r = await synthesizeOnce(root, payload, TTS_CFG.ttsProbeTimeoutMs, requestId);
    engines.piper = { ok: true, latencyMs: r.latencyMs };
    return { ok: true, circuitOpen: false, engines, voicesAvailable: getCachedAvailableVoices().length };
  } catch (e) {
    return {
      ok: false,
      circuitOpen: isTtsCircuitOpen(),
      engines,
      voicesAvailable: getCachedAvailableVoices().length,
    };
  }
}
