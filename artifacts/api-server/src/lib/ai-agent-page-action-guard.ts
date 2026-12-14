/**
 * The page's own Export / Import / Print (tool pageAction) runs only for what the user asked now.
 * - A message about e-mailing the file ("send it to premsai688@gmail.com", "import to that e-mail")
 *   is not a request to export again: no tool e-mails an exported file.
 * - The same action on the same page a moment ago is not repeated unless the user says again.
 */

const RECENT_MS = 3 * 60_000;
const recent = new Map<string, { key: string; at: number }>(); // owner -> last page action

const EMAIL_RE = /[a-z0-9._%+-]+\s*(?:@|\bat\b)\s*[a-z0-9-]+\s*(?:\.|\bdot\b)\s*[a-z]{2,}/i;
const MAIL_WORD_RE = /\b(?:e-?\s?mail|gmail|mail (?:it|this|that|the file)|send (?:it|this|that|the file) to)\b/i;
const AGAIN_RE = /\b(?:again|another|once more|re-?export|re-?download|re-?print|one more time)\b/i;

export type PageActionCheck = { ok: true } | { ok: false; error: string; note: string };

export function checkPageAction(
  owner: string,
  action: string,
  format: string | undefined,
  path: string,
  userText: string,
  now = Date.now(),
): PageActionCheck {
  const text = String(userText || "");
  if (action !== "print" && (EMAIL_RE.test(text) || MAIL_WORD_RE.test(text))) {
    return {
      ok: false,
      error: "Not run: the user is asking about e-mail, not to export or import again.",
      note: "No tool e-mails an exported file. Say in one sentence that the file already downloaded can be attached to an e-mail from their mail app (repeat the address they gave, as written). Do not export again unless they ask.",
    };
  }
  const key = `${action}|${format || ""}|${path.split("?")[0]}`;
  const last = recent.get(owner);
  if (last && last.key === key && now - last.at < RECENT_MS && !AGAIN_RE.test(text)) {
    return {
      ok: false,
      error: `Not run: ${action}${format ? ` (${format})` : ""} was already done on this page a moment ago.`,
      note: "Tell the user it was already done; do it again only if they say so.",
    };
  }
  return { ok: true };
}

/** Called when a page action has been sent to the browser. */
export function notePageAction(owner: string, action: string, format: string | undefined, path: string, now = Date.now()): void {
  recent.set(owner, { key: `${action}|${format || ""}|${path.split("?")[0]}`, at: now });
}

// ── The computer's own file window (Import / Upload Statement) ──────────────────────────────
// Only the person can pick a file there (browser security). "Open" or "select it" said just after
// is about that window: answer with how, instead of asking "what would you like me to open?".

const FILE_WINDOW_MS = 2 * 60_000;
const fileWindows = new Map<string, number>(); // owner -> when a file window opened
const FILE_WINDOW_WORDS = /^(?:(?:ok(?:ay)?|now|yes|yeah|please|then)\s+)*(?:open|open it|open the file|select|select it|select the (?:file|csv)|choose|choose it|choose the (?:file|csv)|pick|pick it|pick the (?:file|csv)|upload|upload it|upload the (?:file|csv)|click open)(?:\s+(?:it|now|please))?$/i;
const FILE_BUTTON_RE = /\b(?:upload|import|browse|choose file|select file|attach)\b/i;

export const FILE_WINDOW_HINT = "For security, your browser only lets you choose the file yourself. Pick the CSV in the window that opened, then click Open.";

export function noteFileWindow(owner: string, now = Date.now()): void { fileWindows.set(owner, now); }
export function clearFileWindow(owner: string): void { fileWindows.delete(owner); }

/** The button that adds rows already staged in an import window ("Import (3)", "Confirm Import"). */
const CONFIRM_IMPORT_LABEL = /^(?:confirm(?:\s+(?:import|&\s*import|and\s+import))?|(?:start|run|complete|finish)\s+import|import\s*\(\s*\d+\s*\)|import\s+\d+(?:\s+\w+)?|import\s+(?:all|selected|now|rows|records|items|data|them)(?:\s*\(\s*\d+\s*\))?)$/i;
export function isConfirmImportLabel(label: string): boolean {
  const l = String(label || "").replace(/\s+/g, " ").trim();
  return CONFIRM_IMPORT_LABEL.test(l) && !/\b(?:from|template|sample)\b/i.test(l);
}

/** A button whose click opens a file window ("Upload Statement", "Import", "Browse…"); not "Import (3)". */
export function opensFileWindow(label: string): boolean {
  return FILE_BUTTON_RE.test(String(label || "")) && !isConfirmImportLabel(label);
}

/**
 * "click Import", "import them", "confirm import", "yes import", "add them": the user wants the rows
 * already staged in the open import window added, not a new import (or a file window) started.
 */
const CONFIRM_IMPORT_WORDS = /^(?:(?:ok(?:ay)?|yes|yeah|yep|sure|now|then|please|go ahead(?: and)?|and)[,.!\s]+)*(?:(?:click|press|hit|tap|select)\s+(?:on\s+)?(?:the\s+)?import(?:\s*\(?\d+\)?)?(?:\s+button)?|confirm(?:\s+the)?\s+import|import\s+(?:them|those|these|it|all(?:\s+of\s+them)?|the\s+(?:rows|records|data|employees|items|sample|staged\s+rows))|(?:add|save)\s+(?:them|those|these|all(?:\s+of\s+them)?|the\s+rows)|finish\s+(?:the\s+)?import|complete\s+(?:the\s+)?import|go\s+ahead\s+(?:and\s+|with\s+(?:the\s+)?)?import)(?:\s+(?:now|please|them))*[.!]*$/i;
export function isConfirmImportText(text: string): boolean {
  return CONFIRM_IMPORT_WORDS.test(String(text || "").replace(/[’`]/g, "'").replace(/\s+/g, " ").trim());
}

/** The open screen shows an import window with rows ready (its buttons include "Import (3)"). */
export function screenHasStagedImport(screen: { dialog?: string | null; actions?: string[]; buttons?: string[] } | null | undefined): boolean {
  if (!screen?.dialog) return false;
  return [...(screen.actions || []), ...(screen.buttons || [])].some(isConfirmImportLabel);
}

/** "open" / "select it" within two minutes of a file window opening for this user. */
export function isFileWindowFollowUp(owner: string, userText: string, now = Date.now()): boolean {
  const at = fileWindows.get(owner);
  if (!at || now - at > FILE_WINDOW_MS) return false;
  const t = String(userText || "").replace(/[.,!?;:]+/g, "").replace(/\s+/g, " ").trim();
  return FILE_WINDOW_WORDS.test(t);
}
