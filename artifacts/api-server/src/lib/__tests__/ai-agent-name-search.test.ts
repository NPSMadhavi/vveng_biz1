import assert from "node:assert/strict";
import { fuzzyRankRecords, stripNameQueryFiller } from "../ai-agent-name-search.js";

const SAMPLE_EMPLOYEES = [
  { id: 1, employee_id: "EMP001", name: "Madhavi", department: "IT", designation: "Software Employee" },
  { id: 2, employee_id: "EMP002", name: "MADHAVI MLA", department: "Housekeeping", designation: "Staff" },
  { id: 3, employee_id: "EMP003", name: "Amirti Tanuja", department: "IT", designation: "Full stack developer" },
  { id: 4, employee_id: "EMP004", name: "Pavan Sahu", department: "Sales", designation: "Executive" },
  { id: 5, employee_id: "EMP005", name: "Shannu", department: "IT", designation: "Accounting" },
  { id: 6, employee_id: "EMP006", name: "divya", department: "General workers", designation: "Worker" },
  { id: 7, employee_id: "EMP007", name: "Madhu", department: "Admin", designation: "Clerk" },
];

const getEmpFields = (r: (typeof SAMPLE_EMPLOYEES)[number]) => ({
  name: r.name,
  extra: [r.employee_id, r.department, r.designation],
});

// 1. Filler stripping
assert.equal(stripNameQueryFiller("Can you see the Madhavi?"), "Madhavi");
assert.equal(stripNameQueryFiller("Is Pavan here?"), "Pavan");
assert.equal(stripNameQueryFiller("Who is Shannu?"), "Shannu");
assert.equal(stripNameQueryFiller("view the details of the madhavi employee"), "madhavi");
assert.equal(stripNameQueryFiller("Open Pavan Sahu's profile"), "Pavan Sahu");
assert.equal(stripNameQueryFiller("Show me information about divya"), "divya");
assert.equal(stripNameQueryFiller("Madhavi MLA details"), "Madhavi MLA");

// 2. "Can you see the Madhavi?" -> finds ONLY Madhavi & MADHAVI MLA (no divya or Madhu)
const madhaviRes = fuzzyRankRecords("Can you see the Madhavi?", SAMPLE_EMPLOYEES, getEmpFields);
assert.equal(madhaviRes.normalizedQuery, "Madhavi");
assert.equal(madhaviRes.matches.length, 2);
assert.ok(madhaviRes.matches.some((m) => m.row.name === "Madhavi"));
assert.ok(madhaviRes.matches.some((m) => m.row.name === "MADHAVI MLA"));
assert.ok(!madhaviRes.matches.some((m) => m.row.name === "divya" || m.row.name === "Madhu"));

// 3. "Amiti Tanuja" / "Amruta Tanuja" / "Tanuja Amirti" -> matches Amirti Tanuja
for (const variant of ["Amiti Tanuja", "Amruta Tanuja", "Tanuja Amirti"]) {
  const res = fuzzyRankRecords(variant, SAMPLE_EMPLOYEES, getEmpFields);
  assert.ok(res.matches.length > 0 && res.matches[0].row.name === "Amirti Tanuja", `Expected Amirti Tanuja for "${variant}"`);
}

// 4. "Is Pavan here?" -> finds Pavan Sahu
const pavanRes = fuzzyRankRecords("Is Pavan here?", SAMPLE_EMPLOYEES, getEmpFields);
assert.equal(pavanRes.matches[0]?.row.name, "Pavan Sahu");

// 5. "Who is Shannu?" -> finds Shannu
const shannuRes = fuzzyRankRecords("Who is Shannu?", SAMPLE_EMPLOYEES, getEmpFields);
assert.equal(shannuRes.matches[0]?.row.name, "Shannu");

// 6. Truly absent name -> 0 matches
const absentRes = fuzzyRankRecords("Zyxwvut Nonexistent", SAMPLE_EMPLOYEES, getEmpFields);
assert.equal(absentRes.totalMatches, 0);
assert.equal(absentRes.matches.length, 0);

console.log("ALL_VEDA_NAME_SEARCH_TESTS_PASSED");
