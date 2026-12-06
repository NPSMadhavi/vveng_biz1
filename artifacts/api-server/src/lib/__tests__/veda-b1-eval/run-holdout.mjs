/**
 * Holdout runner — reads plain-text questions from holdout/ (gitignored).
 * One utterance per line, or one .txt file = one question.
 * Live agent only.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOLDOUT = path.join(__dirname, "holdout");
const BASE = process.env.VEDA_EVAL_BASE || "http://127.0.0.1:3001";
const COOKIE = process.env.VEDA_EVAL_COOKIE || "";
const COMPANY_ID = process.env.VEDA_EVAL_COMPANY_ID ? Number(process.env.VEDA_EVAL_COMPANY_ID) : undefined;

if (!COOKIE) {
  console.error("VEDA_EVAL_COOKIE required");
  process.exit(2);
}

if (!fs.existsSync(HOLDOUT)) {
  fs.mkdirSync(HOLDOUT, { recursive: true });
  fs.writeFileSync(path.join(HOLDOUT, "README.txt"), "Drop .txt files here (not committed). One question per line.\n");
  console.log("Created empty holdout/. Add questions and re-run.");
  process.exit(0);
}

function loadQuestions() {
  const out = [];
  for (const name of fs.readdirSync(HOLDOUT)) {
    if (!name.endsWith(".txt") || name === "README.txt") continue;
    const body = fs.readFileSync(path.join(HOLDOUT, name), "utf8");
    for (const line of body.split(/\r?\n/)) {
      const q = line.trim();
      if (q && !q.startsWith("#")) out.push({ id: `${name}:${q.slice(0, 40)}`, utterance: q });
    }
  }
  return out;
}

async function askAgent(utterance) {
  const res = await fetch(`${BASE}/api/agent/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: COOKIE, Accept: "text/event-stream" },
    body: JSON.stringify({
      messages: [{ role: "user", content: utterance }],
      selectedCompanyId: COMPANY_ID,
      currentPath: "/dashboard",
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const raw = await res.text();
  let answer = "";
  const tools = [];
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    try {
      const ev = JSON.parse(line.slice(6));
      if (ev.type === "tool_call" && ev.name) tools.push(ev.name);
      if (ev.type === "token" && ev.content) answer += ev.content;
      if (ev.type === "done" && ev.content) answer = ev.content || answer;
      if (ev.type === "answer" && ev.content) answer = ev.content;
      if (ev.type === "error" && ev.message) answer = ev.message;
    } catch { /* */ }
  }
  return { answer: answer.trim(), tools };
}

const questions = loadQuestions();
if (!questions.length) {
  console.log("No holdout questions found in", HOLDOUT);
  process.exit(0);
}

console.log(`Holdout LIVE (${questions.length} questions)`);
for (const q of questions) {
  try {
    const r = await askAgent(q.utterance);
    console.log(`\nQ: ${q.utterance}`);
    console.log(`tools: [${r.tools.join(", ")}]`);
    console.log(`A: ${r.answer.slice(0, 400)}`);
  } catch (err) {
    console.error(`FAIL ${q.id}:`, err instanceof Error ? err.message : err);
  }
}
