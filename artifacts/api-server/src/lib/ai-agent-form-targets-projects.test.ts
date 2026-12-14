/** "Create a new project" opens the New Organization dialog in one step. Run: npx tsx src/lib/veda-form-targets-projects.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OPEN_FORM_KEYS, findOpenForm } from "./ai-agent-form-targets.ts";

for (const key of ["project", "organization", "Project", "new organization".replace("new ", "")]) {
  assert.equal(findOpenForm(key)?.path, "/projects/organizations-sites?vedaNew=1", key);
}
assert.ok(OPEN_FORM_KEYS.includes("project") && OPEN_FORM_KEYS.includes("organization"));

// The page opens its dialog from that flag, and the guidance tells the model it is one step.
const page = readFileSync(new URL("../../../po-app/src/pages/projects/organizations-sites.tsx", import.meta.url), "utf8");
assert.match(page, /params\.get\("vedaNew"\) === "1"\) \{\s*setOrgModal\(\{ open: true, editing: null \}\)/);
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /openForm project in ONE step/);
assert.match(guidance, /never say there is no Projects page/);
console.log("veda-form-targets-projects: all passed");
