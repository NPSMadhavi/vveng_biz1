import assert from "node:assert/strict";
import { isOrganizationTool, ORGANIZATION_TOOLS } from "../ai-agent-organization-catalog.ts";
import { runOrganizationTool } from "../ai-agent-organization-tools.ts";
import { vedaToolMeta } from "../ai-agent-tool-registry.ts";
import { authorizeTool } from "../agent-rbac.ts";
import { AGENT_TOOLS } from "../ai-agent-catalog.ts";

// Offered to the agent, with the right safety flags (config/veda/agent-config.json).
const names = ORGANIZATION_TOOLS.map((t) => t.function.name);
for (const n of names) assert.ok(AGENT_TOOLS.some((t) => t.function.name === n), `${n} in AGENT_TOOLS`);
assert.equal(isOrganizationTool("updateOrganization"), true);
assert.equal(isOrganizationTool("createInvoice"), false);
for (const n of ["findOrganizations", "listOrganizationSites", "listSiteLevels"]) {
  assert.equal(vedaToolMeta(n).read_only, true, n);
}
for (const n of ["updateOrganization", "updateSite", "updateSiteLevel"]) {
  assert.equal(vedaToolMeta(n).requires_approval, true, n);
}
assert.ok(!names.some((n) => /delete/i.test(n)), "no delete tool");

// Access: the "projects" module, view to read and edit to change.
const base = { userId: 1, role: "user", isAdmin: false, companyId: 7 };
const none = { ...base, modules: [] as string[], permissions: [] as string[] };
const viewer = { ...base, modules: ["projects"], permissions: ["projects:view"] };
const editor = { ...base, modules: ["projects"], permissions: ["projects:view", "projects:edit"] };
assert.equal(authorizeTool(none, "findOrganizations", {})?.denied, true);
assert.equal(authorizeTool(viewer, "findOrganizations", {}), null);
assert.equal(authorizeTool(viewer, "updateOrganization", { id: 1 })?.denied, true, "view-only users cannot rename");
assert.equal(authorizeTool(editor, "updateOrganization", { id: 1 }), null);

// A fake database: one organization in company 7, one in company 8.
type Row = Record<string, any>;
function fakeDb() {
  const orgs: Row[] = [
    { id: 1, company_id: 7, name: "Investor certificate", code: "INV-C", customer_id: 3, contact_email: "a@x.sg", contact_name: "Ann", contact_phone: "123", notes: "keep me" },
    { id: 2, company_id: 8, name: "Other company org", code: null, customer_id: null, contact_email: null, contact_name: null, contact_phone: null, notes: null },
  ];
  const calls: { text: string; params: unknown[] }[] = [];
  const query = async (text: string, params: unknown[]) => {
    calls.push({ text, params });
    if (/^\s*SELECT id, name, code, customer_id/.test(text)) {
      return { rows: orgs.filter((o) => o.id === params[0] && o.company_id === params[1]).map((o) => ({ ...o })) };
    }
    if (/^\s*UPDATE asset_organizations/.test(text)) {
      if (text.includes("lower(name) = lower($4)")) {
        const [name, id, company, before] = params;
        const org = orgs.find(o => o.id === id && o.company_id === company && o.name.toLowerCase() === String(before).toLowerCase());
        if (!org) return { rows: [] };
        org.name = name;
        return { rows: [org] };
      }
      const [name, code, email, cname, phone, notes, id, company] = params as any[];
      const o = orgs.find((r) => r.id === id && r.company_id === company);
      if (!o) return { rows: [] };
      Object.assign(o, { name, code, contact_email: email, contact_name: cname, contact_phone: phone, notes });
      return { rows: [{ id: o.id, name: o.name, code: o.code, contactName: o.contact_name, contactEmail: o.contact_email, contactPhone: o.contact_phone, notes: o.notes }] };
    }
    return { rows: [] };
  };
  return { orgs, calls, query };
}
const noSchema = async () => undefined;

{
  const db = fakeDb();
  db.orgs[0].name = "Rammaya";
  const args = { id: 1, name: "tanuja", expectedName: "rammaya" };
  const result = await runOrganizationTool("updateOrganization", args, 7, db.query, noSchema);
  assert.equal(result.organization.name, "tanuja");
  assert.equal(db.orgs[0].notes, "keep me");
  const replay = await runOrganizationTool("updateOrganization", args, 7, db.query, noSchema);
  assert.ok(replay.error);
}

for (const args of [{ id: 17 }, { query: "ID 17" }, { query: "#17" }, { query: "17" }]) {
  const db = fakeDb();
  const result = await runOrganizationTool("findOrganizations", args, 7, db.query, noSchema);
  assert.deepEqual(db.calls[0].params, [7, 17]);
  assert.match(db.calls[0].text, /o\.company_id = \$1 AND o\.id = \$2/);
  assert.equal(result.notFound, true);
}

// Rename keeps every other field (the page's PUT route would have cleared them).
{
  const db = fakeDb();
  const out = await runOrganizationTool("updateOrganization", { id: 1, name: "Pramsai" }, 7, db.query, noSchema);
  assert.equal(out.updated, true);
  assert.equal(out.previousName, "Investor certificate");
  assert.equal(db.orgs[0].name, "Pramsai");
  assert.equal(db.orgs[0].code, "INV-C");
  assert.equal(db.orgs[0].customer_id, 3, "linked customer untouched");
  assert.equal(db.orgs[0].notes, "keep me");
  assert.equal(db.orgs[0].contact_email, "a@x.sg");
}

// Another company's organization is never found or changed.
{
  const db = fakeDb();
  const out = await runOrganizationTool("updateOrganization", { id: 2, name: "Hijack" }, 7, db.query, noSchema);
  assert.equal(out.error, "Organization not found.");
  assert.equal(db.orgs[1].name, "Other company org");
  for (const c of db.calls) assert.ok(c.params.includes(7), "every query is scoped to the company");
}

// Bad input is refused, not guessed.
{
  const db = fakeDb();
  assert.match((await runOrganizationTool("updateOrganization", { name: "X" }, 7, db.query, noSchema)).error, /id/);
  assert.match((await runOrganizationTool("updateOrganization", { id: 1, name: "  " }, 7, db.query, noSchema)).error, /empty/);
  assert.equal(db.orgs[0].name, "Investor certificate");
  assert.match((await runOrganizationTool("updateSiteLevel", { levelId: 4 }, 7, db.query, noSchema)).error, /empty/);
  assert.equal((await runOrganizationTool("findOrganizations", {}, 0, db.query, noSchema)).error, "No company selected.");
}

// Search is company-scoped and uses the query text.
{
  const db = fakeDb();
  const out = await runOrganizationTool("findOrganizations", { query: "investor" }, 7, db.query, noSchema);
  assert.match(String(out.message), /No organization matches/);
  assert.deepEqual(db.calls[0].params, [7, "%investor%"]);
}

console.log("veda-organization-tools tests passed");

// The agent's approval rule: anything that can change data asks first, without being listed.
for (const n of ["updateCustomer", "updateVendor", "updateEmployee", "updateAsset", "createCustomer", "someToolAddedNextYear"]) {
  assert.equal(vedaToolMeta(n).requires_approval, true, `${n} asks first`);
}
for (const n of ["searchCustomers", "navigateTo", "openRecord", "rememberAboutUser"]) {
  assert.equal(vedaToolMeta(n).requires_approval, false, `${n} runs without asking`);
}
assert.equal(vedaToolMeta("submitCurrentForm").requires_approval, true, "saving the open form still asks");
console.log("agent approval rule tests passed");
