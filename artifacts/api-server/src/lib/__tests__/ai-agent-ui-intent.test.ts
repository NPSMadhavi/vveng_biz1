import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { classifyIntent } from "../ai-agent-agent-route.ts";
import {
  isUiApplyToApp,
  isUiDesignRequest,
  isUiPreviewApply,
  isUiThemeRequest,
} from "../ai-agent-ui-intent.ts";
import { buildPreviewSource, handleUiDesignTurn, resolvePreviewDraftPath, validatePreviewSource } from "../ai-agent-ui-sandbox.ts";

assert.equal(isUiDesignRequest("Create a modern inventory dashboard."), true);
assert.equal(isUiDesignRequest("Create a customer registration form"), true);
assert.equal(isUiDesignRequest("Add a search field to this table"), true);
assert.equal(isUiDesignRequest("Make this page more professional"), true);
assert.equal(isUiDesignRequest("Change this dashboard to dark mode"), true);
assert.equal(isUiThemeRequest("Change this dashboard to dark mode"), true);

assert.equal(isUiDesignRequest("Create asset"), false);
assert.equal(isUiDesignRequest("Create invoice"), false);
assert.equal(isUiDesignRequest("Open the fixed assets page"), false);
assert.equal(isUiDesignRequest("Open the inventory module and search for this SKU"), false);

assert.equal(isUiPreviewApply("apply"), true);
assert.equal(isUiPreviewApply("yes, apply"), true);
assert.equal(isUiPreviewApply("show the preview"), true);
assert.equal(isUiPreviewApply("apply payment"), false);
assert.equal(isUiPreviewApply("apply the credit"), false);
assert.equal(isUiPreviewApply("apply to app"), false);
assert.equal(isUiApplyToApp("apply to app"), true);
assert.equal(isUiApplyToApp("please apply to the app"), true);
assert.equal(isUiApplyToApp("apply"), false);

assert.equal(classifyIntent("Create a modern inventory dashboard"), "ui_design");
assert.equal(classifyIntent("Create invoice"), "navigate");
assert.equal(classifyIntent("Open the fixed assets page"), "navigate");

const dashboard = buildPreviewSource("Create a modern inventory dashboard");
assert.equal(validatePreviewSource(dashboard), null);
assert.match(dashboard, /export default function VedaPreviewDraft/);
assert.match(dashboard, /Search/);
assert.doesNotMatch(dashboard, /#[0-9a-fA-F]{3,8}/);

const form = buildPreviewSource("Create a customer registration form");
assert.equal(validatePreviewSource(form), null);
assert.match(form, /This preview does not save records/);

assert.equal(validatePreviewSource(`${dashboard}\nconst x = "#fff";`), "color literals are not allowed");
assert.equal(validatePreviewSource(`${dashboard}\nfetch("/api")`), "network calls are not allowed");

const draftPath = resolvePreviewDraftPath();
const original = readFileSync(draftPath, "utf8");
try {
  const proposed = await handleUiDesignTurn({ text: "Create a modern inventory dashboard", companyId: 1, userId: 1 });
  assert.equal(proposed.handled, true);
  assert.match(proposed.spoken, /Say apply/);
  const themed = await handleUiDesignTurn({ text: "Change this dashboard to dark mode", companyId: 1, userId: 1 });
  assert.equal(themed.navigatePath, undefined);
  assert.match(themed.spoken, /won't change theme/);
  const applied = await handleUiDesignTurn({ text: "apply", companyId: 1, userId: 1 });
  assert.equal(applied.navigatePath, "/ai-agent-preview");
  const written = readFileSync(draftPath, "utf8");
  assert.equal(validatePreviewSource(written), null);
  assert.match(written, /inventory dashboard/i);
} finally {
  writeFileSync(draftPath, original);
}

console.log("ai-agent-ui-intent tests passed");
