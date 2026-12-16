/**
 * An export that did not happen is not "already done".
 *
 * Bug (live chat): "export all of these" opened Export's menu and stopped; the user said "it didn't
 * work" and the retry was refused with "Export was already done earlier", because the export
 * was noted as done when it was sent to the browser, not when the page confirmed it.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkPageAction, notePageAction, pageActionForLabel } from "./ai-agent-page-action-guard.ts";

const owner = "bizone:26:3";
const path = "/operations/employees";
const t0 = 5_000_000;

// Sent but never confirmed: nothing noted, so the retry runs.
assert.equal(checkPageAction(owner, "export", undefined, path, "export all of these", t0).ok, true);
assert.equal(checkPageAction(owner, "export", undefined, path, "it didnt work", t0 + 20_000).ok, true);

// Confirmed by the page ("Export successful"): a bare repeat a moment later is held back…
notePageAction(owner, "export", "excel", path, t0 + 30_000);
assert.equal(checkPageAction(owner, "export", "excel", path, "ok", t0 + 35_000).ok, false);
// …but exporting one record after the whole list is a different export.
assert.equal(checkPageAction(owner, "export", "excel", path, "only emp 1234", t0 + 40_000, "EMP-1234").ok, true);
notePageAction(owner, "export", "excel", path, t0 + 41_000, "EMP-1234");
assert.equal(checkPageAction(owner, "export", "excel", path, "ok", t0 + 45_000, "emp-1234").ok, false);

// The route notes it only after the browser's confirmation, and passes the search on.
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
const pageActionCase = route.slice(route.indexOf('case "pageAction": {'), route.indexOf('case "clickControl":'));
assert.ok(!pageActionCase.includes("notePageAction("), "not noted when sent");
assert.match(route, /if \(done && ack\?\.ok && \(toolResult\.action !== "export" \|\| detail\.result\)\) \{\s*notePageAction\(/);
assert.match(route, /search: toolResult\.search \|\| null/);
assert.match(route, /toolResult\.action === "export" \? 8000 : 4000/);

const catalog = readFileSync(new URL("./ai-agent-catalog.ts", import.meta.url), "utf8");
assert.match(catalog, /search: \{ type: "string", description: "For export of some records only/);

// "I've clicked the Export button" three times, no file: a click on the page's Export / Print goes
// through pageAction (menu format picked, the page's message reported), not a bare click.
assert.deepEqual(pageActionForLabel("Export"), { action: "export" });
assert.deepEqual(pageActionForLabel("Export Excel"), { action: "export", format: "excel" });
assert.deepEqual(pageActionForLabel("Download PDF"), { action: "export", format: "pdf" });
assert.deepEqual(pageActionForLabel("Print"), { action: "print" });
assert.equal(pageActionForLabel("Download Template"), null);
assert.equal(pageActionForLabel("Download"), null);
assert.equal(pageActionForLabel("Send Email"), null);
assert.equal(pageActionForLabel("Import"), null);
assert.match(route, /const pageKind = pageActionForLabel\(label\);\s*if \(pageKind\) \{\s*return executeTool\("pageAction"/);

console.log("veda-export-not-done: ok");
