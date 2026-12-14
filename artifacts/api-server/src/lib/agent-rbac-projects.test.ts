/** "Open projects" is never refused. Run: npx tsx src/lib/agent-rbac-projects.test.ts */
import assert from "node:assert/strict";
import { authorizeTool, pathAccess, type AgentAuthContext } from "./agent-rbac.ts";
import { findOpenForm } from "./ai-agent-form-targets.ts";

const admin: AgentAuthContext = { userId: 1, role: "Admin", isAdmin: true, companyId: 1, modules: [], permissions: [] };
// A company whose modules do not include "projects" (the sidebar still shows Projects).
const staff: AgentAuthContext = { userId: 2, role: "User", isAdmin: false, companyId: 1, modules: ["dashboard", "invoices"], permissions: [] };

// Sidebar Projects = Organizations & Sites: open like the page itself, its route and its API.
assert.deepEqual(pathAccess("/projects/organizations-sites"), { module: "dashboard", action: "view" });
assert.deepEqual(pathAccess("/projects/organizations-sites?vedaNew=1"), { module: "dashboard", action: "view" });
for (const auth of [admin, staff]) {
  assert.equal(authorizeTool(auth, "navigateTo", { path: "/projects/organizations-sites" }), null, `${auth.role}: open projects`);
  // "Create a new project" opens the New Organization dialog the same way.
  assert.equal(authorizeTool(auth, "navigateTo", { path: findOpenForm("project")!.path.split("?")[0] }), null, `${auth.role}: new project`);
}

// The old project vouchers list keeps its own module.
assert.deepEqual(pathAccess("/projects/12"), { module: "projects", action: "view" });
assert.ok(authorizeTool(staff, "navigateTo", { path: "/projects/12" })?.denied);
assert.equal(authorizeTool(admin, "navigateTo", { path: "/projects/12" }), null);

console.log("agent-rbac-projects: all passed");
