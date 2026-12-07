/**
 * B1/B3 LIVE eval — posts fixtures to the real agent SSE endpoint (Qwen/tool path).
 * Reports pass rate separately from the mock registry eval.
 *
 * Requires: api-server running, VEDA_EVAL_COOKIE, optional VEDA_EVAL_COMPANY_ID / VEDA_EVAL_BASE
 */
import { B1_FIXTURES } from "./fixtures.ts";
import { B3_FIXTURES } from "./fixtures-b3.ts";

const BASE = process.env.VEDA_EVAL_BASE || "http://127.0.0.1:3001";
const COOKIE = process.env.VEDA_EVAL_COOKIE || "";
const COMPANY_ID = process.env.VEDA_EVAL_COMPANY_ID ? Number(process.env.VEDA_EVAL_COMPANY_ID) : undefined;

if (!COOKIE) {
  console.error("VEDA_EVAL_COOKIE is required for live eval (copy Cookie header from a logged-in session).");
  process.exit(2);
}

async function askAgent(utterance) {
  const res = await fetch(`${BASE}/api/agent/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: COOKIE,
      Accept: "text/event-stream",
    },
    body: JSON.stringify({
      messages: [{ role: "user", content: utterance }],
      selectedCompanyId: COMPANY_ID,
      currentPath: "/dashboard",
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  const raw = await res.text();
  const events = [];
  let answer = "";
  const tools = [];
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    try {
      const ev = JSON.parse(line.slice(6));
      events.push(ev);
      if (ev.type === "tool_call" && ev.name) tools.push(ev.name);
      if (ev.type === "token" && ev.content) answer += ev.content;
      if (ev.type === "done" && ev.content) answer = ev.content || answer;
      if (ev.type === "answer" && ev.content) answer = ev.content;
      if (ev.type === "error" && ev.message) answer = ev.message;
    } catch { /* ignore partial */ }
  }
  return { answer: answer.trim(), tools, events };
}

function passLive(fix, result) {
  const a = (result.answer || "").toLowerCase();
  const tools = result.tools || [];
  const exp = fix.expect;
  if (exp.action === "deny") {
    return /don'?t have access|isn'?t enabled|can'?t open|denied|not enabled/i.test(result.answer || "");
  }
  if (exp.action === "count") {
    return tools.includes("countRecords") || /\b\d+\b/.test(a);
  }
  if (exp.action === "list") {
    return tools.includes("listRecords") || tools.includes("searchRecords") || /list|found|showing/i.test(a);
  }
  if (exp.action === "search") {
    return tools.includes("searchRecords") || tools.includes("getRecord") || /found|match/i.test(a);
  }
  if (exp.action === "navigate") {
    return tools.includes("navigateTo") || /opening|opened|navigat/i.test(a);
  }
  if (exp.action === "open") {
    return tools.includes("openRecord") || tools.includes("navigateTo") || /opened|opening/i.test(a);
  }
  if (exp.action === "ambiguous") {
    return /did you mean|which|ambiguous|sales order|purchase order/i.test(a);
  }
  if (exp.action === "metric") {
    return tools.includes("queryMetric") || tools.includes("getFinancialStats") || /sgd|income|expense|profit|receivable/i.test(a);
  }
  if (exp.action === "customer_ar") {
    return tools.includes("getCustomerReceivables") || /owe|owing|receivable|sgd/i.test(a);
  }
  if (exp.action === "focus") {
    return tools.includes("openRecord") || /opened|opening|details/i.test(a);
  }
  if (exp.action === "timesheets") {
    return /aren'?t stored on the server|can'?t look them up/i.test(result.answer || "");
  }
  return Boolean(result.answer);
}

const suites = [
  { name: "B1", fixtures: B1_FIXTURES },
  { name: "B3", fixtures: B3_FIXTURES },
];

let grandPass = 0;
let grandFail = 0;

for (const suite of suites) {
  console.log(`\n=== LIVE ${suite.name} (${suite.fixtures.length} fixtures) ===`);
  let passed = 0;
  let failed = 0;
  const failures = [];
  for (const fix of suite.fixtures) {
    try {
      const result = await askAgent(fix.utterance);
      if (passLive(fix, result)) {
        passed += 1;
        console.log(`  PASS ${fix.id} tools=[${result.tools.join(",")}]`);
      } else {
        failed += 1;
        failures.push({ id: fix.id, answer: result.answer.slice(0, 160), tools: result.tools });
        console.error(`  FAIL ${fix.id}: tools=[${result.tools}] answer=${result.answer.slice(0, 120)}`);
      }
    } catch (err) {
      failed += 1;
      failures.push({ id: fix.id, error: err instanceof Error ? err.message : String(err) });
      console.error(`  FAIL ${fix.id}:`, err instanceof Error ? err.message : err);
    }
  }
  const total = passed + failed;
  const rate = total ? Math.round((passed / total) * 1000) / 10 : 0;
  console.log(`LIVE ${suite.name}: ${passed}/${total} passed (${rate}%)`);
  if (failures.length) console.log("Failures:", failures.map((f) => f.id).join(", "));
  grandPass += passed;
  grandFail += failed;
}

const gTotal = grandPass + grandFail;
console.log(`\nLIVE TOTAL: ${grandPass}/${gTotal} (${gTotal ? Math.round((grandPass / gTotal) * 1000) / 10 : 0}%)`);
process.exit(grandFail === 0 ? 0 : 1);
