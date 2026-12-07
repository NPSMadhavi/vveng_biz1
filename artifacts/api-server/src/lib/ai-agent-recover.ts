/**
 * Server-side recovery hints when tools fail or progress stalls.
 */
import type { VedaGoal } from "./ai-agent-goal.js";
import type { ToolObservation } from "./ai-agent-observe.js";
import type { EvalResult } from "./ai-agent-evaluate.js";

export type RecoverAction =
  | { type: "clarify"; message: string }
  | { type: "retry_tool"; tool: string; note: string }
  | { type: "alternate"; message: string }
  | { type: "soft_fail"; message: string }
  | { type: "none" };

const MAX_RETRIES = 2;

export function planRecovery(input: {
  goal: VedaGoal;
  observations: ToolObservation[];
  evalResult: EvalResult;
  retryCount: number;
}): RecoverAction {
  const { goal, observations, evalResult, retryCount } = input;
  if (goal.needsClarification && goal.clarificationAsk) {
    return { type: "clarify", message: goal.clarificationAsk };
  }
  const denied = observations.find((o) => o.denied);
  if (denied) {
    return {
      type: "soft_fail",
      message: denied.error || "You don't have permission for that action.",
    };
  }
  const lastFail = [...observations].reverse().find((o) => !o.ok);
  if (lastFail && retryCount < MAX_RETRIES) {
    if (/timeout/i.test(lastFail.error || "")) {
      return { type: "retry_tool", tool: lastFail.tool, note: "Timed out — retry once" };
    }
    if (/not found|no .* matching/i.test(lastFail.summary + (lastFail.error || ""))) {
      return {
        type: "clarify",
        message: "I couldn't find an exact match. Can you give the exact name or document number?",
      };
    }
    return { type: "retry_tool", tool: lastFail.tool, note: lastFail.error || "Retry failed tool" };
  }
  if (!evalResult.enough && goal.skill === "erp") {
    return {
      type: "alternate",
      message: "I couldn't finish that lookup cleanly. Try naming the module or record more specifically.",
    };
  }
  if (!evalResult.enough) {
    return {
      type: "soft_fail",
      message: "I didn't catch that clearly — could you say it again in one short request?",
    };
  }
  return { type: "none" };
}
