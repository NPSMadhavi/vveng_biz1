import { computeStats, getBenchConfig, writeBenchmarkReports } from "./bench_common.mjs";

export async function runLatencyBench(argv = process.argv.slice(2)) {
  const cfg = getBenchConfig(argv);
  if (!cfg.gw || !cfg.model) {
    throw new Error("VEDA_GATEWAY_URL and VEDA_LLM_MODEL must be set in environment.");
  }

  // Probe Agent Engine availability (non-blocking)
  let agentEngineReachable = false;
  if (cfg.eng) {
    try {
      const r = await fetch(`${cfg.eng}/health`, { headers: cfg.engineHeaders, signal: AbortSignal.timeout(4000) });
      agentEngineReachable = r.ok;
    } catch {
      agentEngineReachable = false;
    }
  }

  const runGroup = async (name, bodyFn) => {
    const ok = [];
    const fail = [];
    for (let i = 0; i < cfg.iterations; i++) {
      const t0 = performance.now();
      try {
        const r = await fetch(`${cfg.gw}/api/v1/chat`, {
          method: "POST",
          headers: cfg.gatewayHeaders,
          body: JSON.stringify(bodyFn(i)),
          signal: AbortSignal.timeout(cfg.timeoutMs),
        });
        const raw = await r.text();
        const ms = performance.now() - t0;
        if (!r.ok) {
          fail.push(`HTTP ${r.status}`);
          continue;
        }
        const d = JSON.parse(raw);
        ok.push({
          ms,
          promptTokens: d?.usage?.prompt_tokens ?? 0,
          completionTokens: d?.usage?.completion_tokens ?? 0,
          modelRequests: 1,
          toolCallsCount: Array.isArray(d?.tool_calls) ? d.tool_calls.length : 0,
        });
      } catch (e) {
        fail.push(e?.name === "TimeoutError" ? `timeout_${cfg.timeoutMs}ms` : String(e?.message || "error"));
      }
    }
    return computeStats(name, ok, fail);
  };

  const rows = [];
  rows.push(await runGroup(`gateway_simple_chat_think_${cfg.think}_ctx_${cfg.numCtx}`, () => ({
    model: cfg.model,
    message: "Say hello in one concise sentence.",
    think: cfg.think,
    num_ctx: cfg.numCtx,
    max_tokens: 48,
  })));

  rows.push(await runGroup(`gateway_completeness_think_false_ctx_${cfg.numCtx}`, (i) => ({
    model: cfg.model,
    system_prompt: 'Reply ONLY JSON: {"complete":true} or {"complete":false}.',
    message: i % 2 === 0 ? 'Spoken transcript so far: "open payroll"' : 'Spoken transcript so far: "change project code to"',
    think: false,
    num_ctx: cfg.numCtx,
    max_tokens: 16,
  })));

  const bizUrl = (process.env.BIZONE_BENCH_URL || "").replace(/\/+$/, "");
  const bizCookie = process.env.VEDA_EVAL_COOKIE || "";
  if (bizUrl && bizCookie) {
    const ok = [];
    const fail = [];
    for (let i = 0; i < Math.min(cfg.iterations, 10); i++) {
      const t0 = performance.now();
      try {
        const r = await fetch(`${bizUrl}/api/agent/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: bizCookie },
          body: JSON.stringify({ messages: [{ role: "user", content: "Say hello briefly." }], currentPath: "/dashboard" }),
          signal: AbortSignal.timeout(cfg.timeoutMs),
        });
        await r.text();
        const ms = performance.now() - t0;
        if (r.ok) ok.push({ ms, modelRequests: 1 });
        else fail.push(`HTTP ${r.status}`);
      } catch (e) {
        fail.push(e?.name === "TimeoutError" ? `timeout_${cfg.timeoutMs}ms` : String(e?.message || "err"));
      }
    }
    rows.push(computeStats("bizone_api_agent_chat_e2e", ok, fail));
  }

  const paths = writeBenchmarkReports("agent-latency", cfg, {
    agentEngineReachable,
    limitations: [
      agentEngineReachable ? "" : "AGENT_ENGINE_URL unreachable; benchmarked active VEDA_GATEWAY_URL execution path.",
      !(bizUrl && bizCookie) ? "BIZONE_BENCH_URL + VEDA_EVAL_COOKIE not set; skipped HTTP /api/agent/chat layer." : "",
      "Gateway /api/v1/chat does not return Ollama internal nanosecond fields (load_duration/eval_duration).",
    ].filter(Boolean),
  }, rows);
  console.log("Latency Benchmark written:", paths);
  return { rows, paths };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}`) {
  runLatencyBench().catch((e) => { console.error(e); process.exit(1); });
}
