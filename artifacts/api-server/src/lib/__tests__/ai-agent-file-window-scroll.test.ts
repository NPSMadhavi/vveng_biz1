/** File window follow-ups and scroll targets (server). Run: npx tsx src/lib/__tests__/veda-file-window-scroll.test.ts */
import assert from "node:assert/strict";
import {
  clearFileWindow, FILE_WINDOW_HINT, isFileWindowFollowUp, noteFileWindow, notePageAction, opensFileWindow,
} from "../ai-agent-page-action-guard.ts";
import { sanitizeScrollDetail, scrollTargetFor } from "../ai-agent-scroll-target.ts";

const owner = "bizone:1:5";
const t0 = 7_000_000;
assert.equal(isFileWindowFollowUp(owner, "open", t0), false, "no window yet");
noteFileWindow(owner, t0);
for (const s of ["open", "Open.", "select it", "okay open", "choose the file", "upload it"]) {
  assert.equal(isFileWindowFollowUp(owner, s, t0 + 5_000), true, s);
}
for (const s of ["open payroll", "open the", "go to invoices"]) assert.equal(isFileWindowFollowUp(owner, s, t0 + 5_000), false, s);
assert.equal(isFileWindowFollowUp(owner, "open", t0 + 3 * 60_000), false, "expired");
assert.equal(isFileWindowFollowUp("bizone:1:6", "open", t0 + 1_000), false, "another user");
clearFileWindow(owner);
assert.equal(isFileWindowFollowUp(owner, "open", t0 + 1_000), false, "cleared");
assert.match(FILE_WINDOW_HINT, /browser only lets you choose the file yourself/);
for (const l of ["Upload Statement", "Import", "Browse…", "Choose file", "Attach receipt"]) assert.equal(opensFileWindow(l), true, l);
for (const l of ["Save", "Reconcile", "Export"]) assert.equal(opensFileWindow(l), false, l);
void notePageAction;

// Sidebar scroll: the user's words decide when the model gave no (or the default) target.
assert.equal(scrollTargetFor(undefined, "scroll up from the sidebar"), "sidebar");
assert.equal(scrollTargetFor("main", "scroll down the sidebar"), "sidebar");
assert.equal(scrollTargetFor(undefined, "scroll the menu"), "sidebar");
assert.equal(scrollTargetFor("sidebar", "scroll up"), "sidebar");
assert.equal(scrollTargetFor(undefined, "scroll down"), "main");
assert.equal(scrollTargetFor(undefined, "scroll down in the picker"), "modal");
assert.equal(scrollTargetFor("modal", "scroll"), "modal");
assert.equal(scrollTargetFor(undefined, "navigate to payroll and scroll down"), "main");
assert.deepEqual(sanitizeScrollDetail({ target: "sidebar", direction: "up", moved: 0, atTop: 1, note: "The sidebar menu is already at the top." }),
  { target: "sidebar", direction: "up", moved: false, atTop: true, atBottom: false, note: "The sidebar menu is already at the top." });
assert.equal(sanitizeScrollDetail(null), undefined);
console.log("veda-file-window-scroll: ok");
