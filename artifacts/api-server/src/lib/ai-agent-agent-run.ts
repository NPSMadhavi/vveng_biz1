/**
 * In-memory + durable run trace for one /agent/chat turn.
 */
import {
  addVedaTaskStep,
  createVedaTask,
  updateVedaTask,
  type TaskStatus,
} from "./ai-agent-task-state.js";

export type RunTraceEvent = {
  at: string;
  phase: TaskStatus | string;
  tool?: string;
  detail?: string;
  ok?: boolean;
};

export class VedaAgentRun {
  taskId: number | null = null;
  stepIndex = 0;
  toolsUsed: string[] = [];
  spoken = "";
  verified = false;
  startedAt = Date.now();
  events: RunTraceEvent[] = [];
  private companyId: number | string;
  private userId: number | string;

  constructor(opts: { companyId: number | string; userId: number | string }) {
    this.companyId = opts.companyId;
    this.userId = opts.userId;
  }

  private push(phase: string, detail?: string, tool?: string, ok?: boolean) {
    this.events.push({
      at: new Date().toISOString(),
      phase,
      tool,
      detail: detail?.slice(0, 240),
      ok,
    });
  }

  async begin(input: {
    sessionId?: string;
    requestId?: string;
    userText?: string;
    path?: string;
    goal?: Record<string, unknown>;
    plan?: unknown[];
  }): Promise<void> {
    try {
      this.taskId = await createVedaTask({
        companyId: this.companyId,
        userId: this.userId,
        ...input,
      });
      this.push("understand", "task created");
    } catch (err) {
      console.warn("[veda-run] begin failed:", err instanceof Error ? err.message : err);
    }
  }

  tracePhase(status: TaskStatus): void {
    this.push(status);
  }

  async setPhase(status: TaskStatus, extra?: { plan?: unknown[]; goal?: Record<string, unknown> }): Promise<void> {
    this.push(status);
    if (!this.taskId) return;
    try {
      await updateVedaTask(this.taskId, {
        status,
        plan: extra?.plan,
        goal: extra?.goal,
      });
    } catch { /* non-fatal */ }
  }

  async recordTool(toolName: string, input: unknown, observation: unknown, ok: boolean): Promise<void> {
    this.toolsUsed.push(toolName);
    this.push("execute", ok ? "ok" : "error", toolName, ok);
    if (!this.taskId) return;
    try {
      this.stepIndex += 1;
      await addVedaTaskStep({
        taskId: this.taskId,
        stepIndex: this.stepIndex,
        phase: "execute",
        toolName,
        input,
        observation,
        status: ok ? "ok" : "error",
        error: ok ? undefined : String((observation as any)?.error || "tool failed"),
      });
    } catch { /* non-fatal */ }
  }

  async complete(summary: string, opts?: { verified?: boolean; failed?: boolean; error?: string }): Promise<void> {
    this.spoken = summary;
    this.verified = Boolean(opts?.verified);
    this.push(opts?.failed ? "failed" : "respond", summary.slice(0, 160));
    if (!this.taskId) return;
    try {
      await updateVedaTask(this.taskId, {
        status: opts?.failed ? "failed" : "completed",
        resultSummary: summary.slice(0, 2000),
        verified: this.verified,
        error: opts?.error || null,
      });
    } catch { /* non-fatal */ }
  }
}
