/**
 * Did the screen end up showing what a UI action asked for? The browser reports what is really on
 * screen after the action (any page, any form); this compares it with the request. Nothing here
 * knows about particular pages or forms.
 */

export type ScreenInfo = {
  selectedRecord?: { id: number; name: string };
  path: string;
  title: string;
  dialog: string | null;
  formOpen: boolean;
  formFields: number;
  fieldLabels: string[];
  /** Validation messages the form shows next to its fields. */
  fieldErrors: string[];
  /** Values the browser could not put in after a fill ("Status: no option "x" (options: …)"). */
  fillProblems?: FillProblemInfo[];
  /** The open form's fields as they are now (getScreenState). */
  fields?: ScreenField[];
  /** Labels of the buttons a person could press. */
  buttons?: string[];
  /** A list page's table: column headings and the visible rows (cells joined by " · "). */
  table?: { columns: string[]; rows: string[] };
  /** After Save: did the browser see it saved (form closed, moved on, success message)? */
  saveCheck?: SaveCheckInfo;
  /** Summary cards on the page (Dashboard KPIs) as shown: "Total Income" -> "S$487,841.50". */
  metrics?: { label: string; value: string }[];
  /** The browser sent this while the page was still loading its data. */
  loading?: boolean;
  /** The Import / Export / Print / Email buttons the page or its open window shows. */
  actions?: string[];
  /** Groups of items the page adds to (Create Payroll "Earnings"), with their count. */
  sections?: ScreenSectionInfo[];
  /** A dropdown menu open now ("Add earnings") and its entries. */
  menu?: { title: string; items: string[] };
};

/** The browser's verdict on a save (po-app veda-save-check). */
export type SaveCheckInfo = {
  saved: boolean;
  via?: string;
  blockers?: string[];
  emptyRequired?: string[];
  stillOpen?: boolean;
};

function sanitizeSaveCheck(raw: unknown): SaveCheckInfo | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.saved !== "boolean") return undefined;
  const list = (v: unknown) => (Array.isArray(v) && v.length ? v.slice(0, 12).map((x) => clip(x, 120)).filter(Boolean) : undefined);
  return {
    saved: r.saved,
    ...(r.via ? { via: clip(r.via, 20) } : {}),
    ...(list(r.blockers) ? { blockers: list(r.blockers) } : {}),
    ...(list(r.emptyRequired) ? { emptyRequired: list(r.emptyRequired) } : {}),
    ...(r.stillOpen === true ? { stillOpen: true } : {}),
  };
}

/** A value the browser could not put in: data for the model, never a sentence for the user. */
export type FillProblemInfo = {
  field: string;
  reason: string;
  value?: string;
  expected_type?: string;
  options?: string[];
  valid_fields?: string[];
  /** For a dropdown: what was done before giving up (opened, read, searched, scrolled…). */
  tried?: string[];
};

function sanitizeProblems(raw: unknown): FillProblemInfo[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const list = raw.slice(0, 8).flatMap((p): FillProblemInfo[] => {
    if (!p || typeof p !== "object") return [];
    const r = p as Record<string, unknown>;
    const field = clip(r.field, 80);
    const reason = clip(r.reason, 30);
    if (!field || !reason) return [];
    const list = (v: unknown, n: number) => (Array.isArray(v) && v.length ? v.slice(0, n).map((o) => clip(o, 60)).filter(Boolean) : undefined);
    return [{
      field,
      reason,
      ...(r.value != null ? { value: clip(r.value, 120) } : {}),
      ...(r.expected_type ? { expected_type: clip(r.expected_type, 20) } : {}),
      ...(list(r.options, 60) ? { options: list(r.options, 60) } : {}),
      ...(list(r.valid_fields, 40) ? { valid_fields: list(r.valid_fields, 40) } : {}),
      ...(list(r.tried, 8) ? { tried: list(r.tried, 8) } : {}),
    }];
  });
  return list.length ? list : undefined;
}

export type ScreenField = { key: string; label: string; type: string; value: string; options?: string[]; required?: boolean };

function sanitizeTable(raw: unknown): { columns: string[]; rows: string[] } | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const rows = Array.isArray(r.rows) ? r.rows.slice(0, 30).map((x) => clip(x, 600)).filter(Boolean) : [];
  if (!rows.length) return undefined;
  const columns = Array.isArray(r.columns) ? r.columns.slice(0, 12).map((x) => clip(x, 60)).filter(Boolean) : [];
  return { columns, rows };
}

function sanitizeFields(raw: unknown): ScreenField[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  return raw.slice(0, 60).flatMap((f): ScreenField[] => {
    if (!f || typeof f !== "object") return [];
    const r = f as Record<string, unknown>;
    const key = clip(r.key ?? r.name, 80);
    if (!key) return [];
    return [{
      key,
      label: clip(r.label, 80) || key,
      type: clip(r.type, 20) || "text",
      value: clip(r.value, 200),
      ...(Array.isArray(r.options) && r.options.length ? { options: r.options.slice(0, 40).map((o) => clip(o, 60)).filter(Boolean) } : {}),
      ...(r.required === true ? { required: true } : {}),
    }];
  });
}

/**
 * What the action asked for: a page, and/or that a form (page or dialog) is showing.
 * editsForm: the action filled or saved the form, so errors the form now shows mean it did not work.
 */
export type ScreenIntent = { path?: string; wantsForm?: boolean; editsForm?: "fill" | "save" };

const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Keep only well-formed, short values from the browser's report. */
export type ScreenSectionInfo = { name: string; count: number; items: { label: string; value: string }[] };

/** Sections as the browser read them; the count is the items actually listed, never a sent number. */
export function sanitizeSections(raw: unknown): ScreenSectionInfo[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 8).map((s: any) => {
    const items = (Array.isArray(s?.items) ? s.items : []).slice(0, 30)
      .map((it: any) => ({ label: clip(it?.label, 60), value: clip(it?.value, 60) }))
      .filter((it: { label: string }) => it.label);
    return { name: clip(s?.name, 60), count: items.length, items };
  }).filter((s) => s.name);
}

export function sanitizeMenu(raw: unknown): { title: string; items: string[] } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const items = Array.isArray(r.items) ? r.items.slice(0, 40).map((i) => clip(i, 60)).filter(Boolean) : [];
  if (!items.length && !r.title) return null;
  return { title: clip(r.title, 60), items };
}

export function sanitizeScreen(raw: unknown): ScreenInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const path = clip(r.path, 300);
  if (!path.startsWith("/")) return null;
  const n = Number(r.formFields);
  const selected = r.selectedRecord as Record<string, unknown> | undefined;
  const id = Number(selected?.id);
  return {
    path,
    ...(Number.isSafeInteger(id) && id > 0 && typeof selected?.name === "string"
      ? { selectedRecord: { id, name: clip(selected.name, 300) } } : {}),
    title: clip(r.title, 80),
    dialog: r.dialog ? clip(r.dialog, 80) : null,
    formOpen: r.formOpen === true,
    formFields: Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), 500) : 0,
    fieldLabels: Array.isArray(r.fieldLabels) ? r.fieldLabels.slice(0, 8).map((l) => clip(l, 40)).filter(Boolean) : [],
    fieldErrors: Array.isArray(r.fieldErrors) ? r.fieldErrors.slice(0, 8).map((l) => clip(l, 160)).filter(Boolean) : [],
    ...(sanitizeFields(r.fields) ? { fields: sanitizeFields(r.fields) } : {}),
    ...(Array.isArray(r.buttons) && r.buttons.length
      ? { buttons: r.buttons.slice(0, 30).map((b) => clip(b, 40)).filter(Boolean) }
      : {}),
    ...(sanitizeProblems(r.fillProblems) ? { fillProblems: sanitizeProblems(r.fillProblems) } : {}),
    ...(sanitizeTable(r.table) ? { table: sanitizeTable(r.table) } : {}),
    ...(sanitizeSaveCheck(r.saveCheck) ? { saveCheck: sanitizeSaveCheck(r.saveCheck) } : {}),
    ...(sanitizeMetrics(r.metrics) ? { metrics: sanitizeMetrics(r.metrics) } : {}),
    ...(r.loading === true ? { loading: true } : {}),
    ...(Array.isArray(r.actions) && r.actions.length
      ? { actions: r.actions.slice(0, 20).map((b) => clip(b, 50)).filter(Boolean) }
      : {}),
    ...(sanitizeSections(r.sections).length ? { sections: sanitizeSections(r.sections) } : {}),
    ...(sanitizeMenu(r.menu) ? { menu: sanitizeMenu(r.menu)! } : {}),
  };
}

export function sanitizeMetrics(raw: unknown): { label: string; value: string }[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.slice(0, 20).flatMap((m) => {
    if (!m || typeof m !== "object") return [];
    const r = m as Record<string, unknown>;
    const label = clip(r.label, 60);
    const value = clip(r.value, 60);
    return label && value ? [{ label, value }] : [];
  });
  return out.length ? out : undefined;
}

/** How long getScreenState waits for the browser's next report when the page was still loading. */
export const SCREEN_RECHECK_MS = 800;
export const STILL_LOADING_NOTE =
  "The page was still loading, so its figures may not be shown yet. For an amount or total, use queryMetric instead of reading it off the screen.";

/**
 * getScreenState right after opening a page: the browser may have reported it before its data
 * arrived (Dashboard cards still at 0.00). Then wait once for its next report (it sends one when
 * loading finishes) and read again; still loading after that, say so instead of passing empty
 * figures on as real ones.
 */
export async function screenAfterLoad<T extends { loading?: boolean }>(
  read: () => T,
  waitForNewer: (sinceAt: number, ms: number) => Promise<unknown>,
  opts: { retryMs?: number; now?: () => number } = {},
): Promise<T | (T & { note: string })> {
  const first = read();
  if (!first || first.loading !== true) return first;
  await waitForNewer((opts.now || Date.now)(), opts.retryMs ?? SCREEN_RECHECK_MS);
  const again = read();
  return again && again.loading === true ? { ...again, note: STILL_LOADING_NOTE } : again;
}

function pagePath(p: string): string {
  return (String(p || "").split("?")[0].split("#")[0].replace(/\/+$/, "") || "/").toLowerCase();
}

/** The app's own route convention for create/edit screens (/x/new, /x/1/edit, ?vedaNew=1). */
export function pathShowsForm(path: string): boolean {
  return /[?&]vedaNew=1\b/.test(path) || /\/(?:new|edit)(?:\/|$|\?)/.test(path);
}

export function describeScreenInfo(s: ScreenInfo): string {
  const parts = [`page ${s.path}${s.title ? ` ("${s.title}")` : ""}`];
  if (s.dialog) parts.push(`dialog "${s.dialog}"`);
  parts.push(s.formOpen ? `a form with ${s.formFields} fields` : "no form open");
  return parts.join(", ");
}

/**
 * What a tool's raw result asks the screen to do (the UI directives BizOne streams to the browser).
 * null: the tool does not act on the screen, so there is nothing to look at.
 */
export function screenIntentFor(raw: any): ScreenIntent | null {
  if (!raw || typeof raw !== "object") return null;
  const path = typeof raw.path === "string" && raw.path.startsWith("/") ? raw.path : undefined;
  if (raw._openForm) return { path, wantsForm: true };
  if (raw._openDirectoryForm) return { wantsForm: true };
  if (raw._openRecord) return path ? { path } : {};
  if (raw._navigate) return path ? { path } : {};
  if (raw._fillForm) return { editsForm: "fill" };
  if (raw._formAction) return raw.action === "save" ? { editsForm: "save" } : {};
  if (raw._goBack || raw._closeDialog || raw._cancelForm || raw._uiClick || raw._pageAction) return {};
  return null;
}

/**
 * confirmed: true when the screen shows what was asked, false when it clearly does not,
 * null when there is no report (the browser did not answer in time).
 */
export function screenOutcome(intent: ScreenIntent, screen: ScreenInfo | null): { confirmed: boolean | null; note?: string; problems?: FillProblemInfo[] } {
  if (!screen) return { confirmed: null };
  // The form rejected values: a save did not happen, a fill left invalid fields. Say which and why,
  // so the model corrects those fields (with the form's own allowed values) instead of asking again.
  if (intent.editsForm === "fill" && screen.fillProblems?.length) {
    return {
      confirmed: false,
      problems: screen.fillProblems,
      note: "Some fields were NOT filled (see problems). no_option: the picker was opened, searched and scrolled (see tried); retry fillCurrentForm with one of the listed options exactly as written, the one matching what the user meant; if none fits, say what was tried and which options exist, and ask. Never ask the user to pick it on screen themselves. wrong_type: send a value of expected_type (dates YYYY-MM-DD, numbers as digits) or ask the user for it. no_such_field: use one of valid_fields. Never say these fields are filled.",
    };
  }
  // Save: the browser watched for the result. Not saved (form still open, errors, an error message):
  // say so with the exact blockers; never "saving now" or "it will appear shortly".
  if (intent.editsForm === "save" && screen.saveCheck) {
    const c = screen.saveCheck;
    if (c.saved) return { confirmed: true };
    const blockers = c.blockers?.length ? c.blockers : screen.fieldErrors || [];
    const empty = c.emptyRequired || [];
    const why = blockers.length
      ? `Blockers shown: ${blockers.join("; ")}.`
      : empty.length ? "" : "The form is still open with no error shown: the save did not go through.";
    return {
      confirmed: false,
      note: `NOT saved: the form is still open. ${why}${empty.length ? ` Required fields still empty: ${empty.join(", ")}.` : ""} Tell the user plainly it was not saved and exactly what is missing or wrong (name the fields). Fill what the user already told you with fillCurrentForm, ask for the rest, then save. Never say it is saving, saved, or will appear later.`.replace(/\s+/g, " ").trim(),
    };
  }
  if (intent.editsForm && screen.fieldErrors?.length) {
    const what = intent.editsForm === "save" ? "Not saved: the form shows errors" : "The form shows errors after filling";
    return {
      confirmed: false,
      note: `${what}: ${screen.fieldErrors.join("; ")}. Tell the user plainly what is wrong. Where the right value is clear from what they said, fix it with fillCurrentForm (for a list, one of the listed options exactly); where it is not (a number with too few digits, a missing detail), read back what you heard and ask for that one field. Never invent digits or values. Do not ask the user to confirm the save again.`,
    };
  }
  const wanted = intent.path ? pagePath(intent.path) : "";
  const wrongPage = Boolean(wanted) && pagePath(screen.path) !== wanted;
  const wantsForm = intent.wantsForm || (intent.path ? pathShowsForm(intent.path) : false);
  const noForm = wantsForm && !screen.formOpen;
  if (!wrongPage && !noForm) return { confirmed: true };
  const asked = intent.path ? `${intent.path}${wantsForm ? " with its form" : ""}` : "a form";
  return {
    confirmed: false,
    note: `Not on screen: asked for ${asked}, but the screen shows ${describeScreenInfo(screen)}. Try another way, or tell the user what is actually showing.`,
  };
}
