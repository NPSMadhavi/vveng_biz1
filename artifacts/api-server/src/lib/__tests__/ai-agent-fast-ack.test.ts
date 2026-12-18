import assert from "node:assert/strict";
import { recordUiAck, waitForSaveAck, awaitUiAck } from "../ai-agent-ui-ack.ts";
import { sanitizeScreen } from "../ai-agent-screen-check.ts";
const scope = { companyId: 1, userId: 1, sessionId: "speed-check" };
const at = Date.now();
const saved = {
  ...scope,
  action: "screen",
  after: "form_action",
  ok: true,
  at,
  actionId: "save-1",
  screen: sanitizeScreen({
    path: "/test",
    saveCheck: { saved: true, via: "closed" },
  }),
};
assert.ok(saved.screen?.saveCheck);
const result = waitForSaveAck(scope, "save-1", at, 500);
recordUiAck({ ...saved, sessionId: "other" });
recordUiAck({ ...saved, after: "fill_form" });
recordUiAck({ ...saved, actionId: "previous" });
recordUiAck({ ...saved, at: at - 1 });
recordUiAck(saved);
assert.equal(await result, saved);
recordUiAck({ ...saved, actionId: "next" });
assert.equal(await waitForSaveAck(scope, "save-1", at, 10), saved);
assert.equal(await waitForSaveAck(scope, "unrelated", at, 10), null);
const rejected = {
  ...saved,
  actionId: "refused",
  screen: sanitizeScreen({
    path: "/edit",
    saveCheck: { saved: false, blockers: ["Required"] },
  }),
};
recordUiAck(rejected);
assert.equal(
  (await waitForSaveAck(scope, "refused", at, 50))?.screen?.saveCheck?.saved,
  false,
);
assert.equal(await awaitUiAck(scope, "missing", { timeoutMs: 5 }), null);
const legacy = { ...saved, actionId: undefined };
recordUiAck(legacy);
assert.equal(await waitForSaveAck(scope, "legacy", at, 10), legacy);
console.log("Correlated, failed, missing and legacy save reports checked");
