/**
 * Live eval against real agent. Logs in via VEDA_EVAL_EMAIL/PASSWORD or uses existing session file.
 * Never prints the cookie value.
 *
 * Env:
 *   VEDA_EVAL_BASE (default http://127.0.0.1:8080)
 *   VEDA_EVAL_EMAIL / VEDA_EVAL_PASSWORD — login to obtain cookie (not logged)
 *   VEDA_EVAL_COMPANY_ID
 *   VEDA_EVAL_COOKIE — optional; if set, used silently (never printed)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { B1_FIXTURES } from "../src/lib/__tests__/ai-agent-b1-eval/fixtures.ts";
import { B3_FIXTURES } from "../src/lib/__tests__/ai-agent-b1-eval/fixtures-b3.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
function loadEnv() {
  const out = {};
  for (const l of fs.readFileSync(path.join(__dirname, "../.env"), "utf8").split(/\r?\n/)) {
    if (!l || l.startsWith("#") || !l.includes("=")) continue;
    const i = l.indexOf("=");
    out[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"|"$/g, "");
  }
  return out;
}
const env = loadEnv();
const BASE = process.env.VEDA_EVAL_BASE || "http://127.0.0.1:8080";

async function obtainCookie() {
  if (process.env.VEDA_EVAL_COOKIE) return process.env.VEDA_EVAL_COOKIE;
  const email = process.env.VEDA_EVAL_EMAIL;
  const password = process.env.VEDA_EVAL_PASSWORD;
  if (!email || !password) {
    console.error("Set VEDA_EVAL_EMAIL + VEDA_EVAL_PASSWORD (or VEDA_EVAL_COOKIE). Cookie is never printed.");
    process.exit(2);
  }
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: email, password }),
  });
  if (!res.ok) {
    console.error(`Login failed HTTP ${res.status}`);
    process.exit(2);
  }
  const raw = res.headers.getSetCookie?.() || [];
  const joined = raw.map((c) => c.split(";")[0]).join("; ");
  if (!joined) {
    const sc = res.headers.get("set-cookie");
    if (!sc) {
      console.error("Login OK but no Set-Cookie");
      process.exit(2);
    }
    return sc.split(",").map((p) => p.split(";")[0].trim()).filter(Boolean).join("; ");
  }
  return joined;
}

const cookie = await obtainCookie();
const companyId = process.env.VEDA_EVAL_COMPANY_ID ? Number(process.env.VEDA_EVAL_COMPANY_ID) : undefined;
console.log(`LIVE eval base=${BASE} companyId=${companyId ?? "(session)"} cookie=***`);

/** Shared history so follow-up / focus fixtures see prior turns. */
const history = [];

async function askAgent(utterance) {
  const messages = [...history, { role: "user", content: utterance }];
  const res = await fetch(`${BASE}/api/agent/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      Accept: "text/event-stream",
    },
    body: JSON.stringify({
      messages,
      selectedCompanyId: companyId,
      currentPath: "/dashboard",
      agentSessionId: "veda-live-eval",
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const raw = await res.text();
  let answer = "";
  const tools = [];
  let showPath = "";
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    try {
      const ev = JSON.parse(line.slice(6));
      if (ev.type === "tool_call" && ev.name) tools.push(ev.name);
      if (ev.type === "text" && ev.content) answer = ev.content;
      if (ev.type === "token" && ev.content) answer += ev.content;
      if (ev.type === "done" && ev.content) answer = ev.content || answer;
      if (ev.type === "answer" && ev.content) answer = ev.content;
      if (ev.type === "error" && ev.message) answer = ev.message;
      if (ev.type === "show" && ev.path) showPath = ev.path;
      if (ev.type === "navigate" && ev.path) showPath = ev.path;
    } catch { /* */ }
  }
  const trimmed = answer.trim();
  history.push({ role: "user", content: utterance });
  if (trimmed) history.push({ role: "assistant", content: trimmed });
  if (history.length > 24) history.splice(0, history.length - 24);
  return { answer: trimmed, tools, showPath };
}

function expectedTools(fix) {
  const a = fix.expect.action;
  if (a === "count") return ["countRecords"];
  if (a === "list") return ["listRecords", "searchRecords"];
  if (a === "search") return ["searchRecords", "getRecord"];
  if (a === "navigate") return ["navigateTo"];
  if (a === "open") return ["openRecord", "navigateTo"];
  if (a === "deny") return [];
  if (a === "metric") return ["queryMetric", "getFinancialStats"];
  if (a === "customer_ar") return ["getCustomerReceivables"];
  if (a === "timesheets") return [];
  if (a === "focus") return ["openRecord"];
  if (a === "ambiguous") return [];
  return [];
}

function passLive(fix, result) {
  const a = (result.answer || "").toLowerCase();
  const tools = result.tools || [];
  const exp = fix.expect;
  const want = expectedTools(fix);
  const path = result.showPath || "";
  if (exp.action === "deny") {
    return /don'?t have access|isn'?t enabled|can'?t open|denied|not enabled|hidden|inventory/i.test(result.answer || "");
  }
  if (exp.action === "timesheets") {
    return /aren'?t stored on the server|can'?t look them up/i.test(result.answer || "");
  }
  if (exp.action === "focus") {
    return want.some((t) => tools.includes(t))
      || Boolean(result.showPath)
      || /opening|opened|details/i.test(a);
  }
  if (exp.action === "ambiguous") {
    return /did you mean|which|sales order|purchase order/i.test(a);
  }
  if (exp.pathIncludes && path && !String(path).includes(String(exp.pathIncludes))) {
    return false;
  }
  if (exp.pathExcludes && path && String(path).includes(String(exp.pathExcludes))) {
    return false;
  }
  if (want.length && want.some((t) => tools.includes(t))) return true;
  if (exp.action === "count") return /\b\d+\b/.test(a);
  if (exp.action === "metric" || exp.action === "customer_ar") return /sgd|\d|owe|outstanding|receivable|income|expense|profit/i.test(a);
  if (exp.action === "navigate" || exp.action === "open" || exp.action === "focus") {
    return Boolean(path) || /opening|opened|navigat|here|showing/i.test(a);
  }
  if (exp.action === "search" || exp.action === "list") {
    return tools.some((t) => ["searchRecords", "listRecords", "getRecord", "countRecords"].includes(t)) || /found|here|list|match|\d+/i.test(a);
  }
  return Boolean(result.answer);
}

async function runSuite(name, fixtures) {
  console.log(`\n=== LIVE ${name} (${fixtures.length}) ===`);
  let passed = 0;
  const failures = [];
  for (const fix of fixtures) {
    try {
      const result = await askAgent(fix.utterance);
      const want = expectedTools(fix);
      if (passLive(fix, result)) {
        passed += 1;
        console.log(`  PASS ${fix.id} tools=[${result.tools.join(",")}]`);
      } else {
        failures.push({
          id: fix.id,
          expectedAction: fix.expect.action,
          expectedTools: want,
          gotTools: result.tools,
          answer: result.answer.slice(0, 160),
        });
        console.error(`  FAIL ${fix.id} expected=${fix.expect.action} wantTools=${want.join("|")} got=[${result.tools}] answer=${result.answer.slice(0, 100)}`);
      }
    } catch (err) {
      failures.push({ id: fix.id, error: err instanceof Error ? err.message : String(err) });
      console.error(`  FAIL ${fix.id}: ${err instanceof Error ? err.message : err}`);
    }
  }
  const total = fixtures.length;
  const rate = total ? Math.round((passed / total) * 1000) / 10 : 0;
  console.log(`LIVE ${name}: ${passed}/${total} (${rate}%)`);
  return { passed, total, failures };
}

const b1 = await runSuite("B1", B1_FIXTURES);
const b3 = await runSuite("B3", B3_FIXTURES);
const passed = b1.passed + b3.passed;
const total = b1.total + b3.total;
console.log(`\nLIVE TOTAL: ${passed}/${total} (${total ? Math.round((passed / total) * 1000) / 10 : 0}%)`);
if (b1.failures.length || b3.failures.length) {
  console.log("\nFailure detail:");
  for (const f of [...b1.failures, ...b3.failures]) {
    console.log(JSON.stringify(f));
  }
}
process.exit(passed === total ? 0 : 1);
