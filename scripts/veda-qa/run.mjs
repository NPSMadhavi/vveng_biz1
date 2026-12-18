import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { decide, inventory, fingerprint } from "./gate.mjs";
import { publish } from "./report.mjs";

process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
const root = process.cwd();
const args = new Set(process.argv.slice(2));
const dir = "reports/veda-qa";
const start = new Date().toISOString();
const id = start.replace(/[:.]/g, "-");
const folder = path.resolve(dir, id);
fs.mkdirSync(folder, { recursive: true });
const config =
  process.env.VEDA_QA_PLAN ||
  (fs.existsSync("plan.veda-qa.local.json") ? "plan.veda-qa.local.json" : null);
const run = {
  id,
  start,
  version: fingerprint(),
  target: config ? path.basename(config) : "offline",
  checks: [],
  pages: inventory().map((route) => ({
    route,
    status: "BLOCKED",
    reason: "No live evidence",
    controls: 0,
  })),
};
const { checks } = run;
const jsdom =
  process.env.VEDA_JSDOM || path.join(os.tmpdir(), "veda-dom-check");
const api = "artifacts/api-server",
  web = "artifacts/po-app";
function test(name, cwd, files, extra = {}, gate, timeout = 90000) {
  const result = spawnSync(process.execPath, ["--import", "tsx", ...files], {
    cwd,
    encoding: "utf8",
    timeout,
    maxBuffer: 5e6,
    env: {
      ...process.env,
      ...(gate === "database"
        ? {}
        : { DATABASE_URL: "postgres://localhost:1/qa" }),
      ...(fs.existsSync(path.join(jsdom, "node_modules/jsdom"))
        ? { VEDA_JSDOM: jsdom }
        : {}),
      ...extra,
    },
  });
  const log = [result.stdout, result.stderr, result.error?.message]
    .filter(Boolean)
    .join("\n");
  const status = /test: skipped/i.test(log)
    ? "BLOCKED"
    : result.status === 0
      ? "PASS"
      : "FAIL";
  const file = "check-" + checks.length + ".txt";
  fs.writeFileSync(
    path.join(folder, file),
    log.replace(/(postgres(?:ql)?:\/\/)[^\s]+/gi, "$1[redacted]"),
  );
  checks.push({
    name,
    status,
    gate,
    detail:
      log.split(/\r?\n/).filter(Boolean).at(-1)?.slice(0, 140) || "No output",
    file,
  });
  console.log(status, name);
}
test("Release gate invariants", root, ["scripts/veda-qa/gate.test.mjs"]);
for (const name of [
  "license.dom",
  "journal-entry.dom",
  "output.dom",
  "unknown-form.dom",
  "listbox-options",
  "page-action",
  "page-action-any-page",
  "export-menu",
  "sample-import",
  "save-dialog-resume",
  "voice-engine",
  "voice-no-early-standby",
  "wake-standby",
]) {
  test(
    name,
    web,
    ["src/lib/__tests__/ai-agent-" + name + ".test.ts"],
    name === "license.dom"
      ? { VEDA_QA_PAYLOAD: path.join(folder, "synthetic.json") }
      : {},
  );
}
test("Voice commands", web, ["src/lib/__tests__/voice-controls.test.ts"]);
test("Response timing and save verification", api, [
  "--test",
  ...["quick-chat", "quick-read", "fast-ack", "sidebar-context", "memory-vectors", "screen-check"]
    .map(n => "src/lib/__tests__/ai-agent-" + n + ".test.ts"),
  "src/lib/ai-agent-prompt-fits.test.ts",
]);
test("Registry, form sessions and access", api, [
  "--test",
  ...["entity-registry", "form-session", "access-policy", "save-access"].map(
    (n) => "src/lib/__tests__/ai-agent-" + n + ".test.ts",
  ),
]);
test("Agent decision fixtures", api, [
  "src/lib/__tests__/ai-agent-agent-eval/run-eval.mjs",
]);
const capture = path.resolve("reports/veda-control-coverage.csv");
test("Excel and PDF round trip", web, [
  "src/lib/__tests__/agent-coverage-replay.ts",
  ...(fs.existsSync(capture) ? [capture] : []),
]);
if (args.has("--database") || args.has("--live"))
  test(
    "Transactional PostgreSQL verification",
    root,
    [
      "--env-file-if-exists=artifacts/api-server/.env",
      "scripts/veda-qa/database.mjs",
      path.join(folder, "synthetic.json"),
    ],
    {},
    "database",
  );
if (args.has("--services")) {
  test("Live speech round trip", root, [
    "--env-file=artifacts/api-server/.env",
    "scripts/veda-qa/speech.mjs",
  ]);
  test(
    "Live decisions with simulated tools",
    api,
    [
      "--env-file=.env",
      "src/lib/__tests__/ai-agent-agent-eval/run-eval-live-engine.mjs",
    ],
    {
      EVAL_ONLY:
        "create-purchase-order-opens-form,form-fills-all-given-values-at-once,data-question-on-form-page-reads",
    },
    "model",
    180000,
  );
}
if (args.has("--live")) {
  try {
    if (!config)
      throw Error("Set VEDA_QA_PLAN for a disposable test deployment");
    const { live } = await import("./live.mjs");
    await live(run, folder, JSON.parse(fs.readFileSync(config, "utf8")));
  } catch (e) {
    checks.push({
      name: "Live test setup",
      status: "BLOCKED",
      detail: e.message,
    });
  }
}
if (fingerprint() !== run.version)
  checks.push({
    name: "Source changed during checks",
    status: "BLOCKED",
    detail: "Rerun on a stable build",
  });
const historyFile = path.join(dir, "history.json");
const history = fs.existsSync(historyFile)
  ? JSON.parse(fs.readFileSync(historyFile, "utf8"))
  : [];
run.end = new Date().toISOString();
Object.assign(run, decide(run, history));
publish(run, folder, dir);
history.push({
  id,
  version: run.version,
  target: run.target,
  end: run.end,
  eligible: run.eligible,
  verdict: run.verdict,
});
fs.writeFileSync(historyFile, JSON.stringify(history, null, 2));
console.log(
  run.verdict,
  run.pages.length + " routes",
  path.resolve(dir, "index.html"),
);
if (
  run.verdict === "FAIL" ||
  (args.has("--strict") && run.verdict !== "PASS") ||
  checks.some((c) => c.status === "BLOCKED")
)
  process.exitCode = 1;
