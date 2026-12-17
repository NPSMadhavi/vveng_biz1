import assert from "node:assert/strict";
import {
  hasSampleImport,
  registerSampleImport,
  runPageAction,
  sampleImportNote,
} from "../ai-agent-page-action.ts";
import {
  EMPLOYEE_TEMPLATE_HEADERS,
  SAMPLE_EMPLOYEE_CSV,
  SAMPLE_EMPLOYEE_CSV_NAME,
  parseEmployeeImportExcel,
  sampleEmployeeCsvFile,
} from "../../operations-8june/lib/employee-export.ts";

// ── The built-in sample CSV ──────────────────────────────────────────────────
const lines = SAMPLE_EMPLOYEE_CSV.split("\n");
assert.equal(lines.length, 4, "header + 3 rows");
for (const h of lines[0].split(",")) assert.ok((EMPLOYEE_TEMPLATE_HEADERS as readonly string[]).includes(h), `template column: ${h}`);
const file = sampleEmployeeCsvFile();
assert.equal(file.name, SAMPLE_EMPLOYEE_CSV_NAME);
// Read by the same parser as an uploaded file.
const rows = await parseEmployeeImportExcel(file);
assert.equal(rows.length, 3);
assert.deepEqual(rows.map((r) => r.name), ["Alex Tan", "Mei Ling Wong", "Rahul Nair"]);
for (const r of rows) {
  assert.equal(r.employeeId, undefined, "blank ID: the company's numbering applies");
  assert.match(r.email, /@example\.com$/);
  assert.ok(r.department && r.designation && r.phone);
  assert.equal(r.status, "active");
  assert.ok(!Number.isNaN(new Date(r.joinDate).getTime()));
  assert.ok(Number(r.salary) > 0 && Number(r.annualSalary) === Number(r.salary) * 12);
}

// ── The assistant's sample import (pageAction import, source "sample") ─────
// No page with a sample: says so, opens nothing.
assert.equal(hasSampleImport(), false);
let r = await runPageAction("import", undefined, "sample");
assert.equal(r.ok, false);
assert.deepEqual(r.clicked, []);
assert.match(r.note, /no built-in sample/);

// The Employees page registers its loader: the preview fills, no file window.
let calls = 0;
const off = registerSampleImport(async () => { calls += 1; return { ok: true, rows: 3, label: "sample employee CSV" }; });
assert.equal(hasSampleImport(), true);
r = await runPageAction("import", undefined, "sample");
assert.equal(calls, 1);
assert.equal(r.ok, true);
assert.deepEqual(r.clicked, ["sample employee CSV"]);
const cancelled = new AbortController();
cancelled.abort();
await assert.rejects(runPageAction("import", undefined, "sample", undefined, undefined, cancelled.signal), { name: "AbortError" });
assert.equal(calls, 1);
assert.match(r.note, /3 rows/);
assert.match(r.note, /Import \(3\)/);
assert.match(r.note, /no file window/);
assert.match(r.note, /nothing is saved yet/);

// A loader that finds nothing, or throws: an honest failure.
const off2 = registerSampleImport(async () => ({ ok: false, rows: 0, label: "sample employee CSV" }));
assert.equal((await runPageAction("import", undefined, "sample")).ok, false);
off2();
off(); // stale unregister of an older handler is ignored safely
const off3 = registerSampleImport(async () => { throw new Error("boom"); });
r = await runPageAction("import", undefined, "sample");
assert.equal(r.ok, false);
assert.match(r.note, /could not be loaded/);
off3();
assert.equal(hasSampleImport(), false);

assert.match(sampleImportNote({ ok: false, rows: 0, label: "x", note: "custom" }), /custom/);

console.log("veda-sample-import tests passed");
