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
  /** confirm_import: what the screen showed afterwards (a message, or the window still open). */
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
    if (!label || label.length > 60 || NEVER.test(label)) return;
    const forAction = ACTION_WORDS[action].test(label);
    const forFormat = format ? FORMAT_WORDS[format].test(label) : false;
    // A template download is not the data ("Download Template", "Sample file").
    if (action === "export" && /\b(?:template|sample)\b/i.test(label)) return;
    let score = 0;
    if (forAction) score += 10;
    if (forFormat) score += 5;
    if (format && !forFormat && Object.entries(FORMAT_WORDS).some(([f, re]) => f !== format && re.test(label))) score -= 8;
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
    .filter(({ l }) => l && l.length <= 60 && !NEVER.test(l) && ACTION_WORDS[action].test(l)
      && !(action === "export" && /\b(?:template|sample)\b/i.test(l))
      && !(action === "import" && CONFIRM_IMPORT.test(l)));
  const distinct = [...new Map(matching.map((m) => [m.l.toLowerCase(), m])).values()];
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
const OFFER_WORDS = /\b(?:import|export|download|upload|print|e-?mail|send)\b/i;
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

// ------------------------------------------------------------------ the page

function visible(el: HTMLElement): boolean {
  if (!el.isConnected || el.closest('[aria-hidden="true"]')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function nameOf(el: HTMLElement): string {
  return (el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || "").replace(/\s+/g, " ").trim();
}

/** Pressable things on the page and in open dialogs or menus, not in the assistant or the app's menus. */
function pageControls(): Array<{ el: HTMLElement; label: string }> {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(
    'button, a[href], [role="button"], [role="menuitem"], [role="option"]',
  ));
  const out: Array<{ el: HTMLElement; label: string }> = [];
  for (const el of nodes) {
    if (!visible(el) || (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") continue;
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

export async function runPageAction(action: PageActionKind, format?: PageActionFormat, source?: PageActionSource, label?: string): Promise<PageActionResult> {
  // Rows already staged in an open import window: "import" / "click import" means add them.
  if (action === "confirm_import" || (action === "import" && source !== "sample" && stagedImportButton())) {
    // Nothing staged and no window open: "click import" means the page's own Import button.
    if (action === "confirm_import" && !stagedImportButton() && !openDialogs().length) action = "import";
    else return confirmStagedImport();
  }
  if (action === "import" && source === "sample") {
    if (!_sampleImport) {
      return { ok: false, action, clicked: [], note: "This page has no built-in sample file. Open the Employees page (its Import offers a sample), or import a file the person picks." };
    }
    try {
      const r = await _sampleImport();
      return { ok: r.ok, action, clicked: r.ok ? ["Use Sample Employee CSV"] : [], note: sampleImportNote(r) };
    } catch {
      return { ok: false, action, clicked: [], note: "The sample file could not be loaded into the import preview." };
    }
  }
  const controls = pageControls();
  // Several Imports on one form ("Import Customer PO", "Import from PDF/Excel"): the named one, or ask.
  const among = format ? { index: -1, choices: [] as string[] } : pickAmongActions(action, controls.map((c) => c.label), label);
  if (among.choices.length) {
    return { ok: false, action, clicked: [], choices: among.choices, note: `This page has several ${action} buttons: ${among.choices.join(", ")}. Ask the user which one (or call pageAction again with label set to it); nothing was pressed.` };
  }
  const i = among.index >= 0 ? among.index : choosePageControl(action, format, controls.map((c) => c.label));
  if (i < 0) {
    if (action === "print") {
      // No print button: the browser prints the page as it is.
      window.setTimeout(() => window.print(), 50);
      return { ok: true, action, clicked: [], note: "This page has no Print button, so the browser's print window was opened for the page." };
    }
    const available = [...new Set(controls.map((c) => c.label))].slice(0, 25);
    return { ok: false, action, format, clicked: [], available, note: `This page has no ${action} button.` };
  }
  const first = controls[i];
  press(first.el);
  const clicked = [first.label];
  // "Export" may open a menu of formats: pick the one asked for.
  if (format && !FORMAT_WORDS[format].test(first.label)) {
    await wait(350);
    const after = pageControls().filter((c) => c.el !== first.el);
    const j = chooseFormatItem(format, after.map((c) => c.label));
    if (j >= 0) {
      press(after[j].el);
      clicked.push(after[j].label);
    } else {
      const offered = after.map((c) => c.label).filter((l) => Object.values(FORMAT_WORDS).some((re) => re.test(l)));
      if (offered.length) {
        return { ok: false, action, format, clicked, available: offered, note: `Pressed ${first.label}; it offers ${offered.join(", ")}, not ${format}.` };
      }
    }
  }
  // The file window is the computer's own: "open" / "select it" next is about it (veda-voice-text).
  if (action === "import") noteFilePickerOpened();
  const note = action === "import"
    ? `Pressed ${clicked.join(" → ")}. The person chooses the file themselves in the window that opened (browser security); do not press Import again when they say "open" or "select it".`
    : `Pressed ${clicked.join(" → ")}.`;
  return { ok: true, action, format, clicked, note };
}
