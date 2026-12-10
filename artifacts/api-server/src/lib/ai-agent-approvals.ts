import crypto from "node:crypto";
import { companyDbContext, masterPool, pool } from "@workspace/db";

export type PendingActionStatus = "pending" | "approved" | "rejected" | "executed" | "expired" | "failed";

export interface PendingActionRecord {
  id: string;
  companyId: number;
  userId: number;
  sessionId: string;
  tool: string;
  args: Record<string, any>;
  argsHash: string;
  summary: string;
  targetLabel: string | null;
  risk: "medium" | "high";
  status: PendingActionStatus;
  result: unknown;
  error: string | null;
  createdAt: number;
  expiresAt: number;
  decidedAt: number | null;
}

const DEFAULT_TTL_MS = 10 * 60 * 1000;
const memoryStore = new Map<string, PendingActionRecord>();
const tableReadyByDb = new WeakMap<object, Promise<void>>();

export function canonicalizeArgs(args: Record<string, any>): string {
  const sortValue = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sortValue);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as Record<string, unknown>).sort()) {
        const val = (v as Record<string, unknown>)[k];
        if (val !== undefined) out[k] = sortValue(val);
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(sortValue(args || {}));
}

export function hashPendingArgs(tool: string, args: Record<string, any>): string {
  return crypto
    .createHash("sha256")
    .update(`${tool}:${canonicalizeArgs(args)}`)
    .digest("hex");
}

async function ensurePendingActionsTable(): Promise<boolean> {
  if (!process.env.DATABASE_URL) return false;
  const currentDb: object = companyDbContext.getStore() ?? masterPool;
  let ready = tableReadyByDb.get(currentDb);
  if (!ready) {
    ready = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS veda_pending_actions (
          id TEXT PRIMARY KEY,
          company_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          session_id TEXT NOT NULL,
          tool TEXT NOT NULL,
          args JSONB NOT NULL,
          args_hash TEXT NOT NULL,
          summary TEXT NOT NULL,
          target_label TEXT,
          risk TEXT NOT NULL DEFAULT 'high',
          status TEXT NOT NULL DEFAULT 'pending',
          result JSONB,
          error TEXT,
          created_at BIGINT NOT NULL,
          expires_at BIGINT NOT NULL,
          decided_at BIGINT
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS veda_pending_actions_owner_idx
          ON veda_pending_actions (company_id, user_id, status, created_at DESC)
      `);
    })().catch(() => {
      tableReadyByDb.delete(currentDb);
    });
    tableReadyByDb.set(currentDb, ready);
  }
  try {
    await ready;
    return true;
  } catch {
    return false;
  }
}

export async function createPendingAction(input: {
  companyId: number;
  userId: number;
  sessionId?: string;
  tool: string;
  args: Record<string, any>;
  summary: string;
  targetLabel?: string | null;
  risk?: "medium" | "high";
  ttlMs?: number;
}): Promise<PendingActionRecord> {
  const now = Date.now();
  const id = `act_${crypto.randomBytes(12).toString("hex")}`;
  const cleanArgs = JSON.parse(canonicalizeArgs(input.args || {})) as Record<string, any>;
  const record: PendingActionRecord = {
    id,
    companyId: Number(input.companyId),
    userId: Number(input.userId),
    sessionId: String(input.sessionId || "default"),
    tool: input.tool,
    args: cleanArgs,
    argsHash: hashPendingArgs(input.tool, cleanArgs),
    summary: String(input.summary || `Run ${input.tool}`).slice(0, 500),
    targetLabel: input.targetLabel ? String(input.targetLabel).slice(0, 200) : null,
    risk: input.risk || "high",
    status: "pending",
    result: null,
    error: null,
    createdAt: now,
    expiresAt: now + Math.max(30_000, input.ttlMs ?? DEFAULT_TTL_MS),
    decidedAt: null,
  };

  memoryStore.set(id, record);
  if (await ensurePendingActionsTable()) {
    try {
      await pool.query(
        `INSERT INTO veda_pending_actions
          (id, company_id, user_id, session_id, tool, args, args_hash, summary, target_label, risk, status, created_at, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13)`,
        [
          record.id,
          record.companyId,
          record.userId,
          record.sessionId,
          record.tool,
          JSON.stringify(record.args),
          record.argsHash,
          record.summary,
          record.targetLabel,
          record.risk,
          record.status,
          record.createdAt,
          record.expiresAt,
        ],
      );
    } catch {
      // in-memory store still holds it for this runtime
    }
  }
  return record;
}

export async function getPendingActionForUser(input: {
  actionId: string;
  companyId: number;
  userId: number;
}): Promise<PendingActionRecord | null> {
  const id = String(input.actionId || "").trim();
  if (!id) return null;

  let row: PendingActionRecord | undefined = memoryStore.get(id);
  if (!row && (await ensurePendingActionsTable())) {
    const res = await pool.query(
      `SELECT * FROM veda_pending_actions WHERE id = $1 LIMIT 1`,
      [id],
    );
    const dbRow = res.rows[0];
    if (dbRow) {
      row = {
        id: String(dbRow.id),
        companyId: Number(dbRow.company_id),
        userId: Number(dbRow.user_id),
        sessionId: String(dbRow.session_id || "default"),
        tool: String(dbRow.tool),
        args: (dbRow.args || {}) as Record<string, any>,
        argsHash: String(dbRow.args_hash),
        summary: String(dbRow.summary),
        targetLabel: dbRow.target_label ? String(dbRow.target_label) : null,
        risk: dbRow.risk === "medium" ? "medium" : "high",
        status: String(dbRow.status) as PendingActionStatus,
        result: dbRow.result ?? null,
        error: dbRow.error ? String(dbRow.error) : null,
        createdAt: Number(dbRow.created_at),
        expiresAt: Number(dbRow.expires_at),
        decidedAt: dbRow.decided_at != null ? Number(dbRow.decided_at) : null,
      };
      memoryStore.set(id, row);
    }
  }
  if (!row) return null;
  if (row.companyId !== Number(input.companyId) || row.userId !== Number(input.userId)) {
    return null;
  }
  return row;
}

async function persistDecision(record: PendingActionRecord): Promise<void> {
  memoryStore.set(record.id, record);
  if (await ensurePendingActionsTable()) {
    await pool.query(
      `UPDATE veda_pending_actions
          SET status = $2, result = $3::jsonb, error = $4, decided_at = $5
        WHERE id = $1`,
      [
        record.id,
        record.status,
        record.result !== undefined && record.result !== null ? JSON.stringify(record.result) : null,
        record.error,
        record.decidedAt,
      ],
    ).catch(() => undefined);
  }
}

/**
 * Resolve and atomically lock a pending action for execution after authenticated user confirmation.
 * Rejects cross-tenant, cross-user, expired, replayed, or argument-tampered attempts.
 */
export async function claimPendingActionForDecision(input: {
  actionId: string;
  companyId: number;
  userId: number;
  decision: "approve" | "reject";
  expectedArgsHash?: string;
}): Promise<{ ok: true; record: PendingActionRecord } | { ok: false; status: number; code: string; error: string }> {
  const row = await getPendingActionForUser({
    actionId: input.actionId,
    companyId: input.companyId,
    userId: input.userId,
  });
  if (!row) {
    return { ok: false, status: 404, code: "ACTION_NOT_FOUND", error: "Pending action not found for this user and company." };
  }

  const now = Date.now();
  if (row.status !== "pending") {
    return {
      ok: false,
      status: 409,
      code: "ALREADY_DECIDED",
      error: `This action has already been processed (status: ${row.status}). Replay is not permitted.`,
    };
  }
  if (now > row.expiresAt) {
    row.status = "expired";
    row.decidedAt = now;
    await persistDecision(row);
    return { ok: false, status: 410, code: "ACTION_EXPIRED", error: "This pending action expired. Ask the assistant to prepare a fresh one." };
  }

  // Verify stored hash matches canonical bound args (integrity check against tampering)
  const recomputedHash = hashPendingArgs(row.tool, row.args);
  if (recomputedHash !== row.argsHash || (input.expectedArgsHash && input.expectedArgsHash !== row.argsHash)) {
    return { ok: false, status: 400, code: "ARGS_MISMATCH", error: "Pending action payload integrity check failed." };
  }

  if (input.decision === "reject") {
    row.status = "rejected";
    row.decidedAt = now;
    await persistDecision(row);
    return { ok: true, record: row };
  }

  // Atomically claim so concurrent clicks cannot replay
  if (await ensurePendingActionsTable()) {
    const claimed = await pool.query(
      `UPDATE veda_pending_actions
          SET status = 'approved', decided_at = $2
        WHERE id = $1 AND company_id = $3 AND user_id = $4 AND status = 'pending'
        RETURNING id`,
      [row.id, now, row.companyId, row.userId],
    ).catch(() => null);
    if (claimed && claimed.rowCount === 0) {
      return { ok: false, status: 409, code: "ALREADY_DECIDED", error: "This action was already claimed." };
    }
  }
  row.status = "approved";
  row.decidedAt = now;
  memoryStore.set(row.id, row);
  return { ok: true, record: row };
}

export async function completePendingAction(
  record: PendingActionRecord,
  outcome: { ok: true; result: unknown } | { ok: false; error: string },
): Promise<PendingActionRecord> {
  if (outcome.ok) {
    record.status = "executed";
    record.result = outcome.result;
    record.error = null;
  } else {
    record.status = "failed";
    record.error = outcome.error;
  }
  await persistDecision(record);
  return record;
}

/** Pure in-memory reset helper for unit tests. */
export function clearPendingActionsForTests(): void {
  memoryStore.clear();
}
