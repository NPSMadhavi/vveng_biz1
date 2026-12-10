import { getBenchConfig, writeBenchmarkReports } from "./bench_common.mjs";
import { runLatencyBench } from "./bench_agent_latency.mjs";
import { runVoiceBench } from "./bench_agent_voice.mjs";
import { runToolsBench } from "./bench_agent_tools.mjs";
import { runAccuracyBench } from "./bench_agent_accuracy.mjs";
import { runConcurrencyBench } from "./bench_agent_concurrency.mjs";

async function main() {
  const argv = process.argv.slice(2);
  const cfg = getBenchConfig(argv);
  const allRows = [];
  const accuracySummary = {};
  const limitations = new Set();

  const lat = await runLatencyBench(argv);
  allRows.push(...lat.rows);

  const voice = await runVoiceBench(argv);
  allRows.push(...voice.rows);

  const tools = await runToolsBench(argv);
  allRows.push(...tools.rows);

  const acc = await runAccuracyBench(argv);
  allRows.push(...acc.rows);
  accuracySummary.passedCases = acc.passedCases;
  accuracySummary.totalCases = acc.totalCases;

  const conc = await runConcurrencyBench(argv);
  allRows.push(...conc.rows);

  const paths = writeBenchmarkReports("agent-all", cfg, {
    accuracy: accuracySummary,
    limitations: [...limitations],
  }, allRows);
  console.log("Combined Benchmark Report written:", paths);
}

main().catch((e) => { console.error(e); process.exit(1); });
