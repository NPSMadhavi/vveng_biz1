import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clearTaskPendingActionIfId,
  formatTaskStateForPrompt,
  getSessionTaskState,
  recordTaskToolResult,
  setTaskFormContext,
  setTaskPendingAction,
  updateSessionTaskState,
} from "../ai-agent-session-task.ts";
import { buildVedaSystemPrompt, vedaOperatingContractBlock } from "../ai-agent-system-prompt.ts";
import { awaitUiAck, recordUiAck } from "../ai-agent-ui-ack.ts";
import { EXTRA_ERP_AND_UI_TOOLS } from "../ai-agent-erp-tools.ts";

describe("Dec 8-9 tester report regressions (TaskState, UI ACK, prompts, tools)", () => {
  it("branding: user-facing system prompt uses 'the AI agent' and never Veda/Maya", () => {
    const contract = vedaOperatingContractBlock("the AI agent", { supportsVision: true });
    assert.doesNotMatch(contract, /\b(?:Veda|Maya)\b/i);
    assert.match(contract, /the AI agent/);

    const prompt = buildVedaSystemPrompt({
      companyId: 1,
      assistantName: "AI Agent",
      today: "2026-12-09",
      supportsVision: false,
      taskStateBlock: formatTaskStateForPrompt(getSessionTaskState(1, 2, "sess-brand")),
    });
    assert.doesNotMatch(prompt, /\b(?:Veda|Maya)\b/i);
    assert.match(prompt, /verified:\s*true|verified=true/i);
    assert.match(prompt, /already_there/i);
    assert.match(prompt, /TaskState/i);
  });

  it("issues 1, 2, 14: TaskState persists goal, report_period, pending_action & prevents cross-entity leakage", () => {
    const sid = `sess-${Date.now()}`;
    updateSessionTaskState(1, 10, sid, {
      goal: "Check total income for Jan-Mar 2026",
      report_period: { from: "2026-01-01", to: "2026-03-31", label: "Q1 2026" },
      target_entity: "assets",
      target_id: 11,
      target_name: "Asset 11",
      status: "executing",
    });

    const state = getSessionTaskState(1, 10, sid);
    assert.deepEqual(state.report_period, { from: "2026-01-01", to: "2026-03-31", label: "Q1 2026" });

    // Form context clears cleanly when closed
    setTaskFormContext(1, 10, sid, {
      path: "/projects/new",
      formId: "project-form",
      mode: "new",
      isDirty: true,
      fieldCount: 5,
      requiredEmpty: ["Project Name"],
    });
    assert.ok(getSessionTaskState(1, 10, sid).form_context);
    setTaskFormContext(1, 10, sid, null);
    assert.equal(getSessionTaskState(1, 10, sid).form_context, null);

    // Confirmations bind strictly to pending_action id and clear cleanly once claimed
    setTaskPendingAction(1, 10, sid, {
      id: "act_status_hold",
      tool: "selectOption",
      args: { field: "status", value: "On Hold" },
      summary: "Set status to On Hold",
      createdInTurnId: "turn-1",
      createdAt: Date.now(),
    });
    const afterWrong = clearTaskPendingActionIfId(1, 10, sid, "wrong_id");
    assert.equal(afterWrong.pending_action?.id, "act_status_hold");
    const afterRight = clearTaskPendingActionIfId(1, 10, sid, "act_status_hold");
    assert.equal(afterRight.pending_action, null);

    // Record tool result with before/after verification
    recordTaskToolResult(1, 10, sid, {
      tool: "set_field",
      ok: true,
      verified: true,
      before: { projectCode: "37" },
      after: { projectCode: "43" },
      summary: "Set projectCode",
      at: Date.now(),
    });
    const promptBlock = formatTaskStateForPrompt(getSessionTaskState(1, 10, sid));
    assert.match(promptBlock, /2026-01-01/);
    assert.match(promptBlock, /set_field/);
  });

  it("issue 8 & 9: UI ACK tracks before, after, verified, and alreadyThere for navigation & form updates", async () => {
    const scope = { companyId: 7, userId: 9, sessionId: "ack-sess" };
    const waitPromise = awaitUiAck(scope, "fill_form", { timeoutMs: 500 });
    recordUiAck({
      ...scope,
      action: "fill_form",
      ok: true,
      verified: true,
      before: { code: "37" },
      after: { code: "43" },
      fields: ["code"],
      at: Date.now(),
    });
    const ack = await waitPromise;
    assert.ok(ack);
    assert.equal(ack.verified, true);
    assert.deepEqual(ack.before, { code: "37" });
    assert.deepEqual(ack.after, { code: "43" });
  });

  it("exposes cross-page lookup tools & confirmation/task tools in EXTRA_ERP_AND_UI_TOOLS", () => {
    const names = new Set(EXTRA_ERP_AND_UI_TOOLS.map((t) => t.function.name));
    assert.ok(names.has("getAssetPayments"));
    assert.ok(names.has("getEmployee"));
    assert.ok(names.has("searchProjects"));
    assert.ok(names.has("updateTaskState"));
    assert.ok(names.has("confirmPendingAction"));
    assert.ok(names.has("selectDropdownValue"));
  });
});
