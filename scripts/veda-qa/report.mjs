import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

const escape = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function publish(run, folder, dir) {
  const { checks, pages, verdict, missing, streak, version } = run;
  const covered = pages.filter((p) => p.status === "PASS").length;
  const passed = checks.filter((c) => c.status === "PASS").length;
  const stats = [
    ["Live routes", covered + " / " + pages.length],
    ["Checks passed", passed + " / " + checks.length],
    ["Live tasks", run.total ? run.success + " / " + run.total : "Unmeasured"],
    ["Clean runs", streak + " / 3"],
  ];
  const sheets = {
    Summary: [
      ["Veda QA", verdict],
      ["Build", version],
      ["UTC", run.start],
      ...stats,
      ["Missing", missing.join(", ")],
    ],
    Checks: [
      ["Check", "Status", "Details", "Evidence"],
      ...checks.map((c) => [c.name, c.status, c.detail, c.file]),
    ],
    Routes: [
      ["Route", "Status", "Details", "Controls"],
      ...pages.map((p) => [p.route, p.status, p.reason, p.controls]),
    ],
  };
  const wb = XLSX.utils.book_new();
  const doc = new jsPDF({ orientation: "landscape" });
  for (const [name, rows] of Object.entries(sheets)) {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet["!cols"] = [{ wch: 48 }, { wch: 30 }, { wch: 76 }, { wch: 24 }];
    XLSX.utils.book_append_sheet(wb, sheet, name);
    if (name !== "Summary") doc.addPage();
    doc.setFontSize(16);
    doc.text("Veda QA  /  " + name + "  /  " + verdict, 14, 16);
    (autoTable.default ?? autoTable)(doc, {
      startY: 22,
      head: [rows[0]],
      body: rows.slice(1),
      styles: { fontSize: 9 },
      headStyles: { fillColor: [16, 72, 85] },
    });
  }
  XLSX.writeFile(wb, path.join(folder, "report.xlsx"));
  doc.save(path.join(folder, "report.pdf"));
  fs.writeFileSync(
    path.join(folder, "result.json"),
    JSON.stringify(run, null, 2),
  );
  const row = (label, status, detail, file) =>
    `<tr><td>${escape(label)}</td><td><b class="${status}">${status}</b></td><td>${escape(detail)}</td><td>${file ? `<a href="${escape(file)}">Evidence</a>` : ""}</td></tr>`;
  const table = (title, body) =>
    `<section><h2>${title}</h2><table><thead><tr><th>Name</th><th>Result</th><th>Details</th><th>Log</th></tr></thead><tbody>${body}</tbody></table></section>`;
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Veda QA · ${verdict}</title>
 <style>body{background:#f2f6f7;color:#17323d;font:15px/1.5 system-ui;margin:0}main{max-width:1150px;margin:auto;padding:4vw}h1{font-size:clamp(26px,4vw,42px);letter-spacing:-1.5px;margin:8px 0}h2{font-size:19px}header,nav,.stats{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}article,section,select,input{border:1px solid #dae4e7;background:white;border-radius:12px;padding:16px}article{flex:1;min-width:150px}strong{display:block;font-size:24px}section{margin:18px 0;overflow:auto}a{color:#00696a;font-weight:600}b{padding:5px 9px;border-radius:6px;background:#fff0cc;color:#784800;font-size:12px}.FAIL{color:#a41924;background:#ffe0e1}.PASS{color:#075840;background:#ccf6e7}table{width:100%;border-collapse:collapse;text-align:left;font-size:14px}td,th{padding:11px;border-bottom:1px solid #edf1f2;overflow-wrap:anywhere}td:first-child{width:34%}td:nth-child(2){width:130px}small,th{color:#53727f}input,select{font:inherit;padding:10px}input{flex:1}nav{justify-content:start;margin:24px 0}</style>
 <main><small>VEDA &nbsp; / &nbsp; RELEASE QUALITY &nbsp; · &nbsp; ${run.start} &nbsp; · &nbsp; ${version.slice(0, 12)}</small>
 <header><h1>Agent certification <b class="${verdict}">${verdict}</b></h1><nav><a href="report.xlsx">Excel</a><a href="report.pdf">PDF</a><a href="result.json">JSON</a></nav></header>
 <div class="stats">${stats.map(([k, v]) => `<article>${k}<strong>${v}</strong></article>`).join("")}</div>
 <p>${missing.length ? "Missing live evidence for " + escape(missing.join(", ")) + "." : "All required evidence groups are present."} Only successful live scenarios count toward route coverage.</p>
 <nav><input id="q" placeholder="Search routes, checks or errors" aria-label="Search"><select id="filter" aria-label="Filter results"><option value="">All results</option><option>FAIL</option><option>BLOCKED</option><option>PASS</option></select></nav>
 ${table("Verification checks", checks.map((c) => row(c.name, c.status, c.detail, c.file)).join(""))}
 ${table("Route coverage", pages.map((p) => row(p.route, p.status, p.reason + " · " + p.controls + " controls", p.file)).join(""))}</main>
 <script>const q=document.querySelector("#q"),filter=document.querySelector("#filter");q.oninput=filter.onchange=()=>{for(const tr of document.querySelectorAll("tbody tr"))tr.hidden=!tr.textContent.toLowerCase().includes(q.value.toLowerCase())||!!filter.value&&tr.cells[1].textContent!==filter.value}</script></html>`;
  fs.writeFileSync(path.join(folder, "index.html"), html);
  fs.writeFileSync(
    path.join(dir, "index.html"),
    html.replace(
      "<meta charset",
      '<base href="./' + run.id + '/"><meta charset',
    ),
  );
}
