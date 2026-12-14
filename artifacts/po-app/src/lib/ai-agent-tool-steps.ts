/**
 * How the assistant's internal steps (tool calls) read in the chat: one live status while she
 * works ("Checking screen…"), and a single "Completed N steps" summary once the reply is done.
 * Raw tool names never show by themselves; an unknown tool is turned into plain words.
 */

const STEP_LABELS: Record<string, string> = {
  getScreenState: "Checking screen",
  assertVisible: "Checking the page",
  scrollPage: "Scrolling",
  pageAction: "Using the page's Import / Export",
  importFile: "Opening file picker",
  openFilePicker: "Opening file picker",
  clickUiControl: "Clicking a button",
  clickControl: "Clicking a button",
  openForm: "Opening form",
  openOrganization: "Opening organization",
  navigateTo: "Opening page",
  fillCurrentForm: "Filling in the form",
  submitCurrentForm: "Saving",
  closeDialog: "Closing popup",
  cancelForm: "Closing form",
  previewCurrentDocument: "Opening preview",
  downloadCurrentDocument: "Downloading PDF",
  updateDocumentFields: "Updating document",
  openDirectoryForm: "Opening form",
  getFinancialStats: "Calculating figures",
  queryMetric: "Looking up figures",
  countRecords: "Counting records",
  listRecords: "Looking up records",
  getRecord: "Loading record",
  searchRecords: "Searching records",
  getCompanySettings: "Loading settings",
  sendDocumentEmail: "Preparing email",
  knockOffInvoice: "Marking invoice paid",
  voidInvoice: "Voiding invoice",
  confirmDocument: "Confirming document",
};

const VERB_ING: Record<string, string> = {
  get: "Loading", load: "Loading", fetch: "Loading", read: "Reading",
  search: "Searching", find: "Finding", list: "Listing", count: "Counting", query: "Looking up",
  create: "Creating", add: "Adding", new: "Creating", update: "Updating", edit: "Editing", set: "Setting",
  delete: "Deleting", remove: "Removing", open: "Opening", close: "Closing", show: "Showing",
  click: "Clicking", fill: "Filling in", submit: "Saving", save: "Saving", send: "Sending",
  check: "Checking", assert: "Checking", verify: "Checking", scroll: "Scrolling", select: "Selecting",
  export: "Exporting", print: "Printing", download: "Downloading", upload: "Uploading", import: "Importing",
  confirm: "Confirming", cancel: "Cancelling", navigate: "Opening", go: "Opening",
};

/** "getScreenState" → "Checking screen"; unknown "searchPayslips" → "Searching payslips". */
export function toolStepLabel(tool: string, known: Record<string, string> = {}): string {
  const name = String(tool || "").trim();
  if (!name) return "Working";
  if (STEP_LABELS[name]) return STEP_LABELS[name];
  if (known[name]) return known[name];
  const words = name
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .trim()
    .split(/\s+/);
  const verb = VERB_ING[words[0].toLowerCase()];
  const rest = (verb ? words.slice(1) : words).map((w) => (/^[A-Z]{2,}$/.test(w) ? w : w.toLowerCase()));
  const text = [verb ?? "Running", ...rest].join(" ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** One step's line: the server's specific wording when it sent one, else the tool's own. */
export function stepText(tool: string, label: string | undefined, known: Record<string, string> = {}): string {
  const specific = String(label || "").replace(/\s+/g, " ").trim();
  return specific || toolStepLabel(tool, known);
}

/** The one live line while she works: the latest step, e.g. 'Clicking "Import"…'. */
export function liveStepStatus(tools: string[] | undefined, known: Record<string, string> = {}, labels?: string[]): string {
  const i = tools?.length ? tools.length - 1 : -1;
  return `${i >= 0 ? stepText(tools![i], labels?.[i], known) : "Working"}…`;
}

/**
 * The expanded "Completed N steps" list: each step's line, with identical lines in a row shown once
 * and counted ("Reading the screen (×3)") instead of stacked.
 */
export function groupedSteps(tools: string[], labels: string[] | undefined, known: Record<string, string> = {}): Array<{ text: string; tool: string; count: number }> {
  const out: Array<{ base: string; tool: string; count: number }> = [];
  tools.forEach((tool, i) => {
    const base = stepText(tool, labels?.[i], known);
    const last = out[out.length - 1];
    if (last && last.base === base) last.count++;
    else out.push({ base, tool, count: 1 });
  });
  return out.map(({ base, tool, count }) => ({ text: count > 1 ? `${base} (×${count})` : base, tool, count }));
}

/** "Completed 1 step" / "Completed 6 steps". */
export function completedStepsSummary(count: number): string {
  return `Completed ${count} step${count === 1 ? "" : "s"}`;
}

/** First letter of the signed-in user's name for their chat avatar; "U" when unknown. */
export function userInitial(name: string | null | undefined): string {
  const m = String(name || "").match(/[\p{L}\p{N}]/u);
  return m ? m[0].toLocaleUpperCase() : "U";
}
