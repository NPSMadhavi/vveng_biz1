/**
 * Permanent high-resolution monotonic performance instrumentation for the BizOne AI agent.
 * Uses performance.now() for span durations, propagates traceId/spanId across layers,
 * converts Ollama nanosecond telemetry accurately when present, and never invents unavailable metrics.
 */
import crypto from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getAiConfig } from "./ai-config.js";

export interface OllamaNativeMetrics {
  totalDurationMs: number | null;
  loadDurationMs: number | null;
  promptEvalCount: number | null;
  promptEvalDurationMs: number | null;
  promptEvalCachedCount: number | null;
  evalCount: number | null;
  evalDurationMs: number | null;
  tokensPerSec: number | null;
  queueDurationMs: number | null;
}

export interface StageSpanRecord {
  spanId: string;
  stage: string;
  startedAtMs: number;
  durationMs: number;
  ok: boolean;
  meta?: Record<string, unknown>;
}

export interface AgentTurnTrace {
  traceId: string;
  requestId: string;
  companyId: number;
  userId: number;
  route: string;
  configuredModel: string;
  respondingModel: string | null;
  sttEngine: string | null;
  startedAtIso: string;
  status: "ok" | "error" | "cancelled" | "timeout";
  stages: {
    authMs: number | null;
    authzMs: number | null;
    tenantInitMs: number | null;
    memoryMs: number | null;
    historyMs: number | null;
    screenContextMs: number | null;
    taskContextMs: number | null;
    promptBuildMs: number | null;
    toolSchemaMs: number | null;
    gatewayPrepMs: number | null;
    gatewayChatMs: number | null;
    agentEngineMs: number | null;
    ttftMs: number | null;
    firstContentMs: number | null;
    toolExecMs: number | null;
    dbQueryMs: number | null;
    uiAckMs: number | null;
    verifyMs: number | null;
    finalSummaryMs: number | null;
    totalMs: number;
  };
  spans: StageSpanRecord[];
  counts: {
    modelCalls: number;
    toolCalls: number;
    promptTokens: number | null;
    completionTokens: number | null;
  };
  ollama: OllamaNativeMetrics | null;
  voiceClientMetrics?: Record<string, unknown> | null;
  errorCode?: string;
}

export interface DiagnosticsSnapshot {
  configuredModel: string;
  respondingModel: string | null;
  sttEngine: string | null;
  gatewayConfigured: boolean;
  agentEngineConfigured: boolean;
  activeRequests: number;
  queuedRequests: number | null;
  cancelledCount: number;
  timeoutCount: number;
  totalTurns: number;
  totalModelCalls: number;
  totalToolCalls: number;
  ttsSpeakCount: number;
  ttsMedianMs: number | null;
  sttTranscribeCount: number;
  sttMedianMs: number | null;
  completenessCheckCount: number;
  completenessMedianMs: number | null;
  lastTurn: AgentTurnTrace | null;
  summary: {
    count: number;
    avgMs: number | null;
    medianMs: number | null;
    p95Ms: number | null;
    ttftMedianMs: number | null;
    firstContentMedianMs: number | null;
    toolExecMedianMs: number | null;
    tokensPerSecMedian: number | null;
    taskVerifiedRate: number | null;
  };
  recentTraces: AgentTurnTrace[];
}

export function newTraceId(incoming?: unknown): string {
  const s = typeof incoming === "string" ? incoming.trim().slice(0, 64) : "";
  if (s && /^[a-zA-Z0-9_.:-]+$/.test(s)) return s;
  return `tr-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}`;
}

export function newSpanId(): string {
  return `sp-${crypto.randomBytes(4).toString("hex")}`;
}

function nsToMs(ns: unknown): number | null {
  if (typeof ns !== "number" || !Number.isFinite(ns) || ns < 0) return null;
  return Number((ns / 1_000_000).toFixed(3));
}

function optNum(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
  return v;
}

/**
 * Parse Ollama native nanosecond timing metrics when provided by gateway/Ollama.
 * Marks absent fields strictly as null (unavailable).
 */
export function extractOllamaNativeMetrics(payload: any): OllamaNativeMetrics | null {
  if (!payload || typeof payload !== "object") return null;
  const src = payload?.ollama && typeof payload.ollama === "object" ? payload.ollama : payload;
  const totalDurationMs = nsToMs(src.total_duration);
  const loadDurationMs = nsToMs(src.load_duration);
  const promptEvalDurationMs = nsToMs(src.prompt_eval_duration);
  const evalDurationMs = nsToMs(src.eval_duration);
  const promptEvalCount = optNum(src.prompt_eval_count) ?? optNum(payload?.usage?.prompt_tokens);
  const evalCount = optNum(src.eval_count) ?? optNum(payload?.usage?.completion_tokens);
  const promptEvalCachedCount = optNum(src.prompt_eval_cached_count);

  let tokensPerSec: number | null = null;
  if (evalCount != null && evalCount > 0 && evalDurationMs != null && evalDurationMs > 0) {
    tokensPerSec = Number((evalCount / (evalDurationMs / 1000)).toFixed(2));
  }

  let queueDurationMs: number | null = null;
  if (
    totalDurationMs != null &&
    loadDurationMs != null &&
    promptEvalDurationMs != null &&
    evalDurationMs != null
  ) {
    queueDurationMs = Number(
      Math.max(0, totalDurationMs - (loadDurationMs + promptEvalDurationMs + evalDurationMs)).toFixed(3),
    );
  }

  if (
    totalDurationMs == null &&
    loadDurationMs == null &&
    promptEvalDurationMs == null &&
    evalDurationMs == null &&
    promptEvalCount == null &&
    evalCount == null
  ) {
    return null;
  }

  return {
    totalDurationMs,
    loadDurationMs,
    promptEvalCount,
    promptEvalDurationMs,
    promptEvalCachedCount,
    evalCount,
    evalDurationMs,
    tokensPerSec,
    queueDurationMs,
  };
}

export class TurnTraceBuilder {
  readonly traceId: string;
  readonly requestId: string;
  readonly companyId: number;
  readonly userId: number;
  readonly route: string;
  readonly startMono: number;
  readonly startedAtIso: string;

  private spans: StageSpanRecord[] = [];
  private activeStarts = new Map<string, { spanId: string; t0: number }>();
  private stages: AgentTurnTrace["stages"] = {
    authMs: null,
    authzMs: null,
    tenantInitMs: null,
    memoryMs: null,
    historyMs: null,
    screenContextMs: null,
    taskContextMs: null,
    promptBuildMs: null,
    toolSchemaMs: null,
    gatewayPrepMs: null,
    gatewayChatMs: null,
    agentEngineMs: null,
    ttftMs: null,
    firstContentMs: null,
    toolExecMs: null,
    dbQueryMs: null,
    uiAckMs: null,
    verifyMs: null,
    finalSummaryMs: null,
    totalMs: 0,
  };
  private modelCalls = 0;
  private toolCalls = 0;
  private promptTokens = 0;
  private hasPromptTokens = false;
  private completionTokens = 0;
  private hasCompletionTokens = false;
  private respondingModel: string | null = null;
  private ollamaMetrics: OllamaNativeMetrics | null = null;
  private status: AgentTurnTrace["status"] = "ok";
  private errorCode: string | undefined;

  constructor(opts: { traceId: string; requestId: string; companyId: number; userId: number; route: string }) {
    this.traceId = opts.traceId;
    this.requestId = opts.requestId;
    this.companyId = opts.companyId;
    this.userId = opts.userId;
    this.route = opts.route;
    this.startMono = performance.now();
    this.startedAtIso = new Date().toISOString();
  }

  startStage(stage: string): string {
    const spanId = newSpanId();
    this.activeStarts.set(`${stage}:${spanId}`, { spanId, t0: performance.now() });
    return spanId;
  }

  endStage(
    stage: keyof AgentTurnTrace["stages"] | string,
    spanId?: string,
    ok = true,
    meta?: Record<string, unknown>,
  ): number {
    const key = spanId ? `${stage}:${spanId}` : undefined;
    const rec = key ? this.activeStarts.get(key) : undefined;
    if (key && rec) this.activeStarts.delete(key);
    const t0 = rec?.t0 ?? performance.now();
    const durationMs = Number((performance.now() - t0).toFixed(2));
    this.recordStageMs(stage, durationMs, spanId || newSpanId(), t0 - this.startMono, ok, meta);
    return durationMs;
  }

  recordStageMs(
    stage: string,
    durationMs: number,
    spanId = newSpanId(),
    offsetMs = performance.now() - this.startMono,
    ok = true,
    meta?: Record<string, unknown>,
  ): void {
    const rounded = Number(Math.max(0, durationMs).toFixed(2));
    this.spans.push({
      spanId,
      stage,
      startedAtMs: Number(Math.max(0, offsetMs).toFixed(2)),
      durationMs: rounded,
      ok,
      ...(meta ? { meta } : {}),
    });
    if (stage in this.stages && stage !== "totalMs") {
      const k = stage as Exclude<keyof AgentTurnTrace["stages"], "totalMs">;
      const prev = this.stages[k];
      if (k === "ttftMs" || k === "firstContentMs") {
        if (prev == null) this.stages[k] = rounded;
      } else {
        this.stages[k] = Number(((prev ?? 0) + rounded).toFixed(2));
      }
    }
  }

  markTtft(): void {
    if (this.stages.ttftMs == null) {
      this.stages.ttftMs = Number((performance.now() - this.startMono).toFixed(2));
    }
  }

  markFirstContent(): void {
    if (this.stages.firstContentMs == null) {
      this.stages.firstContentMs = Number((performance.now() - this.startMono).toFixed(2));
    }
  }

  recordModelCall(info: {
    durationMs: number;
    respondingModel?: string | null;
    promptTokens?: number | null;
    completionTokens?: number | null;
    ollama?: OllamaNativeMetrics | null;
  }): void {
    this.modelCalls += 1;
    this.recordStageMs("gatewayChatMs", info.durationMs);
    if (info.respondingModel) this.respondingModel = info.respondingModel;
    if (typeof info.promptTokens === "number") {
      this.promptTokens += info.promptTokens;
      this.hasPromptTokens = true;
    }
    if (typeof info.completionTokens === "number") {
      this.completionTokens += info.completionTokens;
      this.hasCompletionTokens = true;
    }
    if (info.ollama) this.ollamaMetrics = info.ollama;
  }

  recordToolCall(tool: string, durationMs: number, ok: boolean): void {
    this.toolCalls += 1;
    this.recordStageMs("toolExecMs", durationMs, newSpanId(), performance.now() - this.startMono, ok, { tool });
  }

  markStatus(status: AgentTurnTrace["status"], errorCode?: string): void {
    this.status = status;
    this.errorCode = errorCode;
  }

  finalize(): AgentTurnTrace {
    const cfg = getAiConfig();
    this.stages.totalMs = Number((performance.now() - this.startMono).toFixed(2));
    return {
      traceId: this.traceId,
      requestId: this.requestId,
      companyId: this.companyId,
      userId: this.userId,
      route: this.route,
      configuredModel: cfg.chatModel,
      respondingModel: this.respondingModel,
      sttEngine: cfg.sttModel || null,
      startedAtIso: this.startedAtIso,
      status: this.status,
      stages: { ...this.stages },
      spans: this.spans.slice(0, 60),
      counts: {
        modelCalls: this.modelCalls,
        toolCalls: this.toolCalls,
        promptTokens: this.hasPromptTokens ? this.promptTokens : null,
        completionTokens: this.hasCompletionTokens ? this.completionTokens : null,
      },
      ollama: this.ollamaMetrics,
      ...(this.errorCode ? { errorCode: this.errorCode } : {}),
    };
  }
}

const MAX_TRACES = 100;
const recentTraces: AgentTurnTrace[] = [];
const ttsTimingsMs: number[] = [];
const sttTimingsMs: number[] = [];
const completenessTimingsMs: number[] = [];
let activeRequests = 0;
let cancelledCount = 0;
let timeoutCount = 0;
let lastRespondingModel: string | null = null;
let verifiedTurns = 0;
let completedTurns = 0;

function medianOf(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return Number(s[Math.floor(s.length / 2)].toFixed(2));
}

function percentileOf(values: number[], q: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.floor((s.length - 1) * q));
  return Number(s[idx].toFixed(2));
}

export function markActiveRequestDelta(delta: 1 | -1): void {
  activeRequests = Math.max(0, activeRequests + delta);
}

export function recordCancelledRequest(): void {
  cancelledCount += 1;
}

export function recordTimeoutRequest(): void {
  timeoutCount += 1;
}

export function recordSpeechTiming(kind: "tts" | "stt" | "completeness", durationMs: number): void {
  const cfg = getAiConfig();
  if (!cfg.performanceEnabled) return;
  const arr = kind === "tts" ? ttsTimingsMs : kind === "stt" ? sttTimingsMs : completenessTimingsMs;
  arr.push(Number(Math.max(0, durationMs).toFixed(2)));
  if (arr.length > 200) arr.shift();
}

function traceLogPath(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (path.basename(dir) === "api-server") return path.join(dir, "data", "veda-metrics", "perf-traces.ndjson");
    dir = path.dirname(dir);
  }
  return path.join(process.cwd(), "data", "veda-metrics", "perf-traces.ndjson");
}

export async function recordTurnTrace(trace: AgentTurnTrace, verified?: boolean): Promise<void> {
  const cfg = getAiConfig();
  if (!cfg.performanceEnabled) return;
  if (trace.respondingModel) lastRespondingModel = trace.respondingModel;
  if (trace.status === "ok") {
    completedTurns += 1;
    if (verified) verifiedTurns += 1;
  }
  recentTraces.push(trace);
  if (recentTraces.length > MAX_TRACES) recentTraces.shift();

  if (cfg.performanceLogging) {
    try {
      const file = traceLogPath();
      await mkdir(path.dirname(file), { recursive: true });
      await appendFile(file, `${JSON.stringify(trace)}\n`);
    } catch {
      /* non-fatal */
    }
  }
}

export function getDiagnosticsSnapshot(): DiagnosticsSnapshot {
  const cfg = getAiConfig();
  const okTraces = recentTraces.filter((t) => t.status === "ok");
  const totals = okTraces.map((t) => t.stages.totalMs);
  const ttfts = okTraces.map((t) => t.stages.ttftMs).filter((n): n is number => n != null);
  const firstContents = okTraces.map((t) => t.stages.firstContentMs).filter((n): n is number => n != null);
  const toolExecs = okTraces.map((t) => t.stages.toolExecMs).filter((n): n is number => n != null && n > 0);
  const tpsList = okTraces
    .map((t) => t.ollama?.tokensPerSec ?? null)
    .filter((n): n is number => n != null && n > 0);

  return {
    configuredModel: cfg.chatModel || "(unconfigured)",
    respondingModel: lastRespondingModel,
    sttEngine: cfg.sttModel || null,
    gatewayConfigured: Boolean(cfg.apiUrl),
    agentEngineConfigured: Boolean(cfg.agentEngineUrl),
    activeRequests,
    queuedRequests: null, // Gateway does not expose Ollama queue depth directly
    cancelledCount,
    timeoutCount,
    totalTurns: recentTraces.length,
    totalModelCalls: recentTraces.reduce((a, t) => a + t.counts.modelCalls, 0),
    totalToolCalls: recentTraces.reduce((a, t) => a + t.counts.toolCalls, 0),
    ttsSpeakCount: ttsTimingsMs.length,
    ttsMedianMs: medianOf(ttsTimingsMs),
    sttTranscribeCount: sttTimingsMs.length,
    sttMedianMs: medianOf(sttTimingsMs),
    completenessCheckCount: completenessTimingsMs.length,
    completenessMedianMs: medianOf(completenessTimingsMs),
    lastTurn: recentTraces.length ? recentTraces[recentTraces.length - 1] : null,
    summary: {
      count: totals.length,
      avgMs: totals.length ? Number((totals.reduce((a, b) => a + b, 0) / totals.length).toFixed(2)) : null,
      medianMs: medianOf(totals),
      p95Ms: percentileOf(totals, 0.95),
      ttftMedianMs: medianOf(ttfts),
      firstContentMedianMs: medianOf(firstContents),
      toolExecMedianMs: medianOf(toolExecs),
      tokensPerSecMedian: medianOf(tpsList),
      taskVerifiedRate: completedTurns > 0 ? Number((verifiedTurns / completedTurns).toFixed(3)) : null,
    },
    recentTraces: recentTraces.slice(-20),
  };
}
