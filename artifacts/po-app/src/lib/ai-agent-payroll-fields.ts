/**
 * Create Payroll has two pickers that sound alike: "Month *" (January 2026, February 2026 …) and
 * "Payroll Period *" (Monthly / Bi-weekly / Weekly). The model sometimes puts "January" under the
 * period or "monthly" under the month. A value names its own picker: a month name or number goes to
 * Month, a period word to Payroll Period, whatever key it came with. Only for a month or period key;
 * every other field passes through untouched.
 */

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];
const MONTH_SHORT: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/** Keys that mean one of the two pickers ("month", "Month *", "payrollPeriod", "pay period"…). */
const MONTH_OR_PERIOD_KEY = /^(?:payroll)?(?:month|period|monthofpayroll|payperiod|payrollfor|salarymonth)$/;

function keyNorm(k: string): string {
  return String(k || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** "january", "Jan", "1", "01", "January 2026", "jan-2026" → "January" / "January 2026"; else null. */
export function monthChoice(value: unknown): string | null {
  const t = String(value ?? "").trim().toLowerCase().replace(/[,./-]+/g, " ").replace(/\s+/g, " ");
  if (!t) return null;
  const m = t.match(/^([a-z]+|\d{1,2})(?: (\d{4}))?$/);
  if (!m) return null;
  let n = 0;
  if (/^\d+$/.test(m[1])) n = Number(m[1]);
  else n = MONTHS.indexOf(m[1]) + 1 || MONTH_SHORT[m[1]] || 0;
  if (n < 1 || n > 12) return null;
  const name = MONTHS[n - 1][0].toUpperCase() + MONTHS[n - 1].slice(1);
  return m[2] ? `${name} ${m[2]}` : name;
}

/** "monthly", "Bi-weekly", "bi_weekly", "fortnightly", "every week" → the option's text; else null. */
export function periodChoice(value: unknown): string | null {
  const t = String(value ?? "").trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (/^(?:bi ?weekly|fortnightly|every (?:two|2) weeks|twice a month|semi ?monthly)$/.test(t)) return "Bi-weekly";
  if (/^(?:weekly|every week|per week)$/.test(t)) return "Weekly";
  if (/^(?:monthly|every month|per month)$/.test(t)) return "Monthly";
  return null;
}

/**
 * Each month or period value under the key of the picker it belongs to: "Month" for a month,
 * "payrollPeriod" for a period. A value that is neither stays where it was (the form reports it).
 */
export function routeMonthAndPeriod(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const moved: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields || {})) {
    if (!MONTH_OR_PERIOD_KEY.test(keyNorm(key)) || (typeof value !== "string" && typeof value !== "number")) {
      out[key] = value;
      continue;
    }
    const month = monthChoice(value);
    const period = month ? null : periodChoice(value);
    if (month) moved.Month = month;
    else if (period) moved.payrollPeriod = period;
    else out[key] = value;
  }
  return { ...out, ...moved };
}

/** True on the payroll screens, where the two pickers live. */
export function onPayrollScreen(pathname: string): boolean {
  return /\/payroll(?:[/-]|$)/i.test(String(pathname || ""));
}
