import fs from "fs";

const pdfPath =
  "c:/Users/USER/.cursor/projects/c-Users-USER-OneDrive-Netopsys-Projects-Biz1-sg-payroll/attachments/f9ba3546-df1d-42e9-8b81-23bb6c116369/Payslip_SHEIK_UMAR_SATHIQUE_E0598_AL_JAHIR_BISTRO_PTE_LTD_November_2026.pdf";

const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
const data = new Uint8Array(fs.readFileSync(pdfPath));
const pdf = await pdfjsLib.getDocument({ data, useSystemFonts: true }).promise;
const page = await pdf.getPage(1);
const ops = await page.getOperatorList();
const { OPS } = pdfjsLib;

const lines = [];
const rects = [];
let cx = 0,
  cy = 0;
let path = [];

function flushPath(stroke, fill) {
  // ignore
}

for (let i = 0; i < ops.fnArray.length; i++) {
  const fn = ops.fnArray[i];
  const args = ops.argsArray[i];
  const name = Object.keys(OPS).find((k) => OPS[k] === fn) || String(fn);

  if (fn === OPS.moveTo) {
    path.push(["M", args[0], args[1]]);
    cx = args[0];
    cy = args[1];
  } else if (fn === OPS.lineTo) {
    path.push(["L", args[0], args[1]]);
    const x2 = args[0],
      y2 = args[1];
    const dx = Math.abs(x2 - cx),
      dy = Math.abs(y2 - cy);
    if (dx < 0.5 || dy < 0.5) {
      // axis-aligned
      lines.push({
        x1: +cx.toFixed(2),
        y1: +cy.toFixed(2),
        x2: +x2.toFixed(2),
        y2: +y2.toFixed(2),
        orient: dx < 0.5 ? "V" : "H",
        len: +(Math.max(dx, dy)).toFixed(2),
      });
    }
    cx = x2;
    cy = y2;
  } else if (fn === OPS.rectangle) {
    rects.push({
      x: +args[0].toFixed(2),
      y: +args[1].toFixed(2),
      w: +args[2].toFixed(2),
      h: +args[3].toFixed(2),
    });
  } else if (fn === OPS.stroke || fn === OPS.closeStroke || fn === OPS.fillStroke) {
    path = [];
  } else if (fn === OPS.endPath || fn === OPS.fill || fn === OPS.eoFill) {
    path = [];
  }
}

console.log("---H LINES (long)---");
lines
  .filter((l) => l.orient === "H" && l.len > 50)
  .sort((a, b) => b.y1 - a.y1)
  .forEach((l) => console.log(JSON.stringify(l)));

console.log("---V LINES (long)---");
lines
  .filter((l) => l.orient === "V" && l.len > 20)
  .sort((a, b) => a.x1 - b.x1 || b.y1 - a.y1)
  .forEach((l) => console.log(JSON.stringify(l)));

console.log("---RECTS---");
rects
  .sort((a, b) => b.y - a.y || a.x - b.x)
  .forEach((r) => console.log(JSON.stringify(r)));
