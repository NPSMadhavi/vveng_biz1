/**
 * Postconditions before claiming task success.
 */
import type { VedaGoal } from "./ai-agent-goal.js";
import type { ToolObservation } from "./ai-agent-observe.js";
import { READ_ONLY_TOOL_NAMES } from "./ai-agent-tool-registry.js";

/**
 * Screen tools that only look or move around: no form is filled, nothing is clicked or saved.
 * (fillCurrentForm, submitCurrentForm, clickUiControl, clickControl and pageAction can change data.)
 */
const LOOK_ONLY_TOOLS = new Set([
  "getScreenState", "navigateTo", "goBack", "scrollPage", "openRecord", "openForm", "openDirectoryForm",
  "closeDialog", "closePanel", "waitForPath", "assertVisible", "assertSelector", "capturePageScreenshot",
  "previewCurrentDocument", "downloadCurrentDocument",
]);

/** Only reads records or looks at the screen: config tools.readOnly plus the look-only screen tools. */
/**
 * The reply ends by asking the user something ("What would you like to name it?", "Which customer
 * is this for?"): it is waiting for them, not reporting a change.
 */
export function asksTheUser(text: string): boolean {
  const t = String(text || "").trim().replace(/["'’”)\]]+$/, "");
  return /\?$/.test(t);
}

export function isReadOnlyTool(name: string): boolean {
  return READ_ONLY_TOOL_NAMES.has(name) || LOOK_ONLY_TOOLS.has(name);
}

/**
 * The reply says the agent changed data ("I've saved…", "it has been posted"). Record details such
 * as "created on 5 Feb" or "status: sent" are not claims.
 */
const CLAIMS_CHANGE = new RegExp([
  // Done: "I've sent it", "it has been posted".
  String.raw`\b(?:i(?:'ve|\s+have)?|it(?:'s|\s+has\s+been)|has\s+been|have\s+been)\s+(?:now\s+|successfully\s+|just\s+)?(?:updated|saved|renamed|changed|created|deleted|removed|submitted|confirmed|voided|recorded|sent|emailed|paid|posted|added|knocked\s+off)\b`,
  // Doing it now: "Sending INV11 to … now", "I'm saving the invoice". Only at the start of a
  // sentence or after "I'm", so "before sending it, please confirm" is not a claim.
  String.raw`(?:^|[.!?]\s+|\bi(?:'m|\s+am)\s+)(?:now\s+)?(?:sending|emailing|saving|submitting|posting|creating|updating|deleting|voiding|confirming|recording)\b`,
  // Announced as done: "Saved! Priya is now in your employee list.", "Sent.", "All saved:".
  String.raw`(?:^|[.!?]\s+)(?:all\s+|done[,!.]?\s+)?(?:saved|sent|created|posted|submitted|updated|deleted|emailed|added)\s*[!.](?!\d)`,
  String.raw`\bis\s+now\s+(?:in|on|part\s+of)\s+(?:your|the)\b[^.!?]{0,40}\b(?:list|records?|register)\b`,
  // About to, as if it will happen without another step: "I'll send it now", "let me save it".
  String.raw`\b(?:i(?:'ll|\s+will|'m\s+going\s+to|\s+am\s+going\s+to)|let\s+me)\s+(?:now\s+)?(?:send|email|save|submit|post|create|update|delete|void|confirm|record)\b`,
].join("|"), "i");

/**
 * The reply says stored data was changed or is being changed (sent, saved, posted…). True only
 * when a tool that can change data did it this turn; opening or showing a record does not.
 */
export function claimsDataChange(text: string): boolean {
  return CLAIMS_CHANGE.test(String(text || "").trim());
}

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
  /** Which tools only read; isReadOnlyTool by default (tests pass their own). */
  readOnly?: (tool: string) => boolean;
}): VerifyResult {
  const { goal, observations, spoken } = input;
  const readOnly = input.readOnly || isReadOnlyTool;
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
    const denied = failed.filter((f) => f.denied);
    // "Inventory isn't enabled for this company's setup" is the company's setup, not the user's role.
    const notEnabled = denied.every((f) => /isn't enabled|not enabled/i.test(String(f.error || "")));
    const why = notEnabled ? "module not enabled for this company" : "blocked by permissions";
    const steps = denied.map((f) => f.tool).join(", ");
    return {
      verified: false,
      // Steps that did work this turn are not hidden behind one refused step.
      claim: ok.length ? `Partly done — ${steps} ${why}` : (notEnabled ? "Module not enabled for this company" : "Blocked by permissions"),
      reasons: denied.map((f) => f.error || "denied"),
    };
  }

  // Read-only turn: it searched, listed, read records or looked at the screen and changed nothing.
  // The answer comes from the records it read, so it is not "Not verified" (that is for changes).
  const onlyRead = observations.length > 0 && observations.every((o) => readOnly(o.tool));
  if (onlyRead && CLAIMS_CHANGE.test(spoken)) {
    // "I've renamed it" after only reading: a change claimed that no tool made.
    return { verified: false, claim: "Not verified", reasons: ["change_claimed_without_change_tool"] };
  }
  if (onlyRead && spoken.trim()) {
    if (ok.some((o) => !LOOK_ONLY_TOOLS.has(o.tool) && o.tool !== "getScreenState")) {
      return { verified: true, claim: "Read from records", reasons: ["read_only_tools_ok"] };
    }
    if (ok.length) {
      return { verified: true, claim: "Read from the screen", reasons: ["look_only_tools_ok"] };
    }
    return { verified: false, claim: "Could not read the records", reasons: ["read_only_tools_failed"] };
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
    // No tool ran. Judged by what the reply says, not by the words of the request: "create a
    // project" answered with "What would you like to name it?" claims nothing.
    if (CLAIMS_CHANGE.test(spoken)) {
      return { verified: false, claim: "Mutation claimed without tools", reasons: ["mutation_without_tools"] };
    }
    if (asksTheUser(spoken)) {
      return { verified: true, claim: "Asked for details", reasons: ["question_no_change_claimed"] };
    }
    return { verified: true, claim: "Answered without tools", reasons: ["fast_path"] };
  }

  // "Not verified" is kept for changes: a tool that can change data ran, or the reply says something
  // changed, and nothing confirmed it.
  const changeAttempted = observations.some((o) => !readOnly(o.tool));
  if (!changeAttempted && !CLAIMS_CHANGE.test(spoken)) {
    return {
      verified: ok.length > 0,
      claim: ok.length ? "Nothing changed" : "No result",
      reasons: reasons.length ? reasons : ["no_change_attempted"],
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
