import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";

export function inventory() {
  const file = "artifacts/po-app/src/App.tsx";
  const src = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const routes = new Set();
  function walk(el) {
    if (
      (ts.isJsxOpeningElement(el) || ts.isJsxSelfClosingElement(el)) &&
      el.tagName.getText() === "Route"
    ) {
      const path = el.attributes.properties.find(
        (p) => p.name?.getText() === "path",
      )?.initializer;
      if (path) {
        const value = ts.isJsxExpression(path) ? path.expression : path;
        if (!value || !ts.isStringLiteralLike(value))
          throw Error("Unresolved route " + path.getText());
        routes.add(value.text);
      }
    }
    ts.forEachChild(el, walk);
  }
  walk(src);
  if (!routes.size) throw Error("Route discovery failed");
  return [...routes].sort();
}

export function fingerprint() {
  const paths = execFileSync(
    "git",
    [
      "ls-files",
      "-co",
      "--exclude-standard",
      "-z",
      "--",
      "artifacts",
      "lib",
      "scripts",
      "packages",
      "package.json",
      "package-lock.json",
    ],
    { maxBuffer: 32e6, stdio: ["ignore", "pipe", "ignore"] },
  )
    .toString()
    .split("\0")
    .filter((p) => /\.(?:[cm]?[jt]sx?|json|css|sql|html|md)$/.test(p))
    .sort();
  const hash = createHash("sha256");
  for (const file of paths)
    hash
      .update(file + "\0")
      .update(createHash("sha256").update(readFileSync(file)).digest());
  return hash.digest("hex");
}

export function decide(run, history) {
  const { checks, pages } = run;
  const failures = checks.filter((c) => c.status === "FAIL");
  const complete = pages.length > 0 && pages.every((p) => p.status === "PASS");
  const tasks = checks.filter((c) => c.kind === "workflow");
  const success = tasks.filter((c) => c.status === "PASS").length;
  const required = [
    "database",
    "wrong-record",
    "permissions",
    "false-success",
    "voice-hour",
    "stop",
    "conversation",
    "new-page",
    "email",
    "print",
    "bulk-print",
    "excel",
    "pdf",
    "import",
    "create",
    "edit",
    "view",
    "search",
    "model",
  ];
  const missing = required.filter(
    (k) => !checks.some((c) => c.gate === k && c.status === "PASS"),
  );
  if (!complete) missing.push("route coverage");
  const failed =
    failures.some((c) => !tasks.includes(c) || c.critical !== false) ||
    (tasks.length > 0 && success / tasks.length < 0.99) ||
    pages.some((p) => p.status === "FAIL");
  const eligible =
    !failed &&
    complete &&
    tasks.length > 0 &&
    !missing.length &&
    !checks.some((c) => c.status === "BLOCKED");
  let streak = eligible ? 1 : 0;
  if (eligible)
    for (const prev of history.slice().reverse()) {
      if (
        !prev.eligible ||
        prev.version !== run.version ||
        prev.target !== run.target ||
        prev.end > run.start
      )
        break;
      streak++;
    }
  return {
    verdict: failed
      ? "FAIL"
      : !eligible
        ? "INCOMPLETE"
        : streak < 3
          ? "PENDING"
          : "PASS",
    eligible,
    streak,
    missing,
    success,
    total: tasks.length,
  };
}
