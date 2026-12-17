/** Offline regression check. Pass the captured control CSV as the first argument.
 * Run with node --import tsx from po-app. Uses synthetic records only. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as XLSX from "xlsx";
import { normalizeControlText } from "../ai-agent-ui.ts";
import { pageActionLabels } from "../ai-agent-page-action.ts";
import * as employee from "../../operations-8june/lib/employee-export.ts";
import * as license from "../../operations-8june/lib/license-export.ts";
import * as payroll from "../../operations-8june/lib/excel-utils.ts";

if (process.argv[2]) {
  const book = XLSX.read(fs.readFileSync(process.argv[2]), {
    type: "buffer",
    raw: true,
  });
  const pages = XLSX.utils.sheet_to_json<Record<string, string>>(
    book.Sheets[book.SheetNames[0]],
  );
  const report = pages.map((p) => {
    const labels = (p.Controls || "").split(" | ").filter(Boolean);
    const keys = labels.map(normalizeControlText);
    return {
      route: p.Route,
      rendered: p.RenderedPath,
      labels: labels.length,
      unique: keys.filter(
        (key, i) =>
          key && keys.indexOf(key) === i && keys.lastIndexOf(key) === i,
      ).length,
      actions: pageActionLabels(labels).length,
    };
  });
  console.log(
    "Label replay",
    report.length,
    "routes",
    report.reduce((a, p) => a + p.labels, 0),
    "labels",
    report.reduce((a, p) => a + p.unique, 0),
    "unique within route",
    report.reduce((a, p) => a + p.actions, 0),
    "action labels",
  );
  console.log(
    "Redirects or empty captures",
    report
      .filter((p) => p.route !== p.rendered || !p.labels)
      .map((p) => p.route),
  );
}

const out = fs.mkdtempSync(path.join(os.tmpdir(), "veda-qa-"));
const cwd = process.cwd();
try {
  process.chdir(out);
  const example = {
    name: "QA Example",
    employeeId: "QA123",
    type: "software",
    seats: 2,
  };
  const rows = [
    {
      employee: example.name,
      department: "QA",
      designation: "Tester",
      payrollPeriod: "January",
      baseSalary: "100",
      annualSalary: "1200",
      cpfRateEmployee: "0",
      cpfAmountEmployee: "0",
      cpfRateEmployer: "0",
      cpfAmountEmployer: "0",
    },
  ];
  employee.exportEmployeesToExcel([example]);
  employee.exportEmployeesToPdf([example]);
  license.exportLicensesToExcel([example as any]);
  license.exportLicensesToPdf([example as any]);
  payroll.exportPayrollTableToExcel(rows);
  payroll.exportPayrollTableToPdf(rows);
  const files = fs.readdirSync(out);
  assert.equal(files.filter((f) => f.endsWith(".pdf")).length, 3);
  assert.equal(files.filter((f) => f.endsWith(".xlsx")).length, 3);
  let imported = false;
  for (const file of files) {
    const data = fs.readFileSync(file);
    if (file.endsWith(".pdf")) {
      assert.equal(data.subarray(0, 5).toString(), "%PDF-");
      assert.ok(data.toString("latin1").trimEnd().endsWith("%%EOF"));
    } else {
      const wb = XLSX.read(data);
      assert.ok(
        XLSX.utils
          .sheet_to_csv(wb.Sheets[wb.SheetNames[0]])
          .includes(example.name),
      );
      if (/employee/i.test(file)) {
        const result = await employee.parseEmployeeImportExcel(
          new File([new Uint8Array(data)], file),
        );
        assert.equal(result[0].name, example.name);
        imported = true;
      }
    }
  }
  assert.ok(imported);
  console.log("Six file exports and employee Excel round trip passed", out);
} finally {
  process.chdir(cwd);
}
