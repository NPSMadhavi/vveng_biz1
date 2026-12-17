import { AGENT_TOOLS as EXTRA_ERP_AND_UI_TOOLS } from "../../artifacts/api-server/src/lib/ai-agent-catalog.ts";
import { buildVedaSystemPrompt } from "../../artifacts/api-server/src/lib/ai-agent-system-prompt.ts";
import { computeStats, getBenchConfig, loadAgentToolsForBench, writeBenchmarkReports } from "./bench_common.mjs";

export async function runToolsBench(argv = process.argv.slice(2)) {
  const cfg = getBenchConfig(argv);
  if (!cfg.gw || !cfg.model) throw new Error("VEDA_GATEWAY_URL and VEDA_LLM_MODEL must be set.");

  const { BASE_AGENT_TOOLS, HIDDEN } = loadAgentToolsForBench();
  const allowedTools = [...BASE_AGENT_TOOLS, ...EXTRA_ERP_AND_UI_TOOLS].filter((t) => !HIDDEN.has(t.function.name));

  const sys = buildVedaSystemPrompt({
    companyId: 1,
    companyName: "Benchmark Test Co",
    companyCurrency: "SGD",
    currentPath: "/dashboard",
    pageTitle: "Dashboard",
    today: "2026-12-10",
    supportsVision: false,
  });

  const singleScenarios = [
    { prompt: "Go to payroll", expectedTool: "navigateTo" },
    { prompt: "Search for customer Apex Engineering", expectedTool: "searchRecords" },
    { prompt: "How much is our total income for this year?", expectedTool: "queryMetric" },
    { prompt: "Check which fields are on this screen", expectedTool: "readScreen" },
    { prompt: "Create a customer named Harbor Marine with email accounts@harbormarine.sg", expectedTool: "createCustomer" },
  ];

  const singleOk = [];
  const singleFail = [];
  let matchedTool = 0;

  for (let i = 0; i < cfg.iterations; i++) {
    const sc = singleScenarios[i % singleScenarios.length];
    const t0 = performance.now();
    try {
      const r = await fetch(`${cfg.gw}/api/v1/chat`, {
        method: "POST",
        headers: cfg.gatewayHeaders,
        body: JSON.stringify({
          model: cfg.model,
          think: cfg.think,
          num_ctx: cfg.numCtx,
          messages: [{ role: "system", content: sys }, { role: "user", content: sc.prompt }],
          tools: allowedTools,
        }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      const raw = await r.text();
      const ms = performance.now() - t0;
      if (!r.ok) {
        singleFail.push(`HTTP ${r.status}`);
        continue;
      }
      const d = JSON.parse(raw);
      const calls = Array.isArray(d?.tool_calls) ? d.tool_calls : [];
      const firstTool = calls[0]?.function?.name || "";
      if (firstTool === sc.expectedTool || (sc.expectedTool === "createCustomer" && firstTool === "openForm")) {
        matchedTool += 1;
      }
      singleOk.push({
        ms,
        promptTokens: d?.usage?.prompt_tokens ?? 0,
        completionTokens: d?.usage?.completion_tokens ?? 0,
        modelRequests: 1,
        toolCallsCount: calls.length,
      });
    } catch (e) {
      singleFail.push(e?.name === "TimeoutError" ? `timeout_${cfg.timeoutMs}ms` : String(e?.message || "err"));
    }
  }

  // Multi-turn tool-history benchmark (3 turns back-to-back with real tool_calls + tool response replay)
  const multiOk = [];
  const multiFail = [];
  let multiPasses = 0;
  const multiRuns = Math.min(cfg.iterations, 6);
  for (let i = 0; i < multiRuns; i++) {
    const t0 = performance.now();
    try {
      const messages = [
        { role: "system", content: sys },
        { role: "user", content: "Open projects" },
        { role: "assistant", content: null, tool_calls: [{ id: "m1", type: "function", function: { name: "navigateTo", arguments: { key: "projects" } } }] },
        { role: "tool", tool_call_id: "m1", name: "navigateTo", content: JSON.stringify({ ok: true, verified: true, after: "/projects/organizations-sites" }) },
        { role: "assistant", content: "Opened Projects." },
        { role: "user", content: i % 2 === 0 ? "Now open employees" : "Now check outstanding receivables for Acme Tech" },
      ];
      const r = await fetch(`${cfg.gw}/api/v1/chat`, {
        method: "POST",
        headers: cfg.gatewayHeaders,
        body: JSON.stringify({ model: cfg.model, think: cfg.think, num_ctx: cfg.numCtx, messages, tools: allowedTools }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      const raw = await r.text();
      const ms = performance.now() - t0;
      if (!r.ok) { multiFail.push(`HTTP ${r.status}`); continue; }
      const d = JSON.parse(raw);
      const calls = Array.isArray(d?.tool_calls) ? d.tool_calls : [];
      if (calls.length > 0) multiPasses += 1;
      multiOk.push({
        ms,
        promptTokens: d?.usage?.prompt_tokens ?? 0,
        completionTokens: d?.usage?.completion_tokens ?? 0,
        modelRequests: 1,
        toolCallsCount: calls.length,
      });
    } catch (e) {
      multiFail.push(e?.name === "TimeoutError" ? `timeout_${cfg.timeoutMs}ms` : String(e?.message || "err"));
    }
  }

  const rows = [
    computeStats("tools_single_step_selection", singleOk, singleFail, { expectedToolMatchCount: matchedTool }),
    computeStats("tools_multi_turn_follow_up", multiOk, multiFail, { toolEmittedCount: multiPasses }),
  ];

  const paths = writeBenchmarkReports("agent-tools", cfg, {
    accuracy: {
      singleStepSelectionRate: singleOk.length ? Number((matchedTool / singleOk.length).toFixed(3)) : 0,
      multiTurnToolEmissionRate: multiOk.length ? Number((multiPasses / multiOk.length).toFixed(3)) : 0,
      activeToolSchemaCount: allowedTools.length,
    },
  }, rows);
  console.log("Tools Benchmark written:", paths);
  return { rows, paths };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}`) {
  runToolsBench().catch((e) => { console.error(e); process.exit(1); });
}
