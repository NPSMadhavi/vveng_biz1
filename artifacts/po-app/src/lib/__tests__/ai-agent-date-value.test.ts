/** Date fields. Run: npx tsx src/lib/__tests__/veda-date-value.test.ts */
import assert from "node:assert/strict";
import { dateFieldFormat, formatDateForField, parseDateText, readDateField } from "../ai-agent-date-value.ts";

const now = new Date(2026, 6, 10); // 10 July 2026
const want = "2026-07-20";
for (const s of [
  "2026-07-20", "2026-07-20T00:00:00Z", "2026/07/20", "20-07-2026", "20/07/2026", "20.07.2026", "20/7/26",
  "20 July 2026", "20th July 2026", "20th of July, 2026", "July 20, 2026", "July 20th 2026", "20-Jul-2026",
  "20 jul 26", "Jul 20", "20 July", "2026 July 20",
  "twentieth July twenty twenty six", "the twentieth of july two thousand twenty six",
  "twenty July two thousand and twenty six", "July twenty, twenty twenty six", "on 20 July 2026",
]) assert.equal(parseDateText(s, now), want, s);
assert.equal(parseDateText("twenty first of march twenty twenty seven", now), "2027-03-21");
assert.equal(parseDateText("today", now), "2026-07-10");
assert.equal(parseDateText("tomorrow", now), "2026-07-11");
assert.equal(parseDateText("yesterday", now), "2026-07-09");
assert.equal(parseDateText(new Date(2026, 6, 20), now), want, "a Date in local time, not shifted by UTC");
// DD/MM (Singapore), never MM/DD; impossible dates and non-dates are refused.
assert.equal(parseDateText("05/07/2026", now), "2026-07-05");
for (const s of ["31/02/2026", "32 July 2026", "Dell", "John", "", "5000", "July"]) assert.equal(parseDateText(s, now), null, s);

// The field's own format: native date input → ISO; text inputs follow their placeholder.
assert.equal(dateFieldFormat({ type: "date" }), "iso");
assert.equal(dateFieldFormat({ type: "text", placeholder: "DD-MM-YYYY" }), "dd-mm-yyyy");
assert.equal(dateFieldFormat({ type: "text", placeholder: "dd/mm/yyyy" }), "dd/mm/yyyy");
assert.equal(dateFieldFormat({ type: "text", placeholder: "YYYY-MM-DD" }), "iso");
assert.equal(formatDateForField(want, "iso"), "2026-07-20");
assert.equal(formatDateForField(want, "dd-mm-yyyy"), "20-07-2026");
assert.equal(formatDateForField(want, "dd/mm/yyyy"), "20/07/2026");
assert.equal(formatDateForField(want, "mm/dd/yyyy"), "07/20/2026");
// Reading back to check the value stuck.
assert.equal(readDateField("20-07-2026", "dd-mm-yyyy"), want);
assert.equal(readDateField("07/20/2026", "mm/dd/yyyy"), want);
assert.equal(readDateField("", "iso"), null);
console.log("veda-date-value tests passed");

// ── What is written into each kind of date input ──
import { dateValueForInput, fieldValueKept } from "../ai-agent-date-value.ts";
const nativeDate = { type: "date" };
for (const said of ["20 July 2026", "20-07-2026", "20/07/2026", "2026-07-20", "twentieth July twenty twenty six"]) {
  assert.equal(dateValueForInput(nativeDate, said, now), "2026-07-20", `<input type="date"> ← ${said}`);
}
assert.equal(dateValueForInput({ type: "datetime-local" }, "20 July 2026", now), "2026-07-20T00:00");
assert.equal(dateValueForInput({ type: "text", placeholder: "DD-MM-YYYY" }, "20 July 2026", now), "20-07-2026");
assert.equal(dateValueForInput({ type: "text", placeholder: "DD/MM/YYYY" }, "2026-07-20", now), "20/07/2026");
assert.equal(dateValueForInput({ type: "text", placeholder: "Manufacturer" }, "Dell", now), "Dell", "not a date field: unchanged");
assert.equal(dateValueForInput(nativeDate, "Dell", now), "Dell", "not a date: left for the check to refuse");

// The value stuck? A native date input the browser refused reads back empty.
assert.equal(fieldValueKept({ type: "date" }, "2026-07-20", "2026-07-20"), true);
assert.equal(fieldValueKept({ type: "date" }, "2026-07-20", ""), false, "refused by the browser");
assert.equal(fieldValueKept({ type: "date" }, "20 July 2026", ""), false);
assert.equal(fieldValueKept({ type: "text", placeholder: "DD-MM-YYYY", dateField: true }, "20-07-2026", "20/07/2026"), true, "same date, mask reformatted");
assert.equal(fieldValueKept({ type: "text", placeholder: "DD-MM-YYYY", dateField: true }, "20-07-2026", "21-07-2026"), false);
assert.equal(fieldValueKept({ type: "text" }, "Dell", "Dell"), true);
assert.equal(fieldValueKept({ type: "text" }, "Dell", ""), false);
console.log("veda-date-value input tests passed");
