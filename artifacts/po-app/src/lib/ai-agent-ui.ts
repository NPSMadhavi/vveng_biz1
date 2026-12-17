/**
 * Veda UI Control Scanner, Matcher, Clicker, and Picker Context.
 */

export type ScannedControl = {
  id: string;
  name: string;
  element: HTMLElement;
  kind: string;
  section: string;
};

export type MatchResult =
  | { status: "matched"; control: ScannedControl; normalized: string; score: number }
  | { status: "ambiguous"; candidates: ScannedControl[]; normalized: string }
  | { status: "none"; normalized: string };

export type ClickControlResult = {
  ok: boolean;
  message: string;
  matched?: ScannedControl;
  needsConfirmation?: boolean;
};

export type PendingPickerContext = {
  type: "picker";
  container: HTMLElement;
  triggerName: string;
};

let pendingContext: PendingPickerContext | null = null;
let pendingDestructive: ScannedControl | null = null;

const STT_ALIASES: Array<[RegExp, string]> = [
  [/\bpics\b/g, "pick"],
  [/\bsafe\b/g, "save"],
  [/\bsumbit\b|\bsubmits\b/g, "submit"],
  [/\badd row\b/g, "add item"],
  [/\b(select|choose) customer(s)?\b/g, "pick from customers"],
  [/\b(select|choose) vendor(s)?\b/g, "pick from vendors"],
  [/\b(select|choose) stock\b/g, "pick from stock"],
];

const ACTION_VERBS_RE = /\b(?:click|press|tap|select|open|hit|button|the|please|on)\b/g;
const DESTRUCTIVE_RE = /\b(?:delete|remove|void|post|submit|approve|discard)\b/i;

export function isDestructiveControl(name: string): boolean {
  return DESTRUCTIVE_RE.test(name);
}

export function getPendingDestructiveControl(): ScannedControl | null {
  return pendingDestructive;
}

export function setPendingDestructiveControl(ctrl: ScannedControl | null): void {
  pendingDestructive = ctrl;
}

export function getPendingContext(): PendingPickerContext | null {
  if (pendingContext && (!pendingContext.container.isConnected || !isVisible(pendingContext.container))) {
    pendingContext = null;
  }
  return pendingContext;
}

export function clearPendingContext(): void {
  pendingContext = null;
}

export function normalizeControlText(text: string): string {
  let out = String(text || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]+/g, " ");
  for (const [pattern, replacement] of STT_ALIASES) {
    out = out.replace(pattern, replacement);
  }
  out = out.replace(ACTION_VERBS_RE, " ").replace(/\s+/g, " ").trim();
  return out || String(text || "").trim().toLowerCase();
}

function isVisible(el: HTMLElement): boolean {
  if (!el || !el.isConnected) return false;
  if (el.closest('[aria-hidden="true"], [inert], [role="dialog"][data-state="closed"], [role="menu"][data-state="closed"]')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function isDisabled(el: HTMLElement): boolean {
  if (el.matches(":disabled") || el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") return true;
  if ((el as HTMLButtonElement).disabled) return true;
  return el.classList.contains("pointer-events-none");
}

function getAssociatedLabel(el: HTMLElement): string {
  const id = el.getAttribute("id");
  if (id) {
    const lbl = document.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(id)}"]`);
    if (lbl?.innerText) return lbl.innerText.trim();
  }
  const wrapping = el.closest("label");
  if (wrapping?.innerText) return wrapping.innerText.trim();
  return "";
}

export function getAccessibleName(el: HTMLElement): string {
  const aria = (el.getAttribute("aria-label") || "").trim();
  if (aria) return aria;
  const labelled = el.getAttribute("aria-labelledby")?.split(/\s+/).map(id => document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(" ");
  if (labelled) return labelled;
  const buttonValue = el.matches('input[type="submit"], input[type="button"]') ? (el as HTMLInputElement).value : "";
  const text = (el.innerText || buttonValue).replace(/\s+/g, " ").trim();
  if (text) return text;
  const title = (el.getAttribute("title") || el.getAttribute("alt") || "").trim();
  if (title) return title;
  const assoc = getAssociatedLabel(el);
  if (assoc) return assoc;
  const veda = (el.getAttribute("data-veda-action") || "").replace(/-/g, " ").trim();
  if (veda) return veda;
  // Icon-only actions often put their accessible name on the child graphic.
  const icon = el.querySelector('svg[aria-label], img[alt], svg title');
  return (el.getAttribute("data-tooltip") || icon?.getAttribute("aria-label") ||
    icon?.getAttribute("alt") || icon?.textContent || "").replace(/\s+/g, " ").trim();
}

function getNearestSection(el: HTMLElement): string {
  const group = el.closest("fieldset, [data-field], .space-y-1, .space-y-1\\.5, .space-y-2, .form-group, tr, section");
  if (!group) return "";
  const label = group.querySelector<HTMLElement>("label, legend, [data-field-label], h2, h3, h4");
  if (label && !label.contains(el)) {
    return (label.innerText || "").replace(/\s+/g, " ").trim();
  }
  return "";
}

export function findOpenDialogRoot(): HTMLElement | null {
  const selectors = [
    '[role="dialog"]:not([aria-hidden="true"]):not([data-state="closed"])',
    '[role="alertdialog"]:not([aria-hidden="true"]):not([data-state="closed"])',
    '[data-radix-popper-content-wrapper]',
    '[role="listbox"]:not([aria-hidden="true"])',
  ];
  const all = Array.from(document.querySelectorAll<HTMLElement>(selectors.join(",")))
    .filter((el) => !el.closest('[data-veda-panel], [data-veda-ignore], [data-state="closed"], [aria-hidden="true"]') && isVisible(el));
  return all.length > 0 ? all[all.length - 1] : null;
}

const CONTROL_SELECTOR = [
  "button",
  "a[href]",
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="option"]',
  "summary",
  'input[type="image"], label:has(input[type="file"])',
  'input[type="button"], input[type="submit"]',
  '[role="switch"], [role="checkbox"], [role="radio"], [role="menuitemcheckbox"], [role="menuitemradio"]',
  'input[type="checkbox"]',
  'input[type="radio"]',
  '[role="combobox"]',
  "[data-veda-action]",
].join(",");

export function scanControls(container?: HTMLElement | null): ScannedControl[] {
  const formRoot =
    container ??
    findOpenDialogRoot() ??
    document.querySelector<HTMLElement>('[data-veda-form="true"], main form, form') ??
    document.querySelector<HTMLElement>("main") ??
    document.body;
  const nodes = Array.from(formRoot.querySelectorAll<HTMLElement>(CONTROL_SELECTOR));
  // Forms may occupy only the filter area. Include the rest of the active page
  // and menus rendered into portals, keeping modal actions scoped to the dialog.
  if (!container) {
    const main = document.querySelector("main");
    if (main && main.contains(formRoot) && main !== formRoot && !findOpenDialogRoot()) {
      nodes.push(...Array.from(main.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)));
    }
    for (const popup of Array.from(document.querySelectorAll('[role="menu"], [role="listbox"]'))) {
      nodes.push(...Array.from(popup.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)));
    }
  }
  const controls: ScannedControl[] = [];
  const seen = new Set<HTMLElement>();

  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (seen.has(el) || !isVisible(el) || isDisabled(el)) continue;
    // Exclude app chrome: Veda panel, header, sidebar, nav, and [data-veda-ignore]
    if (!container && el.closest("[data-veda-panel='true'], [data-veda-ignore='true'], nav, aside, [inert], [aria-hidden=true]")) continue;
    if (!container && el.closest("header") && !el.closest("main, [role=dialog]")) continue;
    seen.add(el);

    const name = getAccessibleName(el);
    if (!name) continue;
    const kind = el.getAttribute("role") || el.tagName.toLowerCase();
    const section = getNearestSection(el);
    controls.push({
      id: el.id || `veda-ctrl-${i}`,
      name,
      element: el,
      kind,
      section,
    });
  }
  return controls;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const tmp = dp[i];
      dp[i] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[i], dp[i - 1]);
      prev = tmp;
    }
  }
  return dp[a.length];
}

function scoreControl(want: string, ctrl: ScannedControl): number {
  const nameNorm = normalizeControlText(ctrl.name);
  const fullNorm = ctrl.section ? normalizeControlText(`${ctrl.section} ${ctrl.name}`) : nameNorm;
  if (!nameNorm) return 0;
  if (nameNorm === want || fullNorm === want) return 100;
  if (nameNorm.includes(want) || want.includes(nameNorm)) {
    const minLen = Math.min(nameNorm.length, want.length);
    if (minLen >= 4) return 86 - Math.min(18, Math.abs(nameNorm.length - want.length));
  }

  const wantTokens = want.split(" ").filter(Boolean);
  const nameTokens = fullNorm.split(" ").filter(Boolean);
  const overlap = wantTokens.filter((t) => nameTokens.includes(t)).length;
  const tokenScore = overlap > 0 ? Math.round((overlap / Math.max(wantTokens.length, nameTokens.length)) * 75) : 0;

  const dist = levenshtein(want, nameNorm);
  const maxLen = Math.max(want.length, nameNorm.length);
  const levScore = maxLen > 0 ? Math.round((1 - dist / maxLen) * 80) : 0;
  return Math.max(tokenScore, levScore);
}

export function matchControl(spokenText: string, container?: HTMLElement | null): MatchResult {
  const normalized = normalizeControlText(spokenText);
  if (!normalized) return { status: "none", normalized: "" };

  const controls = scanControls(container);
  const scored = controls
    .map((c) => ({ control: c, score: scoreControl(normalized, c) }))
    // Avoid substituting a send/resend action for a request to open an email.
    .filter(({ control, score }) => score === 100 ||
      (score >= 58 && normalized !== "search" && !/\b(?:send|resend)\b/i.test(control.name)))
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    console.info("[VEDA-UI]", { transcript: spokenText, normalized, matched: null, action: "none" });
    return { status: "none", normalized };
  }

  const top = scored[0];
  const close = scored.filter((x) => x.score >= top.score - 6 && x.control.name.toLowerCase() !== top.control.name.toLowerCase());
  if (close.length > 0 && top.score < 95) {
    const candidates = [top.control, ...close.map((c) => c.control)].slice(0, 3);
    console.info("[VEDA-UI]", {
      transcript: spokenText,
      normalized,
      matched: candidates.map((c) => `${c.name} (${c.section})`),
      action: "ambiguous",
    });
    return { status: "ambiguous", candidates, normalized };
  }

  console.info("[VEDA-UI]", {
    transcript: spokenText,
    normalized,
    matched: { name: top.control.name, section: top.control.section },
    score: top.score,
    action: "matched",
  });
  return { status: "matched", control: top.control, normalized, score: top.score };
}

function dispatchRealClick(el: HTMLElement): void {
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
  el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  el.focus?.();
  el.click();
}

/** Words of a text, lower case, for comparing a row with what was asked ("PQ5", "Maya QA Employee"). */
function rowWords(text: string): string[] {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter(Boolean);
}

const ROW_SELECTOR = 'tr, [role="row"]';

/** Table rows on screen (in the open dialog when there is one), not the header row. */
function visibleRows(): HTMLElement[] {
  const root = findOpenDialogRoot() ?? document.querySelector<HTMLElement>("main") ?? document.body;
  return Array.from(root.querySelectorAll<HTMLElement>(ROW_SELECTOR))
    .filter((r) => isVisible(r) && !r.closest("thead") && !r.querySelector("th") && !r.closest("[data-veda-panel='true']"));
}

/** Require a unique record before acting on a row. */
export function findRow(rowText: string): HTMLElement | null {
  const want = rowWords(rowText);
  if (!want.length) return null;
  const hits = visibleRows()
    .map((r) => ({ r, words: rowWords(r.innerText || r.textContent || "") }))
    .filter((x) => want.every((w) => x.words.includes(w)));
  return hits.length === 1 ? hits[0].r : null;
}

/** First cell text of a few rows, to tell the model which rows there are. */
function rowNames(limit = 8): string[] {
  return visibleRows().slice(0, limit).map((r) => {
    const cell = r.querySelector<HTMLElement>("td, [role='cell'], [role='gridcell']");
    return String((cell?.innerText || r.innerText || "").split("\n")[0]).trim();
  }).filter(Boolean);
}

export function clickControl(
  nameOrControl: string | ScannedControl,
  opts?: { confirmed?: boolean; row?: string },
): ClickControlResult {
  let control: ScannedControl | null = null;
  const rowText = String(opts?.row || "").trim();
  if (typeof nameOrControl === "string" && rowText) {
    const row = findRow(rowText);
    if (!row) {
      const names = rowNames();
      return { ok: false, message: `Could not identify one row for "${rowText}". Give a unique record number. Rows shown: ${names.join(", ")}.` };
    }
    if (/^(?:select|check|deselect|uncheck)$/i.test(nameOrControl.trim())) {
      const boxes = scanControls(row).filter(c => c.element.matches('input[type="checkbox"], [role="checkbox"]') && /^select\b/i.test(c.name));
      if (boxes.length !== 1) return { ok: false, message: "No unique selection checkbox in that row." };
      const box = boxes[0].element;
      const checked = box.matches(":checked, [aria-checked=true]");
      const select = /^(select|check)$/i.test(nameOrControl.trim());
      if (checked !== select) dispatchRealClick(box);
      return { ok: true, message: checked === select ? "Selection already set." : "Pressed row selection checkbox." };
    }
    const m = matchControl(nameOrControl, row);
    if (m.status === "none" && /^(?:view|open)$/i.test(nameOrControl.trim()) &&
        row.matches(".cursor-pointer, [data-veda-action='view']")) {
      dispatchRealClick(row);
      return { ok: true, message: `Opened row ${rowText}. Verify the record on the next screen.` };
    }
    if (m.status !== "matched") {
      const inRow = scanControls(row).map((c) => c.name).slice(0, 8);
      return { ok: false, message: `"${nameOrControl}" is not in the row "${rowText}".${inRow.length ? ` That row has: ${inRow.join(", ")}.` : ""}` };
    }
    control = m.control;
  } else if (typeof nameOrControl === "string") {
    const m = matchControl(nameOrControl);
    if (m.status === "ambiguous") {
      const names = m.candidates.map((c) => normalizeControlText(c.name));
      const allSame = names.length > 0 && names.every((n) => n === names[0]);
      if (allSame) {
        // Same label repeated (e.g. duplicate row/option). Pick the first visible match.
        control = m.candidates[0];
      } else {
        return {
          ok: false,
          message: `Which one: ${m.candidates.map((c) => c.name).join(" or ")}?`,
        };
      }
    } else if (m.status === "none") {
      return { ok: false, message: `I could not find "${nameOrControl}" on this screen.` };
    } else {
      control = m.control;
    }
    // The same button in several rows (Payslip, Edit): clicking the first would act on the wrong
    // record (payroll of 2026-12-16 opened Amirti Tanuja's payslip for Maya QA Employee).
    const sameName = normalizeControlText(control.name);
    const rowsWithIt = new Set(
      scanControls()
        .filter((c) => normalizeControlText(c.name) === sameName)
        .map((c) => c.element.closest(ROW_SELECTOR))
        .filter(Boolean),
    );
    if (rowsWithIt.size > 1) {
      return { ok: false, message: `"${control.name}" is in ${rowsWithIt.size} rows. Say which row (row: the name or number shown in it). Rows shown: ${rowNames().join(", ")}.` };
    }
  } else {
    control = nameOrControl;
  }

  if (!opts?.confirmed && isDestructiveControl(control.name)) {
    pendingDestructive = control;
    return {
      ok: false,
      needsConfirmation: true,
      matched: control,
      message: `Are you sure you want to ${control.name}? Say yes to confirm.`,
    };
  }

  dispatchRealClick(control.element);
  pendingDestructive = null;

  // Check shortly after click if a picker/dialog opened
  window.setTimeout(() => {
    const dialog = findOpenDialogRoot();
    if (dialog && (/pick|select|choose|customer|vendor|stock/i.test(control!.name))) {
      pendingContext = { type: "picker", container: dialog, triggerName: control!.name };
    }
  }, 150);

  const lower = control.name.toLowerCase();
  const role = (control.element.getAttribute("role") || "").toLowerCase();
  const ariaHaspopup = control.element.getAttribute("aria-haspopup");
  const isCombo = role === "combobox" || ariaHaspopup === "listbox" || ariaHaspopup === "true";
  if (isCombo) {
    // Options may render in a portal after the click; report them so the agent can pick one.
    const optionsNow = Array.from(document.querySelectorAll<HTMLElement>('[role="option"], [role="listbox"] [data-value], [cmdk-item]'))
      .filter((el) => isVisible(el))
      .map((el) => (el.innerText || el.textContent || "").trim())
      .filter(Boolean)
      .slice(0, 20);
    const reply = optionsNow.length
      ? `Opened ${control.name}. Options: ${optionsNow.join(", ")}. Click the option you need.`
      : `Clicked ${control.name}. If options appeared, click the option you need.`;
    return { ok: true, matched: control, message: reply };
  }

  const reply = lower.includes("customer")
    ? "Opening customer list."
    : lower.includes("vendor")
      ? "Opening vendor list."
      : `Clicked ${control.name}.`;

  return { ok: true, matched: control, message: reply };
}

const ORDINAL_WORDS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

export function parseVisibleOrdinal(text: string): { index: number; mode: "view" | "edit" | "delete" } | null {
  const clean = text.toLowerCase().trim().replace(/[.!?]+$/, "")
    .replace(/^(?:(?:veda|please|can you|could you)[,\s]+)+/, "")
    .replace(/\s+(?:please|now)$/, "");
  const hit = clean.match(/^(?:(open|view|show|pick|select|choose|edit|update|delete|remove)\s+(?:me\s+)?)?(?:the\s+)?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|\d+(?:st|nd|rd|th))(?:\s*(?:one|row|record|result|item|customer|vendor|invoice|quotation|order|warehouse))?$/);
  if (!hit) return null;
  const index = hit[2] === "last" ? -1 : /^\d/.test(hit[2]) ? Number.parseInt(hit[2], 10) - 1 : ORDINAL_WORDS.indexOf(hit[2]);
  if (hit[2] !== "last" && (!Number.isSafeInteger(index) || index < 0)) return null;
  return { index, mode: /^(edit|update)$/.test(hit[1]) ? "edit" : /^(delete|remove)$/.test(hit[1]) ? "delete" : "view" };
}

/** An open directory picker (Select Customer / Vendor / stock), even if it opened slowly after the click. */
function detectOpenPicker(): { type: "picker"; container: HTMLElement; triggerName: string } | null {
  if (typeof document === "undefined") return null;
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]:not([data-state="closed"])'))
    .filter((d) => isVisible(d) && !d.closest("[data-veda-panel]"));
  const dlg = dialogs.reverse().find((d) => d.hasAttribute("data-veda-picker") || d.querySelector("[data-picker-item]") || /^\s*select\s+(?:customer|vendor|supplier|item|stock|product)/i.test(d.innerText || ""));
  if (dlg !== findOpenDialogRoot()) return null;
  return dlg ? { type: "picker", container: dlg, triggerName: "picker" } : null;
}

export function handlePickerUtterance(spokenText: string): { handled: boolean; message?: string } {
  const ctx = detectOpenPicker();
  if (!ctx) return { handled: false };

  const selector = ctx.container.hasAttribute("data-veda-picker")
    ? "[data-picker-item]"
    : '[role="option"], tbody tr, [data-picker-item], li button, ul button';
  const candidates = Array.from(ctx.container.querySelectorAll<HTMLElement>(selector))
    .filter((el) => isVisible(el) && !isDisabled(el));
  const items = candidates.filter((el) => !candidates.some((other) => other !== el && el.contains(other)));

  const trimmed = spokenText.trim();
  const ordinal = parseVisibleOrdinal(trimmed);
  if (ordinal) {
    if (ordinal.mode !== "view") return { handled: true, message: "Choose an entry in this picker, or close it to edit the record." };
    const item = items.at(ordinal.index);
    if (!item) return { handled: true, message: "That position isn't visible in the picker." };
    const label = (item.innerText || "").split("\n")[0].trim() || "the entry";
    dispatchRealClick(item);
    clearPendingContext();
    return { handled: true, message: `Selected ${label}.` };
  }
  if (!items.length || /^(?:open|go to|navigate|close|cancel|save|submit|create|add|delete|edit|stop|shutdown)\b/i.test(trimmed)) return { handled: false };

  const want = normalizeControlText(trimmed);
  if (!want) return { handled: false };
  let bestItem: { el: HTMLElement; label: string; score: number } | null = null;
  for (const el of items) {
    const rawLabel = (el.innerText || "").split("\n")[0].trim();
    const norm = normalizeControlText(rawLabel);
    if (!norm) continue;
    const score = norm === want ? 100 : norm.includes(want) ? 85 : want.includes(norm) ? 75 : 0;
    if (score > (bestItem?.score ?? 0)) {
      bestItem = { el, label: rawLabel, score };
    }
  }

  if (bestItem && bestItem.score >= 70) {
    dispatchRealClick(bestItem.el);
    clearPendingContext();
    return { handled: true, message: `Selected ${bestItem.label}.` };
  }

  // Otherwise type into the picker's search input if present
  const searchInput = ctx.container.querySelector<HTMLInputElement>('input[type="search"], input[placeholder*="search" i], input');
  if (searchInput && isVisible(searchInput)) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    const query = trimmed.replace(/^(?:select|pick|choose|use|take)\s+(?:the\s+)?/i, "").replace(/[.!?]+$/, "");
    setter?.call(searchInput, query);
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    // Like a person: search, and when exactly one entry is left, pick it.
    const container = ctx.container;
    window.setTimeout(() => {
      const left = Array.from(container.querySelectorAll<HTMLElement>(selector))
        .filter((el) => isVisible(el) && !isDisabled(el));
      if (isVisible(container) && searchInput.value === query && left.length === 1
        && normalizeControlText(left[0].innerText || "").includes(normalizeControlText(query))) {
        dispatchRealClick(left[0]);
        clearPendingContext();
      }
    }, 700);
    return { handled: true, message: `Searching for ${query}.` };
  }

  return { handled: false };
}
