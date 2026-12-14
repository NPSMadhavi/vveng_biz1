/** Opening a tab inside a page by voice: "open AI assistant", "open settings email". */
import assert from "node:assert/strict";
import { leftoverAfterPage, matchSectionCommand } from "../ai-agent-page-sections.ts";

const tab = (said: string, opts?: Parameters<typeof matchSectionCommand>[1]) => matchSectionCommand(said, opts)?.href ?? null;

// The AI Assistant tab, however it is asked for.
for (const said of [
  "open AI assistant",
  "open ai assistant settings",
  "open settings ai assistant",
  "open settings AI Assistant.",
  "settings ai assistant",
  "AI assistant settings",
  "go to settings and open ai assistant",
  "navigate to the AI assistant tab in settings",
  "take me to voice settings",
  "open settings voice recording",
  "open wake word settings",
  "can you open the assistant settings please",
  "open voice assistant",
]) {
  assert.equal(tab(said), "/settings?tab=ai-assistant", said);
}
assert.equal(tab("open maya settings", { assistantNames: ["maya"] }), "/settings?tab=ai-assistant");

// Other Settings tabs.
assert.equal(tab("open settings email"), "/settings?tab=email");
assert.equal(tab("open email settings"), "/settings?tab=email");
assert.equal(tab("go to smtp settings"), "/settings?tab=email");
assert.equal(tab("open running numbers"), "/settings?tab=running-numbers");
assert.equal(tab("open tax settings"), "/settings?tab=tax");
assert.equal(tab("open gst settings"), "/settings?tab=tax");
assert.equal(tab("settings documents"), "/settings?tab=documents");
assert.equal(tab("open settings letters"), "/settings?tab=letters");
assert.equal(tab("open change password settings"), "/settings?tab=account");
assert.equal(tab("open settings companies", { isAdmin: true }), "/settings?tab=companies");
assert.equal(tab("open settings companies", { isAdmin: false }), null);

// Not a tab request: left to the other handlers.
for (const said of [
  "open settings", // the page itself
  "open assistant", // could mean the panel
  "open voice",
  "open email", // could mean the mail tool
  "open account",
  "open invoices",
  "tax", // a form answer
  "ai assistant", // no verb, no page name
  "open settings and change the gst rate to 8",
  "send an email to the customer",
  "what are the ai assistant settings",
]) {
  assert.equal(tab(said), null, said);
}

// Words after the page name.
assert.equal(leftoverAfterPage("open payroll processing history", ["Payroll Processing"]), "history");
assert.equal(leftoverAfterPage("open payroll processing", ["Payroll Processing"]), "");
assert.equal(leftoverAfterPage("go to the chart of accounts page", ["Chart of Accounts", "coa"]), "");
assert.equal(leftoverAfterPage("open fixed assets disposal report tab", ["Fixed Assets"]), "disposal report");

console.log("veda-page-sections tests passed");
