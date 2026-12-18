/**
 * Durable task + step ledger for the Veda orchestrator lifecycle.
 */
import { pool } from "@workspace/db";

export type TaskStatus =
  | "understand"
  | "plan"
  | "execute"
  | "observe"
  | "evaluate"
  | "recover"
  | "verify"
  | "respond"
  | "completed"
  | "failed"
  | "cancelled"
  | "awaiting_approval";

export type TaskStepStatus = "pending" | "running" | "ok" | "error" | "skipped";

let ready: Promise<void> | null = null;

export async function ensureVedaTaskTables(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS veda_tasks (
          id BIGSERIAL PRIMARY KEY,
          company_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          session_id TEXT,
          request_id TEXT,
          status TEXT NOT NULL DEFAULT 'understand',
          goal JSONB NOT NULL DEFAULT '{}'::jsonb,
          plan JSONB NOT NULL DEFAULT '[]'::jsonb,
          user_text TEXT,
          path TEXT,
          result_summary TEXT,
          verified BOOLEAN NOT NULL DEFAULT FALSE,
          needs_approval BOOLEAN NOT NULL DEFAULT FALSE,
          error TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          completed_at TIMESTAMPTZ
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS veda_task_steps (
          id BIGSERIAL PRIMARY KEY,
          task_id BIGINT NOT NULL REFERENCES veda_tasks(id) ON DELETE CASCADE,
          step_index INTEGER NOT NULL,
          phase TEXT NOT NULL,
          tool_name TEXT,
          input JSONB,
          observation JSONB,
          status TEXT NOT NULL DEFAULT 'pending',
          error TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          finished_at TIMESTAMPTZ
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS veda_tasks_owner_created_idx
          ON veda_tasks (company_id, user_id, created_at DESC)
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS veda_task_steps_task_idx
          ON veda_task_steps (task_id, step_index)
      `);
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  await ready;
}

export async function createVedaTask(input: {
  companyId: number | string;
  userId: number | string;
  sessionId?: string;
  requestId?: string;
  userText?: string;
  path?: string;
  goal?: Record<string, unknown>;
  plan?: unknown[];
}): Promise<number> {
  await ensureVedaTaskTables();
  const r = await pool.query(
    `INSERT INTO veda_tasks
      (company_id, user_id, session_id, request_id, status, goal, user_text, path, plan)
     VALUES ($1,$2,$3,$4,'understand',$5::jsonb,$6,$7,$8::jsonb)
     RETURNING id`,
    [
      input.companyId,
      input.userId,
      input.sessionId || null,
      input.requestId || null,
      JSON.stringify(input.goal || {}),
      String(input.userText || "").slice(0, 2000) || null,
      input.path || null,
      JSON.stringify(input.plan || []),
    ],
  );
  return Number(r.rows[0].id);
}

export async function updateVedaTask(
  taskId: number,
  patch: {
    status?: TaskStatus;
    goal?: Record<string, unknown>;
    plan?: unknown[];
    resultSummary?: string;
    verified?: boolean;
    needsApproval?: boolean;
    error?: string | null;
  },
): Promise<void> {
  await ensureVedaTaskTables();
  const sets: string[] = ["updated_at = NOW()"];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    sets.push(`${sql} = $${params.length}`);
  };
  if (patch.status) add("status", patch.status);
  if (patch.goal) add("goal", JSON.stringify(patch.goal));
  if (patch.plan) add("plan", JSON.stringify(patch.plan));
  if (patch.resultSummary !== undefined) add("result_summary", patch.resultSummary);
  if (patch.verified !== undefined) add("verified", patch.verified);
  if (patch.needsApproval !== undefined) add("needs_approval", patch.needsApproval);
  if (patch.error !== undefined) add("error", patch.error);
  if (patch.status === "completed" || patch.status === "failed" || patch.status === "cancelled") {
    sets.push("completed_at = NOW()");
  }
  params.push(taskId);
  await pool.query(`UPDATE veda_tasks SET ${sets.join(", ")} WHERE id = $${params.length}`, params);
}

export async function addVedaTaskStep(input: {
  taskId: number;
  stepIndex: number;
  phase: string;
  toolName?: string;
  input?: unknown;
  observation?: unknown;
  status?: TaskStepStatus;
  error?: string;
}): Promise<number> {
  await ensureVedaTaskTables();
  const r = await pool.query(
    `INSERT INTO veda_task_steps
      (task_id, step_index, phase, tool_name, input, observation, status, error, finished_at)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,
       CASE WHEN $7 IN ('ok','error','skipped') THEN NOW() ELSE NULL END)
     RETURNING id`,
    [
      input.taskId,
      input.stepIndex,
      input.phase,
      input.toolName || null,
      JSON.stringify(input.input ?? null),
      JSON.stringify(input.observation ?? null),
      input.status || "pending",
      input.error || null,
    ],
  );
  return Number(r.rows[0].id);
}

export async function finishVedaTaskStep(
  stepId: number,
  patch: { status: TaskStepStatus; observation?: unknown; error?: string | null },
): Promise<void> {
  await ensureVedaTaskTables();
  await pool.query(
    `UPDATE veda_task_steps
     SET status = $2, observation = $3::jsonb, error = $4, finished_at = NOW()
     WHERE id = $1`,
    [stepId, patch.status, JSON.stringify(patch.observation ?? null), patch.error ?? null],
  );
}
