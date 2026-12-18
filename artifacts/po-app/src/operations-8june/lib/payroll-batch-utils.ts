import { splitEarnings } from "@/operations-8june/lib/payroll-earnings";

/** Payroll months follow the Singapore calendar, including ISO timestamps from the employee form. */
export function payrollJoinStart(value?: string | Date | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 7) + "-01";
}

export function formatLocalDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function getCurrentPayPeriod() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const lastDay = new Date(year, month, 0).getDate();
  return {
    payPeriodStart: formatLocalDate(year, month, 1),
    payPeriodEnd: formatLocalDate(year, month, lastDay),
  };
}

/** Last fully completed calendar month — default for payroll processing forms. */
export function getLastCompletedPayPeriod(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return getPayPeriodForMonth(d.getFullYear(), d.getMonth() + 1);
}

export const PAYROLL_CURRENT_MONTH_ERROR =
  "This month has not ended yet, so payroll cannot be processed.";

/** Payroll can only be processed for months that have fully ended. */
export function isPayPeriodEligibleForProcessing(
  payPeriodStart: string,
  payPeriodEnd?: string,
  now = new Date()
): boolean {
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const { year: startYear, month: startMonth } = derivePayrollMonthYear(payPeriodStart);
  if (startYear > currentYear) return false;
  if (startYear === currentYear && startMonth >= currentMonth) return false;

  if (payPeriodEnd) {
    const { year: endYear, month: endMonth } = derivePayrollMonthYear(payPeriodEnd);
    if (endYear > currentYear) return false;
    if (endYear === currentYear && endMonth >= currentMonth) return false;
  }

  return true;
}

export function getMaxSelectablePayPeriodDate(now = new Date()): string {
  return getLastCompletedPayPeriod(now).payPeriodEnd;
}

export function isPayPeriodDateDisabled(date: Date, now = new Date()): boolean {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  if (year > currentYear) return true;
  if (year === currentYear && month >= currentMonth) return true;
  return false;
}

function parseIsoDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || "");
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Pay period that sits inside the open financial year. */
export function payPeriodForFinancialYear(from: string, to: string, now = new Date()) {
  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  if (!start || !end) return getLastCompletedPayPeriod(now);
  const last = getLastCompletedPayPeriod(now);
  const lastStart = parseIsoDate(last.payPeriodStart);
  if (lastStart && lastStart >= start && lastStart <= end) return last;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (today < start) return getPayPeriodForMonth(start.getFullYear(), start.getMonth() + 1);
  if (today > end) return getPayPeriodForMonth(end.getFullYear(), end.getMonth() + 1);
  return getPayPeriodForMonth(today.getFullYear(), today.getMonth() + 1);
}

export function getPayPeriodForMonth(year: number, month: number) {
  const lastDay = new Date(year, month, 0).getDate();
  return {
    payPeriodStart: formatLocalDate(year, month, 1),
    payPeriodEnd: formatLocalDate(year, month, lastDay),
  };
}

/** Normalize any date to the first and last day of its calendar month */
export function normalizePayPeriodFromDate(dateStr: string) {
  const normalized = dateStr?.slice(0, 10) ?? "";
  const [yearStr, monthStr] = normalized.split("-");
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return getCurrentPayPeriod();
  }
  return getPayPeriodForMonth(year, month);
}

export function derivePayrollMonthYear(payPeriodStart: string) {
  const normalized = payPeriodStart.slice(0, 10);
  const [yearStr, monthStr] = normalized.split("-");
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  return {
    year: Number.isFinite(year) ? year : 0,
    month: Number.isFinite(month) ? month : 0,
    monthLabel:
      Number.isFinite(month) && Number.isFinite(year)
        ? formatPayrollMonthLabel(year, month)
        : "",
  };
}

export type EmployeePayrollMonth = {
  id: number;
  year: number;
  month: number;
  label: string;
  basic: number;
  overtime: number;
  transport: number;
  meal: number;
  phone: number;
  bonus: number;
  other: number;
  gross: number;
  employeeCpf: number;
  employerCpf: number;
  allowances: Record<string, number>;
  deductions: Record<string, number>;
};

function payrollAmount(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

export function listEmployeePayrollMonths(
  records: Array<{
    id?: number;
    employeeId?: number;
    payrollYear?: number | string | null;
    payrollMonth?: number | string | null;
    payPeriodStart?: string | null;
    baseSalary?: string | number | null;
    grossPay?: string | number | null;
    overtimePay?: string | number | null;
    allowances?: unknown;
    deductions?: unknown;
    cpfDeduction?: string | number | null;
    cpfEmployer?: string | number | null;
  }>,
  employeeId: number,
): EmployeePayrollMonth[] {
  const byMonth = new Map<string, (typeof records)[number]>();
  for (const record of records) {
    if (Number(record.employeeId) !== Number(employeeId)) continue;
    const period = recordPayrollMonthYear(record);
    if (period.year <= 0 || period.month < 1 || period.month > 12) continue;
    const key = `${period.year}-${String(period.month).padStart(2, "0")}`;
    const current = byMonth.get(key);
    if (!current || Number(record.id) >= Number(current.id)) byMonth.set(key, record);
  }

  return [...byMonth.values()]
    .map((record) => {
      const period = recordPayrollMonthYear(record);
      const earnings = splitEarnings(record.allowances);
      const allowances =
        record.allowances && typeof record.allowances === "object"
          ? (record.allowances as Record<string, number>)
          : {};
      const deductions =
        record.deductions && typeof record.deductions === "object"
          ? (record.deductions as Record<string, number>)
          : {};
      const overtime = payrollAmount(record.overtimePay) > 0 ? payrollAmount(record.overtimePay) : earnings.overtime;
      const classified =
        earnings.allowances +
        earnings.bonus +
        earnings.directorsFees +
        earnings.fees +
        earnings.otherPayments +
        earnings.benefitsInKind +
        earnings.shareOption +
        earnings.retirementBenefits +
        earnings.incomeTaxBorneByEmployee +
        earnings.genericOtherIncome +
        overtime;
      const storedBasic = payrollAmount(record.baseSalary);
      const grossPay = payrollAmount(record.grossPay);
      const basic =
        storedBasic > 0
          ? storedBasic
          : grossPay > 0 && classified > 0 && grossPay + 0.009 >= classified
            ? Math.max(0, grossPay - classified)
            : grossPay;
      return {
        id: Number(record.id) || 0,
        year: period.year,
        month: period.month,
        label: formatPayrollMonthLabel(period.year, period.month),
        basic,
        overtime,
        transport: payrollAmount(allowances.transport),
        meal: payrollAmount(allowances.meal),
        phone: payrollAmount(allowances.phone),
        bonus: earnings.bonus,
        other: earnings.otherIncome,
        gross: storedBasic > 0 ? storedBasic + classified : grossPay || basic + classified,
        employeeCpf: payrollAmount(record.cpfDeduction),
        employerCpf: payrollAmount(record.cpfEmployer),
        allowances,
        deductions,
      };
    })
    .sort((left, right) => left.year - right.year || left.month - right.month);
}

export function recordPayrollMonthYear(record: {
  payrollYear?: number | string | null;
  payrollMonth?: number | string | null;
  payPeriodStart?: string | null;
}): { year: number; month: number } {
  const year = Number(record?.payrollYear);
  const month = Number(record?.payrollMonth);
  if (year > 0 && month >= 1 && month <= 12) return { year, month };

  const raw = String(record?.payPeriodStart || "");
  if (raw.includes("T")) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Singapore",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(parsed);
      const [y, m] = parts.split("-");
      return { year: Number(y), month: Number(m) };
    }
  }
  return { year: Number(raw.slice(0, 4)) || 0, month: Number(raw.slice(5, 7)) || 0 };
}

export function formatPayrollMonthLabel(year: number, month: number) {
  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  return `${monthNames[month - 1]} ${year}`;
}

export function toDateOnly(value: string | Date | null | undefined): string {
  if (!value) return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return formatLocalDate(value.getFullYear(), value.getMonth() + 1, value.getDate());
  }
  return String(value).slice(0, 10);
}

export function payPeriodOverlapsMonth(
  payPeriodStart: string,
  payPeriodEnd: string,
  year: number,
  month: number
): boolean {
  const { payPeriodStart: monthStart, payPeriodEnd: monthEnd } = getPayPeriodForMonth(year, month);
  const start = toDateOnly(payPeriodStart);
  const end = toDateOnly(payPeriodEnd);
  return start <= monthEnd && end >= monthStart;
}

export function isPayslipMonthSelectable(
  _year: number,
  _month: number,
  _now = new Date()
): boolean {
  // Any month that has finalized payroll records can be downloaded immediately.
  return true;
}

/** Create Payroll saves draft/pending snapshots; only Process Payroll finalizes. */
export function isFinalizedPayrollStatus(status: unknown): boolean {
  const normalized = String(status || "").toLowerCase();
  return normalized === "processed" || normalized === "paid";
}

export function getProcessedMonthsForEmployee(
  employeeDbId: number,
  year: number,
  records: any[]
): number[] {
  const months: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const hasRecord = records.some(
      (record) =>
        Number(record.employeeId) === Number(employeeDbId) &&
        isFinalizedPayrollStatus(record.status) &&
        payPeriodOverlapsMonth(record.payPeriodStart, record.payPeriodEnd, year, m)
    );
    if (hasRecord) months.push(m);
  }
  return months;
}

/** Processed months that can be selected for payslip view/download. */
export function getAvailablePayslipMonthsForEmployee(
  employeeDbId: number,
  year: number,
  records: any[],
  now = new Date()
): number[] {
  return getProcessedMonthsForEmployee(employeeDbId, year, records).filter((month) =>
    isPayslipMonthSelectable(year, month, now)
  );
}

export function isPayrollProcessedForPeriod(
  employeeDbId: number,
  records: any[],
  payPeriodStart: string,
  payPeriodEnd: string
) {
  const record = findPayrollRecordForPeriod(employeeDbId, records, payPeriodStart, payPeriodEnd);
  return Boolean(record && isFinalizedPayrollStatus(record.status));
}

function normalizePayrollComponentMap(value: unknown): string {
  const obj = (
    value && typeof value === "object" && !Array.isArray(value) ? value : {}
  ) as Record<string, unknown>;
  const entries = Object.entries(obj)
    .map(([key, val]) => [key, Number(val) || 0] as const)
    .filter(([, num]) => num !== 0)
    .sort(([a], [b]) => a.localeCompare(b));

  return JSON.stringify(Object.fromEntries(entries));
}

export function findPayrollRecordForPeriod(
  employeeDbId: number,
  records: any[],
  payPeriodStart: string,
  payPeriodEnd: string
) {
  const start = toDateOnly(payPeriodStart);
  const { year, month } = derivePayrollMonthYear(start);

  return records
    .filter((record) => Number(record.employeeId) === Number(employeeDbId))
    .filter(
      (record) =>
        (record.payrollYear === year && record.payrollMonth === month) ||
        payPeriodOverlapsMonth(record.payPeriodStart, record.payPeriodEnd, year, month)
    )
    .sort((a, b) => {
      const aTime = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const bTime = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return bTime - aTime;
    })[0];
}

export function hasPayrollDataChanged(
  config: any,
  record: any,
  requestedOvertimeHours = 0
) {
  if (!config || !record) return false;
  if (record.payrollConfigId != null && Number(record.payrollConfigId) !== Number(config.id)) {
    return true;
  }
  if (Number(record.baseSalary) !== Number(config.baseSalary)) return true;
  if (
    normalizePayrollComponentMap(record.allowances) !==
    normalizePayrollComponentMap(config.allowances)
  ) {
    return true;
  }
  if (
    normalizePayrollComponentMap(record.deductions) !==
    normalizePayrollComponentMap(config.deductions)
  ) {
    return true;
  }
  if (Number(requestedOvertimeHours) !== Number(record.overtimeHours ?? 0)) return true;
  if (config.updatedAt && record.updatedAt) {
    return new Date(config.updatedAt).getTime() > new Date(record.updatedAt).getTime();
  }
  return false;
}

export type BatchPayrollScenario = "pending" | "values-changed" | "no-changes";

export interface BatchPayrollSummary {
  totalEmployees: number;
  processedNew: number;
  updated: number;
  skipped: number;
  failures: { employeeName: string; message: string }[];
}

export interface BatchPayrollStatus {
  scenario: BatchPayrollScenario;
  pendingCount: number;
  changedCount: number;
  unchangedCount: number;
  pendingConfigIds: number[];
  changedConfigIds: number[];
}

export function resolveBatchPayrollStatus(
  configs: { id: number; employeeId: number; isActive?: boolean }[],
  records: any[],
  payPeriodStart: string,
  payPeriodEnd: string
): BatchPayrollStatus {
  const activeConfigs = configs.filter((config) => config.isActive !== false);
  const pendingConfigIds: number[] = [];
  const changedConfigIds: number[] = [];

  for (const config of activeConfigs) {
    const existing = findPayrollRecordForPeriod(
      config.employeeId,
      records,
      payPeriodStart,
      payPeriodEnd
    );
    // Draft/pending Create Payroll snapshots still need Process Payroll.
    if (!existing || !isFinalizedPayrollStatus(existing.status)) {
      pendingConfigIds.push(config.id);
    } else if (hasPayrollDataChanged(config, existing, 0)) {
      changedConfigIds.push(config.id);
    }
  }

  const scenario: BatchPayrollScenario =
    pendingConfigIds.length > 0
      ? "pending"
      : changedConfigIds.length > 0
        ? "values-changed"
        : "no-changes";

  return {
    scenario,
    pendingCount: pendingConfigIds.length,
    changedCount: changedConfigIds.length,
    unchangedCount: activeConfigs.length - pendingConfigIds.length - changedConfigIds.length,
    pendingConfigIds,
    changedConfigIds,
  };
}

function parseFilenameFromDisposition(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
  return match?.[1]?.replace(/"/g, "") || fallback;
}

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.style.display = "none";
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Delay revoke so the browser can finish starting the download.
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
}

function isPdfArrayBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 4) return false;
  const bytes = new Uint8Array(buffer, 0, 4);
  return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

function isZipArrayBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 2) return false;
  const bytes = new Uint8Array(buffer, 0, 2);
  return bytes[0] === 0x50 && bytes[1] === 0x4b;
}

export async function downloadPayrollFileResponse(
  res: Response,
  fallbackFilename: string
): Promise<
  | { ok: true; action?: string; downloaded: boolean; summary?: BatchPayrollSummary; message?: string }
  | { ok: false; message: string; summary?: BatchPayrollSummary }
> {
  const summaryHeader = res.headers.get("X-Payroll-Summary");
  const summary = summaryHeader ? (JSON.parse(summaryHeader) as BatchPayrollSummary) : undefined;

  if (!res.ok) {
    try {
      const data = await res.json();
      return { ok: false, message: data.message || "Processing failed", summary: data.summary };
    } catch {
      return { ok: false, message: "Processing failed", summary };
    }
  }

  const arrayBuffer = await res.arrayBuffer();

  if (isPdfArrayBuffer(arrayBuffer)) {
    const blob = new Blob([arrayBuffer], { type: "application/pdf" });
    const filename = parseFilenameFromDisposition(
      res.headers.get("Content-Disposition"),
      fallbackFilename
    );
    triggerBrowserDownload(blob, filename);
    return {
      ok: true,
      downloaded: true,
      action: res.headers.get("X-Payroll-Action") || undefined,
      summary,
    };
  }

  if (isZipArrayBuffer(arrayBuffer)) {
    const blob = new Blob([arrayBuffer], { type: "application/zip" });
    const filename = parseFilenameFromDisposition(
      res.headers.get("Content-Disposition"),
      fallbackFilename.endsWith(".zip") ? fallbackFilename : `${fallbackFilename}.zip`
    );
    triggerBrowserDownload(blob, filename);
    return { ok: true, downloaded: true, summary };
  }

  try {
    const data = JSON.parse(new TextDecoder().decode(arrayBuffer));
    if (data.ok === true || (data.summary && data.scenario == null && !data.needsOverwriteConfirmation)) {
      return {
        ok: true,
        downloaded: false,
        summary: (data.summary ?? summary) as BatchPayrollSummary | undefined,
        message: (data.message as string | undefined) || undefined,
      };
    }
    return {
      ok: false,
      message: data.message || "Processing failed",
      summary: data.summary ?? summary,
    };
  } catch {
    return { ok: false, message: "Server did not return a valid payslip file", summary };
  }
}

export async function processIndividualPayrollForConfig(
  config: any,
  payPeriodStart: string,
  payPeriodEnd: string,
  overtimeHours = 0,
  notes = "",
  options?: { forceOverwrite?: boolean; expenseAccountId?: number | null }
) {
  const res = await fetch("/api/payroll/process/individual", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      payrollConfigId: config.id,
      payPeriodStart,
      payPeriodEnd,
      overtimeHours,
      notes,
      forceOverwrite: options?.forceOverwrite === true,
      expenseAccountId: options?.expenseAccountId,
    }),
  });

  if (res.status === 409) {
    const data = await res.json().catch(() => ({}));
    if (options?.forceOverwrite === true) {
      return {
        ok: false as const,
        message:
          data.message ||
          "Payroll could not be overwritten. Please try again or contact support.",
      };
    }
    return {
      ok: false as const,
      alreadyProcessed: true as const,
      dataChanged: data.dataChanged === true,
      message: data.message || "Payroll for this period has already been processed.",
      action: data.action as string | undefined,
    };
  }

  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false as const, message: data.message || "Processing failed" };
    }
    return {
      ok: true as const,
      action: (data.action as string | undefined) || undefined,
      message: data.message as string | undefined,
    };
  }

  // Legacy PDF response — do not auto-download; treat as success if HTTP OK.
  if (res.ok) {
    await res.arrayBuffer().catch(() => undefined);
    return { ok: true as const, action: res.headers.get("X-Payroll-Action") || undefined };
  }

  return downloadPayrollFileResponse(res, "payslip.pdf");
}

export async function batchProcessPayrollForPeriod(
  payPeriodStart: string,
  payPeriodEnd: string,
  payrollConfigIds?: number[],
  options?: { forceOverwrite?: boolean; processScope?: "pending" | "changed"; expenseAccountId?: number | null }
) {
  const res = await fetch("/api/payroll/process/batch", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      payPeriodStart,
      payPeriodEnd,
      payrollConfigIds,
      forceOverwrite: options?.forceOverwrite === true,
      processScope: options?.processScope,
      expenseAccountId: options?.expenseAccountId,
    }),
  });

  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const data = await res.json();
    if (data.scenario === "no-changes" || data.needsNoChangesNotice) {
      return {
        ok: false as const,
        alreadyProcessed: true as const,
        scenario: "no-changes" as const,
        message: data.message as string,
        summary: data.summary as BatchPayrollSummary | undefined,
      };
    }
    if (data.needsOverwriteConfirmation || data.scenario === "values-changed") {
      return {
        ok: false as const,
        alreadyProcessed: true as const,
        needsOverwriteConfirmation: true as const,
        scenario: "values-changed" as const,
        message: data.message as string,
        summary: data.summary as BatchPayrollSummary | undefined,
      };
    }
    if (data.scenario === "pending" || data.needsPendingConfirmation) {
      return {
        ok: false as const,
        scenario: "pending" as const,
        needsPendingConfirmation: true as const,
        message: data.message as string,
        summary: data.summary as BatchPayrollSummary | undefined,
      };
    }
    if (res.ok && data.ok !== false) {
      return {
        ok: true as const,
        downloaded: false as const,
        summary: data.summary as BatchPayrollSummary | undefined,
        message: (data.message as string | undefined) || "Payroll processed successfully.",
      };
    }

    return {
      ok: false as const,
      message: data.message || "Processing failed",
      summary: data.summary as BatchPayrollSummary | undefined,
      alreadyProcessed: false as const,
    };
  }

  // Payroll is already saved. Do not download payslips from this request.
  if (res.ok) {
    const summaryHeader = res.headers.get("X-Payroll-Summary");
    let summary: BatchPayrollSummary | undefined;
    if (summaryHeader) {
      try {
        summary = JSON.parse(summaryHeader) as BatchPayrollSummary;
      } catch {
        summary = undefined;
      }
    }
    await res.arrayBuffer().catch(() => undefined);
    return {
      ok: true as const,
      downloaded: false as const,
      summary,
      message: "Payroll processed successfully.",
    };
  }

  const { monthLabel } = derivePayrollMonthYear(payPeriodStart);
  const fallbackFilename = `Payslips_${monthLabel.replace(" ", "_")}.zip`;
  const result = await downloadPayrollFileResponse(res, fallbackFilename);
  if (result.ok) {
    return {
      ok: true as const,
      downloaded: result.downloaded === true,
      summary: result.summary,
      message: result.message,
    };
  }
  return { ...result, summary: result.summary };
}

export function getUniquePayrollRecords(records: any[] = []) {
  const seen = new Set<string>();
  return records.filter((rec) => {
    const key = `${rec.employeeId}-${rec.payPeriodStart}-${rec.payPeriodEnd}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function hasProcessedPayrollForEmployee(employeeDbId: number, records: any[], now = new Date()): boolean {
  const years = new Set<number>();
  for (const record of records) {
    if (Number(record.employeeId) !== Number(employeeDbId)) continue;
    const { year } = derivePayrollMonthYear(record.payPeriodStart);
    if (year) years.add(year);
  }

  for (const year of years) {
    if (getAvailablePayslipMonthsForEmployee(employeeDbId, year, records, now).length > 0) {
      return true;
    }
  }

  return false;
}

export async function downloadPayslipForConfig(
  config: any,
  payPeriodStart?: string,
  payPeriodEnd?: string
) {
  const res = await fetch("/api/payroll/payslips/download-config", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      payrollConfigId: config.id,
      payPeriodStart,
      payPeriodEnd,
    }),
  });

  const month = payPeriodStart
    ? parseInt(payPeriodStart.slice(5, 7), 10)
    : new Date().getMonth() + 1;
  const year = payPeriodStart
    ? parseInt(payPeriodStart.slice(0, 4), 10)
    : new Date().getFullYear();
  const fallbackFilename = `Payslip_${config.employeeName?.replace(/[^a-zA-Z0-9]+/g, "_") || "Employee"}_${formatPayrollMonthLabel(year, month).replace(" ", "_")}.pdf`;

  return downloadPayrollFileResponse(res, fallbackFilename);
}

/** CRC32 for ZIP (STORE / no compression). */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u16(n: number): Uint8Array {
  return new Uint8Array([n & 0xff, (n >>> 8) & 0xff]);
}

function u32(n: number): Uint8Array {
  return new Uint8Array([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]);
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Build an uncompressed ZIP blob (one download for many payslip PDFs). */
export function createPayslipZipBlob(files: Array<{ filename: string; data: Uint8Array }>): Blob {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = new TextEncoder().encode(file.filename);
    const crc = crc32(file.data);
    const localHeader = concatBytes([
      u32(0x04034b50),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(file.data.length),
      u32(file.data.length),
      u16(nameBytes.length),
      u16(0),
      nameBytes,
    ]);
    localParts.push(localHeader, file.data);

    const centralHeader = concatBytes([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(file.data.length),
      u32(file.data.length),
      u16(nameBytes.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      nameBytes,
    ]);
    centralParts.push(centralHeader);
    offset += localHeader.length + file.data.length;
  }

  const centralDir = concatBytes(centralParts);
  const endRecord = concatBytes([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(files.length),
    u16(files.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ]);

  return new Blob([concatBytes([...localParts, centralDir, endRecord]) as BlobPart], {
    type: "application/zip",
  });
}

/** Download one ZIP with all selected employees' payslips for the pay period. */
export async function downloadBatchPayslipsZip(
  configs: Array<{ id: number; employeeName?: string }>,
  payPeriodStart: string,
  payPeriodEnd: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { monthLabel } = derivePayrollMonthYear(payPeriodStart);
  const fallbackFilename = `Payslips_${monthLabel.replace(" ", "_")}.zip`;

  const res = await fetch("/api/payroll/payslips/download-batch", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      payrollConfigIds: configs.map((c) => c.id),
      payPeriodStart,
      payPeriodEnd,
    }),
  });

  const result = await downloadPayrollFileResponse(res, fallbackFilename);
  if (result.ok && result.downloaded) {
    return { ok: true };
  }
  return {
    ok: false,
    message: result.ok
      ? "Server did not return a payslip ZIP"
      : result.message || "Failed to download payslip ZIP",
  };
}
