import assert from "node:assert/strict";
import {
  BUILTIN_RATE_TABLE_2026,
  BUILTIN_RATE_TABLE_2027,
  calculateCPF,
  getCpfAgeForPayrollMonth,
  resolveAgeGroup,
} from "./cpf-engine.js";

// Age 58 → Above 55 to 60
const dobAge58 = "1968-06-15";
assert.equal(getCpfAgeForPayrollMonth(dobAge58, 2026, 12), 58);
assert.equal(resolveAgeGroup(58, BUILTIN_RATE_TABLE_2026.ageGroups).ageGroupKey, "above_55_to_60");

// Age 62 → Above 60 to 65
const dobAge62 = "1964-03-10";
assert.equal(getCpfAgeForPayrollMonth(dobAge62, 2026, 12), 62);

// Birthday-month deferral: turns 55 on 15 Jun 2023 → June still 54, July becomes 55
assert.equal(getCpfAgeForPayrollMonth("1968-06-15", 2023, 6), 54);
assert.equal(getCpfAgeForPayrollMonth("1968-06-15", 2023, 7), 55);

function run(ow: number, dob: string, year: number, month: number, table: typeof BUILTIN_RATE_TABLE_2026) {
  return calculateCPF({
    dateOfBirth: dob,
    payrollYear: year,
    payrollMonth: month,
    ordinaryWages: ow,
    citizenshipStatus: "citizen",
    rateTable: table,
  });
}

// Mandatory: Age 58, OW 4000, Dec 2026
{
  const r = run(4000, dobAge58, 2026, 12, BUILTIN_RATE_TABLE_2026);
  assert.equal(r.employerPercent, 16);
  assert.equal(r.employeePercent, 18);
  assert.equal(r.employerCpf, 640);
  assert.equal(r.employeeCpf, 720);
  assert.equal(r.totalCpf, 1360);
}

// Mandatory: Age 58, Jan 2027
{
  const r = run(4000, dobAge58, 2027, 1, BUILTIN_RATE_TABLE_2027);
  assert.equal(r.employerPercent, 16.5);
  assert.equal(r.employeePercent, 19);
  assert.equal(r.employerCpf, 660);
  assert.equal(r.employeeCpf, 760);
  assert.equal(r.totalCpf, 1420);
}

// Mandatory: Age 62, Dec 2026
{
  const r = run(4000, dobAge62, 2026, 12, BUILTIN_RATE_TABLE_2026);
  assert.equal(r.employerPercent, 12.5);
  assert.equal(r.employeePercent, 12.5);
  assert.equal(r.employerCpf, 500);
  assert.equal(r.employeeCpf, 500);
  assert.equal(r.totalCpf, 1000);
}

// Mandatory: Age 62, Jan 2027
{
  const r = run(4000, dobAge62, 2027, 1, BUILTIN_RATE_TABLE_2027);
  assert.equal(r.employerPercent, 13);
  assert.equal(r.employeePercent, 13);
  assert.equal(r.employerCpf, 520);
  assert.equal(r.employeeCpf, 520);
  assert.equal(r.totalCpf, 1040);
}

// Extra age bands at OW 4000 / Dec 2026
const cases: Array<[number, string, number, number]> = [
  [54, "1972-01-01", 17, 20],
  [56, "1970-01-01", 16, 18],
  [60, "1966-01-01", 16, 18],
  [61, "1965-01-01", 12.5, 12.5],
  [65, "1961-01-01", 12.5, 12.5],
  [66, "1960-01-01", 9, 7.5],
  [71, "1955-01-01", 7.5, 5],
];
for (const [age, dob, er, ee] of cases) {
  assert.equal(getCpfAgeForPayrollMonth(dob, 2026, 12), age, `age for ${dob}`);
  const r = run(4000, dob, 2026, 12, BUILTIN_RATE_TABLE_2026);
  assert.equal(r.employerPercent, er, `employer% age ${age}`);
  assert.equal(r.employeePercent, ee, `employee% age ${age}`);
}

console.log("cpf-engine.test.ts: all assertions passed");
