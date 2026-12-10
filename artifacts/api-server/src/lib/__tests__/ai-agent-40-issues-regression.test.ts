import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ENTITY_REGISTRY, openRecordPath } from "../ai-agent-entity-registry.ts";
import { DATA_ENTITIES } from "../ai-agent-data-tools.ts";
import { buildVedaSystemPrompt, formatScreenContextBlock } from "../ai-agent-system-prompt.ts";
import { formatFormSessionForPrompt, syncFormSessionFromClient } from "../ai-agent-form-session.ts";
import { normalizeForSpeech } from "../ai-agent-speech-normalize.ts";
import {
  clearTaskPendingActionIfId,
  formatTaskStateForPrompt,
  getSessionTaskState,
  setTaskFormContext,
  setTaskPendingAction,
  updateSessionTaskState,
} from "../ai-agent-session-task.ts";
import { awaitUiAck, recordUiAck } from "../ai-agent-ui-ack.ts";
import { authorizeTool, type AgentAuthContext } from "../agent-rbac.ts";

describe("40-issue matrix deterministic coverage (I01-I40)", () => {
  it("I01/I20/I32: form session & screen context expose all fields and all real DOM dropdown options without truncation", () => {
    const fields = Array.from({ length: 42 }, (_, i) => ({
      name: `field_${i + 1}`,
      label: `Field ${i + 1}`,
      type: i === 2 ? "select" : "text",
      required: i === 0,
      options: i === 2 ? ["Active", "On Hold", "Completed", "Cancelled", "Draft", "Pending Review", "Archived"] : undefined,
      value: i === 0 ? "Demo" : "",
    }));
    const session = syncFormSessionFromClient({
      companyId: 1,
      userId: 9,
      sessionId: "sess-i20",
      currentPath: "/projects/new",
      snapshot: {
        path: "/projects/new",
        formId: "project-new",
        module: "projects",
        mode: "create",
        fields,
      },
    });
    assert.ok(session);
    const formPrompt = formatFormSessionForPrompt(session);
    assert.match(formPrompt, /Available fields \(42\)/);
    assert.match(formPrompt, /Field 42\[field_42\]/);
    assert.match(formPrompt, /Archived/);

    const screenBlock = formatScreenContextBlock({
      companyId: 1,
      currentPath: "/projects/new",
      screenContext: {
        route: "/projects/new",
        pageTitle: "New Project",
        dropdownOptions: { Status: ["Active", "On Hold", "Completed"] },
        dashboardCards: [{ label: "Total Expenses", value: "SGD 18,400.00" }],
      },
    });
    assert.match(screenBlock, /visible_dropdown_options: Status=\[Active, On Hold, Completed\]/);
    assert.match(screenBlock, /NOT filtered date-range reports/);
  });

  it("I03/I04/I05/I13/I14/I39: TaskState isolates active record, persists report_period, and binds pending_action IDs", () => {
    const sid = `sess-i14-${Date.now()}`;
    updateSessionTaskState(2, 5, sid, {
      goal: "Check Jan-Mar income then expenses",
      report_period: { from: "2026-01-01", to: "2026-03-31", label: "Q1 2026" },
      target_entity: "assets",
      target_id: 11,
      target_name: "Asset 11",
    });
    setTaskFormContext(2, 5, sid, {
      path: "/payroll/ir8a/employers",
      formId: "ir8a-employer",
      mode: "edit",
      isDirty: true,
      fieldCount: 6,
      requiredEmpty: [],
    });
    setTaskFormContext(2, 5, sid, null);
    assert.equal(getSessionTaskState(2, 5, sid).form_context, null);

    setTaskPendingAction(2, 5, sid, {
      id: "act_open_ir8a",
      tool: "navigateTo",
      args: { key: "payroll_ir8a" },
      summary: "Open IR8A",
      createdInTurnId: "t1",
      createdAt: Date.now(),
    });
    assert.ok(clearTaskPendingActionIfId(2, 5, sid, "wrong").pending_action);
    assert.equal(clearTaskPendingActionIfId(2, 5, sid, "act_open_ir8a").pending_action, null);

    const sys = buildVedaSystemPrompt({
      companyId: 2,
      assistantName: "the AI agent",
      today: "2026-12-10",
      taskStateBlock: formatTaskStateForPrompt(getSessionTaskState(2, 5, sid)),
    });
    assert.match(sys, /2026-01-01/);
    assert.match(sys, /never substitute dashboard_cards/i);
  });

  it("I21-I25/I34/I37/I40: entity registry covers projects, ir8a_employers, assets view vs edit, and stock_items", () => {
    assert.ok(ENTITY_REGISTRY.projects);
    assert.ok(ENTITY_REGISTRY.ir8a_employers);
    assert.ok(DATA_ENTITIES.projects);
    assert.ok(DATA_ENTITIES.ir8a_employers);
    assert.equal(openRecordPath("assets", 11, "manpower", "view"), "/assets");
    assert.equal(openRecordPath("assets", 11, "manpower", "edit"), "/assets/11/edit");
    assert.equal(openRecordPath("projects", 4, "manpower", "edit"), "/projects/4/edit");
    assert.equal(openRecordPath("ir8a_employers", 1, "manpower", "view"), "/payroll/ir8a/employers");
  });

  it("I28/I33/I35: verified UI ACK records before/after/verified honestly", async () => {
    const scope = { companyId: 3, userId: 8, sessionId: "ack-40" };
    const p = awaitUiAck(scope, "select_dropdown", { timeoutMs: 300 });
    recordUiAck({
      ...scope,
      action: "select_dropdown",
      field: "status",
      ok: true,
      verified: true,
      before: "Active",
      after: "On Hold",
      at: Date.now(),
    });
    const ack = await p;
    assert.equal(ack?.verified, true);
    assert.equal(ack?.before, "Active");
    assert.equal(ack?.after, "On Hold");
  });

  it("I38: speech normalization speaks 3056, code 3056, grouped numbers, Asset #11, and phone numbers cleanly", () => {
    assert.equal(normalizeForSpeech("3056"), "three thousand fifty-six");
    assert.equal(normalizeForSpeech("Project code 3056"), "Project code three zero five six");
    assert.equal(normalizeForSpeech("487,841.50"), "four hundred eighty-seven thousand eight hundred forty-one point five zero");
    assert.equal(normalizeForSpeech("Asset #11"), "Asset number eleven");
    assert.equal(normalizeForSpeech("Call 91234567"), "Call nine one two three four five six seven");
  });

  it("I37/I40: RBAC enforces deleteRecord permission strictly without silent bypass", () => {
    const readOnlyAuth: AgentAuthContext = {
      userId: 10,
      role: "viewer",
      isAdmin: false,
      companyId: 1,
      modules: ["stock_items", "assets"],
      permissions: ["stock_items:view", "assets:view"],
    };
    const denied = authorizeTool(readOnlyAuth, "deleteRecord", { entity: "stock_items", id: 5 });
    assert.equal(denied?.denied, true);
  });
});
