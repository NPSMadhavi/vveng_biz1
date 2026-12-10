import { getAiConfig, isAiProviderConfigured } from "./ai-config.js";
import {
  extractOllamaNativeMetrics,
  newSpanId,
  type OllamaNativeMetrics,
} from "./ai-agent-performance.js";

/**
 * Runtime HTTP adapter for the configured AI API / Gateway.
 * Uses centralized AI_API_URL / AI_API_KEY / AI_MODEL / AI_STT_MODEL / AI_TTS_* config.
 * Supports OpenAI-compatible /v1/chat/completions (streaming + tools), /api/v1/chat, STT, and TTS.
 */

export function isVedaGatewayConfigured(): boolean {
  return isAiProviderConfigured();
}

function gatewayBase(): string {
  return getAiConfig().apiUrl;
}

function gatewayHeaders(trace?: { traceId?: string; spanId?: string }): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const key = getAiConfig().apiKey;
  if (key) {
    headers.Authorization = `Bearer ${key}`;
    headers["X-API-Key"] = key;
  }
  if (trace?.traceId) headers["X-Trace-Id"] = trace.traceId;
  if (trace?.spanId) headers["X-Span-Id"] = trace.spanId;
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
  const key = (process.env.AI_API_KEY || process.env.VEDA_API_KEY || "").trim();
  let raw = err instanceof Error ? err.message : String(err || "");
  if (key) raw = raw.split(key).join("[redacted]");
  raw = raw.replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
  return raw;
}

/** Honest user-facing AI failure when provider is unavailable. Never masks outages or reveals secrets. */
export function publicAiError(err: unknown): string {
  const raw = sanitizeGatewayError(err);
  if (raw) console.warn("[ai-agent-gateway] error:", raw);
  return "I can't reach the AI right now.";
}

let modelLookup: Promise<string> | null = null;
let modelLookupAt = 0;
let discoveredModelCache: { url: string; model: string } | null = null;

function configuredModelName(): string {
  return getAiConfig().chatModel;
}

/** Use the configured model, or explicitly discover when AI_AUTO_DISCOVER_MODEL=true. */
export function ensureGatewayModel(): Promise<string> {
  const cfg = getAiConfig();
  if (cfg.chatModel) return Promise.resolve(cfg.chatModel);
  if (!cfg.autoDiscoverModel) return Promise.resolve("");
  if (discoveredModelCache && discoveredModelCache.url === cfg.apiUrl && Date.now() - modelLookupAt <= 30_000) {
    return Promise.resolve(discoveredModelCache.model);
  }
  if (!modelLookup || Date.now() - modelLookupAt > 30_000) {
    modelLookupAt = Date.now();
    modelLookup = discoverGatewayModel();
  }
  return modelLookup;
}

async function readJson(url: string): Promise<{ status: number; body: any } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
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
  const base = gatewayBase();
  if (!base) return "";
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
  const chosen = names[0] || "";
  if (chosen) {
    discoveredModelCache = { url: base, model: chosen };
  }
  return chosen;
}

/** Log gateway reachability without the API key. */
export async function logGatewayStatus(log?: { info?: Function; warn?: Function }): Promise<void> {
  const cfg = getAiConfig();
  const base = cfg.apiUrl;
  const hasKey = Boolean(cfg.apiKey);
  if (!base) {
    log?.warn?.({}, "[ai] AI_API_URL is not set; the assistant has no AI provider configured");
    return;
  }
  const model = await ensureGatewayModel();
  const root = cfg.apiRoot;
  const platform = await readJson(`${root}/api/v1/models`);
  const health = !platform || platform.status === 404 ? await readJson(`${root}/health`) : null;
  if (platform && platform.status === 200 && !_chatProtocolCache.has(cfg.apiUrl)) {
    // Probe whether /v1/chat/completions exists or platform uses /api/v1/chat (avoids 404 latency on first turn)
    const openaiProbe = await readJson(`${root}/v1/models`).catch(() => null);
    if (!openaiProbe || openaiProbe.status === 404) {
      _chatProtocolCache.set(cfg.apiUrl, { kind: "platform_v1_chat", at: Date.now() });
    }
  }
  const probe = platform && platform.status !== 404 ? platform : health;
  if (!probe) {
    log?.warn?.({ model }, "[ai] AI gateway is configured but not reachable");
    return;
  }
  if (probe.status === 401 || probe.status === 403) {
    log?.warn?.({ status: probe.status, model }, "[ai] AI gateway rejected the API key");
    return;
  }
  log?.info?.({ status: probe.status, model, apiKey: hasKey ? "configured" : "missing" }, "[ai] AI gateway reachable");
  startTtsVoicesRefresh();
}

function clipGatewayMessage(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= 20000) return trimmed;
  return trimmed.slice(trimmed.length - 20000);
}

/** Send a chat completion to the configured AI gateway. Returns plain text. */
export async function vedaChat(
  message: string,
  opts?: { timeoutMs?: number; systemPrompt?: string; signal?: AbortSignal; maxTokens?: number; traceId?: string; think?: boolean },
): Promise<string> {
  const cfg = getAiConfig();
  const base = cfg.apiUrl;
  if (!base) {
    throw new Error("AI_API_URL is not configured");
  }

  const controller = new AbortController();
  const timeoutMs = opts?.timeoutMs ?? cfg.timeoutMs;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (opts?.signal) {
    if (opts.signal.aborted) controller.abort();
    else opts.signal.addEventListener("abort", onExternalAbort, { once: true });
  }
  const model = await ensureGatewayModel();
  const root = cfg.apiRoot;
  const userMessage = clipGatewayMessage(message);
  if (!userMessage) throw new Error("AI gateway returned an empty response");
  const completionsUrl = cfg.chatCompletionsUrl;
  const systemPrompt = (opts?.systemPrompt || "").trim();
  const spanId = newSpanId();

  const post = (url: string, body: unknown) => fetch(url, {
    method: "POST",
    headers: gatewayHeaders({ traceId: opts?.traceId, spanId }),
    body: JSON.stringify(body),
    signal: controller.signal,
  });

  try {
        const doRequest = async (): Promise<string> => {
          // Prefer the Central AI Platform chat endpoint first (fastest on the LAN gateway).
          const platformBody: Record<string, unknown> = {
            message: userMessage,
            think: opts?.think ?? cfg.think,
            num_ctx: cfg.llmContextLength,
            ...(opts?.maxTokens ? { max_tokens: Math.min(8192, Math.max(16, opts.maxTokens)) } : {}),
  };
  if (model) platformBody.model = model;
  if (systemPrompt) platformBody.system_prompt = systemPrompt;
  if (cfg.reasoningEffort) platformBody.reasoning_effort = cfg.reasoningEffort;
  let res = await post(`${root}/api/v1/chat`, platformBody);

  // Only fall back when the primary route is missing — avoid extra round-trips on success.
  if (res.status === 404 || res.status === 405) {
    if (!model) throw new Error("AI gateway does not expose a chat endpoint or a configured model");
    const messages = systemPrompt
      ? [{ role: "system", content: systemPrompt }, { role: "user", content: userMessage }]
      : [{ role: "user", content: userMessage }];
    res = await post(completionsUrl, { model, messages });
  }

    if (res.status === 404 || res.status === 405) {
      if (!model) throw new Error("AI gateway does not expose a chat endpoint or a configured model");
      res = await post(`${root}/api/chat`, {
        model,
        messages: systemPrompt
          ? [{ role: "system", content: systemPrompt }, { role: "user", content: userMessage }]
          : [{ role: "user", content: userMessage }],
        stream: false,
      });
    }

    const raw = await res.text();
    if (!res.ok) {
      const err: any = new Error(`AI gateway ${res.status}: ${raw.slice(0, 200)}`);
      err.status = res.status;
      throw err;
    }

    const text = textFromGatewayBody(raw);
    if (!text.trim()) {
      throw new Error("AI gateway returned an empty response");
    }
    return text.trim();
  };

  try {
    return await doRequest();
  } catch (firstErr: any) {
    if (controller.signal.aborted) throw firstErr;
    const status = Number(firstErr?.status || 0);
    const isTransient = !status || status >= 500 || /empty response/i.test(String(firstErr?.message || ""));
    if (!isTransient) throw firstErr;
    await new Promise((r) => setTimeout(r, 300));
    return await doRequest();
  }
} finally {
  clearTimeout(timer);
  if (opts?.signal) opts.signal.removeEventListener("abort", onExternalAbort);
}
}

const _chatProtocolCache = new Map<string, { kind: "openai_completions" | "platform_v1_chat"; at: number }>();

function extractNormalizedToolCalls(parsed: any): Array<{ id: string; name: string; arguments: string }> {
  const rawCalls =
    (Array.isArray(parsed?.choices?.[0]?.message?.tool_calls) && parsed.choices[0].message.tool_calls) ||
    (Array.isArray(parsed?.tool_calls) && parsed.tool_calls) ||
    (Array.isArray(parsed?.message?.tool_calls) && parsed.message.tool_calls) ||
    [];
  return rawCalls
    .map((tc: any, idx: number) => ({
      id: String(tc?.id || `call_${Date.now()}_${idx}`),
      name: String(tc?.function?.name || tc?.name || "").trim(),
      arguments:
        typeof (tc?.function?.arguments ?? tc?.arguments) === "string"
          ? String(tc?.function?.arguments ?? tc?.arguments)
          : JSON.stringify(tc?.function?.arguments ?? tc?.arguments ?? {}),
    }))
    .filter((tc: { name: string }) => Boolean(tc.name));
}

function parseJsonToolResponse(raw: string): { content: string; toolCalls: Array<{ id: string; name: string; arguments: string }> } {
  let parsed: any = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    return { content: textFromGatewayBody(raw), toolCalls: [] };
  }
  const content = String(
    parsed?.choices?.[0]?.message?.content ??
    parsed?.message?.content ??
    parsed?.response ??
    parsed?.content ??
    parsed?.text ??
    "",
  ).trim();
  const toolCalls = extractNormalizedToolCalls(parsed);
  return { content, toolCalls };
}

/**
 * Stream or execute a chat turn with native tools against the configured AI API.
 * Supports OpenAI-compatible /v1/chat/completions (streaming + tools) as well as
 * structured platform endpoints such as /api/v1/chat (native tools + messages).
 */
export async function vedaChatWithToolsStream(opts: {
  messages: Array<Record<string, any>>;
  tools?: Array<Record<string, any>>;
  signal?: AbortSignal;
  timeoutMs?: number;
  traceId?: string;
  think?: boolean;
  onToken?: (delta: string) => void;
}): Promise<{
  content: string;
  toolCalls: Array<{ id: string; name: string; arguments: string }>;
  usedGatewayFallback?: boolean;
  respondingModel?: string | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  ollama?: OllamaNativeMetrics | null;
  gatewayMs?: number;
  ttftMs?: number | null;
}> {
  const cfg = getAiConfig();
  if (!cfg.apiUrl) throw new Error("AI_API_URL is not configured");
  const model = await ensureGatewayModel();
  if (!model) throw new Error("AI_MODEL is not configured");

  const t0 = performance.now();
  let ttftMs: number | null = null;
  const spanId = newSpanId();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? cfg.timeoutMs);
  const onParentAbort = () => controller.abort();
  if (opts.signal) {
    if (opts.signal.aborted) controller.abort();
    else opts.signal.addEventListener("abort", onParentAbort, { once: true });
  }

  try {
    const cached = _chatProtocolCache.get(cfg.apiUrl);
    const preferPlatformChat = Boolean(cached && Date.now() - cached.at < 86_400_000 && cached.kind === "platform_v1_chat");
    const useStreaming = cfg.supportsStreaming && !preferPlatformChat;

    let res: globalThis.Response | null = null;
    if (!preferPlatformChat) {
      const payload: Record<string, any> = {
        model,
        messages: opts.messages,
        stream: useStreaming,
      };
      if (cfg.maxTokens) payload.max_tokens = cfg.maxTokens;
      if (cfg.supportsTools && opts.tools && opts.tools.length > 0) {
        payload.tools = opts.tools;
        payload.tool_choice = "auto";
      }
      res = await fetch(cfg.chatCompletionsUrl, {
        method: "POST",
        headers: gatewayHeaders({ traceId: opts.traceId, spanId }),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    }

    if (!res || res.status === 404 || res.status === 405) {
      _chatProtocolCache.set(cfg.apiUrl, { kind: "platform_v1_chat", at: Date.now() });
      const platformPayload: Record<string, any> = {
        model,
        messages: opts.messages.slice(-80),
        think: opts.think ?? cfg.think,
        num_ctx: cfg.llmContextLength,
        timeout_sec: Math.min(600, Math.max(5, Math.ceil((opts.timeoutMs ?? cfg.timeoutMs) / 1000))),
      };
      if (cfg.reasoningEffort) platformPayload.reasoning_effort = cfg.reasoningEffort;
      if (cfg.maxTokens) platformPayload.max_tokens = Math.min(8192, Math.max(16, cfg.maxTokens));
      if (cfg.supportsTools && opts.tools && opts.tools.length > 0) {
        platformPayload.tools = opts.tools.slice(0, 128);
      }

      const pRes = await fetch(`${cfg.apiRoot}/api/v1/chat`, {
        method: "POST",
        headers: gatewayHeaders({ traceId: opts.traceId, spanId }),
        body: JSON.stringify(platformPayload),
        signal: controller.signal,
      });
      const raw = await pRes.text();
      const gatewayMs = Number((performance.now() - t0).toFixed(2));
      if (!pRes.ok) {
        const err: any = new Error(`AI provider ${pRes.status}: ${raw.slice(0, 200)}`);
        err.status = pRes.status;
        throw err;
      }
      let parsedJson: any = null;
      try { parsedJson = raw ? JSON.parse(raw) : null; } catch {}
      const parsed = parseJsonToolResponse(raw);
      const ollama = extractOllamaNativeMetrics(parsedJson);
      if (parsed.content && opts.onToken && parsed.toolCalls.length === 0) {
        ttftMs = gatewayMs;
        opts.onToken(parsed.content);
      }
      return {
        content: parsed.content,
        toolCalls: parsed.toolCalls,
        usedGatewayFallback: true,
        respondingModel: typeof parsedJson?.model === "string" ? parsedJson.model : model,
        promptTokens: typeof parsedJson?.usage?.prompt_tokens === "number" ? parsedJson.usage.prompt_tokens : (ollama?.promptEvalCount ?? null),
        completionTokens: typeof parsedJson?.usage?.completion_tokens === "number" ? parsedJson.usage.completion_tokens : (ollama?.evalCount ?? null),
        ollama,
        gatewayMs,
        ttftMs,
      };
    }

    _chatProtocolCache.set(cfg.apiUrl, { kind: "openai_completions", at: Date.now() });

    if (!res.ok) {
      const rawErr = await res.text().catch(() => "");
      const err: any = new Error(`AI provider ${res.status}: ${rawErr.slice(0, 200)}`);
      err.status = res.status;
      throw err;
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!useStreaming || !contentType.includes("text/event-stream") || !res.body) {
      const raw = await res.text();
      const gatewayMs = Number((performance.now() - t0).toFixed(2));
      let parsedJson: any = null;
      try { parsedJson = raw ? JSON.parse(raw) : null; } catch {}
      const parsed = parseJsonToolResponse(raw);
      const ollama = extractOllamaNativeMetrics(parsedJson);
      if (parsed.content && opts.onToken && parsed.toolCalls.length === 0) {
        ttftMs = gatewayMs;
        opts.onToken(parsed.content);
      }
      return {
        content: parsed.content,
        toolCalls: parsed.toolCalls,
        respondingModel: typeof parsedJson?.model === "string" ? parsedJson.model : model,
        promptTokens: typeof parsedJson?.usage?.prompt_tokens === "number" ? parsedJson.usage.prompt_tokens : (ollama?.promptEvalCount ?? null),
        completionTokens: typeof parsedJson?.usage?.completion_tokens === "number" ? parsedJson.usage.completion_tokens : (ollama?.evalCount ?? null),
        ollama,
        gatewayMs,
        ttftMs,
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullContent = "";
    let respondingModel: string | null = model;
    let promptTokens: number | null = null;
    let completionTokens: number | null = null;
    const toolMap = new Map<number, { id: string; name: string; arguments: string }>();

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith("data:")) continue;
        const dataStr = trimmed.slice(5).trim();
        if (dataStr === "[DONE]") continue;
        let chunk: any = null;
        try {
          chunk = JSON.parse(dataStr);
        } catch {
          continue;
        }
        if (typeof chunk?.model === "string") respondingModel = chunk.model;
        if (typeof chunk?.usage?.prompt_tokens === "number") promptTokens = chunk.usage.prompt_tokens;
        if (typeof chunk?.usage?.completion_tokens === "number") completionTokens = chunk.usage.completion_tokens;
        const delta = chunk?.choices?.[0]?.delta;
        if (!delta) continue;
        if (typeof delta.content === "string" && delta.content.length > 0) {
          if (ttftMs == null) ttftMs = Number((performance.now() - t0).toFixed(2));
          fullContent += delta.content;
          if (opts.onToken && toolMap.size === 0) {
            opts.onToken(delta.content);
          }
        }
        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = Number(tc.index ?? 0);
            const cur = toolMap.get(idx) || {
              id: String(tc.id || `call_${Date.now()}_${idx}`),
              name: "",
              arguments: "",
            };
            if (tc.id) cur.id = String(tc.id);
            if (tc.function?.name) cur.name += String(tc.function.name);
            if (typeof tc.function?.arguments === "string") cur.arguments += tc.function.arguments;
            toolMap.set(idx, cur);
          }
        }
      }
    }

    const gatewayMs = Number((performance.now() - t0).toFixed(2));
    const toolCalls = Array.from(toolMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v)
      .filter((tc) => Boolean(tc.name));
    return {
      content: fullContent.trim(),
      toolCalls,
      respondingModel,
      promptTokens,
      completionTokens,
      ollama: null,
      gatewayMs,
      ttftMs,
    };
  } finally {
    clearTimeout(timer);
    if (opts.signal) opts.signal.removeEventListener("abort", onParentAbort);
  }
}

export const ERP_STT_BIAS_PROMPT =
  "BizOne ERP assistant: payroll, IR8A, CPF, GST F5, fixed assets, project codes, invoices, quotations, purchase orders, sales orders, delivery orders, employees, vendors, customers, active, on hold, resigned, terminated, male, female.";

/** Speech to text on the configured gateway: POST /api/v1/stt/transcribe (or /v1/audio/transcriptions). */
export async function vedaTranscribe(
  audio: Buffer,
  filename = "audio.webm",
  opts?: { prompt?: string; language?: string; signal?: AbortSignal; traceId?: string },
): Promise<string> {
  const cfg = getAiConfig();
  const base = cfg.apiUrl;
  if (!base) throw new Error("AI_API_URL is not configured");
  const root = cfg.apiRoot;
  const engine = cfg.sttModel;
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)]), filename);
  if (engine) {
    form.append("engine", engine);
    form.append("model", engine);
  }
  const biasPrompt = String(opts?.prompt || process.env.AI_STT_PROMPT || ERP_STT_BIAS_PROMPT).trim();
  if (biasPrompt) {
    form.append("prompt", biasPrompt);
  }
  if (opts?.language) {
    form.append("language", String(opts.language).split("-")[0]);
  }
  const headers = gatewayHeaders({ traceId: opts?.traceId, spanId: newSpanId() });
  delete headers["Content-Type"];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(cfg.timeoutMs, 60_000));
  const onParentAbort = () => controller.abort();
  if (opts?.signal) {
    if (opts.signal.aborted) controller.abort();
    else opts.signal.addEventListener("abort", onParentAbort, { once: true });
  }
  try {
    let res = await fetch(`${root}/api/v1/stt/transcribe`, {
      method: "POST",
      headers,
      body: form,
      signal: controller.signal,
    });
    if (res.status === 404 || res.status === 405) {
      if (!engine) {
        throw new Error("AI_STT_MODEL (or VEDA_STT_ENGINE) must be configured for speech transcription.");
      }
      res = await fetch(`${root}/v1/audio/transcriptions`, {
        method: "POST",
        headers,
        body: form,
        signal: controller.signal,
      });
    }
    const raw = await res.text();
    if (!res.ok) throw new Error(publicAiError(new Error(`AI gateway ${res.status}`)));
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
    if (opts?.signal) opts.signal.removeEventListener("abort", onParentAbort);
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
const TTS_CIRCUIT_FAILS = 5;
const TTS_CIRCUIT_WINDOW_MS = 30_000;
const TTS_CIRCUIT_COOLDOWN_MS = 15_000;

function logBreaker(from: BreakerState, to: BreakerState, reason: string) {
  console.warn("[ai-agent-gateway][tts][breaker]", { from, to, reason, openUntil: ttsCircuitOpenUntil || null });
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
  available: boolean;
};

let voicesCache: TtsVoiceInfo[] = [];
let voicesCacheAt = 0;
let voicesRefreshTimer: ReturnType<typeof setInterval> | null = null;
const VOICES_TTL_MS = 60_000;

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
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      console.warn("[ai-agent-gateway][tts] voices refresh failed", { status: res.status });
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
        // Gateway only_available=true still returns available:false rows — require true
        available: row.available === true,
      }))
      .filter((v: TtsVoiceInfo) => v.voiceId);
    voicesCacheAt = Date.now();
    console.info("[ai-agent-gateway][tts] voices cached", {
      total: voicesCache.length,
      available: voicesCache.filter((v) => v.available).length,
      engines: [...new Set(voicesCache.filter((v) => v.available).map((v) => v.engine))],
    });
  } catch (e) {
    console.warn("[ai-agent-gateway][tts] voices refresh error", sanitizeGatewayError(e));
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
    // ("en-US-male" → a working male English voice), before any voice of the language.
    const gender = /-female$/i.test(requested) ? "female" : /-male$/i.test(requested) ? "male" : "";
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
  opts?: { signal?: AbortSignal; traceId?: string },
): Promise<VedaSpeakResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onParentAbort = () => controller.abort();
  if (opts?.signal) {
    if (opts.signal.aborted) controller.abort();
    else opts.signal.addEventListener("abort", onParentAbort, { once: true });
  }
  const t0 = Date.now();
  const body: Record<string, string> = { text: payload.text, language: payload.language };
  if (payload.voice) body.voice = payload.voice;
  try {
    const res = await fetch(`${root}/api/v1/tts/synthesize`, {
      method: "POST",
      headers: gatewayHeaders({ traceId: opts?.traceId, spanId: newSpanId() }),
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
      console.warn("[ai-agent-gateway][tts]", {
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
    console.info("[ai-agent-gateway][tts]", {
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
    console.warn("[ai-agent-gateway][tts]", {
      requestId,
      reason,
      upstreamStatus: null,
      latencyMs: Date.now() - t0,
      languageSent: payload.language,
      voiceSent: payload.voice || null,
      detail: sanitizeGatewayError(e),
    });
    throw new VedaSpeakError(aborted ? "UPSTREAM_TIMEOUT" : "NETWORK", aborted ? "Gateway TTS timeout" : sanitizeGatewayError(e), {
      retryable: !opts?.signal?.aborted,
      requestId,
      detail: sanitizeGatewayError(e),
      reason,
    });
  } finally {
    clearTimeout(timer);
    if (opts?.signal) opts.signal.removeEventListener("abort", onParentAbort);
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
    await synthesizeOnce(root, payload, 8_000, requestId);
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
  opts?: { voice?: string; language?: string; timeoutMs?: number; requestId?: string; signal?: AbortSignal; traceId?: string },
): Promise<VedaSpeakResult> {
  const requestId = opts?.requestId || `tts-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const base = gatewayBase();
  if (!base) {
    throw new VedaSpeakError("NOT_CONFIGURED", "AI_API_URL is not configured", {
      requestId,
      reason: "network",
      retryable: false,
    });
  }

  const state = getTtsBreakerState();
  const root = base.replace(/\/v1$/i, "");
  if (state === "open") {
    console.warn("[ai-agent-gateway][tts]", { requestId, reason: "circuit_open", upstreamStatus: null });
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

  const cfg = getAiConfig();
  const language = mapLanguageCode(opts?.language || cfg.language || "en");
  const voice = selectAvailableVoice(language, opts?.voice || cfg.ttsVoice || undefined);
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
  const timeoutMs = opts?.timeoutMs ?? 6_500;

  let retries = 0;
  try {
    try {
      const result = await synthesizeOnce(root, payload, timeoutMs, requestId, { signal: opts?.signal, traceId: opts?.traceId });
      noteTtsSuccess();
      return { ...result, retries };
    } catch (e) {
      if (opts?.signal?.aborted) throw e;
      const err = e as VedaSpeakError;
      if (err instanceof VedaSpeakError && err.retryable) {
        retries = 1;
        await new Promise((r) => setTimeout(r, 300));
        if (opts?.signal?.aborted) throw e;
        const result = await synthesizeOnce(root, payload, timeoutMs, requestId, { signal: opts?.signal, traceId: opts?.traceId });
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
    const r = await synthesizeOnce(root, payload, 8_000, requestId);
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
