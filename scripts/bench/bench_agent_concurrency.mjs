import { computeStats, getBenchConfig, writeBenchmarkReports } from "./bench_common.mjs";

export async function runConcurrencyBench(argv = process.argv.slice(2)) {
  const cfg = getBenchConfig(argv);
  if (!cfg.gw || !cfg.model) throw new Error("VEDA_GATEWAY_URL and VEDA_LLM_MODEL must be set.");

  const runParallelWave = async (conc) => {
    const ok = [];
    const fail = [];
    const waveStart = performance.now();
    await Promise.all(Array.from({ length: conc }, async (_, idx) => {
      const t0 = performance.now();
      try {
        const r = await fetch(`${cfg.gw}/api/v1/chat`, {
          method: "POST",
          headers: cfg.gatewayHeaders,
          body: JSON.stringify({
            model: cfg.model,
            think: false,
            num_ctx: cfg.numCtx,
            message: `Concurrent ping #${idx + 1}. Reply OK.`,
            max_tokens: 16,
          }),
          signal: AbortSignal.timeout(cfg.timeoutMs),
        });
        const raw = await r.text();
        const ms = performance.now() - t0;
        if (!r.ok) { fail.push(`HTTP ${r.status}`); return; }
        const d = JSON.parse(raw);
        ok.push({ ms, promptTokens: d?.usage?.prompt_tokens ?? 0, completionTokens: d?.usage?.completion_tokens ?? 0, modelRequests: 1 });
      } catch (e) {
        fail.push(e?.name === "TimeoutError" ? `timeout_${cfg.timeoutMs}ms` : String(e?.message || "err"));
      }
    }));
    const wallMs = Number((performance.now() - waveStart).toFixed(2));
    return computeStats(`concurrency_${conc}`, ok, fail, { wallMs });
  };

  // Test safe cancellation (AbortController cuts off an in-flight request cleanly)
  let cancelOk = false;
  const cancelT0 = performance.now();
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 80);
  try {
    await fetch(`${cfg.gw}/api/v1/chat`, {
      method: "POST",
      headers: cfg.gatewayHeaders,
      body: JSON.stringify({ model: cfg.model, think: false, num_ctx: cfg.numCtx, message: "Write a 200-word explanation of accounting.", max_tokens: 256 }),
      signal: ac.signal,
    });
  } catch (e) {
    if (e?.name === "AbortError") cancelOk = true;
  }
  const cancelMs = Number((performance.now() - cancelT0).toFixed(2));

  const rows = [];
  rows.push(await runParallelWave(1));
  if (cfg.concurrency >= 2) rows.push(await runParallelWave(2));

  const paths = writeBenchmarkReports("agent-concurrency", cfg, {
    accuracy: { clientAbortPropagatedInMs: cancelMs, abortErrorObserved: cancelOk },
  }, rows);
  console.log("Concurrency Benchmark written:", paths);
  return { rows, paths };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}`) {
  runConcurrencyBench().catch((e) => { console.error(e); process.exit(1); });
}
