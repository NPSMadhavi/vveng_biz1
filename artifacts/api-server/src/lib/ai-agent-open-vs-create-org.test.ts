/** "open prem organization" opens Prem; "create a new organization" makes one. Run: npx tsx src/lib/veda-open-vs-create-org.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFormOnPage, mayOpenNewForm } from "./ai-agent-form-targets.ts";
import { organizationNameFromSpeech, pickOrganization, runOrganizationTool } from "./ai-agent-organization-tools.ts";
import { ORGANIZATION_TOOLS } from "./ai-agent-organization-catalog.ts";

// ── Open vs create, from the user's own words this turn ──
for (const open of ["open prem orgaization", "open Prem organization", "show the Acme organisation", "go to prem org", "find prem"]) {
  assert.equal(mayOpenNewForm(open), false, `${open}: no New form`);
  assert.equal(createFormOnPage("/projects/organizations-sites", open), null, `${open}: not a create`);
}
for (const create of ["create a new organization", "add an organization with dummy data", "new organization please", "create a new organization, add some dummy data and save it"]) {
  assert.equal(mayOpenNewForm(create), true, create);
}
// Other wordings stay with the model (not blocked): "raise an invoice", a "yes" to an offer.
assert.equal(mayOpenNewForm("raise an invoice for Acme"), true);
assert.equal(mayOpenNewForm("yes"), true);

// ── The name, as speech gives it ──
assert.equal(organizationNameFromSpeech("open prem orgaization"), "prem");
assert.equal(organizationNameFromSpeech("Prem organisation"), "Prem");
assert.equal(organizationNameFromSpeech("the Acme Holdings org"), "Acme Holdings");

const orgs = [{ id: 3, name: "Acme Holdings" }, { id: 7, name: "Prem" }, { id: 9, name: "Sample Org" }];
assert.equal((pickOrganization(orgs, "prem") as any).id, 7);
assert.equal((pickOrganization(orgs, "acme") as any).id, 3);            // part of the name
assert.equal((pickOrganization(orgs, "prim") as any).id, 7);            // one letter misheard
assert.equal(pickOrganization(orgs, "plan"), null);                    // a different word: not found
assert.equal((pickOrganization([{ id: 1, name: "Premier" }], "premeir") as any).id, 1); // misheard
assert.ok(Array.isArray(pickOrganization([{ id: 1, name: "Prem East" }, { id: 2, name: "Prem West" }], "prem")));

// ── The tool, against a fake database ──
const db = async () => ({ rows: orgs });
const noSchema = async () => undefined;
const opened = await runOrganizationTool("openOrganization", { name: "prem orgaization" }, 1, db, noSchema);
assert.equal(opened._navigate, true);
assert.equal(opened.path, "/projects/organizations-sites?vedaOrg=7");
assert.equal(opened.organization.name, "Prem");
const missing = await runOrganizationTool("openOrganization", { name: "Zeta" }, 1, db, noSchema);
assert.equal(missing.notFound, true);
assert.equal(missing.error, "I couldn't find an organization named Zeta.");
assert.match(missing.note, /ask whether they want to create one/);
assert.ok(ORGANIZATION_TOOLS.some((t) => t.function.name === "openOrganization"));

// ── Wired in: openForm and New-form addresses refuse an "open X" turn; guidance says so ──
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /case "openForm"[\s\S]{0,600}!mayOpenNewForm\(turn\.userText\(\)\)/);
assert.match(route, /vedaNew=1[\s\S]{0,200}!mayOpenNewForm\(turn\.userText\(\)\)/);
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /call openOrganization with the name/);
assert.match(guidance, /does not carry over/);
// The page selects the organization named in ?vedaOrg=, also when it is already open.
const page = readFileSync(new URL("../../../po-app/src/pages/projects/organizations-sites.tsx", import.meta.url), "utf8");
assert.match(page, /params\.get\("vedaOrg"\)/);
assert.match(page, /\}, \[search\]\);/);

console.log("veda-open-vs-create-org: all passed");
