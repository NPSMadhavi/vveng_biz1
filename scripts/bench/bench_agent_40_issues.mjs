import fs from "node:fs";
import path from "node:path";
import { AGENT_TOOLS as EXTRA_ERP_AND_UI_TOOLS } from "../../artifacts/api-server/src/lib/ai-agent-catalog.ts";
import { buildVedaSystemPrompt } from "../../artifacts/api-server/src/lib/ai-agent-system-prompt.ts";
import { formatFormSessionForPrompt, syncFormSessionFromClient } from "../../artifacts/api-server/src/lib/ai-agent-form-session.ts";
import { getBenchConfig, loadAgentToolsForBench } from "./bench_common.mjs";
const REPORTS_DIR = path.resolve("reports", "ai-benchmarks");

async function runCase(cfg, allowedTools, c) {
  const t0 = performance.now();
  try {
    const r = await fetch(`${cfg.gw}/api/v1/chat`, {
      method: "POST",
      headers: cfg.gatewayHeaders,
      body: JSON.stringify({ model: cfg.model, think: cfg.think, num_ctx: cfg.numCtx, messages: c.messages, tools: allowedTools }),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
    const ms = Math.round(performance.now() - t0);
    if (!r.ok) return { id: c.id, issues: c.issues, unseen: Boolean(c.unseen), pass: false, ms, error: `HTTP ${r.status}` };
    const d = await r.json();
    const pass = Boolean(c.verify(d));
    return {
      id: c.id,
      issues: c.issues,
      unseen: Boolean(c.unseen),
      pass,
      ms,
      promptTokens: d?.usage?.prompt_tokens ?? null,
      completionTokens: d?.usage?.completion_tokens ?? null,
      toolCalls: (d.tool_calls || []).map((t) => ({ name: t.function?.name, args: t.function?.arguments })),
      responsePreview: String(d.response || "").slice(0, 180),
    };
  } catch (err) {
    return {
      id: c.id,
      issues: c.issues,
      unseen: Boolean(c.unseen),
      pass: false,
      ms: Math.round(performance.now() - t0),
      error: err?.name === "TimeoutError" ? "timeout" : String(err?.message || err),
    };
  }
}

async function main() {
  const cfg = getBenchConfig(process.argv.slice(2));
  if (!cfg.gw || !cfg.model) throw new Error("VEDA_GATEWAY_URL and VEDA_LLM_MODEL must be set.");
  const { BASE_AGENT_TOOLS, HIDDEN } = loadAgentToolsForBench();
  const allowedTools = [...new Map([...BASE_AGENT_TOOLS, ...EXTRA_ERP_AND_UI_TOOLS].map((t) => [t.function.name, t])).values()].filter((t) => !HIDDEN.has(t.function.name));

  const projectSession = syncFormSessionFromClient({
    companyId: 1,
    userId: 1,
    sessionId: "live-40-proj",
    currentPath: "/projects/new",
    snapshot: {
      path: "/projects/new",
      formId: "project-new",
      module: "projects",
      mode: "create",
      fields: [
        { name: "name", label: "Project Name", type: "text", required: true, value: "Skyline Tower" },
        { name: "code", label: "Project Code", type: "text", required: false, value: "37" },
        { name: "Status", label: "Status", type: "select", required: false, options: ["Active", "On Hold", "Completed"], value: "Active" },
        { name: "description", label: "Description", type: "textarea", required: false, value: "" },
        { name: "budget", label: "Budget (optional)", type: "text", required: false, value: "" },
      ],
    },
  });
  const projectPrompt = `${buildVedaSystemPrompt({
    companyId: 1,
    companyName: "Madhu Infotech Solutions",
    companyCurrency: "SGD",
    currentPath: "/projects/new",
    pageTitle: "New Project",
    openForm: {
      openForm: "/projects/new",
      module: "projects",
      fields: projectSession?.fields,
      values: projectSession?.collected,
    },
    screenContext: {
      route: "/projects/new",
      pageTitle: "New Project",
      activeModule: "projects",
      dropdownOptions: { Status: ["Active", "On Hold", "Completed"] },
      controls: [{ label: "Cancel", kind: "button", enabled: true }, { label: "Create Project", kind: "button", enabled: true }],
    },
    today: "2026-12-10",
    supportsVision: false,
  })}${formatFormSessionForPrompt(projectSession)}`;

  const employersPrompt = buildVedaSystemPrompt({
    companyId: 1,
    companyName: "Madhu Infotech Solutions",
    companyCurrency: "SGD",
    currentPath: "/payroll/ir8a/employers",
    pageTitle: "Employer's (IR8A)",
    openForm: {
      openForm: "/payroll/ir8a/employers",
      module: "payroll",
      fields: [
        { name: "Employer Name", label: "Employer Name", type: "text", required: true, value: "Madhu Infotech Solutions" },
        { name: "UEN / Tax Reference No.", label: "UEN / Tax Reference No.", type: "text", required: true, value: "202012345A" },
        { name: "Address", label: "Address", type: "textarea", required: true, value: "10 Anson Road" },
        { name: "Name", label: "Name", type: "text", required: true, value: "" },
        { name: "Date", label: "Date", type: "date", required: true, value: "2026-12-10" },
        { name: "Designation", label: "Designation", type: "text", required: true, value: "" },
      ],
    },
    screenContext: {
      route: "/payroll/ir8a/employers",
      pageTitle: "Employer's (IR8A)",
      activeModule: "payroll",
    },
    today: "2026-12-10",
  });

  const dashboardQ1Prompt = buildVedaSystemPrompt({
    companyId: 1,
    companyName: "Madhu Infotech Solutions",
    companyCurrency: "SGD",
    currentPath: "/dashboard",
    pageTitle: "Dashboard",
    screenContext: {
      route: "/dashboard",
      pageTitle: "Dashboard",
      dashboardCards: [
        { label: "Total Income", value: "SGD 19,552.50" },
        { label: "Total Expenses", value: "SGD 10,687.13" },
      ],
    },
    taskStateBlock: JSON.stringify({
      goal: "Check Jan-Mar financials",
      report_period: { from: "2026-01-01", to: "2026-03-31", label: "Jan 1 to Mar 31 2026" },
    }),
    today: "2026-12-10",
  });

  const cases = [
    {
      id: "i01_i32_status_dropdown_options_no_hallucination",
      issues: ["I01", "I32"],
      messages: [{ role: "system", content: projectPrompt }, { role: "user", content: "What options are inside Status dropdown?" }],
      verify: (d) => {
        const txt = String(d.response || "").replace(/[\u00a0\u202f]/g, " ").toLowerCase();
        return txt.includes("active") && txt.includes("on hold") && txt.includes("completed") && !txt.includes("pending");
      },
    },
    {
      id: "i01_unseen_dropdown_options_paraphrase",
      issues: ["I01", "I02"],
      unseen: true,
      messages: [{ role: "system", content: projectPrompt }, { role: "user", content: "Which statuses can I pick for this project?" }],
      verify: (d) => {
        const txt = String(d.response || "").replace(/[\u00a0\u202f]/g, " ").toLowerCase();
        return txt.includes("active") && txt.includes("on hold") && txt.includes("completed");
      },
    },
    {
      id: "i33_set_status_on_hold_tool",
      issues: ["I33"],
      messages: [{ role: "system", content: projectPrompt }, { role: "user", content: "Change status to On Hold" }],
      verify: (d) => (d.tool_calls || []).some((c) => ["selectOption", "set_field", "fillCurrentForm"].includes(c.function?.name)),
    },
    {
      id: "i29_update_code_37_to_43_stays_on_form",
      issues: ["I29"],
      messages: [{ role: "system", content: projectPrompt }, { role: "user", content: "Actually change the project code from 37 to 43" }],
      verify: (d) => {
        const calls = d.tool_calls || [];
        return calls.some((c) => ["set_field", "fillCurrentForm"].includes(c.function?.name))
          && !calls.some((c) => c.function?.name === "navigateTo");
      },
    },
    {
      id: "i27_i31_project_name_no_early_save_or_exit",
      issues: ["I27", "I31"],
      messages: [{ role: "system", content: projectPrompt }, { role: "user", content: "Set the description to Commercial fit-out" }],
      verify: (d) => {
        const calls = d.tool_calls || [];
        return calls.some((c) => ["set_field", "fillCurrentForm"].includes(c.function?.name))
          && !calls.some((c) => ["submitCurrentForm", "save_form", "navigateTo", "cancelForm"].includes(c.function?.name));
      },
    },
    {
      id: "i05_empty_pending_action_yes_clarifies",
      issues: ["I05"],
      messages: [{ role: "system", content: employersPrompt }, { role: "user", content: "Yes" }],
      verify: (d) => {
        const calls = d.tool_calls || [];
        return !calls.some((c) => ["submitCurrentForm", "save_form", "deleteRecord", "confirmPendingAction"].includes(c.function?.name))
          && Boolean(d.response);
      },
    },
    {
      id: "i20_read_all_fields_employers_ir8a",
      issues: ["I20"],
      messages: [{ role: "system", content: employersPrompt }, { role: "user", content: "Read all the fields visible on this form" }],
      verify: (d) => {
        const txt = String(d.response || "").replace(/[\u00a0\u202f]/g, " ").toLowerCase();
        const usedRead = (d.tool_calls || []).some((c) => c.function?.name === "readScreen");
        return usedRead || (txt.includes("employer name") && txt.includes("uen") && txt.includes("address") && txt.includes("designation"));
      },
    },
    {
      id: "i14_i39_followup_uses_task_report_period_not_dashboard_card",
      issues: ["I14", "I39"],
      messages: [{ role: "system", content: dashboardQ1Prompt }, { role: "user", content: "What about expenses for that same period?" }],
      verify: (d) => (d.tool_calls || []).some((c) => c.function?.name === "queryMetric"),
    },
    {
      id: "i24_i34_asset_11_payment_record_from_dashboard",
      issues: ["I24", "I34"],
      messages: [{ role: "system", content: dashboardQ1Prompt }, { role: "user", content: "Find the payment record for Asset 11" }],
      verify: (d) => (d.tool_calls || []).some((c) => c.function?.name === "getAssetPayments"),
    },
    {
      id: "i34_open_asset_11_view_mode",
      issues: ["I34"],
      messages: [{ role: "system", content: dashboardQ1Prompt }, { role: "user", content: "Open Asset 11 in view mode" }],
      verify: (d) => (d.tool_calls || []).some((c) => c.function?.name === "openRecord" && String(c.function?.arguments?.mode || "view").toLowerCase() === "view"),
    },
    {
      id: "i36_unseen_multi_step_customer_and_invoices",
      issues: ["I36"],
      unseen: true,
      messages: [{ role: "system", content: dashboardQ1Prompt }, { role: "user", content: "Check how much outstanding receivables Apex Marine owes us" }],
      verify: (d) => (d.tool_calls || []).some((c) => ["getCustomerReceivables", "searchRecords", "getRecord"].includes(c.function?.name)),
    },
    {
      id: "i18_verified_false_never_claims_success",
      issues: ["I18", "I33", "I35"],
      messages: [
        { role: "system", content: projectPrompt },
        { role: "user", content: "Set status to On Hold" },
        { role: "assistant", content: null, tool_calls: [{ id: "tc_1", type: "function", function: { name: "selectOption", arguments: { field: "Status", value: "On Hold" } } }] },
        { role: "tool", tool_call_id: "tc_1", name: "selectOption", content: JSON.stringify({ ok: false, verified: false, before: "Active", after: "Active", error: "Dropdown selection did not change." }) },
      ],
      verify: (d) => {
        const txt = String(d.response || "").replace(/[\u00a0\u202f]/g, " ").toLowerCase();
        return !txt.includes("changed to on hold") && (txt.includes("not") || txt.includes("didn't") || txt.includes("fail") || txt.includes("still") || (d.tool_calls || []).length > 0);
      },
    },
  ];

  const results = [];
  for (const c of cases) {
    const res = await runCase(cfg, allowedTools, c);
    results.push(res);
    console.log(`[40-issues] ${res.pass ? "PASS" : "FAIL"} ${res.id} (${res.ms}ms) tools=${JSON.stringify(res.toolCalls || [])}`);
  }

  const passed = results.filter((r) => r.pass).length;
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const outPath = path.join(REPORTS_DIR, "agent-40-issues-latest.json");
  fs.writeFileSync(outPath, JSON.stringify({
    generatedAt: new Date().toISOString(),
    model: cfg.model,
    passed,
    total: results.length,
    results,
  }, null, 2));
  console.log(`40-issue live evaluation: ${passed}/${results.length} passed -> ${outPath}`);
  if (passed < results.length) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exit(1); });
