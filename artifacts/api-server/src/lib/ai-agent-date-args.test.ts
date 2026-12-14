/** Dates in form tool arguments. Run: npx tsx src/lib/veda-date-args.test.ts */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDateFieldName, normalizeDateArgs } from "./ai-agent-date-args.ts";

const now = new Date(2026, 6, 10);
const out = normalizeDateArgs({
  purchaseDate: "20 July 2026",
  joinDate: "20-07-2026",
  joining_date: "twentieth July twenty twenty six",
  invoiceDate: "20/07/2026",
  issueDate: "2026-07-20",
  dueDate: "tomorrow",
  manufacturer: "Dell",
  purchasePrice: "20",
  paymentTermsDays: "30",
  description: "20 July 2026 batch",
}, now);
assert.equal(out.purchaseDate, "2026-07-20");
assert.equal(out.joinDate, "2026-07-20");
assert.equal(out.joining_date, "2026-07-20");
assert.equal(out.invoiceDate, "2026-07-20");
assert.equal(out.issueDate, "2026-07-20");
assert.equal(out.dueDate, "2026-07-11");
// Not date fields, or not dates: untouched (the browser reports a wrong value back to the model).
assert.equal(out.manufacturer, "Dell");
assert.equal(out.purchasePrice, "20");
assert.equal(out.paymentTermsDays, "30");
assert.equal(out.description, "20 July 2026 batch");
assert.equal(normalizeDateArgs({ expiryDate: "next century" }).expiryDate, "next century");

for (const k of ["purchaseDate", "dateOfBirth", "dob", "validUntil", "expiryDate", "joinDate", "credit_note_date"]) assert.equal(isDateFieldName(k), true, k);
for (const k of ["purchasePrice", "paymentTermsDays", "dateFormat", "name", "manufacturer"]) assert.equal(isDateFieldName(k), false, k);

// The server and the browser read dates the same way: the two copies stay identical.
const here = path.dirname(fileURLToPath(import.meta.url));
const server = fs.readFileSync(path.join(here, "ai-agent-date-value.ts"), "utf8").replace(/\r\n/g, "\n");
const browser = fs.readFileSync(path.join(here, "../../../po-app/src/lib/ai-agent-date-value.ts"), "utf8").replace(/\r\n/g, "\n");
assert.equal(server, browser, "api-server and po-app ai-agent-date-value.ts differ: copy the po-app one over");
console.log("veda-date-args tests passed");
