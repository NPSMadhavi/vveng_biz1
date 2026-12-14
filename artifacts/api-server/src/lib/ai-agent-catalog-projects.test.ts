/** navigateTo "projects" opens the sidebar's Projects page. Run: npx tsx src/lib/veda-catalog-projects.test.ts */
import assert from "node:assert/strict";
import { NAV_KEY_TO_PATH, NAV_ROUTE_KEYS } from "./ai-agent-catalog.ts";

assert.equal(NAV_KEY_TO_PATH.projects, "/projects/organizations-sites", "Projects = Organizations & Sites");
assert.equal(NAV_KEY_TO_PATH.project_vouchers, "/projects", "the project expense list keeps its own key");
assert.ok(NAV_ROUTE_KEYS.includes("project_vouchers"));
// Exactly one key per projects page: nothing else falls back to the wrong one.
const toVouchers = Object.entries(NAV_KEY_TO_PATH).filter(([, p]) => p === "/projects").map(([k]) => k);
const toSites = Object.entries(NAV_KEY_TO_PATH).filter(([, p]) => p === "/projects/organizations-sites").map(([k]) => k);
assert.deepEqual(toVouchers, ["project_vouchers"]);
assert.deepEqual(toSites, ["projects"]);
console.log("veda-catalog projects tests passed");
