import assert from "node:assert/strict";
import "./agent-dom-environment.ts";
import {
  queueVedaFormFill,
  waitForVedaFormFill,
  scanVisibleFormFields,
} from "../../hooks/useAiAgentFormFill.ts";
import { matchControl } from "../ai-agent-ui.ts";
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 8);
const label = "Specimen " + suffix;
const category = "Classification " + suffix;
document.querySelector("main")!.innerHTML = `<form>
 <input name="code${suffix}" aria-label="${label}">
 <select aria-label="${category}"><option value="">Choose</option><option value="${suffix}">Amber</option></select>
 <button aria-label="Archive ${suffix}">Archive</button></form>`;
const fields = scanVisibleFormFields();
assert.ok(fields.some((f) => f.label === label));
queueVedaFormFill({ [label]: "Quartz", [category]: "Amber" });
await waitForVedaFormFill();
assert.equal(document.querySelector("input")!.value, "Quartz");
assert.equal(document.querySelector("select")!.value, suffix);
assert.equal(matchControl("Archive " + suffix).status, "matched");
console.log("Unfamiliar form, select and action discovered");
