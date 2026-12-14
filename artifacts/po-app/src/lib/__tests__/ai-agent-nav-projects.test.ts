/** Page access, labels and parent lists come from the app's own router and sidebar (no page list).
 * Run: node --import tsx --import ./src/lib/__tests__/support/page-catalog-register.mjs src/lib/__tests__/ai-agent-nav-projects.test.ts */
import assert from "node:assert/strict";
import { navPathAccess, pageLabelFor, parentListFor, routeForPath } from "../ai-agent-page-catalog.ts";

// A form goes back to its own list.
assert.equal(parentListFor("/invoices/new"), "/invoices");
assert.equal(parentListFor("/projects/new"), null, "no projects list page in this app");
assert.equal(parentListFor("/invoices/12/edit"), "/invoices");
assert.equal(parentListFor("/customers?vedaNew=1"), "/customers");
assert.equal(parentListFor("/customers"), null);

// Pattern routes are found (/invoices/12 → /invoices/:id).
assert.ok(routeForPath("/invoices/12")?.path.includes(":"));

// Labels: the sidebar's name.
assert.equal(pageLabelFor("/projects/organizations-sites"), "Projects");

// Access: only a page the router gates by a module the user lacks is refused.
const noProjects = (m: string) => m !== "projects";
assert.deepEqual(navPathAccess("/projects/organizations-sites", noProjects), { allowed: true });
assert.deepEqual(navPathAccess("/projects/organizations-sites?vedaNew=1", noProjects), { allowed: true });
assert.equal(navPathAccess("/projects/new", noProjects).allowed, false);
assert.equal(navPathAccess("/projects/12/edit", noProjects).allowed, false);
assert.equal(navPathAccess("/projects/new", () => true).allowed, true);
console.log("ai-agent-nav-projects: ok");
