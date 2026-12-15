/**
 * Private REST client for the external Python AI Agent Engine (v2 runs: the model plans and acts).
 * Communicates over localhost (same server) or Tailscale (remote server) with X-API-Key.
 */
import { getVedaRuntimeConfig } from "./ai-agent-config.js";

export class AgentEngineError extends Error {
  status?: number;
  code: "config" | "auth" | "rate_limit" | "timeout" | "empty" | "http" | "network" | "cancelled";

  constructor(
    message: string,
    code: AgentEngineError["code"],
    status?: number,
  ) {
    super(message);
    this.name = "AgentEngineError";
    this.code = code;
    this.status = status;
  }
}

export function isAgentEngineConfigured(): boolean {
  return Boolean(
    (process.env.AGENT_ENGINE_URL || "").trim() &&
    (process.env.AGENT_ENGINE_API_KEY || "").trim()
  );
}

function defaultTimeoutMs(): number {
  const cfg = getVedaRuntimeConfig().engine || {};
  const fallback = Number(cfg.defaultTimeoutMs || 60_000);
  const min = Number(cfg.minTimeoutMs || 5_000);
  const max = Number(cfg.maxTimeoutMs || 180_000);
  const n = Number(process.env.AGENT_ENGINE_TIMEOUT_MS || fallback);
  return Number.isFinite(n) && n >= min ? Math.min(n, max) : fallback;
}

export type AgentRunStatus =
  | "completed" | "partial" | "failed"
  | "awaiting_tool_execution" | "awaiting_approval" | "awaiting_input";

export type AgentRunView = {
  run_id: string;
  request_id?: string;
  session_id: string;
  status: AgentRunStatus;
  model?: string;
  response?: string;
  question?: string;
  pending_id?: string;
  tool_calls?: Array<{ id: string; name: string; arguments: Record<string, unknown>; approved?: boolean }>;
  approval_for?: Array<{ name: string; arguments: Record<string, unknown> }>;
  tools_used?: Array<{ tool: string; ok: boolean }>;
  verification?: Record<string, unknown>;
  usage?: Record<string, number>;
};

/** 409 from continue: the step was already applied (a retry); `view` is where the run is now. */
export class AgentRunConflict extends Error {
  view: AgentRunView;
  constructor(view: AgentRunView) {
    super("Agent run is not waiting for that step");
    this.name = "AgentRunConflict";
    this.view = view;
  }
}

/**
 * signal: the user's request was cancelled (they talked over her, or the browser left). The HTTP
 * call to the engine is closed at once, so the engine can stop its model instead of generating on.
 */
async function enginePost(path: string, body: unknown, timeoutMs?: number, signal?: AbortSignal): Promise<AgentRunView> {
  const baseUrl = (process.env.AGENT_ENGINE_URL || "").trim().replace(/\/$/, "");
  const apiKey = (process.env.AGENT_ENGINE_API_KEY || "").trim();
  if (!baseUrl || !apiKey) {
    throw new AgentEngineError("AGENT_ENGINE_URL or AGENT_ENGINE_API_KEY is not configured", "config");
  }
  if (signal?.aborted) throw new AgentEngineError("Agent Engine request cancelled by the user", "cancelled");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs ?? defaultTimeoutMs());
  const onCancel = () => controller.abort();
  signal?.addEventListener("abort", onCancel, { once: true });
  try {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", "X-API-Key": apiKey },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (e: any) {
      if (signal?.aborted) throw new AgentEngineError("Agent Engine request cancelled by the user", "cancelled");
      if (e?.name === "AbortError") throw new AgentEngineError("Agent Engine request timed out", "timeout");
      throw new AgentEngineError(`Agent Engine network error: ${String(e?.message || e).slice(0, 160)}`, "network");
    }
    if (res.status === 409) throw new AgentRunConflict((await res.json()) as AgentRunView);
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      const code = res.status === 401 || res.status === 403 ? "auth" : res.status === 429 ? "rate_limit" : "http";
      throw new AgentEngineError(`Agent Engine HTTP ${res.status}: ${detail.slice(0, 200)}`, code, res.status);
    }
    const view = (await res.json()) as AgentRunView;
    if (!view?.run_id || !view.status) throw new AgentEngineError("Agent Engine returned an invalid run", "empty");
    return view;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onCancel);
  }
}

/**
 * A failure worth one more try: the request did not get through, or the engine answered with a
 * server error. Not a timeout (the model was busy; trying again only doubles the wait), not
 * cancelled, not a refused key.
 */
export function isTransientEngineError(e: unknown): boolean {
  if (!(e instanceof AgentEngineError)) return false;
  if (e.code === "network" || e.code === "empty" || e.code === "rate_limit") return true;
  // 504: the engine's model step ran out of time. Asking again only queues behind the same busy GPU.
  return e.code === "http" && typeof e.status === "number" && e.status >= 500 && e.status !== 504;
}

/**
 * Start a run. Nothing has run yet, so a failed start is tried once more after a short pause: a
 * dropped connection to the GPU server used to end the turn with "I can't reach the AI right now".
 * The same request id goes again; if the engine already has the run (409), that run is used.
 */
export async function createAgentRun(params: Parameters<typeof createAgentRunOnce>[0] & { retryDelayMs?: number }): Promise<AgentRunView> {
  try {
    return await createAgentRunOnce(params);
  } catch (e) {
    if (e instanceof AgentRunConflict) return e.view;
    if (!isTransientEngineError(e) || params.signal?.aborted) throw e;
    await new Promise((r) => setTimeout(r, params.retryDelayMs ?? 1000));
    if (params.signal?.aborted) throw new AgentEngineError("Agent Engine request cancelled by the user", "cancelled");
    try {
      return await createAgentRunOnce(params);
    } catch (e2) {
      if (e2 instanceof AgentRunConflict) return e2.view;
      throw e2;
    }
  }
}

function createAgentRunOnce(params: {
  owner: string;
  message: string;
  /** Instructions that stay the same from request to request (the engine's model server caches them). */
  systemPrompt?: string;
  /** What is true for this request only: screen, open form, memory, today. */
  context?: string;
  history?: Array<{ role: string; content: string }>;
  sessionId?: string;
  requestId?: string;
  liveContext?: Record<string, unknown>;
  tools?: any[];
  /** The company's own name for its assistant (Settings > AI Assistant). */
  agentName?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<AgentRunView> {
  return enginePost("/api/v2/agent/runs", {
    owner: params.owner,
    message: params.message,
    system_prompt: params.systemPrompt,
    ...(params.context ? { context: params.context } : {}),
    history: params.history ?? [],
    session_id: params.sessionId,
    request_id: params.requestId,
    ...(params.liveContext ? { live_context: params.liveContext } : {}),
    ...(params.tools ? { tools: params.tools } : {}),
    ...(params.agentName ? { agent_name: params.agentName.slice(0, 40) } : {}),
  }, params.timeoutMs, params.signal);
}

export function continueAgentRun(runId: string, params: {
  owner: string;
  pendingId: string;
  toolResults?: Array<{ id: string; ok?: boolean; content: unknown }>;
  approved?: boolean;
  userInput?: string;
  requestId?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<AgentRunView> {
  return enginePost(`/api/v2/agent/runs/${encodeURIComponent(runId)}/continue`, {
    owner: params.owner,
    pending_id: params.pendingId,
    ...(params.toolResults ? { tool_results: params.toolResults } : {}),
    ...(params.approved !== undefined ? { approved: params.approved } : {}),
    ...(params.userInput !== undefined ? { user_input: params.userInput } : {}),
    request_id: params.requestId,
  }, params.timeoutMs, params.signal);
}
