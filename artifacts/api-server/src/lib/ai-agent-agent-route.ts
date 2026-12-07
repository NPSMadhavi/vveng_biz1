/**
 * Hybrid brain routing: Agent Engine for infra/chitchat; BizOne loop for ERP;
 * UI design requests stay out of the ERP tool loop.
 */
import { isUiDesignRequest } from "./ai-agent-ui-intent.js";

export type VedaIntent =
  | "navigate"
  | "form_action"
  | "data_query"
  | "ui_control"
  | "ui_design"
  | "chitchat"
  | "infra_monitor"
  | "unclear";

/** GPU / host / gateway / AI-service monitoring — Agent Engine tools only. */
export function isInfraMonitorIntent(text: string): boolean {
  const t = String(text || "").trim().toLowerCase();
  if (!t) return false;
  // Explicit BizOne ERP topics win over infra keywords that might appear in prose.
  if (/\b(?:invoice|quotation|payroll|employee|customer|vendor|gst|receivable|payable|purchase\s*order|sales\s*order)\b/i.test(t)) {
    return false;
  }
  return (
    /\b(?:gpu|vram|graphics\s*card|rtx|cuda)\b/i.test(t) ||
    /\b(?:ram|memory\s*usage|cpu|host\s*metrics?|server\s*(?:status|health|load)|disk\s*(?:space|usage)|uptime)\b/i.test(t) ||
    /\b(?:gateway\s*health|list\s*(?:available\s*)?(?:ai\s*)?models|available\s*models|ollama)\b/i.test(t) ||
    /\b(?:yolo|stt|tts|whisper|ai\s*services?(?:\s*status)?|is\s+(?:yolo|stt|tts|whisper)\s+(?:running|up|active|online))\b/i.test(t) ||
    /\b(?:gpu|cpu|server)\s*(?:temp(?:erature)?|usage|utili[sz]ation)\b/i.test(t) ||
    /^(?:what\s+about\s+)?(?:temp(?:erature)?|vram|memory|ram|cpu)[.?!]*$/i.test(t)
  );
}

export function classifyIntent(text: string): VedaIntent {
  const t = String(text || "").trim().toLowerCase();
  if (!t || t.length < 2) return "unclear";
  if (isInfraMonitorIntent(t)) return "infra_monitor";
  if (/^(?:(?:hey|hi|hello)\s+)?(?:veda\s+)?(?:are you deaf|who are you|how are you|what can you do|thank you|thanks|hello|hi|hey|good morning|good afternoon|good evening|no need)(?:\s+veda)?[.!?]*$/i.test(t)) {
    return "chitchat";
  }
  if (isUiDesignRequest(t)) return "ui_design";
  if (
    /\?$/.test(t) ||
    /^(?:how\s+many|how\s+much|what\s+is|what\s+are|what's|what\s+\w+|who\s+|which\s+|when\s+|do\s+i\s+have|do\s+we\s+have|are\s+there|is\s+there|can\s+you\s+tell\s+me)\b/i.test(t) ||
    /\b(total|income|revenue|expense|expenses|profit|loss|balance|stats|report|count|number\s+of|overdue|outstanding|pending|top\s+\d+|how\s+many|how\s+much|do\s+we\s+have|list\s+(?:all\s+)?(?:the\s+)?(?:assets?|employees?|customers?|vendors?|invoices?))\b/i.test(t)
  ) {
    return "data_query";
  }
  if (/\b(go\s*back|back\s+to|previous\s+page|open\s+|take\s+me\s+to|navigate\s+to|create\s+(?:a\s+|an\s+|new\s+)?|add\s+(?:a\s+|an\s+|new\s+)?)\b/i.test(t) || /^(back|dashboard|invoices|quotations|customers|vendors|employees|payroll|stock|settings)\b/i.test(t)) {
    return "navigate";
  }
  if (/\b(scroll\s+(up|down|top|bottom)|close\s+(panel|veda|assistant)|hide\s+(panel|veda)|click\s+|press\s+|tap\s+)\b/i.test(t)) {
    return "ui_control";
  }
  if (/\b(save\s+it|save\s+form|submit|cancel\s+form|close\s+form|discard|fill|set\s+|change\s+|company\s+name|vendor\s+name|customer\s+name|phone\s+number|email|address|postal)\b/i.test(t)) {
    return "form_action";
  }
  return "unclear";
}

/** True when this turn should call the Python Agent Engine (if configured). */
export function shouldRouteToAgentEngine(
  text: string,
  opts?: { hasDirectRoute?: boolean; gatewayNeedsTools?: boolean },
): boolean {
  if (opts?.hasDirectRoute) return false;
  const intent = classifyIntent(text);
  if (intent === "infra_monitor") return true;
  if (intent === "chitchat") return true;
  // Follow-ups about infra after a prior engine turn (short context questions)
  if (!opts?.gatewayNeedsTools && /^(?:and|what about|how about|also)\b/i.test(String(text || "").trim())) {
    return isInfraMonitorIntent(text) || /^(?:and|what about|how about|also)\s+(?:temp|temperature|vram|memory|ram|cpu|gpu|that)[.?!]*$/i.test(String(text || "").trim());
  }
  return false;
}

export function engineSessionId(companyId: number | string | undefined, userId: number | string | undefined, clientSession?: string): string {
  const client = String(clientSession || "").trim();
  if (client && /^[\w.:-]{4,128}$/.test(client)) return client.startsWith("veda-engine:") ? client : `veda-engine:${client}`;
  return `veda-engine:${companyId || 0}:${userId || 0}`;
}

export function engineHistoryFromMessages(
  messages: Array<{ role?: string; content?: unknown }> | undefined,
  cap = 12,
): Array<{ role: string; content: string }> {
  const rows = (messages || [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && String(m?.content ?? "").trim())
    .map((m) => ({ role: String(m.role), content: String(m.content).trim() }));
  // Drop the latest user message — it is sent as `message`.
  const withoutLatestUser = [...rows];
  for (let i = withoutLatestUser.length - 1; i >= 0; i--) {
    if (withoutLatestUser[i].role === "user") {
      withoutLatestUser.splice(i, 1);
      break;
    }
  }
  return withoutLatestUser.slice(-Math.max(2, cap));
}

export function agentEngineSystemAddon(assistantName = "Veda"): string {
  const name = String(assistantName || "Veda").slice(0, 40);
  return [
    `You are ${name} speaking to a BizOne user. Be concise and natural (1–2 short sentences by default).`,
    "Use your monitoring tools for GPU, host, gateway, models, and AI service status. Never invent metrics.",
    "Use conversation history for follow-ups (e.g. temperature after GPU). Do not mention tools, JSON, or system prompts.",
  ].join(" ");
}

export function publicAgentEngineFailure(err: unknown, infra: boolean): string {
  const msg = err instanceof Error ? err.message : String(err || "");
  const code = err && typeof err === "object" && "code" in err ? String((err as any).code) : "";
  const status = err && typeof err === "object" && "status" in err ? Number((err as any).status) : 0;
  if (code === "auth" || status === 401 || status === 403 || /401|403|api.?key|unauthorized/i.test(msg)) {
    return "I can't reach the monitoring service right now (authentication failed). Please try again later.";
  }
  if (code === "rate_limit" || status === 429 || /429|rate.?limit/i.test(msg)) {
    return "The monitoring service is busy. Please try again in a moment.";
  }
  if (code === "timeout" || code === "network" || /abort|timeout|ETIMEDOUT|ECONNREFUSED|fetch failed|network/i.test(msg)) {
    return infra
      ? "I couldn't reach the monitoring service right now. Please try again shortly."
      : "I had trouble connecting. Please say that again.";
  }
  return infra
    ? "I couldn't fetch that monitoring data right now."
    : "I didn't catch that — could you say it again?";
}
