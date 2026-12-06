/**
 * Employee payslips for the attendance app.
 * Payroll is processed in the e-payslips application. Those records are listed
 * here, and a handwritten signature is stored on the same payroll row so the
 * official payslip (view, download, and the e-payslips PDF) shows it above the name.
 */
import type { Pool } from "pg";
import { pool as masterPool } from "@workspace/db";
import { openCompanyPool } from "../lib/company-database.js";
import { splitEarnings } from "./payroll-earnings.js";
import { normalizePayPeriodDate } from "./payroll-date-utils.js";
import {
  generatePayslipPdf,
  getPayslipDownloadFileName,
  type PayslipData,
} from "./payslip-generator.js";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const PATH_SAFE = /^[ML0-9\s.,-]+$/i;
const signatureColumnReady = new WeakSet<Pool>();

export interface EmployeePayslipDetail {
  id: number;
  month: number;
  year: number;
  monthLabel: string;
  status: "GENERATED" | "SIGNED";
  signatureUrl: string | null;
  signatureSvg: string | null;
  generatedAt: string | null;
  basicRate: number;
  workingDays: number;
  basicPay: number;
  overtime: number;
  allowance: number;
  bonus: number;
  otherIncome: number;
  grossPay: number;
  deductions: number;
  employeeCpf: number;
  netPay: number;
  employeeName: string;
  employeeCode: string;
  designation: string;
  department: string;
  icNo: string;
  companyName: string;
  companyAddress: string;
  employerCpf: number;
  payPeriodStart: string;
  payPeriodEnd: string;
}

interface EmpRow {
  id: number;
  employee_id: string;
  name: string;
  department: string | null;
  designation: string | null;
  nric_number: string | null;
  passport_number: string | null;
}

interface PayrollRow {
  id: number;
  employee_id: number;
  pay_period_start: string | Date;
  pay_period_end: string | Date;
  payroll_year: number | null;
  payroll_month: number | null;
  base_salary: string | number | null;
  overtime_pay: string | number | null;
  allowances: unknown;
  deductions: unknown;
  gross_pay: string | number;
  net_pay: string | number;
  cpf_employee: string | number | null;
  cpf_employer: string | number | null;
  employee_signature: string | null;
  processed_at: string | Date | null;
  created_at: string | Date | null;
}

function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function sumComponents(value: unknown): number {
  if (!value) return 0;
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return 0;
    }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return 0;
  return Object.values(parsed as Record<string, unknown>).reduce<number>(
    (sum, item) => sum + (Number(item) || 0),
    0,
  );
}

function monthYearOf(row: PayrollRow): { month: number; year: number } {
  const month = Number(row.payroll_month);
  const year = Number(row.payroll_year);
  if (month >= 1 && month <= 12 && year > 0) return { month, year };
  const date = new Date(row.pay_period_start);
  if (Number.isNaN(date.getTime())) return { month: 0, year: 0 };
  return { month: date.getUTCMonth() + 1, year: date.getUTCFullYear() };
}

export function signatureStrokesToSvg(
  strokes: unknown,
  width: number,
  height: number,
): string | null {
  if (!Array.isArray(strokes)) return null;
  const w = Math.max(40, Math.min(2000, Math.round(Number(width)) || 320));
  const h = Math.max(40, Math.min(1000, Math.round(Number(height)) || 120));
  const paths = strokes
    .map((stroke) => (typeof stroke === "string" ? stroke.trim() : ""))
    .filter((d) => d.length > 0 && d.length < 20000 && PATH_SAFE.test(d));
  if (paths.length === 0) return null;
  const body = paths
    .map(
      (d) =>
        `<path d="${d}" stroke="#111111" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax meet">${body}</svg>`;
}

async function candidatePools(companyId: number): Promise<Pool[]> {
  const pools: Pool[] = [];
  try {
    const tenant = await openCompanyPool(companyId);
    if (tenant) pools.push(tenant);
  } catch {
    // Company database is optional; payroll may live on the shared database.
  }
  if (!pools.includes(masterPool)) pools.push(masterPool);
  return pools;
}

async function ensureSignatureColumn(db: Pool): Promise<void> {
  if (signatureColumnReady.has(db)) return;
  await db.query(
    `ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS employee_signature TEXT`,
  );
  signatureColumnReady.add(db);
}

async function loadEmployee(
  db: Pool,
  companyId: number,
  employeeId: number,
): Promise<EmpRow | null> {
  const result = await db.query<EmpRow>(
    `SELECT id, employee_id, name, department, designation, nric_number, passport_number
     FROM employees
     WHERE id = $1 AND company_id = $2 AND COALESCE(is_deleted, 0) = 0
     LIMIT 1`,
    [employeeId, companyId],
  );
  return result.rows[0] ?? null;
}

async function loadCompany(
  db: Pool,
  companyId: number,
): Promise<{ name: string; address: string }> {
  for (const source of [db, masterPool]) {
    try {
      const result = await source.query<{ name: string | null; address: string | null }>(
        `SELECT name, address FROM companies WHERE id = $1 LIMIT 1`,
        [companyId],
      );
      if (result.rows[0]) {
        return {
          name: result.rows[0].name || "",
          address: result.rows[0].address || "",
        };
      }
    } catch {
      // Try the next database.
    }
  }
  return { name: "", address: "" };
}

async function loadWorkingDays(
  db: Pool,
  companyId: number,
  employeeId: number,
): Promise<number | null> {
  try {
    const result = await db.query<{ no_of_working_days: number | null }>(
      `SELECT no_of_working_days
       FROM employee_payroll
       WHERE company_id = $1 AND employee_id = $2
       ORDER BY id DESC
       LIMIT 1`,
      [companyId, employeeId],
    );
    const value = result.rows[0]?.no_of_working_days;
    if (value == null) return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

async function locatePayroll(
  companyId: number,
  employeeId: number,
): Promise<{ db: Pool; employee: EmpRow; payrollEmployeeId: number } | null> {
  const pools = await candidatePools(companyId);
  let employee: EmpRow | null = null;
  let employeeDb: Pool | null = null;

  for (const db of pools) {
    try {
      const found = await loadEmployee(db, companyId, employeeId);
      if (found) {
        employee = found;
        employeeDb = db;
        break;
      }
    } catch {
      // Employees table may not exist on this database.
    }
  }
  if (!employee || !employeeDb) return null;

  for (const db of pools) {
    try {
      await ensureSignatureColumn(db);
      let payrollEmployeeId: number | null = db === employeeDb ? employee.id : null;
      if (db !== employeeDb) {
        const other = await db.query<{ id: number }>(
          `SELECT id FROM employees
           WHERE company_id = $1 AND LOWER(employee_id) = LOWER($2)
           LIMIT 1`,
          [companyId, employee.employee_id],
        );
        payrollEmployeeId = other.rows[0]?.id ?? null;
      }
      if (!payrollEmployeeId) continue;
      const rows = await db.query(
        `SELECT id FROM payroll_records
         WHERE company_id = $1 AND employee_id = $2
         LIMIT 1`,
        [companyId, payrollEmployeeId],
      );
      if (rows.rows[0]) {
        return { db, employee, payrollEmployeeId };
      }
    } catch {
      // This database does not hold payroll for the employee.
    }
  }

  try {
    await ensureSignatureColumn(employeeDb);
  } catch {
    // Column is added again on the next successful payroll read.
  }
  return { db: employeeDb, employee, payrollEmployeeId: employee.id };
}

function toDetail(
  row: PayrollRow,
  employee: EmpRow,
  company: { name: string; address: string },
  workingDays: number | null,
): EmployeePayslipDetail {
  const { month, year } = monthYearOf(row);
  const earnings = splitEarnings(row.allowances);
  const overtime = num(row.overtime_pay) > 0 ? num(row.overtime_pay) : num(earnings.overtime);
  const signature =
    typeof row.employee_signature === "string" && row.employee_signature.trim()
      ? row.employee_signature
      : null;
  const generated = row.processed_at || row.created_at;

  return {
    id: Number(row.id),
    month,
    year,
    monthLabel: month >= 1 && month <= 12 ? `${MONTH_NAMES[month - 1]} ${year}` : `${year}`,
    status: signature ? "SIGNED" : "GENERATED",
    signatureUrl: signature ? "signed" : null,
    signatureSvg: signature,
    generatedAt: generated ? new Date(generated).toISOString() : null,
    basicRate: num(row.base_salary),
    workingDays: workingDays ?? 0,
    basicPay: num(row.base_salary),
    overtime,
    allowance: num(earnings.allowances),
    bonus: num(earnings.bonus),
    otherIncome: num(earnings.otherIncome),
    grossPay: num(row.gross_pay),
    deductions: num(sumComponents(row.deductions)),
    employeeCpf: num(row.cpf_employee),
    netPay: num(row.net_pay),
    employeeName: employee.name || "",
    employeeCode: employee.employee_id || "",
    designation: employee.designation || "",
    department: employee.department || "",
    icNo: employee.nric_number || employee.passport_number || "",
    companyName: company.name,
    companyAddress: company.address,
    employerCpf: num(row.cpf_employer),
    payPeriodStart: normalizePayPeriodDate(row.pay_period_start),
    payPeriodEnd: normalizePayPeriodDate(row.pay_period_end),
  };
}

function toPayslipData(detail: EmployeePayslipDetail, row: PayrollRow): PayslipData {
  return {
    companyName: detail.companyName,
    companyAddress: detail.companyAddress,
    employeeName: detail.employeeName,
    employeeDbId: Number(row.employee_id),
    employeeCode: detail.employeeCode,
    icNo: detail.icNo,
    department: detail.department,
    jobTitle: detail.designation,
    month: detail.month,
    year: detail.year,
    payPeriodStart: normalizePayPeriodDate(row.pay_period_start),
    payPeriodEnd: normalizePayPeriodDate(row.pay_period_end),
    basicRate: detail.basicRate,
    workingDays: detail.workingDays > 0 ? detail.workingDays : null,
    basicPay: detail.basicPay,
    overtime: detail.overtime,
    allowance: detail.allowance,
    bonus: detail.bonus,
    otherIncome: detail.otherIncome,
    grossPay: detail.grossPay,
    employeeCpf: detail.employeeCpf,
    netPay: detail.netPay,
    employerCpf: num(row.cpf_employer),
    otherDeductions: detail.deductions,
    employeeSignatureSvg: detail.signatureSvg,
  };
}

async function readPayrollRows(
  db: Pool,
  companyId: number,
  payrollEmployeeId: number,
  year?: number,
  month?: number,
  recordId?: number,
): Promise<PayrollRow[]> {
  if (recordId) {
    const result = await db.query<PayrollRow>(
      `SELECT * FROM payroll_records
       WHERE id = $1 AND company_id = $2 AND employee_id = $3
       LIMIT 1`,
      [recordId, companyId, payrollEmployeeId],
    );
    return result.rows;
  }

  if (year && month) {
    const result = await db.query<PayrollRow>(
      `SELECT * FROM payroll_records
       WHERE company_id = $1 AND employee_id = $2
         AND (
           (payroll_year = $3 AND payroll_month = $4)
           OR (
             EXTRACT(YEAR FROM pay_period_start) = $3
             AND EXTRACT(MONTH FROM pay_period_start) = $4
           )
         )
       ORDER BY id DESC
       LIMIT 1`,
      [companyId, payrollEmployeeId, year, month],
    );
    return result.rows;
  }

  const result = await db.query<PayrollRow>(
    `SELECT * FROM payroll_records
     WHERE company_id = $1 AND employee_id = $2
     ORDER BY COALESCE(payroll_year, 0) DESC, COALESCE(payroll_month, 0) DESC, id DESC`,
    [companyId, payrollEmployeeId],
  );
  const seen = new Set<string>();
  const unique: PayrollRow[] = [];
  for (const row of result.rows) {
    const parts = monthYearOf(row);
    const key = `${parts.year}-${parts.month}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(row);
  }
  return unique;
}

export async function listEmployeeMobilePayslips(
  companyId: number,
  employeeId: number,
): Promise<EmployeePayslipDetail[]> {
  const located = await locatePayroll(companyId, employeeId);
  if (!located) return [];
  const { db, employee, payrollEmployeeId } = located;
  const [company, workingDays, rows] = await Promise.all([
    loadCompany(db, companyId),
    loadWorkingDays(db, companyId, payrollEmployeeId),
    readPayrollRows(db, companyId, payrollEmployeeId),
  ]);
  return rows
    .map((row) => toDetail(row, employee, company, workingDays))
    .filter((row) => row.month >= 1 && row.year > 0);
}

export async function openEmployeeMobilePayslip(
  companyId: number,
  employeeId: number,
  year: number,
  month: number,
): Promise<EmployeePayslipDetail | null> {
  const located = await locatePayroll(companyId, employeeId);
  if (!located) return null;
  const { db, employee, payrollEmployeeId } = located;
  const rows = await readPayrollRows(db, companyId, payrollEmployeeId, year, month);
  const row = rows[0];
  if (!row) return null;
  const [company, workingDays] = await Promise.all([
    loadCompany(db, companyId),
    loadWorkingDays(db, companyId, payrollEmployeeId),
  ]);
  return toDetail(row, employee, company, workingDays);
}

export async function getEmployeeMobilePayslip(
  companyId: number,
  employeeId: number,
  recordId: number,
): Promise<EmployeePayslipDetail | null> {
  const located = await locatePayroll(companyId, employeeId);
  if (!located) return null;
  const { db, employee, payrollEmployeeId } = located;
  const rows = await readPayrollRows(db, companyId, payrollEmployeeId, undefined, undefined, recordId);
  const row = rows[0];
  if (!row) return null;
  const [company, workingDays] = await Promise.all([
    loadCompany(db, companyId),
    loadWorkingDays(db, companyId, payrollEmployeeId),
  ]);
  return toDetail(row, employee, company, workingDays);
}

export async function saveEmployeeMobilePayslipSignature(
  companyId: number,
  employeeId: number,
  recordId: number,
  strokes: unknown,
  width: number,
  height: number,
): Promise<EmployeePayslipDetail | null> {
  const svg = signatureStrokesToSvg(strokes, width, height);
  if (!svg) return null;
  const located = await locatePayroll(companyId, employeeId);
  if (!located) return null;
  const { db, employee, payrollEmployeeId } = located;
  const updated = await db.query<PayrollRow>(
    `UPDATE payroll_records
     SET employee_signature = $1, updated_at = NOW()
     WHERE id = $2 AND company_id = $3 AND employee_id = $4
     RETURNING *`,
    [svg, recordId, companyId, payrollEmployeeId],
  );
  const row = updated.rows[0];
  if (!row) return null;
  const [company, workingDays] = await Promise.all([
    loadCompany(db, companyId),
    loadWorkingDays(db, companyId, payrollEmployeeId),
  ]);
  return toDetail(row, employee, company, workingDays);
}

export async function renderEmployeeMobilePayslipPdf(
  companyId: number,
  employeeId: number,
  recordId: number,
): Promise<{ buffer: Buffer; filename: string } | null> {
  const located = await locatePayroll(companyId, employeeId);
  if (!located) return null;
  const { db, employee, payrollEmployeeId } = located;
  const rows = await readPayrollRows(db, companyId, payrollEmployeeId, undefined, undefined, recordId);
  const row = rows[0];
  if (!row) return null;
  const [company, workingDays] = await Promise.all([
    loadCompany(db, companyId),
    loadWorkingDays(db, companyId, payrollEmployeeId),
  ]);
  const detail = toDetail(row, employee, company, workingDays);
  const pdfBuffer = await generatePayslipPdf(toPayslipData(detail, row));
  return {
    buffer: pdfBuffer,
    filename: getPayslipDownloadFileName(detail.employeeName, detail.month, detail.year),
  };
}
