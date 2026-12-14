/**
 * Sections inside a page (tabs), so the assistant can open them by voice or text:
 * "open AI assistant", "open settings AI assistant", "AI assistant settings", "go to email settings",
 * "open settings running numbers". Pages listed here take the section from the address
 * (?tab=…); on any other page, a tab named after the page name is clicked on screen
 * ("open payroll processing history" → the "History" tab), see clickTabByName.
 */

export type PageSection = {
  /** Value of the page's ?tab= parameter. */
  value: string;
  label: string;
  /** Other ways people say it. */
  aliases: string[];
  /** Said without the page name ("open AI assistant") it still means this tab. */
  standalone?: boolean;
  adminOnly?: boolean;
};

export const SETTINGS_TABS: PageSection[] = [
  { value: "tax", label: "Tax", aliases: ["tax", "gst", "gst rate", "tax rate", "tax settings", "gst settings"] },
  { value: "running-numbers", label: "Running Numbers", aliases: ["running numbers", "running number", "document numbers", "document numbering", "numbering", "number series", "prefixes"], standalone: true },
  { value: "email", label: "Email", aliases: ["email", "e mail", "mail", "smtp", "email settings", "smtp settings"] },
  { value: "companies", label: "Companies", aliases: ["companies", "company", "company settings"], adminOnly: true },
  { value: "documents", label: "Documents", aliases: ["documents", "document", "document settings", "terms and conditions", "terms", "footer"] },
  { value: "profile", label: "Profile", aliases: ["profile", "my profile"] },
  { value: "account", label: "Account", aliases: ["account", "my account", "password", "change password", "account settings"] },
  { value: "maintenance", label: "Maintenance", aliases: ["maintenance", "maintenance mode"], adminOnly: true },
  { value: "ai-assistant", label: "AI Assistant", aliases: ["ai assistant", "assistant", "ai", "ai agent", "agent", "voice assistant", "voice", "voice recording", "voice settings", "wake word", "assistant settings", "ai settings", "agent settings"], standalone: true },
  { value: "letters", label: "Letters", aliases: ["letters", "letter", "letter templates"] },
];

type SectionPage = { path: string; names: string[]; param: string; sections: PageSection[] };

const SECTION_PAGES: SectionPage[] = [
  { path: "/settings", names: ["settings", "setting", "configuration", "config", "preferences"], param: "tab", sections: SETTINGS_TABS },
  {
    path: "/accounting/income-expenses",
    names: ["income and expenses reports", "income and expenses", "income expenses"],
    param: "tab",
    sections: [
      { value: "dashboard", label: "Dashboard", aliases: ["overview"] },
      { value: "transactions", label: "Transactions", aliases: ["transactions report"] },
      { value: "income", label: "Income", aliases: ["income report"], standalone: true },
      { value: "expenses", label: "Expenses", aliases: ["expenses report", "expense report"], standalone: true },
      { value: "monthly", label: "Monthly Summary", aliases: ["monthly summary"] },
    ],
  },
];

const NAV_VERB = /\b(?:open(?:ing)?|go\s*to|goto|navigate(?:\s+to)?|take\s+me\s+to|show(?:\s+me)?|switch\s+to|bring\s+(?:me\s+)?up|launch|visit|view)\b/;
const FILLER = /\b(?:can|could|would|you|please|kindly|the|a|an|my|our|me|to|of|in|on|for|page|tab|section|screen|menu|option|options|part|area|now|just|then|and|go|i|want|need|let|lets|let's|us)\b/g;

function norm(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[''`]s\b/g, "s")
    .replace(/\be-?mail\b/g, "email")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function strip(text: string): string {
  return ` ${text} `.replace(new RegExp(NAV_VERB.source, "g"), " ").replace(FILLER, " ").replace(/\s+/g, " ").trim();
}

export type SectionTarget = { path: string; label: string; pageLabel: string; section: PageSection; href: string };

/**
 * "open AI assistant", "settings ai assistant", "open the email tab in settings" → that tab.
 * Only when the whole request is a page/tab name: anything else ("open settings and change the
 * GST rate to 8") is left to the other handlers.
 */
export function matchSectionCommand(raw: string, opts?: { assistantNames?: string[]; isAdmin?: boolean }): SectionTarget | null {
  const t = norm(raw);
  if (!t || t.split(" ").length > 9) return null;
  const hasVerb = NAV_VERB.test(t);
  for (const page of SECTION_PAGES) {
    const pageRe = new RegExp(`\\b(?:${page.names.join("|")})\\b`, "g");
    const hasPage = pageRe.test(t);
    if (!hasVerb && !hasPage) continue;
    let rest = strip(t.replace(pageRe, " "));
    // "open maya settings" / "maya settings": the assistant's own name means its settings.
    const names = (opts?.assistantNames || []).map(norm).filter((n) => n.length >= 2);
    if (page.path === "/settings" && names.some((n) => rest === n) && hasPage) rest = "ai assistant";
    if (!rest) continue;
    for (const section of page.sections) {
      if (!section.aliases.includes(rest) && norm(section.label) !== rest) continue;
      // Without the page name only a clear multi-word name counts: "open AI assistant" yes,
      // "open assistant" / "open voice" no (that could mean the assistant panel itself).
      if (!hasPage && !(section.standalone && rest.includes(" "))) continue;
      if (section.adminOnly && opts?.isAdmin === false) continue;
      return {
        path: page.path,
        label: section.label,
        pageLabel: page.names[0].replace(/^\w/, (c) => c.toUpperCase()),
        section,
        href: `${page.path}?${page.param}=${encodeURIComponent(section.value)}`,
      };
    }
  }
  return null;
}

/**
 * Words left after the page's own name: "open payroll processing history" with the page
 * "Payroll Processing" → "history". Empty when the request was only the page name.
 */
export function leftoverAfterPage(raw: string, pageNames: string[]): string {
  let t = ` ${norm(raw)} `;
  const names = pageNames.map(norm).filter(Boolean).sort((a, b) => b.length - a.length);
  for (const name of names) {
    const re = new RegExp(`\\b${name.replace(/\s+/g, "\\s+")}\\b`);
    if (re.test(t)) {
      t = t.replace(re, " ");
      break;
    }
  }
  return strip(t.trim());
}

/** Click the visible tab whose name is `name` ("history", "ai assistant"). True when clicked. */
export function clickTabByName(name: string): boolean {
  if (typeof document === "undefined") return false;
  const want = norm(name);
  if (!want) return false;
  const tabs = Array.from(document.querySelectorAll<HTMLElement>('main [role="tab"], [role="tablist"] [role="tab"]'))
    .filter((el) => !el.closest("[data-veda-panel]") && el.getBoundingClientRect().width > 0);
  const label = (el: HTMLElement) => norm(el.getAttribute("aria-label") || el.innerText || el.textContent || "");
  const singular = (s: string) => s.replace(/s\b/g, "");
  const hit = tabs.find((el) => label(el) === want)
    || tabs.find((el) => singular(label(el)) === singular(want));
  if (!hit) return false;
  if (hit.getAttribute("aria-selected") === "true" || hit.getAttribute("data-state") === "active") return true;
  // Radix tabs switch on mousedown/pointerdown; plain buttons on click. Fire both.
  hit.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  hit.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
  hit.click();
  return true;
}

/** After navigating: wait for the page to render its tabs, then click the named one. */
export async function waitAndClickTab(name: string, timeoutMs = 4000, signal?: AbortSignal): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (signal?.aborted) return false;
    if (clickTabByName(name)) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}
