/**
 * Two ways a form-filling turn went wrong on Create Payroll:
 *
 * 1. "Do you want to add a new earning?" → "no save it this one". The "no" answers the offer; the
 *    rest is an order to save. Passed on as the answer to the waiting question, the engine heard
 *    only the "no" ("Okay, I'll keep the form open") and then looped back to "I need to add an
 *    earning or deduction". Here the turn becomes: add nothing more, save the open form now and
 *    report what the screen shows.
 *
 * 2. "Mobile Allowance is required" / "Basic Salary is still blank" when the live form shows the
 *    field is optional or already holds a value. Such a claim is checked against the last screen
 *    report, and the model is sent back once with the real state.
 */
import type { ScreenField } from "./ai-agent-screen-check.js";

function clean(text: string): string {
  return String(text || "").replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
}

const DECLINE_LEAD = /^(?:no|nah|nope|no thanks?|no thank you|not needed|no need|don'?t|do not|skip (?:it|that))\b[\s,.!-]*/i;

export type FieldClaim = { label: string; claim: "required" | "blank"; actual: string };

const REQUIRED_CLAIM = /\b(?:is|are|as)\s+(?:a\s+)?(?:required|mandatory|compulsory)\b|\brequired\s+field\b|\bmust\s+(?:be\s+filled|have\s+a\s+value)\b|\bneeds?\s+(?:to\s+be\s+filled|a\s+value)\b/i;
const BLANK_CLAIM = /\b(?:is|are)\s+(?:still\s+)?(?:blank|empty|missing|not\s+(?:filled|set|entered))\b|\bhas(?:n'?t| not)\s+been\s+(?:filled|set|entered)\b|\bleft\s+(?:blank|empty)\b/i;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function labelOf(f: ScreenField): string {
  return String(f.label || f.key || "").replace(/\*/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Sentences of the reply that call a field required or blank while the live form says otherwise:
 * the field is optional (no "required" mark), or already holds a value. Each field once.
 */
export function falseFieldClaims(reply: string, fields: ScreenField[] | undefined): FieldClaim[] {
  const list = (fields || []).filter((f) => labelOf(f).length >= 3);
  if (!reply || !list.length) return [];
  const sentences = clean(reply).split(/(?<=[.!?])\s+|\n+/);
  const out: FieldClaim[] = [];
  const seen = new Set<string>();
  // Longest labels first, so "Mobile Allowance" is matched before "Allowance".
  const byLength = [...list].sort((a, b) => labelOf(b).length - labelOf(a).length);
  for (const sentence of sentences) {
    let rest = sentence;
    for (const f of byLength) {
      const label = labelOf(f);
      const re = new RegExp(`\\b${escapeRe(label)}\\b`, "i");
      if (!re.test(rest)) continue;
      rest = rest.replace(re, " ");
      if (seen.has(label.toLowerCase())) continue;
      // "Month is required; Mobile Allowance is optional": the claim is about another field.
      if (new RegExp(`\\b${escapeRe(label)}\\s+(?:is|are)\\s+(?:optional|not\\s+required)`, "i").test(sentence)) continue;
      const value = String(f.value ?? "").trim();
      if (REQUIRED_CLAIM.test(sentence) && !f.required) {
        seen.add(label.toLowerCase());
        out.push({ label, claim: "required", actual: value ? `optional, holds "${value}"` : "optional (no required mark)" });
      } else if (BLANK_CLAIM.test(sentence) && value) {
        seen.add(label.toLowerCase());
        out.push({ label, claim: "blank", actual: `holds "${value}"` });
      }
    }
  }
  return out;
}

/** Sent back to the model once when its reply contradicts the live form. */
export function fieldTruthMessage(userText: string, claims: FieldClaim[]): string {
  const facts = claims.map((c) => `${c.label}: ${c.actual}`).join("; ");
  return `${clean(userText)}\n\n(Your last reply said something the live form does not show. On the form now: ${facts}. ` +
    "Read the form with getScreenState and answer from what it shows: never call a field required unless the form marks it required, " +
    "never call a field blank when it holds a value, and keep the numbers the user gave. Then carry on with the user's request.)";
}
