import type { Response } from "express";
import { authorizeTool, type AgentAuthContext } from "./agent-rbac.js";
import { createPendingAction, type PendingActionRecord } from "./ai-agent-approvals.js";
import { createTurnState, isToolConsequential, type VedaTurnState } from "./ai-agent-goal.js";
import { setTaskPendingAction } from "./ai-agent-session-task.js";
import { filterMemoryHitsForQuery, formatMemoryHitsForPrompt, rememberTurnAsync, retrieveSimilarChunks } from "./ai-agent-memory-vectors.js";
import { observeToolResult, type ToolObservation } from "./ai-agent-observe.js";
import { verifyStructuredOutcome, type VerifyResult } from "./ai-agent-verify.js";
import { logAgentMetric } from "./ai-agent-agent-metrics.js";
import { VedaAgentRun } from "./ai-agent-agent-run.js";
import {
  buildRegistry,
  checkTurnLimit,
  duplicateCallResult,
  findTool,
  timeoutForTool,
  validateToolArgs,
  withToolTimeout,
  type OpenAiTool,
  type ToolSpec,
} from "./ai-agent-tool-registry.js";

export type OrchContext = {
  companyId: number;
  userId: number;
  sessionId?: string;
  turnId?: string;
  auth: AgentAuthContext;
  currentPath?: string;
  traceEnabled?: boolean;
};

const SENSITIVE_KEYS = new Set([
  "password",
  "token",
  "apiKey",
  "secret",
  "nric",
  "nricNumber",
  "passport",
  "passportNumber",
  "bankAccount",
]);

function sanitizeForTrace(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[nested]";
  if (Array.isArray(value)) return value.slice(0, 10).map((v) => sanitizeForTrace(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 20)) {
      out[k] = SENSITIVE_KEYS.has(k) ? "[REDACTED]" : sanitizeForTrace(v, depth + 1);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 300) return `${value.slice(0, 300)}...`;
  return value;
}

function summarizePendingAction(name: string, args: Record<string, any>): { summary: string; targetLabel: string | null } {
  const parts: string[] = [];
  let targetLabel: string | null = null;
  for (const key of ["invoiceNo", "quotationNo", "poNo", "soNo", "customerName", "vendorName", "name", "email", "to", "id", "entity"]) {
    const val = args[key];
    if (val != null && String(val).trim() !== "") {
      if (!targetLabel) targetLabel = String(val);
      parts.push(`${key}: ${String(val).slice(0, 60)}`);
    }
  }
  const detail = parts.length ? ` (${parts.slice(0, 4).join(", ")})` : "";
  return { summary: `Execute ${name}${detail}`, targetLabel };
}

export class VedaOrchestrator {
  run: VedaAgentRun;
  turn: VedaTurnState;
  observations: ToolObservation[] = [];
  pendingActions: PendingActionRecord[] = [];
  private res: Response;
  private ctx: OrchContext;
  private registry: Map<string, ToolSpec>;
  private seenCalls = new Set<string>();
  private callCount = 0;
  private semanticRelevance: boolean | null = null;

  constructor(res: Response, ctx: OrchContext, tools: readonly OpenAiTool[]) {
    this.res = res;
    this.ctx = ctx;
    this.registry = buildRegistry(tools);
    this.turn = createTurnState({
      userText: "",
      companyId: ctx.companyId,
      userId: ctx.userId,
      currentPath: ctx.currentPath,
    });
    this.run = new VedaAgentRun({
      companyId: ctx.companyId,
      userId: ctx.userId,
    });
  }

  writeEvent(type: string, payload: Record<string, unknown> = {}): void {
    try {
      this.res.write(`data: ${JSON.stringify({ type, ...payload })}\n\n`);
    } catch {
      // client closed connection
    }
  }

  private devTrace(event: string, data: Record<string, unknown>): void {
    if (!this.ctx.traceEnabled && process.env.VEDA_DEV_TRACE !== "1") return;
    console.info("[veda-trace]", event, sanitizeForTrace(data));
  }

  async begin(userText: string): Promise<{ memoryBlock: string; turn: VedaTurnState }> {
    this.turn = createTurnState({
      userText,
      companyId: this.ctx.companyId,
      userId: this.ctx.userId,
      currentPath: this.ctx.currentPath,
    });
    await this.run.begin({
      sessionId: this.ctx.sessionId,
      userText: this.turn.objective,
      path: this.ctx.currentPath,
    });
    await this.run.setPhase("understand");
    this.devTrace("user_input", { objective: this.turn.objective, path: this.ctx.currentPath || "/" });

    let memoryBlock = "";
    try {
      const rawHits = await retrieveSimilarChunks({
        companyId: this.ctx.companyId,
        userId: this.ctx.userId,
        query: userText,
        topK: 4,
      });
      const hits = filterMemoryHitsForQuery(userText, rawHits);
      memoryBlock = formatMemoryHitsForPrompt(hits);
    } catch {
      memoryBlock = "";
    }

    await this.run.setPhase("plan");
    return { memoryBlock, turn: this.turn };
  }

  async wrapExecuteTool(
    name: string,
    rawArgs: Record<string, any>,
    executor: (toolName: string, args: Record<string, any>) => Promise<any>,
  ): Promise<any> {
    this.devTrace("model_tool_selection", { tool: name, arguments: rawArgs || {} });
    await this.run.setPhase("execute");
    this.writeEvent("progress", { phase: "execute", tool: name });

    const limitErr = checkTurnLimit(this.callCount);
    if (limitErr) {
      const err = { error: limitErr, limitReached: true };
      const obs = observeToolResult(name, err, rawArgs, this.ctx.companyId);
      this.observations.push(obs);
      return err;
    }

    const validated = validateToolArgs(this.registry, name, rawArgs || {});
    if (!validated.ok) {
      const err = { error: validated.error, invalidArguments: true };
      const obs = observeToolResult(name, err, rawArgs, this.ctx.companyId);
      this.observations.push(obs);
      return err;
    }

    const denied = authorizeTool(this.ctx.auth, name, validated.args, this.ctx.currentPath);
    if (denied) {
      const obs = observeToolResult(name, denied, validated.args, this.ctx.companyId);
      this.observations.push(obs);
      return denied;
    }

    const toolSpec = findTool(this.registry, name);
    const dedup = duplicateCallResult(this.seenCalls, name, validated.args);
    if (dedup) {
      const obs = observeToolResult(name, dedup, validated.args, this.ctx.companyId);
      this.observations.push(obs);
      return dedup;
    }

    // Structured server-enforced approval for consequential operations:
    // The AI model can NEVER self-approve by passing confirmed=true.
    if (isToolConsequential(toolSpec)) {
      const { summary, targetLabel } = summarizePendingAction(name, validated.args);
      const pending = await createPendingAction({
        companyId: this.ctx.companyId,
        userId: this.ctx.userId,
        sessionId: this.ctx.sessionId,
        tool: name,
        args: validated.args,
        summary,
        targetLabel,
        risk: "high",
      });
      this.pendingActions.push(pending);
      if (this.ctx.sessionId) {
        setTaskPendingAction(this.ctx.companyId, this.ctx.userId, this.ctx.sessionId, {
          id: pending.id,
          tool: pending.tool,
          args: pending.args,
          summary: pending.summary,
          createdInTurnId: this.ctx.turnId || String(this.turn.objective ? `turn:${Date.now()}` : ""),
          createdAt: Date.now(),
        });
      }
      this.writeEvent("pending_action", {
        action: {
          id: pending.id,
          tool: pending.tool,
          args: pending.args,
          argsHash: pending.argsHash,
          summary: pending.summary,
          targetLabel: pending.targetLabel,
          risk: pending.risk,
          expiresAt: pending.expiresAt,
        },
      });
      const ask = {
        pendingApproval: true,
        needsConfirmation: true,
        needs_confirmation: true,
        actionId: pending.id,
        tool: pending.tool,
        summary: pending.summary,
        message: "Prepared pending action for explicit user approval in the UI. Do not claim it has already been executed.",
      };
      const obs = observeToolResult(name, ask, validated.args, this.ctx.companyId);
      this.observations.push(obs);
      await this.run.recordTool(name, validated.args, ask, true);
      return ask;
    }

    this.callCount += 1;
    const t0 = Date.now();
    try {
      const timeoutMs = timeoutForTool(this.registry, name);
      const result = await withToolTimeout(executor(name, validated.args), timeoutMs, name);
      this.devTrace("tool_result", { tool: name, ms: Date.now() - t0, ok: !result?.error && !result?.denied });
      const obs = observeToolResult(name, result, validated.args, this.ctx.companyId);
      this.observations.push(obs);
      await this.run.recordTool(name, validated.args, result, obs.ok);
      return result;
    } catch (e: any) {
      const errMsg = String(e?.message || "Tool execution failed").slice(0, 240);
      const payload = { error: errMsg };
      const obs = observeToolResult(name, payload, validated.args, this.ctx.companyId);
      this.observations.push(obs);
      await this.run.recordTool(name, validated.args, payload, false);
      return payload;
    }
  }

  setSemanticRelevance(relevant: boolean): void {
    this.semanticRelevance = relevant;
    this.devTrace("semantic_review", { relevant });
  }

  verify(spoken: string): VerifyResult {
    const result = verifyStructuredOutcome({
      observations: this.observations,
      spoken,
      companyId: this.ctx.companyId,
      semanticRelevance: this.semanticRelevance,
    });
    this.devTrace("verification", {
      verified: result.verified,
      claim: result.claim,
      reasons: result.reasons,
      evidenceCount: result.evidence.length,
    });
    return result;
  }

  async finish(spoken: string, tools?: string[]): Promise<VerifyResult> {
    await this.run.setPhase("evaluate");
    const verification = this.verify(spoken);

    await this.run.complete(spoken || verification.claim, {
      verified: verification.verified,
      failed: !verification.verified,
      error: verification.verified ? undefined : verification.claim,
    });

    rememberTurnAsync({
      companyId: this.ctx.companyId,
      userId: this.ctx.userId,
      sessionId: this.ctx.sessionId,
      kind: verification.verified ? "command_success" : "turn",
      user: this.turn.objective,
      assistant: spoken,
      tools: tools || this.observations.map((o) => o.tool),
      path: this.ctx.currentPath,
    });

    const elapsedMs = Date.now() - this.run.startedAt;
    logAgentMetric({
      companyId: this.ctx.companyId,
      userId: this.ctx.userId,
      success: verification.verified,
      latencyMs: elapsedMs,
      tools: tools || this.observations.map((o) => o.tool),
      verified: verification.verified,
    });

    return verification;
  }
}

export function writeSseDone(res: Response): void {
  try {
    res.write(`data: ${JSON.stringify({ type: "done" })}\n\n`);
    res.end();
  } catch {
    // ignore
  }
}
