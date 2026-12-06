import fs from "fs";

const pdfPath =
  "c:/Users/USER/.cursor/projects/c-Users-USER-OneDrive-Netopsys-Projects-Biz1-sg-payroll/attachments/f9ba3546-df1d-42e9-8b81-23bb6c116369/Payslip_SHEIK_UMAR_SATHIQUE_E0598_AL_JAHIR_BISTRO_PTE_LTD_November_2026.pdf";

const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
const data = new Uint8Array(fs.readFileSync(pdfPath));
const pdf = await pdfjsLib.getDocument({ data, useSystemFonts: true }).promise;
const page = await pdf.getPage(1);
const ops = await page.getOperatorList();
const { OPS } = pdfjsLib;

const boxes = [];
const segs = [];

for (let i = 0; i < ops.fnArray.length; i++) {
  if (ops.fnArray[i] !== OPS.constructPath) continue;
  const args = ops.argsArray[i];
  // args[0] = op flags, args[1] = path data array of typed-ish objects
  const pathData = args[1];
  if (!pathData || !pathData.length) continue;

  // Each item often: {0:type, 1:x, 2:y, 3:?, 4:x2, 5:y2} or rect
  for (const p of pathData) {
    if (!p) continue;
    const type = p[0] ?? p["0"];
    // OPS.rectangle = 22? From earlier constructPath [22,[null]...]
    // From sample type 20 seems line: x1,y1 -> x2,y2 via indices 1,2 and 4,5
    if (type === 20 || type === "20") {
      const x1 = +(p[1] ?? p["1"]).toFixed(2);
      const y1 = +(p[2] ?? p["2"]).toFixed(2);
      const x2 = +(p[4] ?? p["4"]).toFixed(2);
      const y2 = +(p[5] ?? p["5"]).toFixed(2);
      const dx = Math.abs(x2 - x1);
      const dy = Math.abs(y2 - y1);
      segs.push({
        x1,
        y1,
        x2,
        y2,
        orient: dx < 0.8 ? "V" : dy < 0.8 ? "H" : "D",
        len: +Math.max(dx, dy).toFixed(2),
      });
    }
  }

  // bounding box from args[2]
  const bb = args[2];
  if (bb) {
    const x1 = +(bb[0] ?? bb["0"]).toFixed(2);
    const y1 = +(bb[1] ?? bb["1"]).toFixed(2);
    const x2 = +(bb[2] ?? bb["2"]).toFixed(2);
    const y3 = +(bb[3] ?? bb["3"]).toFixed(2);
    boxes.push({ x1, y1, x2, y2: y3, w: +(x2 - x1).toFixed(2), h: +(y3 - y1).toFixed(2) });
  }
}

console.log("PAGE", page.view);
console.log("---H segs len>40---");
segs
  .filter((s) => s.orient === "H" && s.len > 40)
  .sort((a, b) => b.y1 - a.y1 || a.x1 - b.x1)
  .forEach((s) => console.log(JSON.stringify(s)));
console.log("---V segs len>15---");
segs
  .filter((s) => s.orient === "V" && s.len > 15)
  .sort((a, b) => a.x1 - b.x1 || b.y1 - a.y1)
  .forEach((s) => console.log(JSON.stringify(s)));
