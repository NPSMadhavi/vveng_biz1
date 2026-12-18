// LIVE decision eval against the Agent Engine (the real model), with the same system prompt,
// per-turn context and tool list the chat route sends. Tools are mocked: nothing is executed,
// the eval only checks what the model decides to do from noisy speech and the screen.
//
//   DATABASE_URL=postgres://x:x@127.0.0.1:1/x node --import tsx \
//     src/lib/__tests__/ai-agent-agent-eval/run-eval-live-engine.mjs
// Needs AGENT_ENGINE_URL and AGENT_ENGINE_API_KEY (read from src/.env when present).
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.resolve(here, "../../../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { createAgentRun, continueAgentRun } = await import("../../agent-engine-client.ts");
const { buildVedaGrounding, buildVedaLiveContextBlock } = await import("../../ai-agent-system-prompt.ts");
const { readVedaTextConfig } = await import("../../ai-agent-config.ts");
const { AGENT_TOOLS } = await import("../../ai-agent-catalog.ts");
const { brainTools } = await import("../../ai-agent-brain.ts");
const { LIVE_DECISION_CASES } = await import("./fixtures-live.ts");
const { TESTER_CASES } = await import("./fixtures-tester.ts");
// EVAL_SET=live | tester picks one set; the default runs both.
const SET = (process.env.EVAL_SET || "").trim();
const ALL_CASES = SET === "tester" ? TESTER_CASES : SET === "live" ? LIVE_DECISION_CASES : [...LIVE_DECISION_CASES, ...TESTER_CASES];

const systemPrompt = [buildVedaGrounding({ assistantName: "Veda" }), readVedaTextConfig("engine-guidance.md")]
  .filter(Boolean).join("\n\n");
const tools = brainTools(AGENT_TOOLS);
// Use the same routing information as the chat endpoint. Without it the model
// must guess addresses that the real application supplies on every turn.
const web = path.resolve(here, "../../../../../po-app/src/lib");
const { pathToFileURL } = await import("node:url");
await import(pathToFileURL(path.join(web, "__tests__/support/page-catalog-register.mjs")).href);
const { catalogForServer, CATALOG_PAGES } = await import(pathToFileURL(path.join(web,"ai-agent-page-catalog.ts")).href);
const { enginePagesPrompt, sanitizePageCatalog } = await import("../../ai-agent-page-catalog.ts");
const pages = sanitizePageCatalog(catalogForServer(CATALOG_PAGES,null));
if (!pages.length) throw Error("No app pages found");

function contextFor(c) {
  const live = buildVedaLiveContextBlock({
    companyId: 1, assistantName: "Veda", userRole: "admin", currentPath: c.path,
    openForm: c.form ? { openForm: c.path, fields: c.form, isDirty: false } : null,
    screenContext: null, today: "2026-12-09", timezone: "Asia/Singapore",
  });
  const formLine = c.form ? `Open form: ${c.path} (dirty: false). Fields: ${JSON.stringify(c.form)}` : "";
  return [enginePagesPrompt(pages), live, formLine, ...(c.context || [])].filter(Boolean).join("\n\n");
}

/** Run one case: follow the model's tool calls with mocked results until it answers or asks. */
async function runCase(c) {
  // The engine treats a repeated request_id as a retry and returns the earlier run: keep them unique.
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  // ms: engine time per round, the first call then each tool-result resume (shown with EVAL_TIMING=1).
  const trace = { calls: [], text: "", status: "", ms: [] };
  let t0 = Date.now();
  let view = await createAgentRun({
    owner: "eval", message: c.utterance, systemPrompt, context: contextFor(c),
    history: c.history || [], sessionId: `eval-${c.id}-${stamp}`, requestId: `eval-${c.id}-${stamp}`,
    tools, timeoutMs: 120_000,
  });
  trace.ms.push(Date.now() - t0);
  if (process.env.EVAL_TIMING) console.log('Initial engine response', c.id, trace.ms[0], 'ms', view.status);
  for (let round = 0; round < 6 && view.status === "awaiting_tool_execution"; round++) {
    const results = [];
    for (const call of view.tool_calls || []) {
      trace.calls.push({ name: call.name, args: call.arguments || {} });
      // Unlisted searches find nothing; other unlisted tools succeed.
      const mock = c.mock?.[call.name] ?? (/^(search|find|list|get)/.test(call.name) ? { ok: true, results: [] } : { ok: true });
      results.push({ id: call.id, ok: mock.ok !== false, content: mock });
    }
    t0 = Date.now();
    view = await continueAgentRun(view.run_id, {
      owner: "eval", pendingId: String(view.pending_id), toolResults: results, requestId: `eval-${c.id}-${stamp}-${round}`,
      timeoutMs: 120_000,
    });
    trace.ms.push(Date.now() - t0);
  }
  trace.usage = view.usage;
  for (const a of view.approval_for || []) trace.calls.push({ name: a.name, args: a.arguments || {}, approval: true });
  trace.status = view.status;
  trace.text = String(view.response || view.question || "").trim();
  return trace;
}

let passed = 0;
const rows = [];
// EVAL_ONLY=id1,id2 runs just those cases.
const only = (process.env.EVAL_ONLY || "").split(",").map((x) => x.trim()).filter(Boolean);
const CASES = only.length ? ALL_CASES.filter((c) => only.includes(c.id)) : ALL_CASES;
if (!CASES.length || only.some(id=>!CASES.some(c=>c.id===id))) throw Error("Missing live evaluation fixtures");
for (const c of CASES) {
  let trace;
  let ok = false;
  let why = "";
  try {
    trace = await runCase(c);
    const verdict = c.expect(trace);
    ok = verdict === true;
    why = ok ? "" : String(verdict || "expectation not met");
  } catch (e) {
    why = `error: ${e?.message || e}`;
  }
  if (ok) passed += 1;
  const calls = trace ? trace.calls.map((k) => `${k.name}${k.approval ? "(approval)" : ""} ${JSON.stringify(k.args)}`).join(" → ") : "";
  rows.push({ id: c.id, ok, why, calls, text: trace?.text || "" });
  if (process.env.EVAL_TIMING && trace) console.log(`TIME ${c.id} ms: ${trace.ms.join(" -> ")}${trace.usage ? `  usage: ${JSON.stringify(trace.usage)}` : ""}`);
  console.log(`${ok ? "PASS" : "FAIL"} ${c.id}`);
  console.log(`     said: ${JSON.stringify(c.utterance)} on ${c.path}`);
  console.log(`     tools: ${calls || "(none)"}`);
  console.log(`     reply: ${trace?.text || "(none)"}${why ? `\n     why: ${why}` : ""}`);
}
console.log(`\nlive decision eval: ${passed}/${CASES.length} passed`);
process.exit(passed === CASES.length ? 0 : 1);
