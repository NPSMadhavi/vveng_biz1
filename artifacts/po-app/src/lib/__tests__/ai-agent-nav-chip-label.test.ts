/**
 * The chip read "Opened Opening payroll configuration form": the model's step summary was used
 * as the page name. Run: npx tsx src/lib/__tests__/veda-nav-chip-label.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { navChipLabel } from "../ai-agent-nav-label.ts";

assert.equal(navChipLabel("Opening payroll configuration form"), "Payroll configuration form");
assert.equal(navChipLabel("Opening the payroll configuration form."), "Payroll configuration form");
assert.equal(navChipLabel("Navigating to Payroll Processing"), "Payroll Processing");
assert.equal(navChipLabel("I'm opening Create Payroll"), "Create Payroll");
assert.equal(navChipLabel("Taking you to the Vendors page"), "Vendors page");
assert.equal(navChipLabel("Payroll Processing"), "Payroll Processing", "a plain name is kept");
assert.equal(navChipLabel(""), "");

const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /catalogLabelForPath\(normalized\) \|\| navChipLabel\(reason\) \|\| pageLabelFor\(normalized\)/, "the chip uses the cleaned label");
assert.doesNotMatch(panel, /catalogLabelForPath\(normalized\) \|\| reason \|\|/);

console.log("veda-nav-chip-label: all assertions passed");
