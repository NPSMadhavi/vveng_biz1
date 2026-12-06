/**
 * Private REST client for the external Python AI Agent Engine.
 * Communicates over localhost (same server) or Tailscale (remote server) with X-API-Key.
 */

export type AgentEngineToolCall = {
  id?: string;
  name?: string;
  arguments?: unknown;
  function?: { name: string; arguments?: unknown };
};

export type AgentEngineResult = {
  request_id: string;
  session_id: string;
  response: string;
  model: string;
  tools_used: Array<{ step: number; tool: string; result: unknown }>;
  tool_calls?: AgentEngineToolCall[];
  usage: { llm_calls: number; llm_latency_sec: number; total_latency_sec: number };
};

export class AgentEngineError extends Error {
  status?: number;
  code: "config" | "auth" | "rate_limit" | "timeout" | "empty" | "http" | "network";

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
  const n = Number(process.env.AGENT_ENGINE_TIMEOUT_MS || 60_000);
  return Number.isFinite(n) && n >= 5_000 ? Math.min(n, 180_000) : 60_000;
}

export async function runAgentEngine(params: {
  message: string;
  systemPrompt?: string;
  history?: Array<{ role: string; content: string }>;
  sessionId?: string;
  requestId?: string;
  liveContext?: Record<string, unknown>;
  tools?: any[];
  timeoutMs?: number;
}): Promise<AgentEngineResult> {
  const baseUrl = (process.env.AGENT_ENGINE_URL || "").trim().replace(/\/$/, "");
  const apiKey = (process.env.AGENT_ENGINE_API_KEY || "").trim();
  if (!baseUrl || !apiKey) {
    throw new AgentEngineError("AGENT_ENGINE_URL or AGENT_ENGINE_API_KEY is not configured", "config");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? defaultTimeoutMs());

  try {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/api/v1/agent/run`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-API-Key": apiKey,
        },
        body: JSON.stringify({
          message: params.message,
          system_prompt: params.systemPrompt,
          history: params.history ?? [],
          session_id: params.sessionId,
          request_id: params.requestId,
          ...(params.liveContext ? { live_context: params.liveContext } : {}),
          ...(params.tools ? { tools: params.tools } : {}),
        }),
        signal: controller.signal,
      });
    } catch (e: any) {
      if (e?.name === "AbortError") {
        throw new AgentEngineError("Agent Engine request timed out", "timeout");
      }
      throw new AgentEngineError(`Agent Engine network error: ${String(e?.message || e).slice(0, 160)}`, "network");
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      const code =
        res.status === 401 || res.status === 403 ? "auth"
          : res.status === 429 ? "rate_limit"
            : "http";
      throw new AgentEngineError(
        `Agent Engine HTTP ${res.status}: ${detail.slice(0, 200)}`,
        code,
        res.status,
      );
    }

    const data = (await res.json()) as AgentEngineResult;
    const hasToolCalls = Array.isArray(data?.tool_calls) && data.tool_calls.length > 0;
    if ((!data?.response || !String(data.response).trim()) && !hasToolCalls) {
      throw new AgentEngineError("Agent Engine returned an empty response", "empty");
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}
