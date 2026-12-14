/**
 * "Have I filled all the necessary details?", "is anything missing on the form?", "are all
 * required fields done?": only the live form can answer that. The answer must come from
 * getScreenState (the fields' values and errors now), never from memory of what was said.
 */

const FORM_WORDS = /\b(?:fields?|details?|form|everything|info(?:rmation)?|entries|values?)\b/i;
const COMPLETE_WORDS = /\b(?:filled|fill(?:ed)?\s+in|complete(?:d)?|done|all\s+set|missing|left|empty|blank|required|necessary|mandatory|enough|ready\s+to\s+save|anything\s+else\s+(?:to|i\s+need))\b/i;
const ASKING = /\?\s*$|^(?:are|is|have|has|did|do|does|can|could|should|was|were|am|what|which|anything|any)\b|\b(?:are\s+you\s+sure|check|tell\s+me|let\s+me\s+know|confirm)\b/i;

export function asksFormCompleteness(text: string): boolean {
  const t = String(text || "").replace(/[’`]/g, "'").trim();
  if (!t || t.length > 300) return false;
  return ASKING.test(t) && FORM_WORDS.test(t) && COMPLETE_WORDS.test(t);
}

const READ_BACK = [
  // "read (out / back / me) all the details", "read the form"
  /\b(?:read|go\s+through|run\s+through|recap|repeat)\b(?:\s+(?:out|back|me|over|us))*\s+(?:all\s+)?(?:of\s+)?(?:the|those|these|what|everything|it|all)\b[^?.!]{0,40}?\b(?:details?|fields?|form|values?|entries|info(?:rmation)?|data|filled|entered|you\s+(?:have|filled|entered|put))\b/i,
  /\bread\s+(?:out|back)\b/i,
  // "list / show / tell me the details", "what are the details", "what's on the form"
  /\b(?:list|show|tell\s+me|give\s+me|summari[sz]e)\b[^?.!]{0,20}?\b(?:details?|fields?|values?|entries|form)\b/i,
  /\bwhat(?:'s|\s+is|\s+are)\s+(?:the\s+)?(?:details?|values?|entries)\b|\bwhat(?:'s|\s+is)\s+(?:on|in)\s+(?:the|this)\s+(?:form|screen|page)\b/i,
  // "what have you filled / entered", "the details that you have"
  /\bwhat\s+(?:have|did)\s+(?:you|we)\s+(?:fill(?:ed)?|enter(?:ed)?|put|type[d]?)\b/i,
  /\b(?:details?|values?|fields?)\s+(?:that\s+)?you\s+(?:have|filled|entered|put)\b/i,
];

/** "Can you read all the details", "list what you filled": read the open form back. */
export function asksFormReadBack(text: string): boolean {
  const t = String(text || "").replace(/[’`]/g, "'").trim();
  if (!t || t.length > 300) return false;
  return READ_BACK.some((re) => re.test(t));
}

/** Questions that must be answered from the live form (getScreenState), never from memory. */
export function asksAboutLiveForm(text: string): boolean {
  return asksFormCompleteness(text) || asksFormReadBack(text);
}

/** Did this turn read the live screen? */
export function readLiveScreen(steps: Array<{ tool: string }>): boolean {
  return steps.some((s) => s.tool === "getScreenState");
}

/** Sent back to the model when it answered a form-completeness question without looking. */
export function checkFormFirstMessage(userText: string): string {
  if (asksFormReadBack(userText) && !asksFormCompleteness(userText)) {
    return `${userText}\n\n(Call getScreenState now and read the open form back from it: list every filled field as "Label: value" exactly as the screen shows it, then name the fields that are still blank (say which of those are required). Do not answer from memory, do not say you cannot fetch it, and do not save anything.)`;
  }
  return `${userText}\n\n(Call getScreenState now and answer from the live form: name every required field that is still empty and every error the form shows. Do not answer from memory. Say plainly whether the form is still open and unsaved.)`;
}
