/**
 * The page's own Export, Import and Print features, used by the assistant (tool pageAction).
 * Each page builds these itself (Excel/CSV writers, import dialogs, print views), so the
 * assistant presses the page's button rather than re-implementing them. Nothing is deleted here.
 */
import { noteFilePickerOpened } from "./ai-agent-voice-text";

/** confirm_import: press the Import / Confirm button inside an open import window whose rows are staged. */
export type PageActionKind = "export" | "import" | "print" | "confirm_import";
export type PageActionFormat = "excel" | "csv" | "pdf";
/** Where an import's rows come from: the computer's file window, or the page's built-in sample. */
export type PageActionSource = "file" | "sample";

/** A page's built-in sample import: loads the sample into its import preview. */
export type SampleImportResult = { ok: boolean; rows: number; label: string; note?: string };
type SampleImportHandler = () => Promise<SampleImportResult>;
let _sampleImport: SampleImportHandler | null = null;

/** The mounted page offers a built-in sample import. Returns the unregister function. */
export function registerSampleImport(handler: SampleImportHandler): () => void {
  _sampleImport = handler;
  return () => { if (_sampleImport === handler) _sampleImport = null; };
}

export function hasSampleImport(): boolean {
  return _sampleImport !== null;
}

/** What the assistant is told after a sample import (pure, for tests). */
export function sampleImportNote(r: SampleImportResult): string {
  if (!r.ok) return r.note || "The sample file could not be loaded into the import preview.";
  return `Loaded the built-in ${r.label} (${r.rows} rows) into the import preview; no file window was opened and nothing is saved yet. `
    + `To add them, call pageAction with action "confirm_import" (it presses "Import (${r.rows})"; ask first unless save access is on).`;
}

export type PageActionResult = {
  ok: boolean;
  action: PageActionKind;
  format?: PageActionFormat;
  /** Buttons pressed, in order ("Export", then "Excel"). */
  clicked: string[];
  /** When nothing fitted: the buttons this page does have, so the assistant can say so honestly. */
  available?: string[];
  /** Several buttons fit ("Import Customer PO", "Import from PDF/Excel"): ask which; nothing was pressed. */
  choices?: string[];
  /** confirm_import / export: what the screen showed afterwards (a message, or the window still open). */
  result?: string;
  note: string;
};

const ACTION_WORDS: Record<PageActionKind, RegExp> = {
  export: /\b(?:export|download|excel|xlsx|xls|csv|spreadsheet)\b/i,
  import: /\b(?:import|upload|bulk upload)\b/i,
  print: /\bprint\b/i,
  confirm_import: /\b(?:import|confirm)\b/i,
};

const FORMAT_WORDS: Record<PageActionFormat, RegExp> = {
  excel: /\b(?:excel|xlsx|xls|spreadsheet)\b/i,
  csv: /\bcsv\b/i,
  pdf: /\bpdf\b/i,
};

/** Never pressed by this tool, whatever its label also says. */
function incompatible(action: PageActionKind, label: string): boolean {
  if (/\b(?:send|e-?mail|delete|remove|void|discard|clear all)\b/i.test(label)) return true;
  if (action === "export") return /\b(?:import|upload|print|template|sample)\b/i.test(label);
  if (action === "import") return /\b(?:export|download|print)\b/i.test(label);
  return false;
}

const NEVER = /\b(?:delete|remove|void|discard|clear all)\b/i;

/**
 * Which label to press for this action: the one naming both the action and the format best,
 * else the action alone. Pure, so it can be tested without a page. -1 when none fits.
 */
export function choosePageControl(action: PageActionKind, format: PageActionFormat | undefined, labels: string[]): number {
  let best = -1;
  let bestScore = 0;
  labels.forEach((raw, i) => {
    const label = String(raw || "").replace(/\s+/g, " ").trim();
    if (!label || label.length > 60 || incompatible(action, label)) return;
    const forAction = ACTION_WORDS[action].test(label);
    const forFormat = format ? FORMAT_WORDS[format].test(label) : false;
    // A template download is not the data ("Download Template", "Sample file").
    if (action === "export" && /\b(?:template|sample)\b/i.test(label)) return;
    let score = 0;
    if (forAction) score += 10;
    if (forFormat) score += 5;
    if (format && !forFormat && Object.entries(FORMAT_WORDS).some(([f, re]) => f !== format && re.test(label))) return;
    if (/^(?:export|import|print)\b/i.test(label)) score += 1; // the plain button over a look-alike
    if (score > bestScore) { bestScore = score; best = i; }
  });
  return bestScore >= 10 || (format && bestScore >= 5 && action === "export") ? best : -1;
}

/**
 * The button that adds staged rows in an open import window: "Import (3)", "Import 12 rows",
 * "Confirm Import", "Import Selected", "Import all". Not a button that opens another import
 * ("Import from PO", "Import Customer PO") or a template. -1 when none fits.
 */
const CONFIRM_IMPORT = /^(?:confirm(?:\s+(?:import|&\s*import|and\s+import))?|(?:start|run|complete|finish)\s+import|import\s*\(\s*\d+\s*\)|import\s+\d+(?:\s+\w+)?|import\s+(?:all|selected|now|rows|records|items|data|them)(?:\s*\(\s*\d+\s*\))?)$/i;
export function chooseConfirmImport(labels: string[]): number {
  return labels.findIndex((raw) => {
    const label = String(raw || "").replace(/\s+/g, " ").trim();
    return label.length <= 40 && CONFIRM_IMPORT.test(label) && !NEVER.test(label) && !/\b(?:from|template|sample)\b/i.test(label);
  });
}

/** Words of the user's (or the model's) label hint that pick one of several buttons. */
const HINT_STOP = new Set(["the", "a", "an", "from", "to", "in", "into", "this", "page", "file", "button", "please", "import", "export", "data", "my"]);
const hintWords = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9/ ]+/g, " ").split(/[\s/]+/).filter((w) => w && !HINT_STOP.has(w));

/**
 * Several Import (or Export) buttons on one page: the one the hint names ("from PO", "excel",
 * "customer po"), or all of them when the hint names none, so the assistant asks which.
 */
export function pickAmongActions(action: PageActionKind, labels: string[], hint?: string): { index: number; choices: string[] } {
  const matching = labels
    .map((l, i) => ({ l: String(l || "").replace(/\s+/g, " ").trim(), i }))
    .filter(({ l }) => l && l.length <= 60 && !incompatible(action, l) && ACTION_WORDS[action].test(l)
      && !(action === "export" && /\b(?:template|sample)\b/i.test(l))
      && !(action === "import" && CONFIRM_IMPORT.test(l)));
  const distinct = [...new Map(matching.map((m) => [m.l.toLowerCase(), m])).values()];
  const exact = distinct.find(m => m.l.toLowerCase() === hint?.trim().toLowerCase());
  if (exact) return { index: exact.i, choices: [] };
  if (distinct.length <= 1) return { index: distinct[0]?.i ?? -1, choices: [] };
  const words = hintWords(hint || "");
  if (words.length) {
    const scored = distinct
      .map((m) => {
        const own = hintWords(m.l);
        const hits = own.filter((w) => words.some((h) => h === w || (h.length > 3 && w.startsWith(h)))).length;
        // Fewer words the user did not say breaks a tie ("from PO" is "Import from PO", not "Import Customer PO").
        return { ...m, score: hits ? hits - 0.1 * (own.length - hits) : 0 };
      })
      .sort((a, b) => b.score - a.score);
    if (scored[0].score > 0 && scored[0].score > (scored[1]?.score ?? 0)) return { index: scored[0].i, choices: [] };
  } else {
    // No hint: the page's plain "Export" / "Import" / "Print" button is the one meant.
    const plain = distinct.filter((m) => new RegExp(`^${action}$`, "i").test(m.l));
    if (plain.length === 1) return { index: plain[0].i, choices: [] };
  }
  return { index: -1, choices: distinct.map((m) => m.l) };
}

/** The Import / Export / Print / Email buttons among a page's labels (what the page offers). */
const OFFER_WORDS = /\b(?:import|export|download|upload|excel|xlsx|csv|pdf|print|e-?mail|send)\b/i;
export function pageActionLabels(labels: string[]): string[] {
  const out: string[] = [];
  for (const raw of labels) {
    const l = String(raw || "").replace(/\s+/g, " ").trim();
    if (!l || l.length > 50 || NEVER.test(l) || !OFFER_WORDS.test(l)) continue;
    if (!out.some((o) => o.toLowerCase() === l.toLowerCase())) out.push(l);
    if (out.length >= 20) break;
  }
  return out;
}

/** The format item in a menu that opened after the first press. */
export function chooseFormatItem(format: PageActionFormat, labels: string[]): number {
  return labels.findIndex((l) => FORMAT_WORDS[format].test(String(l || "")) && !NEVER.test(String(l || "")));
}

/** The file types a menu that opened after "Export" offers ("Excel", "PDF"). */
export function formatItems(labels: string[]): number[] {
  const out: number[] = [];
  labels.forEach((l, i) => {
    const t = String(l || "");
    if (!NEVER.test(t) && Object.values(FORMAT_WORDS).some((re) => re.test(t))) out.push(i);
  });
  return out;
}

/**
 * "Export" opened a menu and the user named no file type: the only one offered is pressed; with
 * several, nothing is downloaded yet and the user is asked which. Pressing "Export" alone used to
 * be reported as done while the menu just sat open, so no file ever came.
 */
export function formatMenuChoice(labels: string[]): { index: number; choices: string[] } {
  const items = formatItems(labels);
  if (items.length === 1) return { index: items[0], choices: [] };
  return { index: -1, choices: items.map((i) => labels[i]) };
}

/** What the app said after an export (its toast), as the tool reports it. */
export function exportOutcome(messages: string[]): { failed: boolean; text: string } {
  const text = messages.join(" | ").slice(0, 300);
  return { failed: /\b(?:fail|failed|error|unable|no data|could not|couldn't)\b/i.test(text), text };
}

// ------------------------------------------------------------------ the page

function visible(el: HTMLElement): boolean {
  if (!el.isConnected || el.closest('[aria-hidden="true"]')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function nameOf(el: HTMLElement): string {
  const labelled = el.getAttribute("aria-labelledby")?.split(/\s+/).map(id => document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(" ");
  return (el.getAttribute("aria-label") || labelled || el.innerText || (el as HTMLInputElement).value || el.getAttribute("title") || "").replace(/\s+/g, " ").trim();
}

/** Pressable things on the page and in open dialogs or menus, not in the assistant or the app's menus. */
function pageControls(): Array<{ el: HTMLElement; label: string }> {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(
    'button, input[type="button"], input[type="submit"], a[href], [role="button"], [role="menuitem"], [role="option"]',
  ));
  const dialogs = openDialogs().filter(d => !d.closest("[data-veda-panel], [data-veda-ignore=true]"));
  const activeDialog = dialogs[dialogs.length - 1];
  const out: Array<{ el: HTMLElement; label: string }> = [];
  for (const el of nodes) {
    if (activeDialog && !activeDialog.contains(el) && !el.closest("[role=menu], [role=listbox]")) continue;
    if (!visible(el) || el.closest("[inert], :disabled") || (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") continue;
    if (el.closest("[data-veda-panel], [data-veda-ignore='true'], nav, aside")) continue;
    const header = el.closest("header");
    if (header && !header.closest("main, [role='dialog']")) continue; // the app bar, not the page
    const label = nameOf(el);
    if (label) out.push({ el, label });
  }
  return out;
}

function press(el: HTMLElement): void {
  el.scrollIntoView({ block: "center" });
  el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
  el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  el.click();
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The Import / Export / Print / Email buttons the open page (or its open window) shows now. */
export function visiblePageActions(): string[] {
  if (typeof document === "undefined") return [];
  try { return pageActionLabels(pageControls().map((c) => c.label)); } catch { return []; }
}

function openDialogs(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[role='dialog'], [role='alertdialog'], [aria-modal='true']")).filter(visible);
}

/** Messages the app shows after an action (toasts, alerts), newest last. */
function screenMessages(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-sonner-toast], [role='status'], [role='alert'], li[data-state='open'], .toast"))
    .filter(visible)
    .map((el) => (el.innerText || "").replace(/\s+/g, " ").trim())
    .filter((t) => t && t.length < 300);
}

/** The confirm button of an open import window, if one shows staged rows. */
function stagedImportButton(): { el: HTMLElement; label: string } | null {
  for (const dialog of openDialogs()) {
    const controls = pageControls().filter((c) => dialog.contains(c.el));
    const i = chooseConfirmImport(controls.map((c) => c.label));
    if (i >= 0) return controls[i];
  }
  return null;
}

/**
 * Press the open import window's Import / Confirm button and wait for what the screen shows: the
 * window closing or a message ("3 employees imported", "Row 2: email is required").
 */
export async function confirmStagedImport(): Promise<PageActionResult> {
  const target = stagedImportButton();
  if (!target) {
    const available = openDialogs().length
      ? pageControls().filter((c) => openDialogs().some((d) => d.contains(c.el))).map((c) => c.label).slice(0, 15)
      : undefined;
    return {
      ok: false, action: "confirm_import", clicked: [], available,
      note: available
        ? "The open window has no Import / Confirm button with rows ready. Read the window (getScreenState) and say what it needs."
        : "No import window is open with rows ready. Open the page's Import first (pageAction import).",
    };
  }
  const dialog = target.el.closest<HTMLElement>("[role='dialog'], [role='alertdialog'], [aria-modal='true']");
  const before = new Set(screenMessages());
  press(target.el);
  let closed = false;
  let messages: string[] = [];
  for (let waited = 0; waited < 6000; waited += 250) {
    await wait(250);
    closed = !dialog || !dialog.isConnected || !visible(dialog);
    messages = screenMessages().filter((m) => !before.has(m));
    if (messages.length || closed) { if (messages.length) break; await wait(500); messages = screenMessages().filter((m) => !before.has(m)); break; }
  }
  const failed = messages.some((m) => /\b(?:error|failed|invalid|required|could not|couldn't|duplicate)\b/i.test(m));
  const result = messages.length ? messages.join(" | ").slice(0, 400) : closed ? "The import window closed." : "The import window is still open with no message.";
  return {
    ok: !failed && (closed || messages.length > 0),
    action: "confirm_import",
    clicked: [target.label],
    result,
    note: failed
      ? `Pressed ${target.label}; the screen says: ${result} Tell the user what went wrong.`
      : closed || messages.length
        ? `Pressed ${target.label}. ${result} Say how many rows were imported if the message says.`
        : `Pressed ${target.label}, but nothing changed yet. Check with getScreenState before saying it worked.`,
  };
}

/** The page's own search box (list pages: "Search..."), not the assistant's or the app bar's. */
function pageSearchBox(): HTMLInputElement | null {
  const boxes = Array.from(document.querySelectorAll<HTMLInputElement>("input")).filter((el) => {
    if (!visible(el) || el.disabled || el.readOnly) return false;
    if (el.closest("[data-veda-panel], [data-veda-ignore='true'], nav, aside, [role='dialog']")) return false;
    const header = el.closest("header");
    if (header && !header.closest("main")) return false;
    const name = `${el.type} ${el.placeholder || ""} ${el.getAttribute("aria-label") || ""} ${el.name || ""}`;
    return /\bsearch\b/i.test(name);
  });
  return boxes[0] || null;
}

/** Type into a React-controlled input the way a person would (the page's filter runs on "input"). */
function typeInto(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  el.focus();
  if (setter) setter.call(el, value); else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

export async function runPageAction(action: PageActionKind, format?: PageActionFormat, source?: PageActionSource, label?: string, search?: string, signal?: AbortSignal): Promise<PageActionResult> {
  signal?.throwIfAborted();
  // Rows already staged in an open import window: "import" / "click import" means add them.
  if (action === "confirm_import" || (action === "import" && source !== "sample" && stagedImportButton())) {
    // Nothing staged and no window open: "click import" means the page's own Import button.
    if (action === "confirm_import" && !stagedImportButton() && !openDialogs().length) action = "import";
    else return confirmStagedImport();
  }
  if (action === "import" && source === "sample") {
    if (!_sampleImport) {
      return { ok: false, action, clicked: [], note: "This page has no built-in sample file. Import a file the person picks." };
    }
    try {
      const r = await _sampleImport();
      return { ok: r.ok, action, clicked: r.ok ? [r.label] : [], note: sampleImportNote(r) };
    } catch {
      return { ok: false, action, clicked: [], note: "The sample file could not be loaded into the import preview." };
    }
  }
  if (action === "export" && search) {
    // "Export EMP-1234 only": the page exports the rows its list shows, so filter the list first.
    const box = pageSearchBox();
    if (!box) {
      return { ok: false, action, format, clicked: [], note: `This page has no search box, so "${search}" alone cannot be exported. Nothing was downloaded; offer the whole list instead.` };
    }
    typeInto(box, search);
    await wait(600);
    signal?.throwIfAborted();
  }
  // Just after the page opened, its list is still loading and Export is disabled until it has rows:
  // wait a moment for the button before saying the page has none.
  let controls = pageControls();
  const found = (labels: string[]) => {
    const among = pickAmongActions(action, labels, label);
    return choosePageControl(action, format, labels) >= 0 || among.index >= 0 || among.choices.length > 0;
  };
  for (let waited = 0; waited < 3000 && !found(controls.map((c) => c.label)); waited += 300) {
    await wait(300);
    signal?.throwIfAborted();
    controls = pageControls();
  }
  // Several Imports on one form ("Import Customer PO", "Import from PDF/Excel"): the named one, or ask.
  const labels = controls.map(c => c.label);
  const among = !format || action === "print" ? pickAmongActions(action, labels, label) : { index: -1, choices: [] as string[] };
  const printMode = action === "print" && label?.match(/\b(bulk|individual)\b/i)?.[1]?.toLowerCase();
  if (printMode && !labels.some(l => ACTION_WORDS.print.test(l) && hintWords(l).includes(printMode) && !incompatible(action,l))) {
    const triggers = controls.filter(c => /^print$/i.test(c.label) && c.el.getAttribute("aria-haspopup") === "menu");
    if (triggers.length === 1) {
      press(triggers[0].el);
      for (let n = 0; n < 12; n++) {
        await wait(100);
        signal?.throwIfAborted();
        const matches = pageControls().filter(c => c.el.closest('[role="menu"]') &&
          ACTION_WORDS.print.test(c.label) && hintWords(c.label).includes(printMode) && !incompatible(action,c.label));
        if (matches.length === 1) {
          const before = new Set(screenMessages());
          press(matches[0].el);
          return checkPrintResult([triggers[0].label, matches[0].label], before, signal);
        }
      }
      closeMenu();
    }
    return { ok:false,action,clicked:[],note:"The requested print option is unavailable. Check selection and available actions." };
  }
  if (among.choices.length) {
    return { ok: false, action, clicked: [], choices: among.choices, note: `This page has several ${action} buttons: ${among.choices.join(", ")}. Ask the user which one (or call pageAction again with label set to it); nothing was pressed.` };
  }
  const i = among.index >= 0 ? among.index : choosePageControl(action, format, controls.map((c) => c.label));
  if (i < 0) {
    if (action === "print") {
      // No print button: the browser prints the page as it is.
      window.setTimeout(() => { if (!signal?.aborted) window.print(); }, 50);
      return { ok: true, action, clicked: [], note: "This page has no Print button, so the browser's print window was opened for the page." };
    }
    const available = [...new Set(controls.map((c) => c.label))].slice(0, 25);
    return { ok: false, action, format, clicked: [], available, note: `This page has no ${action} button.` };
  }
  signal?.throwIfAborted();
  const first = controls[i];
  if (controls.filter(c => c.label.toLowerCase() === first.label.toLowerCase()).length > 1) {
    return { ok: false, action, clicked: [], note: "Several controls have this label. Ask which record and use a row-specific click." };
  }
  const messagesBefore = new Set(screenMessages());
  const shownBefore = new Set(controls.map((c) => c.el));
  press(first.el);
  const clicked = [first.label];
  if (action === "print") return checkPrintResult(clicked, messagesBefore, signal);
  if (action === "import" && !format && first.el.getAttribute("aria-haspopup") === "menu") {
    await wait(300);
    signal?.throwIfAborted();
    const items = pageControls().filter(c => c.el.closest('[role="menu"]') && !shownBefore.has(c.el) &&
      !incompatible(action,c.label) && !/\b(?:sample|template)\b/i.test(c.label));
    if (items.length !== 1) {
      const choices = items.map(c=>c.label);
      return { ok:false, action, clicked, choices, note:"Check the import menu and ask which file type to use." };
    }
    press(items[0].el);
    clicked.push(items[0].label);
  }
  // "Export" may open a menu of formats: pick the one asked for, or ask which.
  if (format ? !FORMAT_WORDS[format].test(first.label) : action === "export" && !Object.values(FORMAT_WORDS).some((re) => re.test(first.label))) {
    let menu: typeof controls = [];
    for (let attempt = 0; attempt < 12; attempt++) {
      await wait(100);
      signal?.throwIfAborted();
      menu = pageControls().filter(c => !shownBefore.has(c.el) && !incompatible(action, c.label) && !/\b(?:sample|template)\b/i.test(c.label));
      if (attempt >= 2 && formatItems(menu.map(c => c.label)).length) break;
    }
    const labels = menu.map((c) => c.label);
    const pick = format ? { index: chooseFormatItem(format, labels), choices: [] as string[] } : formatMenuChoice(labels);
    if (pick.index >= 0) {
      press(menu[pick.index].el);
      clicked.push(menu[pick.index].label);
    } else {
      const offered = format ? labels.filter((_, k) => formatItems(labels).includes(k)) : pick.choices;
      if (offered.length) {
        closeMenu();
        return {
          ok: false, action, format, clicked: [], available: offered, choices: format ? undefined : offered,
          note: format
            ? `${first.label} offers ${offered.join(", ")}, not ${format}. Nothing was downloaded. Tell the user which types there are.`
            : `${first.label} offers ${offered.join(", ")}. Nothing was downloaded yet: ask the user which one in one short question, then call pageAction again with format.`,
        };
      }
    }
  }
  if (action === "import") {
    await wait(200);
    signal?.throwIfAborted();
    const dialogs = openDialogs();
    const dialog = dialogs[dialogs.length - 1];
    if (dialog?.querySelector('input[type="file"]')) {
      const choices = pageControls().filter(c => dialog.contains(c.el)).map(c => c.label);
      return { ok: true, action, format, clicked, choices,
        note: "Import dialog opened. Ask the user to choose or drop the file here. Wait for the preview before confirming import." };
    }
  }
  // The file window is the computer's own: "open" / "select it" next is about it (veda-voice-text).
  if (action === "import") noteFilePickerOpened();
  if (action === "export") {
    // Report what the app said (its "Export successful" / "No data to export" message), not a guess.
    let messages: string[] = [];
    for (let waited = 0; waited < 2500 && !messages.length; waited += 250) {
      await wait(250);
      messages = screenMessages().filter((m) => !messagesBefore.has(m));
    }
    const out = exportOutcome(messages);
    if (out.failed) {
      return { ok: false, action, format, clicked, result: out.text, note: `Pressed ${clicked.join(" → ")}; the screen says: ${out.text} Tell the user; no file was downloaded.` };
    }
    return {
      ok: true, action, format, clicked, result: out.text || undefined,
      note: out.text
        ? `Pressed ${clicked.join(" → ")}. The screen says: ${out.text}`
        : `Pressed ${clicked.join(" → ")}. The browser downloads the file; the app showed no message, so say the download was started, not that it finished.`,
    };
  }
  const note = action === "import"
    ? `Pressed ${clicked.join(" → ")}. The person chooses the file themselves in the window that opened (browser security); do not press Import again when they say "open" or "select it".`
    : `Pressed ${clicked.join(" → ")}.`;
  return { ok: true, action, format, clicked, note };
}

async function checkPrintResult(clicked: string[], before: Set<string>, signal?: AbortSignal): Promise<PageActionResult> {
  await wait(350);
  signal?.throwIfAborted();
  const messages = screenMessages().filter(m => !before.has(m));
  const failure = messages.find(m => /nothing to print|no .* to print|print failed|select .* first|cannot print|could not print/i.test(m));
  const choices = openDialogs().length ? [...new Set(pageControls().map(c => c.label))].slice(0, 24) : [];
  return { action: "print", clicked, ok: !failure, choices,
    note: failure || (choices.length ? "Print options opened. Choose the requested option before reporting completion."
      : "Print control pressed. Printing has not been confirmed.") };
}

/** Close an unused menu with Escape. */
function closeMenu(): void {
  const ev = () => new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true });
  (document.activeElement || document.body).dispatchEvent(ev());
  document.dispatchEvent(ev());
}
