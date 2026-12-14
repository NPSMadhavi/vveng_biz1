/**
 * Create Payroll (Tan Wei Ming, sg.biz1.in): "january" went into Payroll Period and "monthly" into
 * Month; "25 000" was refused as not a number and came back as 20 000.
 * Run: npx tsx src/lib/__tests__/veda-create-payroll-month-period.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { monthChoice, onPayrollScreen, periodChoice, routeMonthAndPeriod } from "../ai-agent-payroll-fields.ts";
import { asNumber, checkFieldValue } from "../ai-agent-field-value.ts";

// ── Month values ──
assert.equal(monthChoice("january"), "January");
assert.equal(monthChoice("Jan"), "January");
assert.equal(monthChoice("1"), "January");
assert.equal(monthChoice("01"), "January");
assert.equal(monthChoice(12), "December");
assert.equal(monthChoice("January 2026"), "January 2026");
assert.equal(monthChoice("sept-2026"), "September 2026");
assert.equal(monthChoice("monthly"), null, "a period word is never a month");
assert.equal(monthChoice("13"), null);
assert.equal(monthChoice("Tan Wei Ming"), null);

// ── Period values ──
assert.equal(periodChoice("monthly"), "Monthly");
assert.equal(periodChoice("Bi-weekly"), "Bi-weekly");
assert.equal(periodChoice("bi_weekly"), "Bi-weekly");
assert.equal(periodChoice("biweekly"), "Bi-weekly");
assert.equal(periodChoice("fortnightly"), "Bi-weekly");
assert.equal(periodChoice("weekly"), "Weekly");
assert.equal(periodChoice("january"), null, "a month is never a period");

// ── Each value goes to its own picker, whatever key the model used ──
assert.deepEqual(routeMonthAndPeriod({ month: "january", payrollPeriod: "monthly" }), { Month: "January", payrollPeriod: "Monthly" });
assert.deepEqual(routeMonthAndPeriod({ payrollPeriod: "January" }), { Month: "January" }, "a month under the period key moves to Month");
assert.deepEqual(routeMonthAndPeriod({ month: "monthly" }), { payrollPeriod: "Monthly" }, "a period under the month key moves to Payroll Period");
assert.deepEqual(routeMonthAndPeriod({ "Month *": "1", "Payroll Period *": "weekly" }), { Month: "January", payrollPeriod: "Weekly" });
assert.deepEqual(routeMonthAndPeriod({ period: "bi-weekly", basicSalary: "25000", employee: "Tan Wei Ming" }),
  { basicSalary: "25000", employee: "Tan Wei Ming", payrollPeriod: "Bi-weekly" }, "other fields pass through");
assert.deepEqual(routeMonthAndPeriod({ month: "next one" }), { month: "next one" }, "neither: left for the form to report");
assert.equal(onPayrollScreen("/payroll/create"), true);
assert.equal(onPayrollScreen("/payroll-config/new"), true);
assert.equal(onPayrollScreen("/employees/new"), false);

// ── The user's numbers are kept: "25 000" is 25000, never refused (then replaced by a guess) ──
assert.equal(asNumber("25 000"), "25000");
assert.equal(asNumber("25 000"), "25000");
assert.equal(asNumber("1 250 000.50"), "1250000.50");
assert.equal(asNumber("S$ 25,000"), "25000");
assert.equal(asNumber("25 00"), null, "not a thousands group: not silently joined");
assert.deepEqual(checkFieldValue("Mobile Allowance", "25 000"), { ok: true, value: "25000" });
assert.deepEqual(checkFieldValue("phone", "25000", "Mobile Allowance"), { ok: true, value: "25000" }, "an allowance is money, not a phone number");
assert.deepEqual(checkFieldValue("phone", "9123 4567", "Mobile"), { ok: true, value: "9123 4567" }, "a real phone field is still a phone");
assert.deepEqual(checkFieldValue("baseSalary", "25 000", "Basic Salary"), { ok: true, value: "25000" });

// ── The Month picker is a field the assistant can see and operate, apart from Payroll Period ──
const form = readFileSync(new URL("../../operations-8june/components/forms/PayrollConfigForm.tsx", import.meta.url), "utf8");
const monthBlock = form.slice(form.indexOf("Month *</FormLabel>"), form.indexOf("{monthError ?"));
assert.match(monthBlock, /role="combobox"/, "Month trigger is a dropdown to the assistant");
assert.match(monthBlock, /aria-label="Month"/, "named Month (not Payroll Period)");
assert.match(monthBlock, /aria-required="true"/, "reported as required");
assert.match(monthBlock, /data-placeholder=\{selectedPayrollMonth == null/, "empty until a month is chosen");
assert.match(monthBlock, /role="option"/, "months are its options");
assert.match(monthBlock, /value=\{month\.label\}/, "options listed for the model");
assert.match(monthBlock, /aria-disabled=\{!month\.enabled( \|\| locked)?\}/, "unavailable months are not picked");
assert.match(form, /<FormLabel className=\{payheadLabelClass\}>Payroll Period \*<\/FormLabel>/);

// ── The fill routes on both paths (react-hook-form values and the visible DOM) ──
const hook = readFileSync(new URL("../../hooks/useAiAgentFormFill.ts", import.meta.url), "utf8");
assert.match(hook, /Object\.entries\(routeForScreen\(fields\)\)\) \{\r?\n\s*const key = FIELD_ALIASES/, "react-hook-form path routes");
assert.match(hook, /for \(const \[rawKey, given\] of Object\.entries\(routeForScreen\(fields\)\)\)/, "DOM path routes");

console.log("veda-create-payroll-month-period: all assertions passed");
