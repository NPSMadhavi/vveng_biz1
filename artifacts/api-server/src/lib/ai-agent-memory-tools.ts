/**
 * Long-term memory tools for VEDA_BRAIN=engine: remember, recall and forget.
 *
 * Stored in the existing veda_memory_chunks table (kind "preference" for facts),
 * scoped to one company and one user. No new tables, no schema change.
 * Definitions, limits, wording and the secret filter live in
 * config/veda/memory-tools.json. Only offered on the brain path, so the
 * existing Veda path keeps exactly the tools it had.
 */
import { readVedaTextConfig } from "./ai-agent-config.js";
import { deleteOwnMemoryChunk, retrieveSimilarChunks, storeMemoryChunk, type MemoryHit } from "./ai-agent-memory-vectors.js";

type MemoryToolsConfig = {
  maxFactChars?: number;
  recallTopK?: number;
  blockedPatterns?: string[];
  messages?: Record<string, string>;
  tools?: Array<{ type: "function"; function: { name: string; description?: string; parameters?: any } }>;
};

let cached: MemoryToolsConfig | null = null;

function config(): MemoryToolsConfig {
  if (cached) return cached;
  try {
    cached = JSON.parse(readVedaTextConfig("memory-tools.json") || "{}") as MemoryToolsConfig;
  } catch {
    console.warn("[veda-memory-tools] config/veda/memory-tools.json is not valid JSON; memory tools are off");
    cached = {};
  }
  return cached;
}

/** "(?i)..." in config means case-insensitive (JavaScript has no inline flag). */
function compile(pattern: string): RegExp | null {
  const insensitive = pattern.startsWith("(?i)");
  try {
    return new RegExp(insensitive ? pattern.slice(4) : pattern, insensitive ? "i" : "");
  } catch {
    console.warn("[veda-memory-tools] ignoring invalid blockedPatterns entry");
    return null;
  }
}

export function memoryTools(): NonNullable<MemoryToolsConfig["tools"]> {
  return Array.isArray(config().tools) ? config().tools! : [];
}

export function isMemoryTool(name: string): boolean {
  return memoryTools().some((t) => t.function.name === name);
}

/** Secrets are never remembered, whatever the model decides. */
export function looksSecret(text: string): boolean {
  return (config().blockedPatterns || []).some((p) => compile(p)?.test(text));
}

function say(key: string): string {
  return String(config().messages?.[key] || key);
}

export type MemoryStore = {
  store: typeof storeMemoryChunk;
  recall: typeof retrieveSimilarChunks;
  remove: typeof deleteOwnMemoryChunk;
};
const realStore: MemoryStore = { store: storeMemoryChunk, recall: retrieveSimilarChunks, remove: deleteOwnMemoryChunk };

export async function runMemoryTool(
  name: string,
  args: Record<string, any>,
  scope: { companyId: number | string; userId: number | string; sessionId?: string },
  deps: MemoryStore = realStore,
): Promise<any> {
  const cfg = config();
  if (name === "rememberAboutUser") {
    const fact = String(args?.fact || "").replace(/\s+/g, " ").trim();
    if (!fact) return { error: say("empty") };
    if (looksSecret(fact)) return { error: say("blocked"), denied: true };
    const max = Number(cfg.maxFactChars) > 0 ? Number(cfg.maxFactChars) : 500;
    const ok = await deps.store({
      companyId: scope.companyId, userId: scope.userId, sessionId: scope.sessionId,
      kind: "preference", user: fact.slice(0, max), tools: ["rememberAboutUser"],
    });
    return ok ? { remembered: true, fact: fact.slice(0, max), message: say("remembered") } : { error: "Could not save that memory." };
  }
  if (name === "recallMemory") {
    const query = String(args?.query || "").trim();
    const hits: MemoryHit[] = await deps.recall({
      companyId: scope.companyId, userId: scope.userId, query,
      topK: Number(cfg.recallTopK) > 0 ? Number(cfg.recallTopK) : 6,
    });
    // The model judges relevance itself; no keyword filtering here.
    return {
      memories: hits.map((h) => ({
        id: h.id,
        kind: h.kind,
        text: (h.summary && h.kind === "preference" ? h.summary : h.content).slice(0, 600),
        relevance: Math.round(h.score * 100) / 100,
      })),
    };
  }
  if (name === "forgetMemory") {
    const id = Number(args?.memoryId);
    if (!Number.isInteger(id) || id <= 0) return { error: say("notFound") };
    return (await deps.remove(scope.companyId, scope.userId, id)) ? { forgotten: true, message: say("forgotten") } : { error: say("notFound") };
  }
  return { error: `Unknown memory tool: ${name}` };
}

/** For tests: drop the cached config. */
export function resetMemoryToolsConfig(): void {
  cached = null;
}
