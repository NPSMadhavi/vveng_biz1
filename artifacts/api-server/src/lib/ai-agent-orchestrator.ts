/**
 * VedaOrchestrator — coordinates UNDERSTAND→PLAN→EXECUTE→OBSERVE→EVALUATE→RECOVER→VERIFY→RESPOND
 * around the existing ERP loop / Agent Engine without replacing them.
 */
import type { Response } from "express";
import { VedaAgentRun } from "./ai-agent-agent-run.js";
import { goalFromTurn, planFromGoal, type VedaGoal } from "./ai-agent-goal.js";
import { checkConfirmation } from "./ai-agent-confirm-gate.js";
import { randomUUID } from "node:crypto";
import { observeToolResult, type ToolObservation } from "./ai-agent-observe.js";
import { evaluateGoalProgress } from "./ai-agent-evaluate.js";
import { planRecovery } from "./ai-agent-recover.js";
import { verifyTaskOutcome, type VerifyResult } from "./ai-agent-verify.js";
import {
  filterMemoryHitsForQuery,
  formatMemoryHitsForPrompt,
  rememberTurnAsync,
  retrieveSimilarChunks,
} from "./ai-agent-memory-vectors.js";
import { logAgentMetric } from "./ai-agent-agent-metrics.js";
import {
  buildToolRegistry,
  validateToolArgs,
  authorizeRegisteredTool,
  withToolTimeout,
  type OpenAiTool,
  type RegisteredTool,
} from "./ai-agent-tool-registry.js";
import type { AgentAuthContext } from "./agent-rbac.js";

export type OrchContext = {
  companyId: number;
  userId: number;
  sessionId?: string;
  requestId?: string;
  currentPath?: string;
  auth: AgentAuthContext;
  clientMemory?: string[];
};

export class VedaOrchestrator {
  run: VedaAgentRun;
  goal: VedaGoal;
  observations: ToolObservation[] = [];
  registry: Map<string, RegisteredTool>;
  retryCount = 0;
  /** This user turn; a confirmation for a save/send tool must come from a later turn. */
  private turnId: string;
  private ctx: OrchContext;
  private res: Response;

  constructor(res: Response, ctx: OrchContext, tools: readonly OpenAiTool[]) {
    this.res = res;
    this.ctx = ctx;
    this.run = new VedaAgentRun({ companyId: ctx.companyId, userId: ctx.userId });
    this.registry = buildToolRegistry(tools);
    this.goal = goalFromTurn("");
    this.turnId = ctx.requestId || randomUUID();
  }

  writeEvent(type: string, payload: Record<string, unknown> = {}): void {
    try {
      this.res.write(`data: ${JSON.stringify({ type, ...payload })}\n\n`);
    } catch { /* client gone */ }
  }

  private quickRead = false;

  async begin(userText: string, opts?: { skipRecall?: boolean; quickRead?: boolean }): Promise<{ memoryBlock: string; goal: VedaGoal }> {
    this.quickRead = !!opts?.quickRead;
    this.goal = goalFromTurn(userText);
    const plan = planFromGoal(this.goal);
    const created = this.run.begin({
      plan,
      sessionId: this.ctx.sessionId,
      requestId: this.ctx.requestId,
      userText,
      path: this.ctx.currentPath,
      goal: this.goal as unknown as Record<string, unknown>,
    });

    const clientMem = Array.isArray(this.ctx.clientMemory) && this.ctx.clientMemory.length
      ? `\n\nRecent session memory (use to understand user preferences and context):\n${this.ctx.clientMemory.map((m) => `• ${m}`).join("\n")}`
      : "";
    let vectorBlock = "";
    try {
      const hits = this.quickRead || opts?.skipRecall ? [] : await retrieveSimilarChunks({
        companyId: this.ctx.companyId,
        userId: this.ctx.userId,
        query: userText.slice(0, 500),
        topK: 8,
      });
      const filtered = filterMemoryHitsForQuery(userText, hits).slice(0, 5);
      vectorBlock = formatMemoryHitsForPrompt(filtered);
    } catch { /* non-fatal */ }

    await created;
    if (this.quickRead) this.run.tracePhase("plan");
    else await this.run.setPhase("plan");
    this.writeEvent("plan", {
      objective: this.goal.objective,
      steps: plan,
      risk: this.goal.risk,
      skill: this.goal.skill,
      needsClarification: this.goal.needsClarification,
    });

    if (this.goal.needsClarification && this.goal.clarificationAsk) {
      this.writeEvent("progress", { phase: "clarify", message: this.goal.clarificationAsk });
    } else {
      this.writeEvent("progress", { phase: "execute", message: "Working on it…" });
    }

    return { memoryBlock: `${clientMem}${vectorBlock}`, goal: this.goal };
  }

  async wrapExecuteTool(
    name: string,
    rawArgs: Record<string, any>,
    executor: (name: string, args: Record<string, any>) => Promise<any>,
    opts?: { preApproved?: boolean },
  ): Promise<any> {
    if (this.quickRead) this.run.tracePhase("execute");
    else await this.run.setPhase("execute");
    this.writeEvent("progress", { phase: "execute", tool: name, message: `Using ${name}` });
    const tool = this.registry.get(name);
    if (!tool) {
      const err = { error: `Unknown tool: ${name}` };
      const obs = observeToolResult(name, err);
      this.observations.push(obs);
      await this.run.recordTool(name, rawArgs, err, false);
      return err;
    }
    const validated = validateToolArgs(tool, rawArgs || {});
    if (!validated.ok) {
      const err = { error: validated.error };
      const obs = observeToolResult(name, err);
      this.observations.push(obs);
      await this.run.recordTool(name, rawArgs, err, false);
      return err;
    }
    const denied = authorizeRegisteredTool(this.ctx.auth, tool, validated.args, this.ctx.currentPath);
    if (denied) {
      const obs = observeToolResult(name, denied);
      this.observations.push(obs);
      await this.run.recordTool(name, validated.args, denied, false);
      return denied;
    }
    // Saves, submits, deletes, posts and sends (tools.requiresApproval) run only after the user has
    // answered a confirmation. preApproved: the agent engine's own approval step already asked them.
    if (tool.consequential && !opts?.preApproved) {
      const gate = checkConfirmation(
        { companyId: this.ctx.companyId, userId: this.ctx.userId, sessionId: this.ctx.sessionId },
        name, this.turnId,
      );
      if (!gate.allowed) {
        const obs = observeToolResult(name, gate.refusal);
        this.observations.push(obs);
        await this.run.recordTool(name, validated.args, gate.refusal, false);
        return gate.refusal;
      }
    }
    try {
      const result = await withToolTimeout(executor(name, validated.args), tool.timeoutMs, name);
      const obs = observeToolResult(name, result);
      this.observations.push(obs);
      await this.run.recordTool(name, validated.args, result, obs.ok);
      if (this.quickRead) this.run.tracePhase("observe");
      else await this.run.setPhase("observe");
      this.writeEvent("progress", {
        phase: "observe",
        tool: name,
        ok: obs.ok,
        summary: obs.summary.slice(0, 160),
      });
      return result;
    } catch (err: any) {
      const payload = { error: err?.message || String(err) };
      const obs = observeToolResult(name, payload);
      this.observations.push(obs);
      await this.run.recordTool(name, validated.args, payload, false);
      return payload;
    }
  }

  evaluate(spoken: string) {
    return evaluateGoalProgress(this.goal, this.observations, spoken);
  }

  recover(spoken: string) {
    const evalResult = this.evaluate(spoken);
    const action = planRecovery({
      goal: this.goal,
      observations: this.observations,
      evalResult,
      retryCount: this.retryCount,
    });
    if (action.type === "retry_tool") this.retryCount += 1;
    return action;
  }

  verify(spoken: string): VerifyResult {
    const result = verifyTaskOutcome({
      goal: this.goal,
      observations: this.observations,
      spoken,
    });
    this.writeEvent("verify", {
      verified: result.verified,
      claim: result.claim,
      reasons: result.reasons,
    });
    return result;
  }

  async finish(spoken: string, tools?: string[]): Promise<VerifyResult> {
    // Synchronous transitions are recorded in the trace. Persist the final outcome once.
    this.run.tracePhase("evaluate");
    const recovery = this.recover(spoken);
    if (recovery.type === "clarify" || recovery.type === "soft_fail" || recovery.type === "alternate") {
      if (!spoken.trim()) spoken = recovery.message;
    }
    this.run.tracePhase("verify");
    const verified = this.verify(spoken);
    this.run.tracePhase("respond");
    await this.run.complete(spoken || verified.claim, {
      verified: verified.verified,
      failed: !verified.verified && this.observations.some((o) => !o.ok && o.denied),
    });
    const usedTools = tools || this.run.toolsUsed;
    rememberTurnAsync({
      companyId: this.ctx.companyId,
      userId: this.ctx.userId,
      sessionId: this.ctx.sessionId,
      kind: verified.verified ? "command_success" : "turn",
      user: this.goal.objective,
      assistant: spoken,
      tools: usedTools,
      path: this.ctx.currentPath,
    });
    void logAgentMetric({
      companyId: this.ctx.companyId,
      userId: this.ctx.userId,
      requestId: this.ctx.requestId,
      intent: this.goal.intent,
      skill: this.goal.skill,
      success: verified.verified,
      verified: verified.verified,
      clarification: this.goal.needsClarification,
      toolCount: usedTools.length,
      latencyMs: this.run.startedAt ? Date.now() - this.run.startedAt : undefined,
      tools: usedTools.slice(0, 20),
    });
    return verified;
  }
}

export function writeSseDone(res: Response): void {
  try {
    res.write(`data: ${JSON.stringify({ type: "done" })}\n\n`);
    res.end();
  } catch { /* ignore */ }
}
