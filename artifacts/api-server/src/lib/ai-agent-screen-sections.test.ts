/** getScreenState carries the page's added rows (Create Payroll earnings) and an open menu. Run: npx tsx src/lib/veda-screen-sections.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sanitizeMenu, sanitizeScreen, sanitizeSections } from "./ai-agent-screen-check.ts";

const sent = [{
  name: "Earnings",
  count: 99, // never trusted: the count is the items listed
  items: [
    { label: "Transport Allowance", value: "150" },
    { label: "Meal Allowance", value: "" },
    { label: "Shift Allowance", value: "200" },
    { label: "", value: "5" },
  ],
}, { name: "Deductions", items: [{ label: "Medical", value: "" }] }, { name: "", items: [] }];
const s = sanitizeSections(sent);
assert.equal(s.length, 2);
assert.equal(s[0].count, 3, "count = rows actually on the form");
assert.deepEqual(s[0].items.map((i) => i.label), ["Transport Allowance", "Meal Allowance", "Shift Allowance"]);
assert.equal(s[1].count, 1);
assert.deepEqual(sanitizeSections("nope"), []);

assert.deepEqual(sanitizeMenu({ title: "Add earnings", items: ["Create new payhead", "Transport Allowance"] }), { title: "Add earnings", items: ["Create new payhead", "Transport Allowance"] });
assert.equal(sanitizeMenu(null), null);
assert.equal(sanitizeMenu({ items: [] }), null);

// The after-action screen report keeps them too.
const screen = sanitizeScreen({ path: "/payroll/create", sections: sent, menu: { title: "Add earnings", items: ["Create new payhead"] } });
assert.equal(screen?.sections?.[0].count, 3);
assert.equal(screen?.menu?.title, "Add earnings");

// Start of turn: the route puts what the browser sent into getScreenState.
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /const sectionsNow = sanitizeSections\(req\.body\?\.pageSections\);/);
assert.match(route, /\.\.\.\(sectionsNow\.length \? \{ sections: sectionsNow \} : \{\}\),/);
assert.match(route, /\.\.\.\(menuNow \? \{ menu: menuNow \} : \{\}\),/);
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /"How many earnings are there\?" is that count, read from the screen now/);
console.log("veda-screen-sections: ok");
