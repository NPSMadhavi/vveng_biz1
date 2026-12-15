/**
 * The two conversations from the live accounting test. Run: npx tsx src/lib/ai-agent-choice-yes.test.ts
 *  - "vendors pending" → "Do you mean pending vendor invoices or something else?" → "yes": she shows
 *    the vendor invoices; she does not ask "…vendor invoices, or the purchase orders?".
 *  - "quarter sale" → "Which quarter sale are you referring to?" → "what are the options": she lists the
 *    quarters in words; she does not fill the open form ("All required fields are now filled").
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterQuestionMessage, confirmedQuestion, isNewRequestWhilePending, questionPending, yesToChoice, yesToChoiceMessage } from "./ai-agent-confirm-loop.ts";
process.env.DATABASE_URL ||= "postgres://test:test@localhost:5432/test"; // imported modules need it; never connected
const { DATA_ENTITIES } = await import("./ai-agent-data-tools.ts");
const { AGENT_TOOLS } = await import("./ai-agent-catalog.ts");
const { getEntity } = await import("./ai-agent-entity-registry.ts");

// ── "vendors pending" → her question → "yes" ──
const vendors = [
  { role: "user", content: "vendors pending" },
  { role: "assistant", content: "Do you mean pending vendor invoices or something else?" },
  { role: "user", content: "yes" },
];
const asked = yesToChoice(vendors, "yes");
assert.equal(asked, "Do you mean pending vendor invoices or something else?");
// Not an action confirmation, so the existing "do it now" path never caught it.
assert.equal(confirmedQuestion(vendors, "yes"), "");
const sent = yesToChoiceMessage(asked);
assert.match(sent, /^yes\n\n\(/, "the user's own word comes first");
assert.match(sent, /pending vendor invoices or something else/);
assert.match(sent, /the first thing you offered/);
assert.match(sent, /Do not ask another question/);
// The added note is not taken for a new request while something waits.
assert.equal(isNewRequestWhilePending("awaiting_input", sent), false);

// Other forms of yes count; anything more than a yes is the user's own answer and goes as it is.
for (const yes of ["yes", "Yes please", "yeah", "ok"]) assert.ok(yesToChoice(vendors, yes), yes);
for (const more of ["yes, the purchase orders", "no", "purchase orders"]) assert.equal(yesToChoice(vendors, more), "", more);
// A yes with no question before it is not a choice; an action confirmation goes the "do it now" way.
assert.equal(yesToChoice([{ role: "assistant", content: "Opened Vendor Invoices." }, { role: "user", content: "yes" }], "yes"), "");
const save = [{ role: "assistant", content: "Shall I save this vendor?" }, { role: "user", content: "yes" }];
assert.equal(yesToChoice(save, "yes"), "");
assert.equal(confirmedQuestion(save, "yes"), "Shall I save this vendor?");

// ── "quarter sale" → her question → "what are the options": goes with her question ──
const quarter = [
  { role: "user", content: "quarter sale" },
  { role: "assistant", content: "Which quarter sale are you referring to?" },
  { role: "user", content: "what are the options" },
];
assert.equal(yesToChoice(quarter, "what are the options"), "");
assert.equal(confirmedQuestion(quarter, "what are the options"), "");
assert.equal(questionPending(quarter, "what are the options"), "Which quarter sale are you referring to?");
const withQuestion = afterQuestionMessage("what are the options", questionPending(quarter, "what are the options"));
assert.match(withQuestion, /^what are the options\n\n\(/, "the user's own words come first");
assert.match(withQuestion, /Which quarter sale are you referring to\?/);
assert.match(withQuestion, /list the options in words/);
assert.match(withQuestion, /no tool that fills, saves or opens anything/);
assert.equal(questionPending(quarter, "Q4"), "Which quarter sale are you referring to?", "an answer goes with the question too");
// A new request after her question goes as it is (with the question beside it she kept asking it).
assert.equal(questionPending([...quarter.slice(0, 2), { role: "user", content: "open payroll" }], "open payroll"), "");
// No question before it: nothing added.
assert.equal(questionPending([{ role: "assistant", content: "Opened Payroll." }, { role: "user", content: "what are the options" }], "what are the options"), "");

// ── Vendor invoices can be counted and listed (their own page, not Purchase Orders) ──
assert.equal(DATA_ENTITIES.vendor_invoices.table, "vendor_invoices");
assert.equal(DATA_ENTITIES.vendor_invoices.statusCol, "status");
assert.equal(DATA_ENTITIES.vendor_invoices.softDelete, true, "deleted bills are not counted");
assert.equal(getEntity("supplier bills")?.key, "vendor_invoices");
assert.equal(getEntity("vendor invoices")?.routes.manpower?.list, "/manpower/suppliers/vendor-invoices");
for (const name of ["countRecords", "listRecords"]) {
  const tool: any = (AGENT_TOOLS as any[]).find((t) => t.function?.name === name);
  assert.ok(tool.function.parameters.properties.entity.enum.includes("vendor_invoices"), name);
}

// ── The route and the rules ──
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
assert.ok(route.includes(`const choiceYes = yesTo || pending?.status === "awaiting_approval" ? "" : yesToChoice(messages, String(latestUserText));`));
assert.ok(route.includes('const askedBefore = choiceYes || yesTo || pending?.status === "awaiting_approval" ? "" : questionPending(messages, String(latestUserText));'));
assert.ok(route.includes("choiceYes ? yesToChoiceMessage(choiceYes)\n              : askedBefore ? afterQuestionMessage(String(latestUserText), askedBefore)\n              : asSaid ? String(latestUserText)\n              : newMessageNote(String(latestUserText)),"));
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /"what are the options\?"[^\n]*answered in words[^\n]*Q1, Q2, Q3 or Q4[^\n]*Call no tool that fills, saves or opens/);
assert.match(guidance, /pending vendor invoices are on Vendor Invoices, not Purchase Orders/);

console.log("ai-agent-choice-yes: ok");
