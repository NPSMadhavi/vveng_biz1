import assert from "node:assert/strict";
import { employeeTypeDefaults } from "../../operations-8june/components/forms/employee-types.ts";

assert.deepEqual(employeeTypeDefaults(), { employmentType: null, visaType: null });
for (const [label, code] of [
  ["Work Permit", "work_permit"],
  ["S Pass", "s_pass"],
  ["Employment Pass", "employment_pass"],
]) {
  assert.deepEqual(employeeTypeDefaults({ employmentType: label }), { employmentType: null, visaType: code });
  for (const employmentType of ["full_time", "part_time", "hourly"]) {
    assert.deepEqual(employeeTypeDefaults({ employmentType, visaType: label }), { employmentType, visaType: code });
    assert.deepEqual(employeeTypeDefaults({ employmentType, visaType: code }), { employmentType, visaType: code });
  }
}
assert.deepEqual(employeeTypeDefaults({ employmentType: "S Pass", visaType: "work_permit" }),
  { employmentType: null, visaType: "work_permit" });
assert.deepEqual(employeeTypeDefaults({ employmentType: "full_time", visaType: "ltvp" }),
  { employmentType: "full_time", visaType: "ltvp" });
