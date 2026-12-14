/**
 * The amount check on model replies: real amounts from tool results pass, made-up ones do not.
 * Run: node --import tsx artifacts/api-server/src/lib/veda-metric-answer.test.ts
 */
import assert from "node:assert/strict";

process.env.DATABASE_URL ||= "postgres://test:test@localhost:5432/test"; // imported modules need it; never connected
const { guardModelText, unavailable } = await import("./ai-agent-metric-answer.ts");

const tool = JSON.stringify([
  { id: 41, tag: "FA-0013", type: "Air Conditioner (ac)", status: "active", cost: "476.00" },
  { id: 34, tag: "FA-0006", type: "Air Conditioner (ac)", cost: "390.00" },
  { id: 33, tag: "FA-0005", type: "Air Conditioner (ac)", cost: "450.00" },
]);
const grounding = ["2026-12-10", "list all the assets with asset name ac", tool].join(" ");
const pass = (reply: string) => assert.equal(guardModelText(reply, grounding), reply, reply);
const block = (reply: string) => assert.equal(guardModelText(reply, grounding), unavailable, reply);

// Numbered lists, counts, tags and dates around real amounts.
pass("I found 3 assets named Air Conditioner (ac):\n1. FA-0013 – S$476.00\n2. FA-0006 – S$390.00\n3. FA-0005 – S$450.00");
pass("- 1) FA-0013: $476.00");
pass("You have 3 assets worth S$476.00, S$390.00 and S$450.00, bought on 16 Jan 2026.");
pass("FA-0013 costs 476 dollars.");

// Amounts the tools never returned.
block("FA-0013 costs S$999.00.");
block("FA-0013 costs S$50.");
block("The total is S$1,316.00.");

// No amount at all: left alone.
pass("I found 3 air conditioners.");

// A filled form read back: phone numbers, dates, emails and ids are not amounts. The salary
// figures pass when they are on the live screen (the grounding includes the screen state).
const { maskNonAmounts } = await import("./ai-agent-metric-answer.ts");
const screen = JSON.stringify({ ok: true, fields: [
  { name: "employeeId", value: "EMP3" }, { name: "phone", value: "+65 91234556" },
  { name: "dateOfBirth", value: "1992-05-15" }, { name: "monthlySalary", value: "6500" },
  { name: "annualSalary", value: "78000.00" }, { name: "employeeType", value: null },
] });
const readBack = "Here is the form: Employee ID: EMP3, Name: Priya Sharma, Email: priya.sharma@example.com, "
  + "Phone: +65 9123 4556, Date of Birth: 15/05/1992 (15 May 1992), Joining Date: 10/12/2026, "
  + "Monthly Salary: 6,500, Annual Salary: 78,000.00. Still blank: Employee Type, FIN, FIN Expiry.";
assert.equal(guardModelText(readBack, `2026-12-10 ${screen}`), readBack);
// Without the screen the salary figures are unverified: still refused.
assert.equal(guardModelText(readBack, "2026-12-10"), unavailable);
// A salary not on the screen is refused.
assert.equal(guardModelText("Monthly Salary: 9,900", `2026-12-10 ${screen}`), unavailable);
// What is masked, and what is not.
const masked = maskNonAmounts(readBack);
for (const gone of ["EMP3", "9123 4556", "15/05/1992", "15 May 1992", "10/12/2026", "priya.sharma@example.com"]) {
  assert.ok(!masked.includes(gone), gone);
}
assert.ok(masked.includes("6,500") && masked.includes("78,000.00"));
assert.ok(maskNonAmounts("Salary SGD6500").includes("6500"));
assert.ok(maskNonAmounts("Paid S$450 on 3 March 2026").includes("450"));
assert.ok(!maskNonAmounts("Paid S$450 on 3 March 2026").includes("2026"));
assert.ok(!maskNonAmounts("FIN S1234567A").includes("1234567"));
assert.ok(!maskNonAmounts("mobile: 9123 4556").includes("4556"));

console.log("veda-metric-answer tests passed");
