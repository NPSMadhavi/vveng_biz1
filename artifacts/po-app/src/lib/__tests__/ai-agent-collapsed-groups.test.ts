/** Pages in collapsed sidebar groups are still sent to the server. Run with the po-app test runner. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { catalogForServer, CATALOG_PAGES } from "../ai-agent-page-catalog.ts";

// The screenshot: on Bank Reconciliation, every group collapsed except the open page's links.
const onScreen = new Set(["/accounting/bank-reconciliation", "/dashboard", "/projects", "/employees", "/payroll", "/payroll/ir8a"]);
const sent = catalogForServer(CATALOG_PAGES, onScreen);
const paths = new Set(sent.map((p) => p.path));
for (const p of ["/vendors", "/customers", "/address-book"]) assert.ok(paths.has(p), `${p} (Business Entities, collapsed) is sent`);
assert.ok(sent.find((p) => p.path === "/vendors")?.group?.startsWith("Business Entities"));
assert.ok(paths.has("/assets/disposal"), "other collapsed groups too");
// Hidden pages never; with no sidebar info, everything not hidden.
assert.ok(sent.every((s) => !CATALOG_PAGES.find((p) => p.path === s.path)?.hidden));
assert.equal(catalogForServer(CATALOG_PAGES, null).length, CATALOG_PAGES.filter((p) => !p.hidden).length);
// An expanded group still only lists the links it shows (role / country filtering kept).
const payrollGroup = CATALOG_PAGES.filter((p) => p.groupId === "payroll" && !p.hidden).map((p) => p.path);
const shownPayroll = payrollGroup.filter((p) => onScreen.has(p));
assert.deepEqual(sent.filter((p) => payrollGroup.includes(p.path)).map((p) => p.path).sort(), shownPayroll.sort());

// The sidebar opens the group of the page that opens (Vendors → Business Entities expands).
const shell = readFileSync(new URL("../../components/layout/shell.tsx", import.meta.url), "utf8");
assert.match(shell, /const group = getGroupForRoute\(location\);\s*if \(group\) setOpenGroup\(group\);/);
console.log("veda-collapsed-groups: ok");
