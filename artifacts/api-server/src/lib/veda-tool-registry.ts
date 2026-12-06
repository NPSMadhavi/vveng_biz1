/**
 * Tool registry wrapper: discovery, permission, arg validation, timeouts.
 */
import type { AgentAuthContext } from "./agent-rbac.js";
import { authorizeTool } from "./agent-rbac.js";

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
const CONSEQUENTIAL = new Set([
  "submitCurrentForm",
  "confirmDocument",
  "voidInvoice",
  "knockOffInvoice",
  "sendDocumentEmail",
  "createInvoice",
  "createQuotation",
  "createPurchaseOrder",
  "createEmployee",
  "createAsset",
  "createStockItem",
  "applyPreviewToApp",
]);

const UI_DOM = new Set([
  "navigateTo", "goBack", "scrollPage", "clickUiControl", "clickControl",
  "fillCurrentForm", "submitCurrentForm", "previewCurrentDocument", "downloadCurrentDocument",
  "openForm", "openDirectoryForm", "openRecord", "closeDialog", "cancelForm", "closePanel",
  "waitForPath", "assertVisible",
]);

export function skillForTool(name: string): RegisteredTool["skill"] {
  if (UI_DOM.has(name)) return "ui_dom";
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
      consequential: CONSEQUENTIAL.has(name),
    });
  }
  return map;
}

/** Lightweight JSON-schema-ish required-field validation (no zod dependency). */
export function validateToolArgs(
  tool: RegisteredTool,
  args: Record<string, any>,
): { ok: true; args: Record<string, any> } | { ok: false; error: string } {
  const required = tool.schema.function.parameters?.required || [];
  const props = tool.schema.function.parameters?.properties || {};
  const cleaned: Record<string, any> = { ...(args || {}) };
  for (const key of required) {
    if (cleaned[key] === undefined || cleaned[key] === null || cleaned[key] === "") {
      return { ok: false, error: `Missing required argument: ${key}` };
    }
  }
  for (const [key, spec] of Object.entries(props)) {
    if (cleaned[key] === undefined) continue;
    const enumVals = Array.isArray((spec as any)?.enum) ? (spec as any).enum : null;
    if (enumVals && !enumVals.includes(cleaned[key])) {
      return { ok: false, error: `Invalid ${key}: expected one of ${enumVals.join(", ")}` };
    }
    const typ = String((spec as any)?.type || "");
    if (typ === "integer" || typ === "number") {
      const n = Number(cleaned[key]);
      if (!Number.isFinite(n)) return { ok: false, error: `Invalid ${key}: expected a number` };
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
