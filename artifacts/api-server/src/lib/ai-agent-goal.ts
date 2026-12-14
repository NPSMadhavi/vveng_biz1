/**
 * The goal record kept for each agent turn (run log, plan event).
 */
import type { VedaIntent } from "./ai-agent-agent-route.js";

export type VedaRisk = "low" | "medium" | "high";
export type VedaSkillHint = "erp" | "ui_dom" | "ui_code" | "infra" | "chitchat" | "unclear";

export type VedaGoal = {
  objective: string;
  intent: VedaIntent | "ui_design";
  skill: VedaSkillHint;
  slots: Record<string, string>;
  missing: string[];
  steps: string[];
  risk: VedaRisk;
  multiPart: boolean;
  needsClarification: boolean;
  clarificationAsk?: string;
};

/**
 * The turn's goal as recorded for the run log. Code does not work out what the user meant: the
 * objective is their words, and the model decides intent, steps and when to ask.
 */
export function goalFromTurn(text: string): VedaGoal {
  const raw = String(text || "").split(/\r?\n/)[0].trim();
  return {
    objective: raw.slice(0, 240) || "Help the user",
    intent: "unclear",
    skill: "unclear",
    slots: {},
    missing: [],
    steps: ["Decide from the screen and conversation", "Act through tools", "Verify before claiming success"],
    risk: "low",
    multiPart: false,
    needsClarification: false,
  };
}

export function planFromGoal(goal: VedaGoal): Array<{ id: string; title: string }> {
  return goal.steps.map((title, i) => ({ id: `s${i + 1}`, title }));
}
