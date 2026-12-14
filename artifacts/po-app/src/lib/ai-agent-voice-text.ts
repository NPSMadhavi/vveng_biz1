/**
 * Voice transcripts, made usable before they reach the model:
 *  - e-mail addresses said aloud or spelled out are written as addresses
 *    ("premsai 688 at gmail dot com", "p r e m s a i 6 8 8 at gmail dot com" → premsai688@gmail.com);
 *  - a request cut off before its object ("Open the.", "go to") is held for the rest of the
 *    sentence instead of being acted on.
 */

const PROVIDERS = "gmail|yahoo|outlook|hotmail|icloud|live|proton|protonmail|zoho|rediffmail|netopsys";

/**
 * Spoken e-mail → written. Only where it is clearly an address: "<name> at <domain> dot <tld>" or
 * "<name> at gmail" (a known provider), so "meet at 5" or "look at the invoice" are untouched.
 */
export function writeSpokenEmails(text: string): string {
  let t = String(text || "");
  // Already written but split by recognition: "premsai688 @ gmail . com".
  t = t.replace(/([a-z0-9._%+-]+)\s*@\s*([a-z0-9-]+)\s*\.\s*([a-z]{2,})(?:\s*\.\s*([a-z]{2,}))?/gi,
    (_m, local: string, dom: string, tld: string, tld2?: string) => `${local}@${dom}.${tld}${tld2 ? `.${tld2}` : ""}`.toLowerCase());

  const SPOKEN = new RegExp(
    String.raw`((?:\b[a-z0-9]+\b(?:\s+(?:dot|underscore|dash|hyphen)\s+|\s+))*?\b[a-z0-9]+)\s+(?:at\s+the\s+rate(?:\s+of)?|at)\s+([a-z0-9-]+)` +
    String.raw`(?:\s+(?:dot|point)\s+([a-z]{2,})(?:\s+(?:dot|point)\s+([a-z]{2,}))?|(?=\s|$|[.,!?]))`,
    "gi",
  );
  t = t.replace(SPOKEN, (m, before: string, dom: string, tld?: string, tld2?: string) => {
    const domain = dom.toLowerCase();
    if (!tld && !new RegExp(`^(?:${PROVIDERS})$`).test(domain)) return m; // "at the office", "at 5"
    const local = localPart(before);
    if (!local.part) return m;
    const address = `${local.part}@${domain}.${(tld || "com").toLowerCase()}${tld2 ? `.${tld2.toLowerCase()}` : ""}`;
    return `${local.rest}${local.rest ? " " : ""}${address}`;
  });

  // "at" lost: "send cn2 to isayipavankumar3 gmailx", "email ravi12 gmail dot com". Only right after
  // to / email / mail / cc, and only with a known provider, so "go to gmail" is untouched.
  t = t.replace(
    new RegExp(String.raw`\b(to|email|e-mail|mail|cc)\s+([a-z0-9][a-z0-9._-]{2,})\s+(${PROVIDERS})(?:x|\s+(?:dot|point)\s+com|\.com|com)?\b`, "gi"),
    (m, lead: string, local: string, provider: string) =>
      /^(?:the|my|our|your|his|her|their|it|this|that|me|us|them)$/i.test(local)
        ? m : `${lead} ${local.toLowerCase()}@${provider.toLowerCase()}.com`,
  );
  // Written with a stray letter or no ".com": "ravi@gmailx", "ravi@gmail" → ravi@gmail.com.
  t = t.replace(new RegExp(String.raw`\b([a-z0-9._%+-]+)@(${PROVIDERS})(?:x|com)?\b(?!\.)`, "gi"),
    (_m, local: string, provider: string) => `${local.toLowerCase()}@${provider.toLowerCase()}.com`);
  return t;
}

/** Common recognition and typing slips in command words ("sned cn2" → "send cn2"). */
const SLIPS: Record<string, string> = {
  sned: "send", snd: "send", semd: "send", sedn: "send",
  emial: "email", emali: "email", eamil: "email",
  invocie: "invoice", inovice: "invoice",
};
export function fixCommonSlips(text: string): string {
  return String(text || "").replace(/\b[a-z]+\b/gi, (w) => {
    const fix = SLIPS[w.toLowerCase()];
    if (!fix) return w;
    return w[0] === w[0].toUpperCase() ? fix[0].toUpperCase() + fix.slice(1) : fix;
  });
}

/** The words right before "at" that make the address's name part; the rest stays as said. */
function localPart(before: string): { part: string; rest: string } {
  const words = before.trim().split(/\s+/);
  // Joiners said aloud: "prem dot sai", "prem underscore sai".
  const join: Record<string, string> = { dot: ".", underscore: "_", dash: "-", hyphen: "-" };
  let i = words.length - 1;
  const take: string[] = [];
  // Spelled out: a run of single letters / digit groups ("p r e m s a i 6 8 8").
  while (i >= 0 && /^(?:[a-z]|\d+)$/i.test(words[i])) take.unshift(words[i--]);
  const spelled = take.length >= 3 && take.filter((w) => /^[a-z]$/i.test(w)).length >= 2;
  if (!spelled) {
    take.length = 0;
    i = words.length - 1;
    // "premsai 688": digits said apart from the name belong to it.
    if (/^\d+$/.test(words[i] || "")) take.unshift(words[i--]);
    if (i >= 0 && /^[a-z0-9]+$/i.test(words[i])) take.unshift(words[i--]);
  }
  // "prem dot sai": keep going back over joiner words.
  while (i >= 1 && join[words[i].toLowerCase()] && /^[a-z0-9]+$/i.test(words[i - 1])) {
    take.unshift(words[i - 1] + join[words[i].toLowerCase()]);
    i -= 2;
  }
  const part = take.join("").replace(/([._-])(?=[^a-z0-9]|$)/gi, "").toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(part)) return { part: "", rest: before };
  return { part, rest: words.slice(0, i + 1).join(" ") };
}

const DANGLING_END = /\b(?:the|a|an|to|for|of|with|into|in|on|at|from|my|our|your|and|or|about|by)$/i;
const BARE_VERB = /^(?:open|go|go to|show|show me|create|add|make|find|search|search for|take me to|navigate to|switch to|new)$/i;

/** A request cut off before its object ("Open the.", "go to", "create a"): wait for the rest. */
export function isDanglingFragment(text: string): boolean {
  const t = String(text || "").replace(/[.,!?;:]+$/g, "").replace(/\s+/g, " ").trim();
  if (!t) return false;
  const words = t.split(" ");
  if (words.length > 6) return false; // a long sentence ending in "to" is usually complete enough to answer
  return BARE_VERB.test(t) || DANGLING_END.test(t);
}

// Import opens the computer's own file window, which only the person can use (browser security).
// "Open" or "select it" said right after is about that window, not a cut-off request.
let filePickerOpenedAt = 0;
const FILE_PICKER_FRESH_MS = 2 * 60_000;
const FILE_PICKER_WORDS = /^(?:(?:ok(?:ay)?|now|yes|yeah|please|then)\s+)*(?:open|open it|open the file|select|select it|select the (?:file|csv)|choose|choose it|choose the (?:file|csv)|pick|pick it|pick the (?:file|csv)|upload|upload it|upload the (?:file|csv)|click open)(?:\s+(?:it|now|please))?$/i;
export const FILE_PICKER_HINT = "For security, your browser only lets you choose the file yourself. Pick the CSV in the window that opened, then click Open.";

export function noteFilePickerOpened(now = Date.now()): void { filePickerOpenedAt = now; }
export function clearFilePicker(): void { filePickerOpenedAt = 0; }

/** "open" / "select it" within two minutes of an import opening the file window. */
export function isFilePickerFollowUp(text: string, now = Date.now()): boolean {
  if (!filePickerOpenedAt || now - filePickerOpenedAt > FILE_PICKER_FRESH_MS) return false;
  const t = String(text || "").replace(/[.,!?;:]+/g, "").replace(/\s+/g, " ").trim();
  return FILE_PICKER_WORDS.test(t);
}

/**
 * Arm the file-window state on ANY file input click (the user's own "Upload Statement" click, the
 * assistant's pageAction or ui click) and disarm it when a file is chosen or the window is
 * cancelled. onChange tells the server too. Returns an uninstall function.
 */
export function installFilePickerWatch(doc: Document, onChange?: (open: boolean) => void): () => void {
  const isFileInput = (t: EventTarget | null) =>
    Boolean(t && (t as HTMLInputElement).tagName === "INPUT" && (t as HTMLInputElement).type === "file");
  const onClick = (e: Event) => {
    if (!isFileInput(e.target)) return;
    noteFilePickerOpened();
    onChange?.(true);
  };
  const onDone = (e: Event) => {
    if (!isFileInput(e.target)) return;
    clearFilePicker();
    onChange?.(false);
  };
  doc.addEventListener("click", onClick, true);
  doc.addEventListener("change", onDone, true);
  doc.addEventListener("cancel", onDone, true);
  return () => {
    doc.removeEventListener("click", onClick, true);
    doc.removeEventListener("change", onDone, true);
    doc.removeEventListener("cancel", onDone, true);
  };
}
