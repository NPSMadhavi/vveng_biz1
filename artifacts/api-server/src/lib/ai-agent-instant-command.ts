/**
 * Instant commands: "open invoices", "open INV13", "edit QT13", "go back" are done at once,
 * without waiting for the AI model (which takes seconds even for a plain "open this page").
 *
 * Strict on purpose. Only a whole message that is exactly one of these commands matches, and
 * only against a page the user can see in the menu or a document number that really exists.
 * Anything else ("show overdue invoices", "open the invoice for Acme", a misheard word, a longer
 * sentence) returns null and goes to the model as before, so noisy speech is never guessed at.
 */

export type InstantPage = { path: string; label: string; group?: string };

export type InstantCommand =
  | { kind: "back" }
  | { kind: "page"; path: string; label: string; section?: string; others?: string[] }
  | { kind: "tab"; label: string }
  | { kind: "record"; docType: InstantDocType | null; prefix: string; digits: string; mode: "view" | "edit"; spoken: string };

/** Documents an instant command can open (they have record pages in the entity registry). */
export type InstantDocType = "inv" | "qt" | "so" | "po" | "do";

const DOC_WORDS: Record<string, InstantDocType> = {
  invoice: "inv", quotation: "qt", quote: "qt", "sales order": "so", "purchase order": "po",
  "delivery order": "do",
};

/** The message as a command: lower case, no punctuation, without "Veda," / "please" / "now". */
export function commandText(text: string, assistantNames: string[] = []): string {
  let t = String(text || "").toLowerCase().replace(/[’`]/g, "'").replace(/[.,!?;:"]+/g, " ").replace(/\s+/g, " ").trim();
  const names = ["veda", ...assistantNames.map((n) => String(n || "").toLowerCase().trim()).filter(Boolean)];
  for (let i = 0; i < 3; i++) {
    const before = t;
    t = t.replace(/^(?:hey|hi|ok|okay)\s+/, "");
    // Spoken fillers and repeats: "Uh, open employees.", "(I) said open business entities".
    t = t.replace(/^(?:u+h+m*|u+m+|h+m+|e+r+m*|so|just|i (?:said|say)|said|again)\s+/, "");
    for (const n of names) if (t.startsWith(`${n} `)) t = t.slice(n.length + 1);
    t = t.replace(/^(?:please|kindly|can you|could you|will you)\s+/, "");
    t = t.replace(/\s+(?:please|now|right now|for me)$/, "");
    if (t === before) break;
  }
  return t.trim();
}

function pageKey(label: string): string {
  return String(label || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

function samePageName(said: string, label: string): boolean {
  const a = pageKey(said);
  const b = pageKey(label);
  // Singular or plural of the last word: "invoice"/"invoices", "business entity"/"business entities".
  const one = (x: string) => x.replace(/ies$/, "y").replace(/s$/, "");
  return Boolean(a && b) && (a === b || `${a}s` === b || a === `${b}s` || one(a) === one(b));
}

const BACK = /^(?:go back|back|go to (?:the )?previous page|previous page)$/;
const RECORD = new RegExp(
  "^(open|show|view|edit|update|modify)(?: up)?(?: the)?"
  + `(?: (${Object.keys(DOC_WORDS).join("|")}|record|document))?`
  + "(?: (?:number|no))? ([a-z]{1,4})?[ -]?(\\d{1,8})$",
);
const PAGE = /^(?:open|go to|show(?: me)?|take me to|navigate to|switch to)(?: the)? (.+?)(?: (?:page|module|list|screen))?$/;
const TAB = /^(?:open|go to|show(?: me)?|switch to|click(?: on)?|select)(?: the)? (.+?)(?: (?:tab|section))?$/;

/**
 * The command in this message, or null when it is anything more than one plain command.
 * tabs: the tabs on screen now ("AI Assistant" on Settings). A tab on screen comes before a page of
 * the same name: it is what the user is looking at ("open AI assistant" there is that tab, never Veda).
 */
export function parseInstantCommand(text: string, pages: InstantPage[], assistantNames: string[] = [], tabs: string[] = []): InstantCommand | null {
  const t = commandText(text, assistantNames);
  if (!t || t.length > 60) return null;
  if (BACK.test(t)) return { kind: "back" };

  const rec = RECORD.exec(t);
  if (rec) {
    const [, verb, word, prefix = "", digits] = rec;
    const docType = word && DOC_WORDS[word] ? DOC_WORDS[word] : null;
    // "open 13" says nothing about which document: leave it to the model.
    if (!prefix && !docType) return null;
    const mode = /^(?:edit|update|modify)$/.test(verb) ? "edit" : "view";
    return { kind: "record", docType, prefix, digits, mode, spoken: prefix ? `${prefix.toUpperCase()}${digits}` : `${word} ${digits}` };
  }

  const tab = TAB.exec(t);
  if (tab) {
    const name = tab[1].trim();
    const hits = [...new Set(tabs.filter((label) => samePageName(name, label)))];
    if (hits.length === 1) return { kind: "tab", label: hits[0] };
  }

  const page = PAGE.exec(t);
  if (page) {
    const name = page[1].trim();
    const hits = new Map<string, InstantPage>();
    for (const p of pages) if (p?.path && samePageName(name, p.label)) hits.set(p.path, p);
    // Exactly one page by that name; two ("Reports" under Sales and under Stock) is the model's call.
    if (hits.size === 1) {
      const [only] = hits.values();
      return { kind: "page", path: only.path, label: only.label };
    }
    // No page has exactly that name: the sidebar section's own page ("open payroll" is "Payroll
    // Processing" at /payroll), or the one page whose name starts with it. Still only when it is one.
    if (!hits.size) {
      const loose = sectionPage(name, pages);
      if (loose) return { kind: "page", path: loose.path, label: loose.label };
      // A sidebar section with no page of its own ("Business Entities": Vendors, Customers,
      // Address Book): its first page, never a page elsewhere that only sounds alike ("Asset Disposal").
      const section = sectionPages(name, pages);
      if (section) return { kind: "page", path: section.pages[0].path, label: section.pages[0].label, section: section.name, others: section.pages.slice(1).map((p) => p.label) };
    }
  }
  return null;
}

/**
 * "payroll" → the Payroll section's page at /payroll ("Payroll Processing"), else the one page whose
 * name begins with the word(s) said. Two or more candidates: null (the model asks or chooses).
 */
function sectionPage(said: string, pages: InstantPage[]): InstantPage | null {
  const key = pageKey(said);
  if (!key || /\d/.test(key)) return null;
  const slug = `/${key.replace(/ /g, "-")}`;
  const valid = pages.filter((p) => p?.path && p.label);
  const inSection = valid.filter((p) => p.group && samePageName(key, String(p.group).split("/")[0]) && p.path === slug);
  if (inSection.length === 1) return inSection[0];
  const starts = new Map<string, InstantPage>();
  for (const p of valid) if (pageKey(p.label).startsWith(`${key} `) || pageKey(p.label).startsWith(`${key}s `)) starts.set(p.path, p);
  if (starts.size === 1) return [...starts.values()][0];
  const byPath = valid.filter((p) => p.path === slug);
  return byPath.length === 1 ? byPath[0] : null;
}

/** The pages of the sidebar section of that name, in menu order, or null when no section has it. */
export function sectionPages(said: string, pages: InstantPage[]): { name: string; pages: InstantPage[] } | null {
  const key = pageKey(said);
  if (!key) return null;
  const sectionOf = (p: InstantPage) => String(p.group || "").split("/")[0].trim();
  const inIt = pages.filter((p) => p?.path && p.label && p.group && samePageName(key, sectionOf(p)));
  if (!inIt.length) return null;
  const names = new Set(inIt.map(sectionOf));
  if (names.size !== 1) return null;
  return { name: [...names][0], pages: inIt };
}

/** Words that make "open X" more than a move to a page ("open payroll and add test data"). */
const NOT_ONLY_OPEN = /\b(?:and|then|with|add|create|new|fill|make|generate|populate|dummy|test data|sample|import|export|send|email|print|delete|save|for)\b/;

/**
 * The page name in a plain "open <page>" / "go to <page>" request, or "" when the message asks for
 * anything more. Such a request stands on its own: an earlier question (which module for test data?)
 * or an earlier task does not carry over to it.
 */
export function bareNavigationTarget(text: string, assistantNames: string[] = []): string {
  const t = commandText(text, assistantNames);
  if (!t || t.length > 40 || BACK.test(t) || RECORD.test(t)) return "";
  const m = PAGE.exec(t);
  if (!m) return "";
  const name = m[1].trim();
  if (!name || name.split(" ").length > 4 || NOT_ONLY_OPEN.test(name) || /\d/.test(name)) return "";
  return name;
}

/** The page's name for a path ("/payroll" → "Payroll Processing"), from the user's page list. */
export function pageLabelForPath(path: string, pages: InstantPage[]): string {
  const clean = String(path || "").split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  const hit = pages.find((p) => p?.path === clean);
  if (hit?.label) return hit.label;
  const last = clean.split("/").filter(Boolean).pop() || "";
  return last.split(/[-_]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

/**
 * The note sent with a plain "open <page>" to the model (when it was not done instantly: misheard
 * name, two pages of that name, unsaved form). The page named now is the whole request.
 */
export function navigationTurnMessage(userText: string, target: string): string {
  return `${userText}\n\n(A plain request to open a page ("${target}"). Earlier requests and questions in this conversation (test data, which module, an earlier form) do not carry over to it. Call navigateTo for the page the user named now; speech may have misheard the name, so pick the page in the list that sounds like it. Then reply in one short line with what you did, such as "Opening Payroll Processing." Never tell the user to open, click or go to anything themselves. If a form has unsaved changes, ask first as usual. If no page is close, say so and name the closest ones.)`;
}

/**
 * Sent back once when a plain "open <page>" turn ended without opening anything ("You're already
 * on the Payroll page" to "open employees"; "I'm already on the Inventory page" to "open business
 * entities"). The page the user is on is never a reason not to navigate.
 */
export function navigateNowMessage(userText: string, target: string): string {
  return `${userText}\n\n(You did not open anything, so nothing changed on screen. The user asked to open "${target}". Call navigateTo for the page in the list that sounds like it now, even if you think you are already there; never answer that you are already on a page. If no page is close, say so and name the closest ones.)`;
}

/** What Veda says for an instant command (short: it is spoken). */
export function instantReply(cmd: InstantCommand, recordLabel?: string): string {
  if (cmd.kind === "back") return "Going back.";
  if (cmd.kind === "page" && cmd.section) {
    const others = cmd.others || [];
    const rest = others.length === 0 ? ""
      : others.length === 1 ? ` ${others[0]} is there too.`
      : ` ${others.slice(0, -1).join(", ")} and ${others[others.length - 1]} are there too.`;
    return `Opening ${cmd.label} in ${cmd.section}.${rest}`;
  }
  if (cmd.kind === "page" || cmd.kind === "tab") return `Opening ${cmd.label}.`;
  return cmd.mode === "edit" ? `Opening ${recordLabel || cmd.spoken} for editing.` : `Opening ${recordLabel || cmd.spoken}.`;
}
