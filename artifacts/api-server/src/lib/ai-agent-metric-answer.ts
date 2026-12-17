/**
 * The honesty check on the model's replies: an amount it states must appear in the tool results,
 * the conversation or the screen. Answers themselves come only from the model.
 */
export const unavailable = "I couldn't fetch that right now";

const numbersIn = (s:string) => (s.match(/\d[\d,]*(?:\.\d+)?/g) || []).map(n=>Number(n.replace(/,/g,"")));

const MONEY_BEFORE = /(?:\b(?:SGD|USD|INR|MYR|EUR|GBP)|[$€£₹])\s*-?$/i;

/**
 * The numbers in a reply that could be amounts: after a currency sign or code, with decimals, or
 * 100 and over. List numbering ("1. FA-0013"), counts ("3 assets"), days and tag digits are not:
 * they need not appear in the tool results, and checking them blocked correct answers.
 */
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
/**
 * Blank out what holds digits but is never an amount: emails, phone numbers, dates, codes and
 * ids (EMP3, Asset-15, INV-2026001, S1234567A). A form read-back ("Phone +65 9123 4556, born
 * 15 May 1992, Monthly Salary 6500") was refused because the phone and the year counted as
 * unchecked amounts. Real amounts (after a currency, with decimals, salaries) are still checked.
 */
export function maskNonAmounts(text:string) {
  const blank = (m:string) => " ".repeat(m.length);
  return String(text || "")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, blank)
    .replace(/\+\s?\d{1,3}[\s-]*\(?\d[\d\s()-]{5,}\d/g, blank)
    .replace(/\b(?:phone|mobile|tel(?:ephone)?|contact(?:\s+(?:no|number))?|whatsapp|fax)\b[^\d\n]{0,20}[\d][\d\s()-]{5,}\d/gi, blank)
    .replace(/\b\d{1,4}[\/.-]\d{1,2}[\/.-]\d{2,4}\b/g, blank)
    .replace(new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\.?,?\\s+\\d{4}\\b`, "gi"), blank)
    .replace(new RegExp(`\\b${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b`, "gi"), blank)
    .replace(new RegExp(`\\b${MONTH}\\.?\\s+\\d{4}\\b`, "gi"), blank)
    .replace(/\b[STFGM]\d{7}[A-Z]\b/gi, blank)
    .replace(/\b(?:FY|Q[1-4])\s*\d{4}\b/gi, blank)
    .replace(/\b(?:account|acct|code)\s+#?\d{3,5}\b/gi, blank)
    .replace(/\b(?!(?:SGD|USD|INR|MYR|EUR|GBP|RM|S)\s?\d)[A-Za-z]{1,10}[-_]?\d+[A-Za-z]?\b/gi, blank);
}

function amountsIn(text:string) {
  const body = maskNonAmounts(text).replace(/^\s*(?:[-*•]\s*)?\d{1,3}[.)]\s+/gm, "");
  const out:number[] = [];
  for (const m of body.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const raw = m[0];
    const n = Number(raw.replace(/,/g,""));
    const money = MONEY_BEFORE.test(body.slice(Math.max(0, m.index! - 6), m.index));
    if (money || raw.includes(".") || n >= 100) out.push(n);
  }
  return out;
}

/** Replace model text that states a money amount unless every amount in it appears in `grounding` (tool results, conversation, today). Plain counts are left alone. */
export function guardModelText(text:string, grounding = "") {
  if (!/(?:\b(?:SGD|USD|INR|MYR|EUR|GBP)|[$€£₹])\s*[-\d]|[\d,.]+\s*(?:dollars?|SGD|USD)\b|\b(?:income|expenses?|revenue|profit|loss|balance|receivables?|payables?|salary|salaries|wages|gross pay|net pay|payroll total)\b[^.!?\n]{0,90}\d/i.test(text)) return text;
  const knownList = numbersIn(grounding);
  const known = new Set(knownList);
  const isKnown = (n: number) => known.has(n) || (n >= 100 && knownList.some((k) => Math.abs(k - n) < 1));
  return amountsIn(text).every(isKnown) ? text : unavailable;
}
