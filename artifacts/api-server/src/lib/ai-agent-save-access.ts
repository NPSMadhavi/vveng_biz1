/**
 * "Don't ask me, just save": a user can let the assistant save, create and post without asking
 * each time, for a while. Kept in memory per user and company (a server restart, the time limit or
 * "ask me again" ends it). Tools in config "tools.askEvenWithSaveAccess" (void, send, organization
 * changes…) still ask; delete stays blocked everywhere.
 */
import { getVedaRuntimeConfig } from "./ai-agent-config.js";

const DEFAULT_HOURS = 8;
const grants = new Map<string, number>(); // owner -> expires at (ms)

function hours(): number {
  const h = Number((getVedaRuntimeConfig() as any)?.tools?.saveAccessHours);
  return Number.isFinite(h) && h > 0 ? Math.min(h, 24) : DEFAULT_HOURS;
}

export function setSaveAccess(owner: string, allow: boolean, now = Date.now()): { allow: boolean; until: number | null } {
  if (!allow) {
    grants.delete(owner);
    return { allow: false, until: null };
  }
  const until = now + hours() * 3_600_000;
  grants.set(owner, until);
  return { allow: true, until };
}

/** When the save access ends (ms), or null when it is off. */
export function saveAccessUntil(owner: string, now = Date.now()): number | null {
  return hasSaveAccess(owner, now) ? grants.get(owner) ?? null : null;
}

/**
 * The grant is also kept in the user's login session (stored in the database), so a server restart
 * does not end it while the panel still shows "Saving without asking" (test of 2026-12-16: after a
 * restart the invoice was answered with "Shall I save it now?"). Call with the session's value at the
 * start of a request, and `rememberSaveAccess` before it ends.
 */
export function restoreSaveAccess(owner: string, until: unknown, now = Date.now()): void {
  const ms = Number(until);
  if (!Number.isFinite(ms) || ms <= now || grants.has(owner)) return;
  grants.set(owner, Math.min(ms, now + hours() * 3_600_000));
}

export function rememberSaveAccess(session: Record<string, any> | undefined, owner: string): void {
  if (!session) return;
  const until = saveAccessUntil(owner);
  if (until) session.vedaSaveAccessUntil = until;
  else delete session.vedaSaveAccessUntil;
}

export function hasSaveAccess(owner: string, now = Date.now()): boolean {
  const until = grants.get(owner);
  if (!until) return false;
  if (now >= until) {
    grants.delete(owner);
    return false;
  }
  return true;
}

/** Tools that ask every time, even when the user said "don't ask". */
export function asksEvenWithSaveAccess(name: string): boolean {
  const list = (getVedaRuntimeConfig() as any)?.tools?.askEvenWithSaveAccess;
  const fallback = ["voidInvoice", "knockOffInvoice", "sendDocumentEmail", "forgetMemory"];
  return (Array.isArray(list) ? list : fallback).includes(name);
}

/** True when this call may run without asking: the user gave save access and the tool is not one that always asks. */
export function preApprovedBySaveAccess(owner: string, name: string): boolean {
  return !name.toLowerCase().includes("delete") && hasSaveAccess(owner) && !asksEvenWithSaveAccess(name);
}

/**
 * The user's message itself tells the assistant to save, create, post or update ("create the
 * organization Prem Sai and save it", "save it", "post the journal"): asking "Shall I save?" on
 * top of that is the repeated question users complain about. Not for a question ("shall I save?",
 * "can you create…?") or a "don't save".
 */
export function asksToSaveNow(text: string): boolean {
  const t = String(text || "").replace(/[’`]/g, "'").trim();
  if (!t) return false;
  if (/\?\s*$/.test(t) || /^(?:shall|should|can|could|would|will|do|does|did|is|are|was|what|how|why|when|where|which)\b/i.test(t)) return false;
  if (/\b(?:do(?:n'?t| not)|never|no need to|without) (?:save|submit|post|create|add|update)\b/i.test(t)) return false;
  return /\b(?:save|submit|post|create|add|update|record)\b/i.test(t);
}

/** The reply asks permission to save ("I've filled in Sample Construction — shall I save it?"). */
export function asksPermissionToSave(reply: string): boolean {
  const t = String(reply || "");
  // Any "shall I save it / this … / the …", with or without a question mark.
  return /\bshall i save (?:it|this|the)\b/i.test(t)
    || /\b(?:shall|should|can|may) i\b[^?]{0,80}\b(?:save|submit|post|create|add)\b[^?]*\?/i.test(t)
    || /\b(?:do you )?want me to\b[^?]{0,80}\b(?:save|submit|post|create|add)\b[^?]*\?/i.test(t)
    || /\bready to (?:save|submit|post)\b[^?]*\?/i.test(t);
}

/**
 * Save access is on and the reply only asks to save: send the model back to save instead. Covers
 * a plain answer and a run paused for the user's input (the engine returns "Shall I save this
 * warehouse?" as awaiting_input), not a tool waiting for approval.
 */
export function shouldSaveInsteadOfAsking(
  outcome: { kind: string; status?: string; text?: string },
  saveAccessOn: boolean,
): boolean {
  if (!saveAccessOn) return false;
  if (!(outcome.kind === "answer" || outcome.status === "awaiting_input")) return false;
  return asksPermissionToSave(String(outcome.text || ""));
}

/** Sent back to the model when it asked to save although the user said not to ask. */
export function saveNowMessage(userText: string): string {
  return `${userText}\n\n(Save access is on: the user told you not to ask. Save the open form now with submitCurrentForm—or create/save the requested record directly—then carry on with anything still to do. Do not ask again.)`;
}

/**
 * Tools that run without the approval question in this turn: covered by save access, or the
 * user's message itself is the instruction to save. Void, send and delete still ask or stay off.
 */
export function turnPreApproval(owner: string, userText: string): (name: string) => boolean {
  const savingNow = asksToSaveNow(userText);
  return (name) => preApprovedBySaveAccess(owner, name)
    || (savingNow && !name.toLowerCase().includes("delete") && !asksEvenWithSaveAccess(name));
}

/**
 * The user's own words turning it on or off, in any phrasing ("don't ask me", "stop asking",
 * "no need to ask", "just save it", "go ahead and save everything", "I'm giving you access"), so
 * it applies in the same turn. Config "tools.saveAccessPhrases" ({ on: [...], off: [...] }, regex,
 * case-insensitive) replaces the defaults. The model can also call setSaveAccess.
 */
const DEFAULT_PHRASES: { off: RegExp[]; on: RegExp[] } = {
  off: [
    // "ask me again" (but not "don't ask me again").
    /(?<!\b(?:do(?:n'?t| not)|never|no need to) )\b(?:ask|check with|confirm with) me (?:again|first|before)/i,
    /\b(?:start|keep) asking(?: me)?\b/i,
    /\balways ask\b/i,
  ],
  on: [
    // "don't ask", "do not confirm" ("don't check the GST box" is about a field, not asking).
    /\bdo(?:n'?t| not) (?:ask|confirm with me|confirm)\b/i,
    /\b(?:stop|quit|no more) (?:asking|confirming)\b/i,
    /\bno need to (?:ask|confirm)\b/i,
    /\bwithout (?:asking|confirming|confirmation)\b/i,
    /\bjust (?:save|post|submit)\b/i,
    /\bgo ahead and (?:save|post|create|submit)\b/i,
    /\b(?:i'?m|i am|i) (?:giving|give|granting|grant) (?:you )?(?:full )?(?:access|permission)\b/i,
    /\byou (?:have|got) (?:my )?(?:full )?(?:access|permission)\b/i,
    // "you can save", "i am givining perimission for save" (typed fast, misspelt).
    /\byou (?:can|may) (?:save|submit|post)\b/i,
    /\b(?:i'?m |i am |i )?giv\w* (?:you )?(?:full )?(?:per\w*mission|access)\b/i,
  ],
};

function compile(list: unknown, fallback: RegExp[]): RegExp[] {
  if (!Array.isArray(list) || !list.length) return fallback;
  return list.flatMap((p) => { try { return [new RegExp(String(p), "i")]; } catch { return []; } });
}

