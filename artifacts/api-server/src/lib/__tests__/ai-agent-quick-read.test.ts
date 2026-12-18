import assert from "node:assert/strict";
import { quickRead, verifiedQuickAnswer } from "../ai-agent-quick-read.ts";

const pages = [
  { path: "/projects", label: "Projects" },
  { path: "/catalog", label: "Categories" },
  { path: "/hardware", label: "Hardware" },
  { path: "/one", label: "Shared" },
  { path: "/two", label: "Shared" },
];
const entities = {
  assets: { label: "Assets" },
  new_category: { label: "Fresh Things" },
};
const ask = (q: string, editing = false, pending = false) =>
  quickRead(q, pages, entities, {
    currentPath: "/dashboard",
    editing,
    pending,
  });
const count = ask("How many assets do we have?", true);
assert.deepEqual(ask("open project"), {
  name: "navigateTo", args: { path: "/projects" }, label: "Projects",
});
assert.equal(ask("go to the category page")?.name, "navigateTo");
assert.equal(ask("open project and edit it"), null);
assert.equal(ask("what is my income this year"), null);
assert.equal(ask("compare income this year and last year"), null);
assert.equal(ask("total income this year and email it"), null);
assert.equal(ask("total income this year", false, true), null);
assert.deepEqual(ask("show total expenses this financial year")?.args, { metric: "total_expenses", period: "this_fy" });
const income = ask("what is the total income of this year");
assert.deepEqual(ask("Could you tell me the total income for this year?"), income);
assert.equal(ask("Please take me to Projects")?.name, "navigateTo");
assert.equal(ask("Can you open Projects and edit it please?"), null);
assert.ok(income);
assert.equal(verifiedQuickAnswer(income, { metric: "total_income", value: null }), null);
assert.equal(verifiedQuickAnswer(income, { denied: true, value: 0 }), null);
assert.equal(ask("open project", true), null);
assert.equal(ask("open project", false, true), null);
const idle = { currentPath: "/", editing: false, pending: false };
assert.equal(quickRead("open project", pages, entities, { ...idle, controls: ["Projects"] }), null);
assert.equal(quickRead("open project", [...pages, { path: "/another", label: "Project" }], entities, idle), null);
assert.ok(count);
assert.equal(ask("count fresh things")?.name, "countRecords");
assert.equal(
  verifiedQuickAnswer(count, {
    entity: "assets",
    count: 0,
    spoken: "0 assets",
  }),
  "0 assets",
);
assert.equal(
  verifiedQuickAnswer(count, { entity: "other", count: 7, spoken: "7 items" }),
  null,
);
assert.equal(
  verifiedQuickAnswer(count, {
    denied: true,
    entity: "assets",
    count: 7,
    spoken: "7 assets",
  }),
  null,
);
for (const q of [
  "how many active assets",
  "how many assets last year",
  "count assets and email it",
  "open Shared",
  "open hardware and save",
  "add hardware",
  "open /one",
])
  assert.equal(ask(q), null, q);
assert.equal(ask("open Hardware", true), null);
assert.equal(ask("count assets", false, true), null);
assert.equal(
  quickRead("Open Hardware", pages, entities, {
    currentPath: "/dashboard",
    editing: false,
    pending: false,
    controls: ["Hardware"],
  }),
  null,
);
const nav = ask("Please open the Hardware.");
assert.ok(nav);
const result = {
  navigated: true,
  acked: true,
  path: "/hardware",
  screen: { path: "/hardware" },
};
assert.equal(verifiedQuickAnswer(nav, result), "Opened Hardware.");
assert.equal(
  verifiedQuickAnswer(nav, { ...result, screen: { path: "/other" } }),
  null,
);
assert.equal(verifiedQuickAnswer(nav, { ...result, acked: false }), null);
assert.equal(
  verifiedQuickAnswer(nav, {
    ...result,
    screen: { ...result.screen, loading: true },
  }),
  null,
);
console.log(
  "Exact reads, rejected ambiguity, permission and screen checks passed",
);
