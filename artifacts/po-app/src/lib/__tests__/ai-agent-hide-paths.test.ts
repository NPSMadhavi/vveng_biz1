/** Replies are shown and spoken without app addresses. Run: npx tsx src/lib/__tests__/ai-agent-hide-paths.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasAppPath, hideAppPaths } from "../ai-agent-hide-paths.ts";

const leaked = "Here are the New‑form pages you can open: Employees – /employees/new Add Asset – /assets/new Vendors – /vendors?vedaNew=1 Projects (New Organization) – /projects/organizations-sites?vedaNew=1 Just pick one.";
const shown = hideAppPaths(leaked);
assert.equal(hasAppPath(shown), false, shown);
assert.doesNotMatch(shown, /\/new\b|vedaNew/);
assert.equal(shown, "Here are the New‑form pages you can open: Employees Add Asset Vendors Projects (New Organization) Just pick one.");
assert.equal(hideAppPaths("I opened /assets/new.", (p) => (p === "/assets/new" ? "Fixed Assets" : undefined)), "I opened Fixed Assets.");
assert.equal(hideAppPaths("See https://vveng.biz1.sg/employees, SGD 500/month and/or more."), "See https://vveng.biz1.sg/employees, SGD 500/month and/or more.");

// Every reply event from the server goes through it before the chat shows it or the voice speaks it.
const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /if \(ev\.type === "text" && ev\.content\) onText\(hideAppPaths\(String\(ev\.content\), catalogPageName\)\);/);

console.log("ai-agent-hide-paths (app): ok");
