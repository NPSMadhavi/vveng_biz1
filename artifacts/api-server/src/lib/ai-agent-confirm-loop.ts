/**
 * "Shall I send INV13, QT13, PO30 and DO10 to …?" → "yes" → the same question again, three times.
 * A plain yes to the assistant's own question is the approval: this turn does what was asked and
 * never asks it again.
 */

const YES_WORDS =
  "yes|yeah|yep|yup|ya|yah|yea|haan|han|ok|okay|okey|k|sure|fine|right|correct|absolutely|of course|" +
  "confirm|confirmed|approve|approved|please|go ahead|go on|proceed|carry on|continue|do it|do that|do so|" +
  "go for it|send|send it|send them|send them all|send all|save|save it|post it|submit|submit it|please do|" +
  "now|all|all of them|them";
const PLAIN_YES = new RegExp(`^(?:(?:${YES_WORDS})\\s*)+$`);
const REAL_YES =
  /\b(?:yes|yeah|yep|yup|ya|yah|yea|haan|han|ok|okay|okey|k|sure|fine|right|correct|absolutely|course|confirm\w*|approve\w*|ahead|go on|proceed|carry on|continue|do|go for it|send|save|post|submit)\b/;

/** "yes", "ok go ahead", "Yes, send them." — nothing else in it ("yes but to ravi" is not plain). */
export function isPlainYes(text: string): boolean {
  const t = String(text || "").toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim();
  return Boolean(t) && PLAIN_YES.test(t) && REAL_YES.test(t);
}

/** The text asks the user to confirm an action ("Shall I send …?", "… shall I go ahead?", "Do you want me to save it?"). */
export function asksConfirmation(text: string): boolean {
  const t = String(text || "").replace(/[’`]/g, "'");
  if (!/\?/.test(t)) return false;
  return /\b(?:shall|should|can|may) I\b[^?]*\?/i.test(t)
    || /\b(?:go ahead|proceed|confirm)\b[^?]*\?/i.test(t)
    || /\b(?:do you want|would you like) me to\b[^?]*\?/i.test(t)
    || /\bready to \w+[^?]*\?/i.test(t);
}

type ChatMessage = { role?: string; content?: unknown };

// A conversational question can precede the engine's actual tool approval.
// Only recognize a single, fully specified rename, never a list or an alternative.
export function renameProposal(question: string) {
  const text = question.trim().replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  const pair = /^(?:do you want me to|would you like me to|shall I|should I) rename (?:the organi[sz]ation )?(["'])(.+?)\1 to (["'])(.+?)\3\?$/i.exec(text)
    ?? /^renaming (["'])(.+?)\1 to (["'])(.+?)\3\s*[-—,:.]\s*(?:shall|should) I (?:proceed|go ahead)\?$/i.exec(text);
  if (!pair || pair[2].includes(pair[1]) || pair[4].includes(pair[3]) || pair[2] === pair[4]) return null;
  return { before: pair[2], after: pair[4] };
}

export type PendingRename = {
  owner: string; sessionId: string; at: number; question: string; id: number; name: string;
};

export function confirmedRename(p: PendingRename | undefined, owner: string, sessionId: string,
  question: string, reply: string): PendingRename | null {
  if (!p || p.owner !== owner || p.sessionId !== sessionId || p.question !== question ||
      Date.now() - p.at > 5 * 60_000 || !isPlainYes(reply) || /[^a-z\s.,!]/i.test(reply) ||
      /\b(?:send|post|submit|all|them)\b/i.test(reply)) return null;
  return p;
}

export function matchesRename(p: PendingRename, calls: Array<{name: string; arguments: Record<string, unknown>}>) {
  if (calls.length !== 1 || calls[0].name !== "updateOrganization") return false;
  const args = calls[0].arguments;
  return !!args && Object.keys(args).length === 2 && String(args.id) === String(p.id) && args.name === p.name;
}

/** The assistant's message just before the user's latest one ("" when there is none). */
export function questionBeforeLatestUser(messages: ChatMessage[]): string {
  const list = Array.isArray(messages) ? messages : [];
  let i = list.length - 1;
  while (i >= 0 && list[i]?.role !== "user") i--;
  for (i -= 1; i >= 0; i--) {
    if (list[i]?.role === "assistant") return typeof list[i].content === "string" ? String(list[i].content) : "";
    if (list[i]?.role === "user") return "";
  }
  return "";
}

/** The user just said a plain yes to the assistant's confirmation question: the question, else "". */
export function confirmedQuestion(messages: ChatMessage[], latestUserText: string): string {
  if (!isPlainYes(latestUserText)) return "";
  const q = questionBeforeLatestUser(messages);
  return asksConfirmation(q) ? q : "";
}

// What each kind of tool does, in the words a question about it uses.
const TOOL_VERBS: Array<[RegExp, RegExp]> = [
  [/^send|email/i, /\b(?:send|sending|e-?mail|mail)\b/i],
  [/^(?:submit|create|add|save)/i, /\b(?:save|submit|create|add|post)\b/i],
  [/^update|^fill|^set/i, /\b(?:update|change|save|set|fill)\b/i],
  [/^void/i, /\bvoid\b/i],
  [/^confirm/i, /\bconfirm\b/i],
  [/^post/i, /\bpost\b/i],
  [/^knockOff/i, /\b(?:knock|settle|apply)\b/i],
];

/**
 * May this call run on the yes just given? Only when the question was about that kind of action
 * ("Shall I send …?" covers sendDocumentEmail, not voidInvoice), and never a delete.
 */
export function coveredByYes(question: string, toolName: string): boolean {
  if (!question || /delete|remove|forget/i.test(toolName)) return false;
  const entry = TOOL_VERBS.find(([tool]) => tool.test(toolName));
  return Boolean(entry && entry[1].test(question));
}

/** Sent back to the model when it asks the same question again after the user's yes. */
/**
 * The user said a plain yes to a question of hers that is not an action confirmation ("Do you mean
 * pending vendor invoices or something else?"): the question, else "". Action confirmations
 * ("Shall I save it?") are handled by confirmedQuestion.
 */
export function yesToChoice(messages: ChatMessage[], latestUserText: string): string {
  if (!isPlainYes(latestUserText)) return "";
  const q = questionBeforeLatestUser(messages).trim();
  return q.includes("?") && !asksConfirmation(q) ? q : "";
}

/**
 * "yes" to "Do you mean X or something else?" means X. Without this she asked a second question
 * ("…vendor invoices, or the purchase orders?") instead of showing the vendor invoices.
 */
export function yesToChoiceMessage(question: string): string {
  return `yes\n\n(The user said yes to your question "${question.slice(0, 300)}". Yes means the first thing you offered in it. Do that now with the right tools, on its own page, and answer from the result. Do not ask another question about it.)`;
}

/**
 * Her last reply asked something ("Which quarter sale are you referring to?"): the next message goes
 * with that question, so the model can tell an answer, a question about it ("what are the options")
 * and a new request apart. Without it "what are the options" was taken as a question about the
 * screen, or filled the open form. "" when her last reply asked nothing.
 */
export function questionPending(messages: ChatMessage[], latestUserText = ""): string {
  const q = questionBeforeLatestUser(messages).trim();
  if (!q.includes("?")) return "";
  // A new request ("open payroll") goes as it is: with the question beside it she kept asking it.
  if (isNewRequestWhilePending("awaiting_input", latestUserText)) return "";
  return q;
}

export function afterQuestionMessage(userText: string, question: string): string {
  return `${userText}\n\n(Your last reply asked the user: "${question.slice(0, 300)}". If this message is a new request, do it and drop the question. If it answers the question, act on the answer. If it asks about the question, such as what the options are, list the options in words and ask again, using no tool that fills, saves or opens anything.)`;
}

/**
 * A message after earlier conversation is answered as a message of its own. With the turn before it
 * in view, the model read "total bank balance" as more of the invoice talk (it listed pending tax
 * invoices, or reworded the invoice reply); with this note it looks up the cash balance. A message
 * that refers back ("show me those") still uses the conversation.
 */
export function newMessageNote(userText: string): string {
  return `${userText}\n\n(This is the user's new message: answer it. If it answers your last question, even in one word, use it as the answer and carry on. Use the earlier conversation only where this message refers back to it.)`;
}

export function doItNowMessage(question: string): string {
  return `yes\n\n(The user already said yes to your question "${question.slice(0, 300)}". Do it now: call the tool for every item in it, and do not ask again.)`;
}

const NEW_REQUEST =
  /^(?:(?:no|nah|nope|actually|wait|instead|hold on|forget (?:it|that)|never ?mind|leave (?:it|that)|skip (?:it|that))[,.!\s]+)*(?:(?:please|can you|could you|now|ok|okay|then|and)\s+)*(?:open|go to|go back|show|send|email|mail|create|add|import|export|print|navigate|find|search|list|make|raise|start|take me|download|preview|close|delete|remove|generate|switch|log ?out)\b/i;
const DECISION =
  /^(?:yes|yeah|yep|yup|ok|okay|sure|no|nah|nope|don'?t|do not|cancel|stop|wait|later|not now|go ahead|proceed|save|save it|submit|confirm|approve|reject|decline|skip|please do|do it|change|edit|update|fix|make it|set)\b/i;

/**
 * While the assistant waits on its own question ("Shall I save the new employee Test Employee?"),
 * is this a NEW request rather than an answer ("open a form that i can send as an email")? Then
 * the old question is dropped and the new request runs, instead of the question being asked again.
 * An answer (yes / no / change the salary first / a name it asked for) keeps the question.
 */
export function isNewRequestWhilePending(status: string, text: string): boolean {
  // Only the user's words count, not an instruction the server appended in brackets.
  const t = String(text || "").replace(/\n\s*\n\s*\([\s\S]*\)\s*$/, "").replace(/[’`]/g, "'").trim();
  if (!t || isPlainYes(t)) return false;
  if (NEW_REQUEST.test(t)) return true;
  // An approval question takes a decision; several words that are none of these are a new request.
  if (status === "awaiting_approval") return !DECISION.test(t) && t.split(/\s+/).length > 5;
  return false;
}
