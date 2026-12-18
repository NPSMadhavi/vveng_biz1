/**
 * Chunked conversation memory with vector retrieval.
 * Scoped to company + user. Uses gateway embeddings when available,
 * otherwise a local hashed bag-of-tokens vector so similar commands still match.
 */
import { companyDbContext, masterPool, pool } from "@workspace/db";

const LOCAL_DIM = 256;
// Veda keeps every conversation (no pruning). Recall scans recent turns plus
// keyword matches from the whole history, so old conversations are still found.
const FETCH_CANDIDATES = 250;
const KEYWORD_CANDIDATES = 250;
const DUPLICATE_WINDOW_MIN = 30;
const DEFAULT_TOP_K = 5;
const MIN_SCORE = 0.28;

export type MemoryChunkKind = "turn" | "command" | "command_success" | "preference";

export interface MemoryHit {
  id: number;
  content: string;
  summary: string | null;
  path: string | null;
  tools: string[];
  score: number;
  kind: string;
}

// Each company has its own database, so the table is checked once per database.
const tableReadyByDb = new WeakMap<object, Promise<void>>();

function gatewayBase(): string {
  return (process.env.VEDA_GATEWAY_URL || "").trim().replace(/\/$/, "");
}

function gatewayHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const key = (process.env.VEDA_API_KEY || "").trim();
  if (key) {
    headers.Authorization = `Bearer ${key}`;
    headers["X-API-Key"] = key;
  }
  return headers;
}

export async function ensureVedaMemoryTables(): Promise<void> {
  const currentDb: object = companyDbContext.getStore() ?? masterPool;
  let tableReady = tableReadyByDb.get(currentDb);
  if (!tableReady) {
    tableReady = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS veda_memory_chunks (
          id BIGSERIAL PRIMARY KEY,
          company_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          session_id TEXT,
          chunk_kind TEXT NOT NULL DEFAULT 'turn',
          content TEXT NOT NULL,
          summary TEXT,
          path TEXT,
          tools JSONB NOT NULL DEFAULT '[]'::jsonb,
          embedding JSONB NOT NULL,
          embedding_dim INTEGER NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS veda_memory_chunks_owner_created_idx
          ON veda_memory_chunks (company_id, user_id, created_at DESC)
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS veda_memory_chunks_kind_idx
          ON veda_memory_chunks (company_id, user_id, chunk_kind)
      `);
    })().catch((err) => {
      tableReadyByDb.delete(currentDb);
      throw err;
    });
    tableReadyByDb.set(currentDb, tableReady);
  }
  await tableReady;
}

/** Deterministic local embedding — good enough for similar ERP command matching. */
export function localEmbed(text: string, dim = LOCAL_DIM): number[] {
  const vec = new Array<number>(dim).fill(0);
  const normed = String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normed) return vec;
  const tokens = normed.split(" ").filter(Boolean);
  const grams: string[] = [...tokens];
  for (let i = 0; i < tokens.length - 1; i++) grams.push(`${tokens[i]}_${tokens[i + 1]}`);
  for (const g of grams) {
    let h = 2166136261;
    for (let i = 0; i < g.length; i++) {
      h ^= g.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = Math.abs(h) % dim;
    vec[idx] += h & 1 ? 1 : -1;
  }
  return l2Normalize(vec);
}

function l2Normalize(vec: number[]): number[] {
  let sum = 0;
  for (const v of vec) sum += v * v;
  const n = Math.sqrt(sum) || 1;
  return vec.map((v) => v / n);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const d = Math.sqrt(na) * Math.sqrt(nb);
  return d ? dot / d : 0;
}

async function gatewayEmbed(text: string, signal?: AbortSignal): Promise<number[] | null> {
  const base = gatewayBase();
  if (!base) return null;
  const model = (process.env.VEDA_EMBED_MODEL || "nomic-embed-text").trim();
  const input = String(text || "").trim().slice(0, 4000);
  if (!input) return null;
  const root = base.replace(/\/v1$/i, "");
  const headers = gatewayHeaders();
  const tryUrls: Array<{ url: string; body: unknown; parse: (j: any) => number[] | null }> = [
    {
      // AI gateway embeddings service (BGE-M3, 1024-d): {texts:[...]} -> {embeddings:[[...]]}
      url: `${root}/api/v1/embeddings`,
      body: { texts: [input] },
      parse: (j) => {
        const arr = j?.embeddings?.[0];
        return Array.isArray(arr) && arr.length && arr.every((x: unknown) => typeof x === "number") ? arr : null;
      },
    },
    {
      url: /\/v1$/i.test(base) ? `${base}/embeddings` : `${root}/v1/embeddings`,
      body: { model, input },
      parse: (j) => {
        const arr = j?.data?.[0]?.embedding || j?.embedding;
        return Array.isArray(arr) && arr.every((x: unknown) => typeof x === "number") ? arr : null;
      },
    },
    {
      url: `${root}/api/embeddings`,
      body: { model, prompt: input },
      parse: (j) => {
        const arr = j?.embedding;
        return Array.isArray(arr) && arr.every((x: unknown) => typeof x === "number") ? arr : null;
      },
    },
  ];
  for (const attempt of tryUrls) {
    if (signal?.aborted) break;
    try {
      const res = await fetch(attempt.url, {
        method: "POST",
        headers,
        body: JSON.stringify(attempt.body),
        signal: signal ?? AbortSignal.timeout(8_000),
      });
      if (!res.ok) continue;
      const json = await res.json().catch(() => null);
      const emb = attempt.parse(json);
      if (emb?.length) return l2Normalize(emb);
    } catch {
      /* try next */
    }
  }
  return null;
}

export async function embedText(text: string): Promise<number[]> {
  const remote = await gatewayEmbed(text);
  if (remote?.length) return remote;
  return localEmbed(text);
}

function chunkText(parts: {
  user: string;
  assistant?: string;
  tools?: string[];
  path?: string;
}): { content: string; summary: string } {
  const user = String(parts.user || "").replace(/\s+/g, " ").trim().slice(0, 4000);
  const assistant = String(parts.assistant || "").replace(/\s+/g, " ").trim().slice(0, 8000);
  const tools = (parts.tools || []).filter(Boolean).slice(0, 12);
  const path = String(parts.path || "").trim().slice(0, 120);
  const content = [
    `USER: ${user}`,
    assistant ? `ASSISTANT: ${assistant}` : "",
    tools.length ? `TOOLS: ${tools.join(", ")}` : "",
    path ? `PATH: ${path}` : "",
  ].filter(Boolean).join("\n");
  const summary = user.slice(0, 160);
  return { content, summary };
}

/** Same turn already remembered recently (e.g. by /agent/chat and again by the panel log)? */
async function isDuplicateChunk(companyId: number | string, userId: number | string, content: string): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT 1 FROM veda_memory_chunks
     WHERE company_id = $1 AND user_id = $2 AND content = $3
       AND created_at > NOW() - ($4 || ' minutes')::interval
     LIMIT 1`,
    [companyId, userId, content, String(DUPLICATE_WINDOW_MIN)],
  );
  return rows.length > 0;
}

/** Significant words of a query, for finding old conversations by keyword. */
function keywordsFor(query: string): string[] {
  const stop = new Set(["what", "when", "where", "which", "show", "open", "tell", "about", "with", "from", "that", "this", "have", "does", "veda", "please", "details", "give", "list", "last", "time", "said"]);
  return Array.from(new Set(
    String(query || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !stop.has(w)),
  )).slice(0, 6);
}

export async function storeMemoryChunk(input: {
  companyId: number | string;
  userId: number | string;
  sessionId?: string;
  kind?: MemoryChunkKind;
  user: string;
  assistant?: string;
  tools?: string[];
  path?: string;
}): Promise<boolean> {
  // true = stored (or already stored); false = skipped or failed. Fire-and-forget callers ignore it.
  const user = String(input.user || "").trim();
  if (user.length < 3) return false;
  // Skip pure UI/chitchat noise
  if (/^(?:yes|yeah|ok|okay|no|stop|wait|hi|hello|thanks|thank you)[.!]?$/i.test(user)) return false;
  try {
    await ensureVedaMemoryTables();
    const { content, summary } = chunkText(input);
    if (await isDuplicateChunk(input.companyId, input.userId, content)) return true;
    const embedding = await embedText(`${summary}\n${content}`);
    await pool.query(
      `INSERT INTO veda_memory_chunks
        (company_id, user_id, session_id, chunk_kind, content, summary, path, tools, embedding, embedding_dim)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10)`,
      [
        input.companyId,
        input.userId,
        input.sessionId || null,
        input.kind || "turn",
        content,
        summary,
        input.path || null,
        JSON.stringify(input.tools || []),
        JSON.stringify(embedding),
        embedding.length,
      ],
    );
    return true;
  } catch (err) {
    console.warn("[veda-memory] store failed:", err instanceof Error ? err.message : err);
    return false;
  }
}

/** Remove one of this user's own memory items. Returns false when it is not theirs or not found. */
export async function deleteOwnMemoryChunk(companyId: number | string, userId: number | string, id: number): Promise<boolean> {
  await ensureVedaMemoryTables();
  const res = await pool.query(
    `DELETE FROM veda_memory_chunks WHERE id = $1 AND company_id = $2 AND user_id = $3`,
    [id, companyId, userId],
  );
  return (res.rowCount ?? 0) > 0;
}

export async function retrieveSimilarChunks(input: {
  companyId: number | string;
  userId: number | string;
  query: string;
  topK?: number;
  minScore?: number;
}): Promise<MemoryHit[]> {
  const query = String(input.query || "").trim();
  if (query.length < 3) return [];
  try {
    await ensureVedaMemoryTables();
    // Optional semantic matching shares a single deadline across provider fallbacks.
    // Fetch both sets of scoped candidates while the embedding request is in flight.
    const embedding = gatewayEmbed(query, AbortSignal.timeout(600));
    const recentRows = pool.query(
      `SELECT id, content, summary, path, tools, embedding, chunk_kind AS kind
       FROM veda_memory_chunks
       WHERE company_id = $1 AND user_id = $2
       ORDER BY created_at DESC
       LIMIT $3`,
      [input.companyId, input.userId, FETCH_CANDIDATES],
    );
    // Older conversations: anything in the full history that mentions the query's keywords.
    const words = keywordsFor(query);
    const olderRows = words.length
      ? pool.query(
        `SELECT id, content, summary, path, tools, embedding, chunk_kind AS kind
         FROM veda_memory_chunks
         WHERE company_id = $1 AND user_id = $2 AND content ILIKE ANY($3::text[])
         ORDER BY created_at DESC
         LIMIT $4`,
        [input.companyId, input.userId, words.map((w) => `%${w}%`), KEYWORD_CANDIDATES],
      )
      : { rows: [] as any[] };
    const [remote, recent, older] = await Promise.all([embedding, recentRows, olderRows]);
    const localQuery = localEmbed(query);
    const qEmb = remote ?? localQuery;
    const seenIds = new Set<number>();
    const res = { rows: [...recent.rows, ...older.rows].filter((r: any) => {
      const id = Number(r.id);
      if (seenIds.has(id)) return false;
      seenIds.add(id);
      return true;
    }) };
    const scored: MemoryHit[] = [];
    for (const row of res.rows) {
      let emb = row.embedding;
      if (typeof emb === "string") {
        try { emb = JSON.parse(emb); } catch { continue; }
      }
      if (!remote || !Array.isArray(emb) || emb.length !== qEmb.length) {
        // Dimension mismatch (gateway vs local) — compare with local re-embed of content as fallback
        const local = localEmbed(String(row.summary || row.content || ""));
        const score = cosineSimilarity(localQuery, local);
        if (score >= (input.minScore ?? MIN_SCORE)) {
          scored.push({
            id: Number(row.id),
            content: String(row.content || ""),
            summary: row.summary ? String(row.summary) : null,
            path: row.path ? String(row.path) : null,
            tools: Array.isArray(row.tools) ? row.tools.map(String) : [],
            score,
            kind: String(row.kind || "turn"),
          });
        }
        continue;
      }
      const score = cosineSimilarity(qEmb, emb.map(Number));
      if (score >= (input.minScore ?? MIN_SCORE)) {
        scored.push({
          id: Number(row.id),
          content: String(row.content || ""),
          summary: row.summary ? String(row.summary) : null,
          path: row.path ? String(row.path) : null,
          tools: Array.isArray(row.tools) ? row.tools.map(String) : [],
          score,
          kind: String(row.kind || "turn"),
        });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    // Dedupe near-identical summaries
    const out: MemoryHit[] = [];
    const seen = new Set<string>();
    for (const hit of scored) {
      const key = (hit.summary || hit.content).slice(0, 80).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(hit);
      if (out.length >= (input.topK ?? DEFAULT_TOP_K)) break;
    }
    return out;
  } catch (err) {
    console.warn("[veda-memory] retrieve failed:", err instanceof Error ? err.message : err);
    return [];
  }
}

/**
 * Drop chunks that would contaminate the current query
 * (e.g. employee names leaking into asset-list questions).
 */
export function filterMemoryHitsForQuery(query: string, hits: MemoryHit[]): MemoryHit[] {
  const q = String(query || "").toLowerCase();
  const wantsAssets = /\bassets?\b/.test(q) && !/\bemployee|staff|payroll\b/.test(q);
  const wantsEmployees = /\b(employees?|staff|payroll)\b/.test(q);
  const wantsInventory = /\b(stock|sku|inventory|warehouse)\b/.test(q);
  return hits.filter((h) => {
    const c = `${h.summary || ""}\n${h.content}`.toLowerCase();
    if (wantsAssets) {
      if (/\bemployee|madhavi|designation|joining\b/.test(c) && !/\basset\b/.test(c)) return false;
    }
    if (wantsEmployees && /\basset|sku|warehouse\b/.test(c) && !/\bemployee|staff\b/.test(c)) return false;
    if (wantsInventory && /\bemployee|invoice customer\b/.test(c) && !/\bstock|sku|inventory\b/.test(c)) return false;
    // Prefer command_success / preference slightly by keeping them; drop very weak preference noise
    if (h.kind === "preference" && h.score < 0.4) return false;
    return true;
  });
}

/** Prompt block for the LLM — similar past turns only; never override live data tools. */
export function formatMemoryHitsForPrompt(hits: MemoryHit[]): string {
  if (!hits.length) return "";
  const lines = hits.map((h, i) => {
    const score = Math.round(h.score * 100);
    const tools = h.tools.length ? ` tools=${h.tools.join("|")}` : "";
    const path = h.path ? ` path=${h.path}` : "";
    const kind = h.kind ? ` kind=${h.kind}` : "";
    return `${i + 1}. (${score}%)${kind}${tools}${path}\n${h.content.slice(0, 420)}`;
  });
  return [
    "",
    "## Similar past requests (vector memory)",
    "Use these only to interpret phrasing and successful tool patterns for the SAME kind of request.",
    "Do NOT copy old people/names/amounts into a new unrelated question. Prefer live tool results.",
    ...lines,
  ].join("\n");
}

/** Fire-and-forget store after a finished turn. */
export function rememberTurnAsync(input: Parameters<typeof storeMemoryChunk>[0]): void {
  void storeMemoryChunk(input);
}
