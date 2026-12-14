/** "Create a new organization, add some dummy data and save it" while already on Projects. Run: npx tsx src/lib/veda-create-on-page.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFormOnPage } from "./ai-agent-form-targets.ts";

const ON_PROJECTS = "/projects/organizations-sites";
const said = "A task to create a new organization, uh, add some dummy data and save it.";

// On Projects and asked to create an organization (or project): its New Organization dialog, one step.
assert.equal(createFormOnPage(ON_PROJECTS, said)?.path, "/projects/organizations-sites?vedaNew=1");
assert.equal(createFormOnPage(ON_PROJECTS, "add a new project with dummy data")?.path, "/projects/organizations-sites?vedaNew=1");
assert.equal(createFormOnPage(`${ON_PROJECTS}?tab=1`, "create new organizations")?.entity !== undefined, true);
// Same for other pages that make a record.
assert.equal(createFormOnPage("/customers", "create a new customer and save it")?.entity, "customer");
assert.equal(createFormOnPage("/invoices", "make a new invoice for Acme")?.entity, "invoice");

// A bare "open projects" (no create): nothing opened; the agent may ask what to do.
assert.equal(createFormOnPage(ON_PROJECTS, "open projects"), null);
assert.equal(createFormOnPage(ON_PROJECTS, "go to projects"), null);
// Asked to create something this page does not make: not this page's form.
assert.equal(createFormOnPage("/customers", "create a new organization"), null);
assert.equal(createFormOnPage(ON_PROJECTS, "create a new invoice"), null);

// The route uses it on the "already on this page" path, and the note no longer forces a question.
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /createFormOnPage\(currentPath, turn\?\.userText\?\.\(\) \|\| ""\)/);
assert.match(route, /carry on with that now in this turn without asking/);
// The guidance keeps the create-or-open question for bare "open X" only, and the save rule.
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /That question is only for a bare "open X"/);
assert.match(guidance, /Shall I save this <record>\?/);

console.log("veda-create-on-page: all passed");
