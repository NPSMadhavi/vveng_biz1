/** "open projects" opens the sidebar's Projects page.
 * Run: node --import tsx --import ./src/lib/__tests__/support/page-catalog-register.mjs src/lib/__tests__/veda-nav-projects.test.ts */
import assert from "node:assert/strict";
import { NAV_ROUTES, findNavByKey, getParentListRoute, resolveNav } from "../ai-agent-nav.ts";

const to = (said: string) => {
  const r = resolveNav(said);
  return r.type === "route" ? r.entry.path : `(${r.type})`;
};

// "Projects" = Organizations & Sites (the sidebar item), in every phrasing.
for (const said of ["projects", "project", "open projects", "go to projects", "organizations and sites"]) {
  assert.equal(to(said), "/projects/organizations-sites", said);
}
// The project expense list (vouchers) keeps its own names.
for (const said of ["project vouchers", "projects list", "project list", "open the projects list", "list of projects", "project expenses"]) {
  assert.equal(to(said), "/projects", said);
}
assert.equal(findNavByKey("projects")?.path, "/projects/organizations-sites");
assert.equal(findNavByKey("project_vouchers")?.path, "/projects");

// No two pages answer to the same name.
const owners = new Map<string, string>();
for (const r of NAV_ROUTES) {
  for (const name of [r.label.toLowerCase(), ...r.aliases]) {
    const prev = owners.get(name);
    if (prev && prev !== r.path && /project/.test(name)) assert.fail(`"${name}" maps to ${prev} and ${r.path}`);
    owners.set(name, r.path);
  }
}

// "New project" is a New Organization on the Projects (Organizations & Sites) page, in one step.
const created = resolveNav("create new project");
assert.equal(created.type === "route" && created.isNew && created.entry.newPath, "/projects/organizations-sites?vedaNew=1");
// The old project form's own route still goes back to its list.
assert.equal(getParentListRoute("/projects/new"), "/projects");
assert.equal(getParentListRoute("/projects/12"), "/projects");
console.log("veda-nav-projects tests passed");

// "Open projects" for an Admin whose company's business modules leave out "projects" (the browser's
// hasModuleAccess then says no even for an Admin, while the sidebar still shows Projects): it opens
// instead of "You don't have access to Projects."
{
  const { navPathAccess, findNavByKey: byKey } = await import("../ai-agent-nav.ts");
  const noProjects = (m: string) => m !== "projects";
  assert.equal(byKey("projects")?.module, undefined);
  assert.deepEqual(navPathAccess("/projects/organizations-sites", noProjects), { allowed: true });
  assert.deepEqual(navPathAccess("/projects/organizations-sites?vedaNew=1", noProjects), { allowed: true });
  // Pages the app does gate are still refused without their module.
  assert.equal(navPathAccess("/projects", noProjects).allowed, false);
  assert.equal(navPathAccess("/projects", () => true).allowed, true);
  console.log("veda-nav-projects: Projects opens without the projects module");
}
