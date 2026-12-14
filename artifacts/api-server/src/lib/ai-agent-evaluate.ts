/**
 * Score whether tool observations advance the structured goal.
 */
import type { VedaGoal } from "./ai-agent-goal.js";
import type { ToolObservation } from "./ai-agent-observe.js";

export type EvalResult = {
  score: number; // 0..1
  enough: boolean;
  reasons: string[];
  failedTools: string[];
};

export function evaluateGoalProgress(goal: VedaGoal, observations: ToolObservation[], spoken: string): EvalResult {
  const reasons: string[] = [];
  const failedTools = observations.filter((o) => !o.ok).map((o) => o.tool);
  if (!observations.length && !spoken.trim()) {
    return { score: 0, enough: false, reasons: ["No tools ran and no reply yet"], failedTools };
  }
  let score = 0;
  if (spoken.trim()) {
    score += 0.25;
    reasons.push("Have a spoken reply");
  }
  const okObs = observations.filter((o) => o.ok);
  if (okObs.length) {
    score += Math.min(0.45, 0.15 * okObs.length);
    reasons.push(`${okObs.length} successful tool observation(s)`);
  }
  if (goal.skill === "erp" || goal.intent === "data_query") {
    const dataTools = okObs.filter((o) =>
      /^(count|list|get|search|query)/i.test(o.tool) || o.count !== undefined || o.rowCount !== undefined,
    );
    if (dataTools.length) {
      score += 0.2;
      reasons.push("Live data tools succeeded");
    } else if (observations.length) {
      reasons.push("Expected data tools for this query");
    }
  }
  if (goal.skill === "ui_dom") {
    if (okObs.some((o) => o.navigatedPath || /navigate|click|fill|open/i.test(o.tool))) {
      score += 0.2;
      reasons.push("UI action observed");
    }
  }
  if (failedTools.length) {
    score = Math.max(0, score - 0.2 * failedTools.length);
    reasons.push(`Failed tools: ${failedTools.join(", ")}`);
  }
  if (goal.needsClarification && !spoken.trim()) {
    return { score: 0.1, enough: false, reasons: ["Clarification still needed"], failedTools };
  }
  const enough = score >= 0.45 || (spoken.trim().length > 0 && failedTools.length === 0 && (okObs.length > 0 || goal.skill === "chitchat"));
  return { score: Math.min(1, score), enough, reasons, failedTools };
}
