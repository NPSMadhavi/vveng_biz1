import fs from "fs";
import path from "path";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const pdfPath =
  "c:/Users/USER/.cursor/projects/c-Users-USER-OneDrive-Netopsys-Projects-Biz1-sg-payroll/attachments/f9ba3546-df1d-42e9-8b81-23bb6c116369/Payslip_SHEIK_UMAR_SATHIQUE_E0598_AL_JAHIR_BISTRO_PTE_LTD_November_2026.pdf";
const outPng =
  "c:/Users/USER/.cursor/projects/c-Users-USER-OneDrive-Netopsys-Projects-Biz1-sg-payroll/assets/ref-payslip-render.png";

const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
const data = new Uint8Array(fs.readFileSync(pdfPath));
const pdf = await pdfjsLib.getDocument({ data, useSystemFonts: true }).promise;
const page = await pdf.getPage(1);
const viewport = page.getViewport({ scale: 2 });
console.log("PAGE_SIZE", viewport.width, viewport.height);

const textContent = await page.getTextContent();
const items = [];
for (const t of textContent.items) {
  if (!t.str || !String(t.str).trim()) continue;
  items.push({
    str: t.str,
    x: +t.transform[4].toFixed(2),
    y: +t.transform[5].toFixed(2),
    w: +(t.width || 0).toFixed(2),
    h: +(t.height || t.transform[0] || 0).toFixed(2),
  });
}
items.sort((a, b) => b.y - a.y || a.x - b.x);
console.log("---TEXT---");
for (const it of items) console.log(JSON.stringify(it));

const ops = await page.getOperatorList();
console.log("OPS_COUNT", ops.fnArray.length);

// Render with canvas via pure js node-canvas if available, else skip
try {
  const { createCanvas } = await import("canvas");
  const canvas = createCanvas(viewport.width, viewport.height);
  const ctx = canvas.getContext("2d");
  await page.render({ canvasContext: ctx, viewport }).promise;
  fs.writeFileSync(outPng, canvas.toBuffer("image/png"));
  console.log("PNG", outPng, fs.statSync(outPng).size);
} catch (e) {
  console.log("canvas render skip:", e.message);
}

// Also dump pdfmake source from git if any
console.log("done");
