/**
 * Structured goal extraction for multi-part / ambiguous requests.
 * Prefer LLM JSON when available; fall back to heuristic parse.
 */
import { classifyIntent, type VedaIntent } from "./ai-agent-agent-route.js";
import { isUiDesignRequest } from "./ai-agent-ui-intent.js";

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

const CONSEQUENTIAL_RE = /\b(void|delete|remove|pay|knock\s*off|send\s+email|confirm\s+(?:the\s+)?(?:invoice|order)|save\s+(?:and\s+)?(?:submit|send))\b/i;

function skillFromIntent(intent: VedaIntent | "ui_design", text: string): VedaSkillHint {
  // UI generation is not part of the normal ERP assistant skill set.
  // Detected design requests are clarified/refused on the chat path; do not plan ui_code work.
  if (intent === "ui_design" || isUiDesignRequest(text)) return "unclear";
  if (intent === "infra_monitor") return "infra";
  if (intent === "chitchat") return "chitchat";
  if (intent === "navigate" || intent === "ui_control" || intent === "form_action") return "ui_dom";
  if (intent === "data_query") return "erp";
  return "unclear";
}

function extractSlots(text: string): Record<string, string> {
  const slots: Record<string, string> = {};
  const sku = text.match(/\b(?:sku|item\s*code|product\s*code)\s*[:=]?\s*([A-Za-z0-9._/-]+)/i);
  if (sku) slots.sku = sku[1];
  const qty = text.match(/\b(?:qty|quantity)\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
  if (qty) slots.qty = qty[1];
  const named = text.match(/\b(?:for|named|called)\s+([A-Z][\w .'-]{1,60})/);
  if (named && !/^(a|an|the|new|this|that)\b/i.test(named[1])) slots.party = named[1].trim();
  const doc = text.match(/\b((?:INV|QT|PO|DO|PI|PQ|SO)-?\d[\w-]*)\b/i);
  if (doc) slots.docNumber = doc[1].toUpperCase();
  return slots;
}

function heuristicSteps(text: string, intent: VedaIntent | "ui_design"): string[] {
  const t = text.toLowerCase();
  const steps: string[] = [];
  if (/\b(open|go to|navigate|show)\b/.test(t) || intent === "navigate") steps.push("Navigate to the relevant page");
  if (/\b(search|find|look up|how many|what are|list|show me)\b/.test(t) || intent === "data_query") {
    steps.push("Look up live records with read tools");
  }
  if (/\b(create|add|new|fill|update|set|save|confirm|send)\b/.test(t) || intent === "form_action") {
    steps.push("Apply authorized mutations or form fills");
  }
  if (intent === "ui_design") steps.push("Draft UI in sandbox and ask for approval before apply");
  if (intent === "ui_control") steps.push("Perform in-app UI action and confirm result");
  if (!steps.length) steps.push("Understand the request and answer or ask one clarifying question");
  steps.push("Verify the outcome before claiming success");
  return steps;
}

/** Heuristic goal — used when LLM goal parse is unavailable or fails. */
export function parseGoalHeuristic(text: string): VedaGoal {
  const raw = String(text || "").split("\n")[0].trim();
  const intent = isUiDesignRequest(raw) ? "ui_design" : classifyIntent(raw);
  const slots = extractSlots(raw);
  const multiPart =
    (raw.match(/\b(?:and|then|also|after that|plus)\b/gi) || []).length >= 1
    && raw.split(/\s+/).length >= 8;
  const missing: string[] = [];
  if (/\b(create|add|new)\b/i.test(raw) && /\b(invoice|quotation|purchase\s*order|sales\s*order)\b/i.test(raw) && !slots.party) {
    missing.push("customer or vendor name");
  }
  if (/\b(create|add)\b/i.test(raw) && /\basset\b/i.test(raw) && !/\b(?:named|called|laptop|server|printer|[A-Za-z]{3,}\s+[A-Za-z]{3,})\b/i.test(raw.replace(/\b(create|add|new|an?|the|asset|fixed)\b/gi, ""))) {
    // only if utterance is bare "create asset"
    if (/^(?:(?:please|veda)\s+)?(?:create|add|new)\s+(?:an?\s+)?(?:fixed\s+)?asset\.?$/i.test(raw)) {
      missing.push("asset name");
    }
  }
  const risk: VedaRisk = CONSEQUENTIAL_RE.test(raw) ? "high" : multiPart ? "medium" : "low";
  const needsClarification = missing.length > 0;
  return {
    objective: raw.slice(0, 240) || "Help the user",
    intent,
    skill: skillFromIntent(intent, raw),
    slots,
    missing,
    steps: heuristicSteps(raw, intent),
    risk,
    multiPart,
    needsClarification,
    clarificationAsk: needsClarification
      ? `I need ${missing.join(" and ")} before I continue.`
      : undefined,
  };
}

export function planFromGoal(goal: VedaGoal): Array<{ id: string; title: string }> {
  return goal.steps.map((title, i) => ({ id: `s${i + 1}`, title }));
}

export function goalNeedsApproval(goal: VedaGoal): boolean {
  return goal.risk === "high";
}
