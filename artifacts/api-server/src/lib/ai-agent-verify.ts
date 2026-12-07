/**
 * Postconditions before claiming task success.
 */
import type { VedaGoal } from "./ai-agent-goal.js";
import type { ToolObservation } from "./ai-agent-observe.js";

export type VerifyResult = {
  verified: boolean;
  claim: string;
  reasons: string[];
};

export function verifyTaskOutcome(input: {
  goal: VedaGoal;
  observations: ToolObservation[];
  spoken: string;
  claimedDone?: boolean;
}): VerifyResult {
  const { goal, observations, spoken } = input;
  const reasons: string[] = [];
  const ok = observations.filter((o) => o.ok);
  const failed = observations.filter((o) => !o.ok);

  if (goal.needsClarification) {
    return {
      verified: Boolean(spoken.trim()),
      claim: spoken.trim() ? "Asked for clarification" : "Needs clarification",
      reasons: goal.missing.map((m) => `missing:${m}`),
    };
  }

  if (failed.some((f) => f.denied)) {
    return {
      verified: false,
      claim: "Blocked by permissions",
      reasons: failed.filter((f) => f.denied).map((f) => f.error || "denied"),
    };
  }

  if (goal.intent === "data_query" || /\b(how many|what are|list|show me|do we have)\b/i.test(goal.objective)) {
    const dataOk = ok.some(
      (o) =>
        o.count !== undefined
        || o.rowCount !== undefined
        || /^(countRecords|listRecords|search|queryMetric|getFinancialStats)/i.test(o.tool),
    );
    if (!dataOk && /there (is|are) \d+/i.test(spoken)) {
      // spoken claims a number without tool evidence — do not verify
      return {
        verified: false,
        claim: "Answer not grounded in tools",
        reasons: ["spoken_count_without_tool"],
      };
    }
    if (dataOk) {
      reasons.push("data_tool_ok");
      return { verified: true, claim: "Verified with live data tools", reasons };
    }
  }

  if (goal.skill === "ui_dom") {
    const uiOk = ok.some((o) => o.navigatedPath || /navigate|click|fill|open|submit/i.test(o.tool));
    if (uiOk) {
      reasons.push("ui_directive_ok");
      return { verified: true, claim: "UI action accepted", reasons };
    }
  }

  if (goal.skill === "ui_code") {
    const uiCode = ok.some((o) => /preview|sandbox|ui/i.test(o.tool)) || /preview/i.test(spoken);
    return {
      verified: uiCode || /preview|apply/i.test(spoken),
      claim: uiCode ? "UI preview workflow" : "UI request acknowledged",
      reasons: uiCode ? ["ui_sandbox"] : ["ui_ack"],
    };
  }

  if (goal.skill === "chitchat" || goal.skill === "infra") {
    return {
      verified: Boolean(spoken.trim()),
      claim: spoken.trim() ? "Conversational reply" : "Empty reply",
      reasons: ["no_erp_mutation"],
    };
  }

  if (ok.length && !failed.length && spoken.trim()) {
    reasons.push("tools_ok_and_reply");
    return { verified: true, claim: "Completed with tool evidence", reasons };
  }

  if (spoken.trim() && !observations.length) {
    // Pure Q&A / fast path without tools — allow verify only for non-mutation intents
    const mutating = /\b(create|update|save|void|pay|send|delete|confirm)\b/i.test(goal.objective);
    return {
      verified: !mutating,
      claim: mutating ? "Mutation claimed without tools" : "Answered without tools",
      reasons: mutating ? ["mutation_without_tools"] : ["fast_path"],
    };
  }

  return {
    verified: false,
    claim: "Not verified",
    reasons: reasons.length ? reasons : ["insufficient_evidence"],
  };
}

/** User-facing success line — never invent verification. */
export function verifiedSpokenSuffix(verify: VerifyResult): string {
  if (!verify.verified) return "";
  return "";
}
