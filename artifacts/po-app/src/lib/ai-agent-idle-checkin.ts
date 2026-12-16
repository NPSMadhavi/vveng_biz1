/**
 * What she does when the user has said nothing for a while in a conversation: keep listening
 * quietly, then stand by. She never adds a check-in of her own ("Anything else I can help with?"
 * came as a second bubble after her real reply), so only the agent's reply shows.
 * Pure, so each case is tested.
 */

/** She asked the user something and is waiting for the answer. */
export function awaitsAnswer(lastAssistant: string): boolean {
  const t = String(lastAssistant || "").replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (/\?["')\]]*$/.test(t)) return true;
  // A question in the reply's last sentence, even without a question mark (speech-to-text replies).
  const last = t.split(/(?<=[.!?])\s+/).pop() || t;
  return /\b(?:which|what|who|whom|when|where|how many|how much|shall i|should i|do you want|would you like|can you (?:tell|give|confirm)|please (?:tell|say|give|confirm|choose|pick|select))\b/i.test(last);
}

/**
 * Silent extra rounds of listening while a question (her greeting included) or a form is still
 * open (10 s each): about two minutes. Standing by is silent, so it must not come while the user
 * is still thinking, reading or looking something up; 30 s felt like her switching off.
 */
export const PATIENT_ROUNDS = 11;

/** Silent rounds after a finished task before standing by: about a minute (20 s cut people off mid-conversation). */
export const DONE_ROUNDS = 5;

export type IdleDecision = "keep_listening" | "standby";

export function idleCheckIn(input: {
  lastAssistant: string;
  /** A form is open on screen (being filled in, not saved yet). */
  formOpen: boolean;
  /** Unused: there is no spoken check-in any more (kept so older callers still compile). */
  prompted?: boolean;
  /** Quiet rounds already waited through silently. */
  quietRounds: number;
}): IdleDecision {
  const busy = awaitsAnswer(input.lastAssistant) || input.formOpen;
  return input.quietRounds < (busy ? PATIENT_ROUNDS : DONE_ROUNDS) ? "keep_listening" : "standby";
}
