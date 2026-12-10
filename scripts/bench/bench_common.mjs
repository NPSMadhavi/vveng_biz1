import fs from "node:fs";
import path from "node:path";

export function redactSecrets(input) {
  let s = String(input ?? "");
  for (const keyName of ["VEDA_API_KEY", "AGENT_ENGINE_API_KEY", "AI_API_KEY", "DATABASE_URL", "SESSION_SECRET", "VEDA_EVAL_COOKIE"]) {
    const val = (process.env[keyName] || "").trim();
    if (val && val.length >= 6) s = s.split(val).join("[REDACTED]");
  }
  s = s.replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]");
  return s;
}

export function getBenchConfig(argv = process.argv.slice(2)) {
  const args = new Map();
  for (const raw of argv) {
    const m = raw.match(/^--([a-zA-Z0-9_-]+)(?:=(.*))?$/);
    if (m) args.set(m[1], m[2] ?? "true");
  }
  const gw = (process.env.VEDA_GATEWAY_URL || process.env.AI_API_URL || "").replace(/\/+$/, "");
  const gk = (process.env.VEDA_API_KEY || process.env.AI_API_KEY || "").trim();
  const eng = (process.env.AGENT_ENGINE_URL || "").replace(/\/+$/, "");
  const ek = (process.env.AGENT_ENGINE_API_KEY || "").trim();
  const model = (process.env.VEDA_LLM_MODEL || process.env.AI_MODEL || "").replace(/^"|"$/g, "").trim();
  const sttEngine = (process.env.VEDA_STT_ENGINE || "").replace(/^"|"$/g, "").trim() || "unconfigured";
  const defaultIter = Number(args.get("iterations") || process.env.VEDA_BENCHMARK_ITERATIONS || 10);
  const numCtx = Number(args.get("ctx") || process.env.VEDA_LLM_CONTEXT_LENGTH || 32768);
  const think = args.has("think")
    ? args.get("think") === "true"
    : ["1", "true", "yes"].includes(String(process.env.VEDA_LLM_THINK || process.env.AI_THINK || "").toLowerCase());
  const timeoutMs = Number(args.get("timeout") || process.env.VEDA_REQUEST_TIMEOUT_MS || 60000);
  const concurrency = Math.max(1, Math.min(4, Number(args.get("concurrency") || 2)));
  const outDir = path.resolve(process.cwd(), args.get("out") || "reports/ai-benchmarks");
  const scenario = args.get("scenario") || "all";

  return {
    gw,
    gk,
    eng,
    ek,
    model,
    sttEngine,
    iterations: Math.max(1, Math.min(200, Number.isFinite(defaultIter) ? defaultIter : 10)),
    numCtx: Math.max(2048, Math.min(131072, Number.isFinite(numCtx) ? numCtx : 32768)),
    think,
    timeoutMs: Math.max(5000, Math.min(300000, Number.isFinite(timeoutMs) ? timeoutMs : 60000)),
    concurrency,
    outDir,
    scenario,
    gatewayHeaders: {
      "Content-Type": "application/json",
      ...(gk ? { Authorization: `Bearer ${gk}`, "X-API-Key": gk } : {}),
    },
    engineHeaders: {
      "Content-Type": "application/json",
      ...(ek ? { Authorization: `Bearer ${ek}`, "X-API-Key": ek } : {}),
    },
  };
}

export function computeStats(name, samples, failures = [], extras = {}) {
  const ok = samples.map((s) => s.ms).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  const n = ok.length;
  const totalCount = n + failures.length;
  const mean = n ? ok.reduce((a, b) => a + b, 0) / n : null;
  const variance = n && mean != null ? ok.reduce((a, b) => a + (b - mean) ** 2, 0) / n : null;
  const pct = (q) => (n ? Number(ok[Math.min(n - 1, Math.floor((n - 1) * q))].toFixed(2)) : null);
  const totalCompTok = samples.reduce((a, s) => a + (s.completionTokens || 0), 0);
  const totalPromptTok = samples.reduce((a, s) => a + (s.promptTokens || 0), 0);
  const totalSec = samples.reduce((a, s) => a + s.ms, 0) / 1000;
  const timeouts = failures.filter((f) => String(f).includes("timeout")).length;
  const cancelled = failures.filter((f) => String(f).includes("abort") || String(f).includes("cancel")).length;

  return {
    name,
    sampleCount: totalCount,
    okCount: n,
    failCount: failures.length,
    timeoutCount: timeouts,
    cancelledCount: cancelled,
    errorRate: totalCount ? Number((failures.length / totalCount).toFixed(4)) : 0,
    minMs: n ? Number(ok[0].toFixed(2)) : null,
    medianMs: pct(0.5),
    meanMs: mean != null ? Number(mean.toFixed(2)) : null,
    p90Ms: pct(0.9),
    p95Ms: pct(0.95),
    p99Ms: n >= 20 ? pct(0.99) : null,
    maxMs: n ? Number(ok[n - 1].toFixed(2)) : null,
    stdDevMs: variance != null ? Number(Math.sqrt(variance).toFixed(2)) : null,
    avgPromptTokens: n && totalPromptTok > 0 ? Math.round(totalPromptTok / n) : null,
    avgCompletionTokens: n && totalCompTok > 0 ? Math.round(totalCompTok / n) : null,
    throughputTokPerSec: totalSec > 0 && totalCompTok > 0 ? Number((totalCompTok / totalSec).toFixed(2)) : null,
    toolCallCount: samples.reduce((a, s) => a + (s.toolCallsCount || 0), 0),
    modelRequestCount: samples.reduce((a, s) => a + (s.modelRequests || 0), 0),
    ttsRequestCount: samples.reduce((a, s) => a + (s.ttsRequests || 0), 0),
    failures: failures.slice(0, 10).map(redactSecrets),
    ...extras,
  };
}

export function loadAgentToolsForBench() {
  const agentSrc = fs.readFileSync(path.resolve(process.cwd(), "artifacts/api-server/src/routes/agent.ts"), "utf8");
  const lines = agentSrc.split(/\r?\n/);
  const navMatch = agentSrc.match(/const NAV_KEY_TO_PATH:[\s\S]*?=\s*\{([\s\S]*?)\};/);
  const navKeys = navMatch ? [...navMatch[1].matchAll(/^\s*([a-zA-Z0-9_]+)\s*:/gm)].map((m) => m[1]) : [];
  const baseIdx = lines.findIndex((l) => l.startsWith("const BASE_AGENT_TOOLS = ["));
  const endIdx = lines.findIndex((l, i) => i > baseIdx && l.startsWith("const AGENT_TOOLS = "));
  const baseBlock = lines.slice(baseIdx, endIdx).join("\n").replace(/\]\s*as\s*const\s*;?/g, "];");
  const NAV_KEY_TO_PATH = Object.fromEntries(navKeys.map((k) => [k, "/" + k]));
  const BASE_AGENT_TOOLS = new Function("NAV_KEY_TO_PATH", "NAV_ROUTE_KEYS", `${baseBlock}\nreturn BASE_AGENT_TOOLS;`)(NAV_KEY_TO_PATH, navKeys);
  const HIDDEN = new Set([
    "get_screen_state", "clickUiControl", "getFinancialStats", "getCompanySettings",
    "waitForPath", "assertVisible", "assertSelector",
    "searchCustomers", "searchVendors", "searchQuotations", "getQuotation", "searchStockItems", "getStockItem",
    "searchPurchaseOrders", "getPurchaseOrder", "searchInvoices", "getInvoice", "searchDeliveryOrders", "getDeliveryOrder",
    "searchVendorInvoices", "searchGRN", "searchEmployees", "getEmployee", "searchAssets", "getAsset", "searchProjects",
    "selectDropdownValue", "closePanel", "openDirectoryForm", "capturePageScreenshot",
  ]);
  return { BASE_AGENT_TOOLS, HIDDEN };
}

export function writeBenchmarkReports(suiteName, cfg, meta, rows) {
  fs.mkdirSync(cfg.outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const base = path.join(cfg.outDir, `${suiteName}-${stamp}`);
  const latestBase = path.join(cfg.outDir, `${suiteName}-latest`);

  const reportObj = {
    generatedAt: new Date().toISOString(),
    suite: suiteName,
    environment: {
      configuredModel: cfg.model || "(unconfigured)",
      sttEngine: cfg.sttEngine,
      ttsEngine: meta.ttsEngine || "configured_gateway",
      numCtx: cfg.numCtx,
      think: cfg.think,
      concurrency: cfg.concurrency,
      iterations: cfg.iterations,
      warmState: meta.warmState || "assumed_warm_not_restarted",
      hardwareNote: meta.hardwareNote || "Host telemetry reported via user/external diagnostics; API keys redacted",
      agentEngineReachable: Boolean(meta.agentEngineReachable),
    },
    accuracy: meta.accuracy || null,
    results: rows,
    limitations: meta.limitations || [],
  };

  const jsonStr = JSON.stringify(reportObj, null, 2);
  fs.writeFileSync(`${base}.json`, jsonStr, "utf8");
  fs.writeFileSync(`${latestBase}.json`, jsonStr, "utf8");

  const csvHeader = [
    "name", "sampleCount", "okCount", "failCount", "timeoutCount", "errorRate",
    "minMs", "medianMs", "meanMs", "p90Ms", "p95Ms", "p99Ms", "maxMs", "stdDevMs",
    "avgPromptTokens", "avgCompletionTokens", "throughputTokPerSec", "toolCallCount", "ttsRequestCount",
  ].join(",");
  const csvLines = [csvHeader, ...rows.map((r) => [
    JSON.stringify(r.name), r.sampleCount, r.okCount, r.failCount, r.timeoutCount, r.errorRate,
    r.minMs ?? "", r.medianMs ?? "", r.meanMs ?? "", r.p90Ms ?? "", r.p95Ms ?? "", r.p99Ms ?? "", r.maxMs ?? "", r.stdDevMs ?? "",
    r.avgPromptTokens ?? "", r.avgCompletionTokens ?? "", r.throughputTokPerSec ?? "", r.toolCallCount ?? 0, r.ttsRequestCount ?? 0,
  ].join(","))];
  fs.writeFileSync(`${base}.csv`, csvLines.join("\n"), "utf8");
  fs.writeFileSync(`${latestBase}.csv`, csvLines.join("\n"), "utf8");

  const md = [
    `# AI Benchmark Report — ${suiteName}`,
    "",
    `- **Generated**: ${reportObj.generatedAt}`,
    `- **Configured Model**: \`${reportObj.environment.configuredModel}\``,
    `- **STT Engine**: \`${reportObj.environment.sttEngine}\``,
    `- **Context (` + "`num_ctx`" + `)**: ${reportObj.environment.numCtx}`,
    `- **Thinking Mode**: ${reportObj.environment.think}`,
    `- **Concurrency**: ${reportObj.environment.concurrency}`,
    `- **Agent Engine Reachable**: ${reportObj.environment.agentEngineReachable}`,
    "",
    "| Scenario | Samples (OK/Total) | Timeouts | Min ms | Median ms | P90 ms | P95 ms | Max ms | Tok/s | Tools |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...rows.map((r) =>
      `| ${r.name} | ${r.okCount}/${r.sampleCount} | ${r.timeoutCount} | ${r.minMs ?? "—"} | ${r.medianMs ?? "—"} | ${r.p90Ms ?? "—"} | ${r.p95Ms ?? "—"} | ${r.maxMs ?? "—"} | ${r.throughputTokPerSec ?? "—"} | ${r.toolCallCount ?? 0} |`,
    ),
  ];
  if (meta.accuracy) {
    md.push("", "## Accuracy Summary", "", "```json", JSON.stringify(meta.accuracy, null, 2), "```");
  }
  if (meta.limitations?.length) {
    md.push("", "## Limitations", "", ...meta.limitations.map((l) => `- ${l}`));
  }
  const mdStr = md.join("\n");
  fs.writeFileSync(`${base}.md`, mdStr, "utf8");
  fs.writeFileSync(`${latestBase}.md`, mdStr, "utf8");
  return { json: `${base}.json`, csv: `${base}.csv`, md: `${base}.md` };
}
