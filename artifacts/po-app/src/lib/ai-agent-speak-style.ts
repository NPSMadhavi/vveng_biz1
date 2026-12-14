/**
 * Human conversational speech style for Veda (TTS + guided form turns).
 * Active field / form state stays structured; only the spoken wording softens.
 */

/** Strip chat/markdown artifacts that sound broken when spoken aloud. */
export function cleanForSpeech(text: string): string {
  return String(text || "")
    .replace(/\*\*/g, "")
    .replace(/\*/g, "")
    .replace(/#{1,6}\s/g, "")
    .replace(/`+/g, "")
    .replace(/•\s*/g, "")
    .replace(/\[[^\]]*\]\([^)]*\)/g, "") // markdown links
    .replace(/\s+/g, " ")
    .trim();
}

const spellDigits = (digits: string) => digits.split("").join(" ");

/** Words that say "the number after me is an id or code, not a quantity". */
const ID_WORD_ANY_CASE = "id|ids|code|tag|ref|reference|asset|employee|emp|invoice|inv|quotation|quote|order|account|acct|serial|pin|postal|ticket|record|item|phone|mobile|contact|passport|nric|uen|voucher|receipt|batch|lot|sku|barcode";
const ID_WORD_UPPER = "PO|DO|SO|GRN|FIN|No\\.";
const ID_THEN_NUMBER = new RegExp(
  `(\\b(?:${ID_WORD_ANY_CASE})\\b|\\b(?:${ID_WORD_UPPER})(?=[\\s#:])|#)(\\s*(?:#|:|no\\.?|number)?\\s*)(\\d{3,}(?:[ -]\\d{3,})*)(?![\\dA-Za-z]|[.,]\\d|\\s*%)`,
  "gi",
);
const ID_WORD_TEST = new RegExp(`^(?:${ID_WORD_ANY_CASE})$`, "i");
const ID_WORD_UPPER_TEST = new RegExp(`^(?:${ID_WORD_UPPER})$`); // case matters: "do 300 things" is not a DO

/**
 * Read ids and codes digit by digit, as people say them: "Asset 3056" → "Asset 3 0 5 6",
 * "FA1056" → "FA 1 0 5 6", "INV-2026-0012" → "INV 2 0 2 6 0 0 1 2". Amounts (SGD, $, commas,
 * decimals, %), counts, dates, years, "FY2026", "10am" and "30-day" stay as numbers.
 */
export function speakCodes(text: string): string {
  let t = String(text || "");
  // A number right after an id word or "#".
  t = t.replace(ID_THEN_NUMBER, (m, word: string, gap: string, num: string) => {
    if (word !== "#" && !ID_WORD_TEST.test(word) && !ID_WORD_UPPER_TEST.test(word)) return m;
    return `${word}${gap || " "}${num.split(/[ -]/).map(spellDigits).join(" ")}`;
  });
  // A code made of letters and digits together.
  t = t.replace(/(?<![\w$.,/])(?=[A-Za-z0-9/-]*[A-Za-z])(?=[A-Za-z0-9/-]*\d)[A-Za-z0-9]+(?:[-/][A-Za-z0-9]+)*(?![\w@])/g, (tok) => {
    if (/^FY\d{2,4}(?:[-/]\d{2,4})?$/i.test(tok)) return tok; // financial year
    if (/^\d{1,4}(?:st|nd|rd|th|am|pm|k|m|kg|km|g|gb|mb|tb|h|hr|hrs|min|mins|s|x|d)$/i.test(tok)) return tok; // 1st, 10am, 5k
    if (/^\d+-[A-Za-z]+$/.test(tok)) return tok; // 30-day, 12-month
    if (/^[A-Za-z]+-\d$/.test(tok) || /^[A-Za-z]\d$/.test(tok)) return tok; // Q1, Step-2: one digit is already clear
    return tok.replace(/[-/]/g, " ").replace(/\d+/g, (d) => ` ${spellDigits(d)} `).replace(/\s+/g, " ").trim();
  });
  return t;
}

/**
 * Soften robotic form confirmations into natural speech.
 * e.g. "Name: Rahul. Got it. What's their email?" → "Okay — name is Rahul. What's their email?"
 */
export function humanizeForSpeech(text: string): string {
  let t = speakCodes(cleanForSpeech(text));
  if (!t) return "";

  // "Label: value. Got it." → "Okay — label is value."
  t = t.replace(
    /^([A-Za-z][A-Za-z0-9 /&-]{0,40}):\s*(.+?)\.\s*Got it\.?/i,
    (_m, label: string, value: string) => `Okay — ${String(label).toLowerCase()} is ${value}.`,
  );

  // Trailing "Got it." after a confirm that already starts with Okay
  t = t.replace(/\bOkay[^.]*\.\s*Got it\./i, (m) => m.replace(/\s*Got it\./i, ""));

  // Stacked robotic "All required fields are filled. Do you want me to save?"
  t = t.replace(
    /\bAll required fields (?:are filled|look complete)\.\s*(?:Do you want me to save\?|Shall I save\??)/gi,
    "That covers the required fields — shall I save?",
  );

  // "Cannot save yet:" → softer
  t = t.replace(/\bCannot save yet:\s*/gi, "I can't save just yet — ");

  // "You still need: A, B, C." → warmer
  t = t.replace(/\bYou still need:\s*/gi, "We're still missing ");

  // Avoid double periods / awkward spaces
  t = t.replace(/\s{2,}/g, " ").replace(/\.\s*\./g, ".").trim();
  return t;
}

/** Brief spoken confirm for a field value (guided / form session). */
export function spokenFieldConfirm(label: string, value: string): string {
  const l = String(label || "that").trim() || "that";
  const v = String(value ?? "").trim();
  if (!v) return `Okay, I've updated the ${l.toLowerCase()}.`;
  return `Okay — ${l.toLowerCase()} is ${v}.`;
}

/** Join confirm + next question naturally for voice. */
export function spokenGuidedTurn(
  confirm: string,
  nextAsk: string | null | undefined,
  opts?: { readyToSave?: boolean },
): string {
  const head = humanizeForSpeech(confirm);
  if (opts?.readyToSave || !nextAsk) {
    return humanizeForSpeech(`${head} That covers the required fields — shall I save?`);
  }
  const ask = softenAsk(nextAsk);
  // Light connective when the next ask starts with "What"
  if (/^what/i.test(ask) && !/\b(and|now|next)\b/i.test(ask.slice(0, 12))) {
    return humanizeForSpeech(`${head} ${ask.replace(/^What's\b/i, "And what's").replace(/^What is\b/i, "And what is")}`);
  }
  return humanizeForSpeech(`${head} ${ask}`);
}

/** Slightly warmer field prompts for speech. */
export function softenAsk(ask: string): string {
  let t = String(ask || "").trim();
  if (!t) return t;
  t = t.replace(
    /What's their 8-digit Singapore phone number\?/i,
    "What's their Singapore phone number? Eight digits is fine.",
  );
  t = t.replace(/Do you want me to save\?/i, "Shall I save?");
  return t;
}

/** Clarifier when Veda needs the user to finish a thought. */
export function spokenListeningCue(): string {
  return "Okay — go ahead, I'm listening.";
}

/** Soft recovery when intent is unclear. */
export function spokenAmbiguousCue(fieldLabel?: string | null): string {
  if (fieldLabel) {
    return `Sorry, I didn't quite catch that. Want to undo something, change another field, or answer ${fieldLabel}?`;
  }
  return "Sorry, I didn't quite catch that. Want to undo, change a field, or keep going?";
}
