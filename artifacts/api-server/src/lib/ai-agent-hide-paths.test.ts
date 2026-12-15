/** Replies never show or speak app addresses. Run: npx tsx src/lib/ai-agent-hide-paths.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasAppPath, hideAppPaths, nameFromPath, pageNameLookup } from "./ai-agent-hide-paths.ts";

// The reply that leaked: every address and ?vedaNew=1 is gone, the page names stay.
const leaked = "Here are the New‑form pages you can open to create a record in this app: Employees – /employees/new Add Asset – /assets/new Vendors – /vendors?vedaNew=1 Projects (New Organization) – /projects/organizations-sites?vedaNew=1 Just pick the one that matches what you want to create.";
const shown = hideAppPaths(leaked);
assert.equal(hasAppPath(shown), false, shown);
assert.doesNotMatch(shown, /\/new\b|vedaNew|\?veda/);
assert.equal(shown, "Here are the New‑form pages you can open to create a record in this app: Employees Add Asset Vendors Projects (New Organization) Just pick the one that matches what you want to create.");

// Lists, parentheses, colons and arrows.
assert.equal(hideAppPaths("- Employees: /employees/new\n- Customers (/customers?vedaNew=1)"), "- Employees\n- Customers");
assert.equal(hideAppPaths("Tax Invoices → /invoices/new."), "Tax Invoices.");
assert.equal(hideAppPaths("Open Payroll (at /payroll)."), "Open Payroll.");

// A bare address in a sentence becomes the page's name: from the app's page list, else from the address.
const nameOf = pageNameLookup([{ path: "/assets", label: "Fixed Assets", newPath: "/assets/new" }, { path: "/vendors", label: "Vendors", newPath: "/vendors?vedaNew=1" }]);
assert.equal(hideAppPaths("I opened /assets/new for you.", nameOf), "I opened Fixed Assets for you.");
assert.equal(hideAppPaths("Go to /vendors?vedaNew=1 to add one.", nameOf), "Go to Vendors to add one.");
assert.equal(hideAppPaths("I opened /accounting/income-expenses."), "I opened Income Expenses.");
assert.equal(nameFromPath("/projects/12/vouchers/new"), "Vouchers");
assert.equal(hideAppPaths("Saved, see ?vedaNew=1 here"), "Saved, see here");

// Left alone: web links, emails, dates, amounts per month, and/or, plain replies.
for (const keep of [
  "See https://vveng.biz1.sg/employees for details.",
  "Sent to ops@vveng.biz1.sg on 12/10/2026.",
  "SGD 500/month and/or a bonus.",
  "Done. I opened Employees.",
]) assert.equal(hideAppPaths(keep), keep, keep);

// Every reply path runs it: the engine reply, the fallback loop and sendAnswer (agent.ts).
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
for (const piece of [
  "function sanitizeSpokenReply(text: string, nameOf?: (path: string) => string | undefined): string {\n  return hideAppPaths(",
  "const content = dedupeReplySentences(hideAppPaths(said, pageNameOf));",
  "sanitizeSpokenReply(outcome.text, pageNameOf)",
  "sanitizeSpokenReply(dropAnythingElse(outcome.text), pageNameOf)",
  "sanitizeSpokenReply(rawSpoken, pageNameOf)",
]) assert.ok(route.replace(/\r\n/g, "\n").includes(piece), piece);

// The prompts tell her to name pages, never addresses, and to keep option lists short.
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /never write a page's address/i);
const prompt = readFileSync(new URL("./ai-agent-system-prompt.ts", import.meta.url), "utf8");
assert.match(prompt, /never write a page's address/i);

console.log("ai-agent-hide-paths: ok");
