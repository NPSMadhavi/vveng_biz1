/**
 * Permanent Veda conversation log — every user and assistant message, full text,
 * scoped to company + user. Nothing is pruned (Veda never deletes; this is its long-term memory).
 *
 * Messages are keyed by the panel's own message id so a streamed reply that is
 * updated several times is stored once (upsert), not duplicated.
 */
import { companyDbContext, masterPool, pool } from "@workspace/db";
import { rememberTurnAsync } from "./ai-agent-memory-vectors.js";

const MAX_CONTENT = 20_000;
const MAX_BATCH = 50;

export type ConversationRole = "user" | "assistant";

export interface ConversationMessage {
  id: number;
  clientId: string;
  sessionId: string | null;
  role: ConversationRole;
  content: string;
  path: string | null;
  tools: string[];
  createdAt: string;
}

// Each company has its own database, so the table is checked once per database.
const tableReadyByDb = new WeakMap<object, Promise<void>>();

export async function ensureConversationLogTable(): Promise<void> {
  const currentDb: object = companyDbContext.getStore() ?? masterPool;
  let tableReady = tableReadyByDb.get(currentDb);
  if (!tableReady) {
    tableReady = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS veda_conversation_log (
          id BIGSERIAL PRIMARY KEY,
          company_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          client_id TEXT NOT NULL,
          session_id TEXT,
          role TEXT NOT NULL,
          content TEXT NOT NULL,
          path TEXT,
          tools JSONB NOT NULL DEFAULT '[]'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await pool.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS veda_conversation_log_client_uidx
          ON veda_conversation_log (company_id, user_id, client_id)
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS veda_conversation_log_owner_idx
          ON veda_conversation_log (company_id, user_id, id DESC)
      `);
    })().catch((err) => {
      tableReadyByDb.delete(currentDb);
      throw err;
    });
    tableReadyByDb.set(currentDb, tableReady);
  }
  await tableReady;
}

function cleanClientId(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return /^[\w.:-]{1,120}$/.test(s) ? s : null;
}

/** Save (or update) a batch of panel messages. Returns how many were stored. */
export async function saveConversationMessages(input: {
  companyId: number;
  userId: number;
  sessionId?: string | null;
  path?: string | null;
  messages: Array<{ clientId?: unknown; role?: unknown; content?: unknown; tools?: unknown; complete?: unknown }>;
}): Promise<number> {
  await ensureConversationLogTable();
  let saved = 0;
  const sessionId = cleanClientId(input.sessionId) || null;
  const path = input.path ? String(input.path).slice(0, 300) : null;
  const completedReplies: Array<{ rowId: number; assistant: string; tools: string[] }> = [];

  for (const m of (input.messages || []).slice(0, MAX_BATCH)) {
    const clientId = cleanClientId(m?.clientId);
    const role = m?.role === "user" || m?.role === "assistant" ? m.role : null;
    const content = String(m?.content ?? "").trim().slice(0, MAX_CONTENT);
    if (!clientId || !role || !content) continue;
    const tools = Array.isArray(m?.tools) ? (m.tools as unknown[]).map(String).slice(0, 20) : [];
    const res = await pool.query(
      `INSERT INTO veda_conversation_log (company_id, user_id, client_id, session_id, role, content, path, tools)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
       ON CONFLICT (company_id, user_id, client_id)
       DO UPDATE SET content = EXCLUDED.content, tools = EXCLUDED.tools, updated_at = NOW()
         WHERE veda_conversation_log.content IS DISTINCT FROM EXCLUDED.content
       RETURNING id`,
      [input.companyId, input.userId, clientId, sessionId, role, content, path, JSON.stringify(tools)],
    );
    if (!res.rowCount) continue; // unchanged
    saved += 1;
    if (role === "assistant" && m?.complete === true) {
      completedReplies.push({ rowId: Number(res.rows[0].id), assistant: content, tools });
    }
  }

  // Pair each finished reply with the user message just before it (may have come in an earlier batch).
  const completedPairs: Array<{ user: string; assistant: string; tools: string[] }> = [];
  for (const r of completedReplies) {
    const prev = await pool.query(
      `SELECT content FROM veda_conversation_log
       WHERE company_id = $1 AND user_id = $2 AND role = 'user' AND id < $3
       ORDER BY id DESC LIMIT 1`,
      [input.companyId, input.userId, r.rowId],
    );
    const user = String(prev.rows[0]?.content || "");
    if (user) completedPairs.push({ user, assistant: r.assistant, tools: r.tools });
  }

  // Panel-only turns (handled in the browser, never reached /agent/chat) also go to
  // Veda's searchable memory. Turns /agent/chat already remembered are skipped by
  // storeMemoryChunk's duplicate check.
  for (const pair of completedPairs) {
    rememberTurnAsync({
      companyId: input.companyId,
      userId: input.userId,
      sessionId: sessionId || undefined,
      kind: "turn",
      user: pair.user,
      assistant: pair.assistant,
      tools: pair.tools,
      path: path || undefined,
    });
  }
  return saved;
}

/** Newest-last page of the conversation (use beforeId to page further back). */
export async function listConversation(input: {
  companyId: number;
  userId: number;
  limit?: number;
  beforeId?: number | null;
}): Promise<{ messages: ConversationMessage[]; hasMore: boolean }> {
  await ensureConversationLogTable();
  const limit = Math.min(Math.max(Number(input.limit) || 60, 1), 200);
  const params: unknown[] = [input.companyId, input.userId, limit + 1];
  let before = "";
  if (input.beforeId && Number.isSafeInteger(Number(input.beforeId))) {
    params.push(Number(input.beforeId));
    before = ` AND id < $${params.length}`;
  }
  const { rows } = await pool.query(
    `SELECT id, client_id, session_id, role, content, path, tools, created_at
     FROM veda_conversation_log
     WHERE company_id = $1 AND user_id = $2${before}
     ORDER BY id DESC
     LIMIT $3`,
    params,
  );
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).reverse();
  return {
    hasMore,
    messages: page.map((r: any) => ({
      id: Number(r.id),
      clientId: String(r.client_id),
      sessionId: r.session_id ? String(r.session_id) : null,
      role: r.role === "user" ? "user" : "assistant",
      content: String(r.content || ""),
      path: r.path ? String(r.path) : null,
      tools: Array.isArray(r.tools) ? r.tools.map(String) : [],
      createdAt: new Date(r.created_at).toISOString(),
    })),
  };
}
