/**
 * Tool registry wrapper: discovery, permission, arg validation, timeouts.
 */
import type { AgentAuthContext } from "./agent-rbac.js";
import { authorizeTool } from "./agent-rbac.js";
import { getVedaRuntimeConfig } from "./ai-agent-config.js";
import { normalizeEntityKey } from "./ai-agent-entity-registry.js";

export type OpenAiTool = {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: {
      type?: string;
      properties?: Record<string, any>;
      required?: string[];
      additionalProperties?: boolean;
    };
  };
};

export type ToolHandler = (
  args: Record<string, any>,
  ctx: { companyId: number; userId: number; auth: AgentAuthContext; currentPath?: string },
) => Promise<any>;

export type RegisteredTool = {
  name: string;
  description: string;
  schema: OpenAiTool;
  timeoutMs: number;
  skill: "erp" | "ui_dom" | "ui_code" | "infra" | "memory" | "verify" | "general";
  consequential?: boolean;
};

const DEFAULT_TIMEOUT_MS = 45_000;

/**
 * Which tools only read, which need the user's approval, and which act on the
 * screen come from config/veda/agent-config.json ("tools"), not from code.
 * If that section is missing, every tool that is not listed as read-only is
 * treated as needing approval (fail safe), and a warning is logged once.
 */
type ToolLists = {
  readOnly: Set<string>;
  requiresApproval: Set<string> | null;
  uiActions: Set<string>;
  noApproval: Set<string>;
};
let toolListsCache: ToolLists | null = null;

function toolLists(): ToolLists {
  if (toolListsCache) return toolListsCache;
  const cfg = getVedaRuntimeConfig().tools;
  const list = (v: unknown) => new Set(Array.isArray(v) ? v.map(String) : []);
  if (!cfg) console.warn("[veda-tools] config/veda/agent-config.json has no \"tools\" section; all non-read-only tools will need approval");
  toolListsCache = {
    readOnly: list(cfg?.readOnly),
    requiresApproval: Array.isArray(cfg?.requiresApproval) ? list(cfg?.requiresApproval) : null,
    uiActions: list(cfg?.uiActions),
    noApproval: list(cfg?.noApproval),
  };
  return toolListsCache;
}

/**
 * The agent engine's rule (VEDA_BRAIN=engine): anything that can change data needs the user's
 * approval unless it is known to be harmless — it only reads (tools.readOnly), only acts on the
 * screen (tools.uiActions), or is explicitly harmless (tools.noApproval, e.g. remembering a
 * preference the user asked to keep). tools.requiresApproval always asks, even for screen actions
 * such as saving the open form. A new tool is therefore safe by default: nobody has to list it.
 */
function brainNeedsApproval(name: string): boolean {
  const lists = toolLists();
  if (lists.requiresApproval?.has(name)) return true;
  if (lists.readOnly.has(name) || lists.uiActions.has(name) || lists.noApproval.has(name)) return false;
  return true;
}

function needsApproval(name: string): boolean {
  const lists = toolLists();
  return lists.requiresApproval ? lists.requiresApproval.has(name) : !lists.readOnly.has(name);
}

/** Tools that only read data (config "tools.readOnly"). Safe to run in parallel; never need approval. */
export const READ_ONLY_TOOL_NAMES: Pick<ReadonlySet<string>, "has"> = {
  has: (name: string) => toolLists().readOnly.has(name),
};

/**
 * Tools that change stored data: not a read (tools.readOnly) and not only a screen action
 * (tools.uiActions). After one succeeds, the browser refreshes the data it shows.
 */
export function changesStoredData(name: string): boolean {
  const lists = toolLists();
  return !lists.readOnly.has(name) && !lists.uiActions.has(name);
}

/**
 * Safety metadata the AI Agent Engine reads (x_veda on each tool). The engine
 * strips it before the model sees the tools, and waits for the user's approval
 * before asking BizOne to run a tool that requires it.
 */
export function vedaToolMeta(
  name: string,
  opts?: { preApproved?: (name: string) => boolean },
): { read_only: boolean; requires_approval: boolean; category: string } {
  const readOnly = READ_ONLY_TOOL_NAMES.has(name);
  return {
    read_only: readOnly,
    // preApproved: the user said "don't ask, just save" (veda-save-access.ts).
    requires_approval: !readOnly && brainNeedsApproval(name) && !opts?.preApproved?.(name),
    category: skillForTool(name),
  };
}

export function skillForTool(name: string): RegisteredTool["skill"] {
  if (toolLists().uiActions.has(name)) return "ui_dom";
  if (name.startsWith("ui") || name.includes("Preview") || name.includes("Sandbox")) return "ui_code";
  if (name.includes("Screenshot") || name.includes("assert")) return "verify";
  return "erp";
}

export function buildToolRegistry(tools: readonly OpenAiTool[]): Map<string, RegisteredTool> {
  const map = new Map<string, RegisteredTool>();
  for (const t of tools) {
    const name = t.function?.name;
    if (!name) continue;
    map.set(name, {
      name,
      description: String(t.function.description || ""),
      schema: t,
      timeoutMs: DEFAULT_TIMEOUT_MS,
      skill: skillForTool(name),
      consequential: needsApproval(name),
    });
  }
  return map;
}

/**
 * The one enum value that differs from what was sent only in case, spaces/hyphens for underscores,
 * or singular/plural; null when none or more than one does.
 */
export function nearEnumValue(value: unknown, enumVals: unknown[]): unknown {
  if (typeof value !== "string") return null;
  const norm = (s: string) => s.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const one = (s: string) => norm(s).replace(/ies$/, "y").replace(/s$/, "");
  const v = norm(value);
  const exact = enumVals.filter((e) => typeof e === "string" && norm(e) === v);
  if (exact.length === 1) return exact[0];
  const plural = enumVals.filter((e) => typeof e === "string" && one(e) === one(value));
  return plural.length === 1 ? plural[0] : null;
}

/** Arguments the app adds to every call itself: never the model's value for a missing one. */
const IGNORED_EXTRA_ARGS = new Set(["confirmed", "userConfirmed", "summary", "reason"]);

/** Lightweight JSON-schema-ish required-field validation (no zod dependency). */
export function validateToolArgs(
  tool: RegisteredTool,
  args: Record<string, any>,
): { ok: true; args: Record<string, any> } | { ok: false; error: string } {
  const required: string[] = tool.schema.function.parameters?.required || [];
  const props = tool.schema.function.parameters?.properties || {};
  const cleaned: Record<string, any> = { ...(args || {}) };
  const empty = (v: unknown) => v === undefined || v === null || v === "";
  for (const key of required) {
    if (!empty(cleaned[key])) continue;
    // The value came under another name (clickUiControl {name} for label, openRecord {idOrName} for
    // id; chat of 2026-12-16): when exactly one argument is not one of the tool's own, it is that one.
    const strays = Object.keys(cleaned).filter((k) => !(k in props) && !IGNORED_EXTRA_ARGS.has(k) && !empty(cleaned[k]));
    if (strays.length === 1 && required.filter((r) => empty(cleaned[r])).length === 1) {
      cleaned[key] = cleaned[strays[0]];
      delete cleaned[strays[0]];
      continue;
    }
    return { ok: false, error: `Missing required argument: ${key}` };
  }
  for (const [key, spec] of Object.entries(props)) {
    if (cleaned[key] === undefined) continue;
    const enumVals = Array.isArray((spec as any)?.enum) ? (spec as any).enum : null;
    const optional = !required.includes(key);
    // An optional choice sent empty (searchQuotations status ""): the same as not sending it.
    if (enumVals && optional && empty(cleaned[key])) { delete cleaned[key]; continue; }
    if (enumVals && !enumVals.includes(cleaned[key])) {
      // The same value spelt another way ("employee" for employees, "Sales Order" for sales_orders):
      // use it. Chat of 2026-12-11: navigateTo key "employee" stopped a page of the all-pages run.
      let near = nearEnumValue(cleaned[key], enumVals);
      // A record type by another of its names ("supplier_quotations" is purchase_quotations): the
      // registry's own names for it.
      if (near === null && key === "entity" && typeof cleaned[key] === "string") {
        const known = normalizeEntityKey(cleaned[key]);
        if (enumVals.includes(known)) near = known;
      }
      if (near === null) {
        // An optional choice the tool does not have (listRecords sort "name"): its default is used.
        if (optional) { delete cleaned[key]; continue; }
        return { ok: false, error: `Invalid ${key}: expected one of ${enumVals.join(", ")}` };
      }
      cleaned[key] = near;
    }
    const typ = String((spec as any)?.type || "");
    if (typ === "integer" || typ === "number") {
      const n = Number(cleaned[key]);
      if (!Number.isFinite(n)) {
        return { ok: false, error: `Invalid ${key}: expected a number${key === "id" ? " (find the record's id first with searchRecords or getRecord)" : ""}` };
      }
      if (typ === "integer") cleaned[key] = Math.trunc(n);
      else cleaned[key] = n;
    }
    if (typ === "boolean" && typeof cleaned[key] !== "boolean") {
      if (cleaned[key] === "true" || cleaned[key] === 1) cleaned[key] = true;
      else if (cleaned[key] === "false" || cleaned[key] === 0) cleaned[key] = false;
      else return { ok: false, error: `Invalid ${key}: expected boolean` };
    }
  }
  return { ok: true, args: cleaned };
}

export function authorizeRegisteredTool(
  auth: AgentAuthContext,
  tool: RegisteredTool,
  args: Record<string, any>,
  currentPath?: string,
): { error: string; denied: true } | null {
  return authorizeTool(auth, tool.name, args, currentPath);
}

export async function withToolTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Tool timeout: ${label}`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function listRegistryCatalog(registry: Map<string, RegisteredTool>): Array<{ name: string; skill: string; consequential: boolean }> {
  return [...registry.values()].map((t) => ({
    name: t.name,
    skill: t.skill,
    consequential: Boolean(t.consequential),
  }));
}
