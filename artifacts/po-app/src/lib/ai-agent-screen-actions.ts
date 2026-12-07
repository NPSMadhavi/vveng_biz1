/**
 * On-screen actions by voice, for every page and pop-up: "pick from vendors", "add account",
 * "create a new account" (clicks the page's "Add Account" button), "open the form" (the page's only
 * add/new button), "click opening balances", or a button's exact name.
 *
 * Runs before navigation and before a spoken answer is typed into a form field, so a command for a
 * button is never written into an input.
 */
import { scanControls, type ScannedControl } from "@/lib/ai-agent-ui";

export type ScreenAction =
  | { kind: "click"; control: ScannedControl; reason: "picker" | "create" | "open-form" | "label" | "row" };

const POLITE = /^(?:(?:hey\s+)?veda|please|kindly|ok(?:ay)?|yes|yeah|so|and|now|just|can\s+you|could\s+you|would\s+you|will\s+you|i\s+want\s+to|i\s+need\s+to|i\s+wanna|let'?s|let\s+me)[,\s]+/i;
const TRAILING = /[\s,]+(?:please|now|for\s+me|right\s+now|here|on\s+this\s+page)$/i;
const CLICK_VERB = /^(?:click|press|tap|hit)\s+(?:on\s+)?(?:the\s+)?/i;
const OPEN_VERB = /^(?:open|launch|show|select|choose|use)\s+(?:up\s+)?(?:the\s+)?/i;
/** Never clicked from a bare name: these discard work or remove data. */
const DANGER = /^(?:cancel|close|delete|remove|deactivate|discard|back|log\s*out|sign\s*out|reset|clear|void|archive)\b/i;
const CREATE_BUTTON = /^(?:\+\s*)?(?:add|new|create|record)\b\s*(.*)$/i;
const FORM_WORDS = /\b(?:form|pop\s*-?\s*up|popup|dialog|modal|window|entry|screen|page|button)s?\b/gi;

function norm(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]s\b/g, "s")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stem(w: string): string {
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith("es") && /(?:ses|xes|ches|shes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

function words(s: string): string[] {
  return norm(s).split(" ").filter((w) => w && !/^(?:a|an|the|new|of|in|to|for|my|this|that|on)$/.test(w)).map(stem);
}

function clean(raw: string): string {
  let t = String(raw || "").replace(/\s+/g, " ").trim().replace(/[.!?]+$/g, "");
  for (let i = 0; i < 4; i++) {
    const next = t.replace(POLITE, "").replace(TRAILING, "").trim();
    if (next === t) break;
    t = next;
  }
  return t;
}

/** Visible buttons of the open pop-up, or else of the page (sidebar, header and Veda's panel excluded). */
function visibleControls(): ScannedControl[] {
  const seen = new Set<HTMLElement>();
  const out: ScannedControl[] = [];
  const add = (list: ScannedControl[]) => {
    for (const c of list) {
      if (seen.has(c.element)) continue;
      if (c.element.closest("[data-veda-panel], [data-veda-panel='true'], [data-veda-ignore='true'], header, nav, aside")) continue;
      seen.add(c.element);
      out.push(c);
    }
  };
  add(scanControls());
  const dialogOpen = typeof document !== "undefined" && !!document.querySelector('[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"])');
  const main = typeof document !== "undefined" ? document.querySelector<HTMLElement>("main") : null;
  if (!dialogOpen && main) add(scanControls(main));
  return out.filter((c) => /^(?:button|a|summary)$/.test(c.kind) || c.kind === "tab" || c.kind === "menuitem");
}

function isDialogOpen(): boolean {
  return typeof document !== "undefined"
    && !!document.querySelector('[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"])');
}

/** "open chart of accounts and create a new account" → open the page, then the action. */
export function splitOpenThenAct(raw: string): { navText: string; actText: string } | null {
  const t = clean(raw);
  const m = t.match(/^((?:open|go\s+to|goto|navigate\s+to|take\s+me\s+to)\s+.+?)\s*(?:,\s*)?(?:and(?:\s+then)?|then)\s+((?:create|add|make|record|open|click|press|start)\b.+)$/i);
  if (!m) return null;
  return { navText: m[1].trim(), actText: m[2].trim() };
}

const compact = (s: string) => norm(s).replace(/\s+/g, "");

/**
 * "open INV-0001", "show Acme", "edit John Tan", "INV 0001 details" while that row is in the table on
 * screen → its link / View (or Edit) button. Only when exactly one row matches.
 */
function findRowAction(t: string): ScreenAction | null {
  const m = t.match(/^(?:open|show|view|display|pull\s+up|bring\s+up|edit|go\s+to|see)\s+(?:me\s+)?(?:the\s+)?(?:details?\s+(?:of|for)\s+)?(.+?)(?:['’]s)?(?:\s+(?:details?|record|profile|row|entry))?$/i)
    || t.match(/^(?:details?\s+(?:of|for)\s+)(.+)$/i)
    || t.match(/^(.+?)\s+(?:details?|record|profile)$/i);
  const wantEdit = /^edit\b/i.test(t);
  const target = (m ? m[1] : t).replace(/^(?:number|no|id|code)\s+/i, "").trim();
  if (!target || target.length > 60) return null;
  const isIdLike = /\d/.test(target) && compact(target).length >= 2;
  if (!m && !isIdLike) return null; // a bare name alone could be an answer to a question
  let rows = Array.from(document.querySelectorAll<HTMLElement>("main table tbody tr, main [role='row']"))
    .filter((r) => !r.closest("[data-veda-panel], [role='dialog']") && r.getBoundingClientRect().height > 0);
  if (!rows.length) {
    // Card / list layouts (Projects, Assets…): clickable cards and links whose text holds the name.
    rows = Array.from(document.querySelectorAll<HTMLElement>("main a[href], main [role='link'], main [class*='cursor-pointer'], main [data-veda-record]"))
      .filter((r) => !r.closest("[data-veda-panel], [role='dialog'], nav, aside, header") && r.getBoundingClientRect().height > 0)
      .filter((r, _i, all) => !all.some((o) => o !== r && r.contains(o))); // innermost clickable only
  }
  if (!rows.length) return null;
  const want = compact(target);
  const wantWords = norm(target).split(" ").filter(Boolean);
  const digits = /^\d+$/.test(want) ? want : "";
  const matches: HTMLElement[] = [];
  for (const row of rows) {
    const cellEls = Array.from(row.querySelectorAll<HTMLElement>("td, [role='cell'], [role='gridcell']"));
    // Cards have no cells: each line of the card is a "cell" (title, status, owner…).
    const cells = (cellEls.length ? cellEls.map((c) => c.innerText || "") : (row.innerText || "").split(/\r?\n/))
      .map((c) => c.replace(/\s+/g, " ").trim()).filter(Boolean);
    const hit = cells.some((cell) => {
      const cc = compact(cell);
      if (!cc) return false;
      if (cc === want) return true;
      if (digits && /^[a-z]*0*\d+$/.test(cc) && cc.replace(/^[a-z]*0*/, "") === digits.replace(/^0+/, "")) return true;
      if (!isIdLike && wantWords.length) {
        const cw = norm(cell).split(" ");
        return wantWords.every((w) => cw.some((x) => x === w || (w.length >= 3 && x.startsWith(w))));
      }
      return false;
    });
    if (hit) matches.push(row);
  }
  if (matches.length !== 1) return null;
  const row = matches[0];
  const buttons = Array.from(row.querySelectorAll<HTMLElement>("a[href], button, [role='button']"))
    .filter((b) => b.getBoundingClientRect().width > 0 && !(b as HTMLButtonElement).disabled);
  const label = (b: HTMLElement) => `${b.getAttribute("aria-label") || ""} ${b.getAttribute("title") || ""} ${b.innerText || ""}`.trim();
  const pick = wantEdit
    ? buttons.find((b) => /\bedit\b/i.test(label(b)))
    : buttons.find((b) => /\b(?:view|open|details?)\b/i.test(label(b)))
      || buttons.find((b) => b.tagName === "A" && !/^#?$/.test(b.getAttribute("href") || "") && !/\b(?:delete|remove|deactivate|edit|email|download|print)\b/i.test(label(b)));
  const element = pick || (row.querySelector<HTMLElement>("td a[href]") ?? row);
  if (wantEdit && !pick) return null;
  const name = (target.length <= 40 ? target : target.slice(0, 40));
  return { kind: "click", control: { id: "veda-row", name, element, kind: "row", section: "" }, reason: "row" };
}

/** What the spoken text asks to click on this screen, or null. */
export function findScreenAction(raw: string): ScreenAction | null {
  if (typeof document === "undefined") return null;
  const t = clean(raw);
  if (!t || t.length > 90 || /\?$/.test(String(raw || "").trim())) return null;
  if (/^(?:how|what|which|who|when|where|why|is|are|do|does|did|tell)\b/i.test(t)) return null;
  const rowAct = findRowAction(t);
  if (rowAct) return rowAct;
  const controls = visibleControls();
  if (!controls.length) return null;

  // 1. Directory pickers: "pick from vendors", "choose from customer list", "select a vendor from the list".
  const pick = t.match(/^(?:open\s+(?:the\s+)?|click\s+(?:on\s+)?(?:the\s+)?)?(?:pick|choose|select|get)\s+(?:it\s+|one\s+|a\s+|an\s+)?(?:(?:from|in)\s+(?:the\s+)?)?(customers?|vendors?|suppliers?|stocks?|items?|products?|list|directory)\b/i);
  if (pick) {
    const pickers = controls.filter((c) => /^pick\s+from\b|^select\s+from\b|^choose\s+from\b/i.test(c.name.trim()));
    if (pickers.length) {
      const want = stem(norm(pick[1]).replace(/^supplier/, "vendor"));
      const exact = pickers.find((c) => words(c.name).includes(want));
      // Speech often swaps "customer"/"vendor": with one party picker on screen, use it
      // ("pick from customer" on a purchase quotation → "Pick from Vendors", never "Pick from stock").
      const isParty = /^(?:customer|vendor|list|directory)$/.test(want);
      const partyPickers = pickers.filter((c) => /\b(?:customer|vendor|supplier)s?\b/i.test(c.name));
      const isStock = /^(?:stock|item|product)$/.test(want);
      const stockPicker = isStock ? pickers.find((c) => /\b(?:stock|items?|products?)\b/i.test(c.name)) : undefined;
      const control = exact
        || stockPicker
        || (isParty && partyPickers.length === 1 ? partyPickers[0] : null)
        || (pickers.length === 1 ? pickers[0] : null);
      if (control) return { kind: "click", control, reason: "picker" };
    }
  }

  // 2. "open the form" / "open the pop up" → the page's only add/new/create button.
  if (/^(?:open|show|start|bring\s+up)\s+(?:up\s+)?(?:the\s+|a\s+|this\s+)?(?:new\s+)?(?:form|pop\s*-?\s*up(?:\s+form)?|popup(?:\s+form)?|dialog|modal|entry\s+form)$/i.test(t) && !isDialogOpen()) {
    const creators = controls.filter((c) => CREATE_BUTTON.test(c.name.trim()) && !DANGER.test(c.name.trim()));
    if (creators.length === 1) return { kind: "click", control: creators[0], reason: "open-form" };
  }

  // 3. "create a new account" / "add account" / "new account entry" → the page's "Add Account" button.
  const create = t.match(/^(?:(?:open|show)\s+(?:the\s+)?)?(?:create|add|make|record|new|start)\s+(?:a\s+|an\s+|the\s+|one\s+|another\s+)?(?:new\s+)?(.+)$/i)
    || t.match(/^(?:open|show)\s+(?:the\s+)?((?:add|new|create)\s+.+)$/i);
  if (create && !isDialogOpen()) {
    const asked = words(String(create[1]).replace(FORM_WORDS, " ").replace(/^(?:add|new|create)\s+/i, ""));
    if (asked.length) {
      let best: { c: ScannedControl; score: number } | null = null;
      for (const c of controls) {
        const m = c.name.trim().match(CREATE_BUTTON);
        if (!m || DANGER.test(c.name.trim())) continue;
        const noun = words(m[1]);
        if (!noun.length) continue;
        const hit = noun.filter((w) => asked.includes(w)).length;
        if (hit !== noun.length) continue; // every word of the button's noun was said
        const score = hit * 10 - (asked.length - hit);
        if (!best || score > best.score) best = { c, score };
      }
      if (best) return { kind: "click", control: best.c, reason: "create" };
    }
  }

  // 4. "click opening balances" / "press save as draft" / exact button name ("opening balances").
  const hasClick = CLICK_VERB.test(t);
  const hasOpen = !hasClick && OPEN_VERB.test(t);
  const core = norm(t.replace(CLICK_VERB, "").replace(OPEN_VERB, "").replace(/\s+button$/i, ""));
  if (!core) return null;
  let exact: ScannedControl | null = null;
  let fuzzy: { c: ScannedControl; score: number } | null = null;
  for (const c of controls) {
    const name = norm(c.name.replace(/^\+\s*/, ""));
    if (!name) continue;
    if (name === core) { exact = c; break; }
    if (hasClick) {
      const nw = name.split(" ");
      const cw = core.split(" ");
      const overlap = cw.filter((w) => nw.includes(w)).length;
      const score = overlap / Math.max(nw.length, cw.length);
      if (overlap && score >= 0.66 && (!fuzzy || score > fuzzy.score)) fuzzy = { c, score };
    }
  }
  const control = exact || fuzzy?.c || null;
  if (!control) return null;
  const label = control.name.trim();
  // A bare name clicks only clear multi-word actions; risky ones need "click …" (and then a confirm).
  if (!hasClick && !hasOpen && (DANGER.test(label) || norm(label).split(" ").length < 2)) return null;
  if (hasOpen && DANGER.test(label)) return null;
  return { kind: "click", control, reason: "label" };
}

/** After navigating, wait for the page to render the button, then return its action. */
export async function waitForScreenAction(raw: string, timeoutMs = 5000, signal?: AbortSignal): Promise<ScreenAction | null> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (signal?.aborted) return null;
    const act = findScreenAction(raw);
    if (act) return act;
    await new Promise((r) => setTimeout(r, 200));
  }
  return null;
}

/** Spoken confirmation for a click. */
export function screenActionReply(act: ScreenAction, clickedMessage: string): string {
  const name = act.control.name.replace(/^\+\s*/, "").replace(/\s+/g, " ").trim();
  if (act.reason === "picker") return `${clickedMessage} Say a name to select it.`;
  if (act.reason === "row") return `Opening ${name}.`;
  if (act.reason === "create" || act.reason === "open-form") return `Opened ${name}. What should I fill in?`;
  return clickedMessage;
}
