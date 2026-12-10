import type { ToolSpec } from "./ai-agent-tool-registry.js";

/**
 * Structured turn state for the model-driven Veda agent.
 * Contains zero regex-based NL intent/slot heuristics; the configured AI model
 * controls intent, planning, tool selection, arguments, and responses.
 */
export interface VedaTurnState {
  objective: string;
  companyId: number;
  userId: number;
  currentPath?: string;
}

export function createTurnState(input: {
  userText: string;
  companyId: number;
  userId: number;
  currentPath?: string;
}): VedaTurnState {
  return {
    objective: String(input.userText || "").trim().slice(0, 400),
    companyId: input.companyId,
    userId: input.userId,
    currentPath: input.currentPath,
  };
}

/**
 * Risk classification is strictly driven by the structured tool registry,
 * never by natural-language regexes on user input.
 */
export function isToolConsequential(tool: Pick<ToolSpec, "consequential"> | undefined): boolean {
  return Boolean(tool?.consequential);
}
