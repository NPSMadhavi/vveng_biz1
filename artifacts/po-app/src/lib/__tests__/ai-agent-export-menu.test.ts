/**
 * "Export all of these" on Employees: Export opens a menu (Excel / PDF). With no file type named,
 * the tool pressed Export, the menu sat open, and it still reported "Pressed Export." as done:
 * maya said "Export started" three times and no file ever came.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { exportOutcome, formatItems, formatMenuChoice } from "../ai-agent-page-action.ts";

// The Employees menu offers two types: nothing is pressed, the user is asked which.
assert.deepEqual(formatMenuChoice(["Excel", "PDF"]), { index: -1, choices: ["Excel", "PDF"] });
// Only one type offered: it is pressed.
assert.deepEqual(formatMenuChoice(["Export to Excel"]), { index: 0, choices: [] });
// A menu with no file types (not a format menu): nothing to ask.
assert.deepEqual(formatMenuChoice(["Settings"]), { index: -1, choices: [] });
// Never a delete-like item.
assert.deepEqual(formatItems(["Delete Excel rows", "CSV"]), [1]);

// What the app said afterwards decides the reply.
assert.equal(exportOutcome(["Export successful Employee data has been downloaded as an Excel file."]).failed, false);
assert.equal(exportOutcome(["No data to export There are no employees matching the current search to export."]).failed, true);
assert.equal(exportOutcome(["Export failed Unable to download the employee report."]).failed, true);
assert.deepEqual(exportOutcome([]), { failed: false, text: "" });

const src = readFileSync(new URL("../ai-agent-page-action.ts", import.meta.url), "utf8");
// With no format, Export's menu is handled too (it was skipped before).
assert.match(src, /action === "export" && !Object\.values\(FORMAT_WORDS\)\.some\(\(re\) => re\.test\(first\.label\)\)/);
// Only the items that appeared after the press are the menu.
assert.match(src, /!shownBefore\.has\(c\.el\)/);
// Asking which type leaves nothing pressed and closes the menu.
assert.match(src, /closeMenu\(\);\s*return \{\s*ok: false, action, format, clicked: \[\]/);
// Some records only: the page's search box is filled before exporting.
assert.match(src, /if \(action === "export" && search\) \{[\s\S]*?typeInto\(box, search\);/);

const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /ev\.search \? String\(ev\.search\) : undefined, signal\)/);

console.log("veda-export-menu: ok");

// Right after opening Employees the list loads and Export is disabled: wait for it, don't give up.
assert.match(src, /for \(let waited = 0; waited < 3000 && !found\(controls\.map/);
console.log("veda-export-menu (wait for button): ok");
