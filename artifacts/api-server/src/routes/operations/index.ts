import fs from "fs";
import path from "path";
import { Router, type IRouter, type Request, type Response } from "express";
import bcrypt from "bcryptjs";
import { pool, db, masterDb, settingsTable, companiesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { resolveSmtpSettings, createMailTransporter } from "../../lib/smtp.js";
import { nextDocNumber } from "../../lib/running-numbers.js";
import {
  mimeForStoredFile,
  resolveStoredEmployeeDocument,
  saveEmployeeDocumentUpload,
} from "../../lib/operations-upload";
import {
  batchProcessPayrollCompany,
  downloadPayslipForConfigCompany,
  downloadPayslipsBatchForPeriodCompany,
  downloadPayslipsCompany,
  previewPayslipCompany,
  processIndividualPayrollCompany,
  repairPayrollMonthSnapshots,
  savePayrollMonthSnapshot,
  syncEmployeeSalaryFromPayrollConfig,
  syncPayrollConfigFromEmployee,
  viewPayslipCompany,
} from "../../operations-8june/company-payroll-process";
import {
  getEmployeeMobilePayslip,
  listEmployeeMobilePayslips,
  openEmployeeMobilePayslip,
  renderEmployeeMobilePayslipPdf,
  saveEmployeeMobilePayslipSignature,
  signatureStrokesToSvg,
} from "../../operations-8june/employee-mobile-payslip";
import {
  postAssetDisposalJE,
  reverseAssetDisposalJE,
} from "../../lib/asset-disposal-auto-post.js";
import { removeJournalEntriesForRef } from "../../lib/journal-entry-remove.js";
import { backfillAssetDepreciationJEs } from "../../lib/asset-depreciation-auto-post.js";
import {
  consumeFaceToken,
  createLivenessChallenge,
  invalidateEmployeeFaceEmbedding,
  verifyEmployeeFace,
} from "../../lib/face-attendance.js";

declare module "express-session" {
  interface SessionData {
    userId?: number;
    companyId?: number;
    isAdmin?: boolean;
    employeeId?: number;
    isEmployee?: boolean;
    attendanceUsername?: string;
  }
}

const router: IRouter = Router();

// ── Helpers ───────────────────────────────────────────────────────────────────

function requireAuth(req: Request, res: Response): boolean {
  if (!req.session.userId) {
    res.status(401).json({ error: "Unauthorized" });
    return false;
  }
  return true;
}

function requireCompany(req: Request, res: Response): boolean {
  if (!req.session.companyId) {
    res.status(400).json({ error: "No company selected" });
    return false;
  }
  return true;
}

function snakeToCamel(str: string): string {
  return str.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}

function camelToSnake(str: string): string {
  return str.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

function rowToCamel(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[snakeToCamel(k)] = v;
  }
  return out;
}

function bodyToSnake(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if (v === undefined) continue;
    out[camelToSnake(k)] = v;
  }
  return out;
}

const TIMESTAMP_FIELDS = new Set([
  "purchaseDate",
  "warrantyExpiry",
  "depreciationStartDate",
  "joinDate",
  "dateOfBirth",
  "passportExpiry",
  "visaExpiry",
  "nricExpiry",
  "createdAt",
  "updatedAt",
  "expiryDate",
  "dateAssigned",
  "dateReturned",
  "serviceDate",
  "nextMaintenanceDate",
  "payPeriodStart",
  "payPeriodEnd",
  "processedAt",
  "supportRequestDate",
  "effectiveFrom",
  "effectiveTo",
  "paymentDate",
  "issueDate",
]);

function parseDates(obj: Record<string, unknown>): Record<string, unknown> {
  const out = { ...obj };
  for (const key of Object.keys(out)) {
    const val = out[key];
    if (val instanceof Date) {
      out[key] = val.toISOString();
    } else if (TIMESTAMP_FIELDS.has(key) && val != null && typeof val !== "string") {
      out[key] = new Date(val as string | number).toISOString();
    }
  }
  return out;
}

const JSONB_COLUMNS = new Set(["allowances", "deductions"]);

function formatRow(row: Record<string, unknown>): Record<string, unknown> {
  const camel = rowToCamel(row);
  if ("disposal_note" in row) {
    // Existing disposal reports parse the summary from description.
    const disposed = ["disposed", "retired"].includes(String(row.status).toLowerCase());
    camel.description = disposed ? row.disposal_note ?? row.description : assetNotes(row.description);
    delete camel.disposalNote;
  }
  // Some drivers expose reserved-like column names inconsistently
  const rawType = row.type ?? row["type"] ?? row.asset_type ?? row["asset_type"];
  if (camel.type == null && rawType != null) camel.type = rawType;
  if (camel.type == null && row.asset_type != null) camel.type = row.asset_type;
  for (const key of ["allowances", "deductions"]) {
    if (typeof camel[key] === "string") {
      try {
        camel[key] = JSON.parse(camel[key] as string);
      } catch {
        /* keep raw */
      }
    }
  }
  for (const key of ["baseSalary", "cost", "salary", "annualSalary", "grossPay", "netPay", "hoursCharged"]) {
    if (camel[key] != null && typeof camel[key] !== "string") {
      camel[key] = String(camel[key]);
    }
  }
  for (const key of ["id", "employeeId", "payrollConfigId", "companyId", "userId", "vendorId", "customerId"]) {
    if (camel[key] != null && typeof camel[key] !== "number") {
      const num = Number(camel[key]);
      if (Number.isFinite(num)) camel[key] = num;
    }
  }
  if (typeof camel.hasLicense === "boolean") {
    /* ok */
  } else if (camel.hasLicense != null) {
    camel.hasLicense = Boolean(camel.hasLicense);
  }
  // Never expose hashed credentials to client
  delete camel.attendancePasswordHash;
  delete camel.attendance_password_hash;
  return parseDates(camel);
}

function formatRows(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map(formatRow);
}

const EMPLOYEE_SCAN_FIELDS = ["passportScan", "visaScan", "nricScan", "profilePhoto"] as const;

async function persistEmployeeScanUploads(
  body: Record<string, unknown>,
  keepExistingOnBlank: boolean,
): Promise<void> {
  for (const key of EMPLOYEE_SCAN_FIELDS) {
    const value = body[key];
    if (typeof value !== "string" || value.trim() === "") {
      if (keepExistingOnBlank) delete body[key];
      else body[key] = null;
      continue;
    }
    if (value.startsWith("data:")) {
      // Keep small scans inline in the DB so company DB backups still open after restore.
      // Larger files still go to disk under uploads/employee-documents.
      const approxBytes = Math.floor(((value.split(",")[1] || value).length * 3) / 4);
      if (approxBytes > 0 && approxBytes <= 1_500_000) {
        body[key] = value;
        continue;
      }
      const prefix =
        key === "passportScan"
          ? "passport"
          : key === "visaScan"
          ? "visa"
          : key === "profilePhoto"
          ? "photo"
          : "nric";
      body[key] = await saveEmployeeDocumentUpload(value, prefix);
    }
  }
}

function sendStoredEmployeeFile(res: Response, stored: unknown): void {
  const value = typeof stored === "string" ? stored : "";
  if (!value) {
    res.status(404).json({
      error: "File missing on server. Please upload the document again.",
      code: "FILE_MISSING",
    });
    return;
  }
  if (value.startsWith("data:")) {
    const match = value.match(/^data:([^;,]+)(;base64)?,([\s\S]*)$/);
    if (!match) {
      res.status(404).json({
        error: "File missing on server. Please upload the document again.",
        code: "FILE_MISSING",
      });
      return;
    }
    const mime = match[1] || "application/octet-stream";
    const buf = match[2] ? Buffer.from(match[3], "base64") : Buffer.from(decodeURIComponent(match[3]));
    res.setHeader("Content-Type", mime);
    res.setHeader("Content-Disposition", "inline");
    res.send(buf);
    return;
  }
  const absolute = resolveStoredEmployeeDocument(value);
  if (!absolute) {
    console.warn("[operations] employee file not on disk:", value);
    res.status(404).json({
      error: "File missing on server. Please upload the document again.",
      code: "FILE_MISSING",
    });
    return;
  }
  const filename = path.basename(absolute).replace(/"/g, "");
  res.setHeader("Content-Type", mimeForStoredFile(absolute));
  res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
  fs.createReadStream(absolute).pipe(res);
}

function parseId(param: string | string[] | undefined): number | null {
  const raw = Array.isArray(param) ? param[0] : param;
  const id = parseInt(raw ?? "", 10);
  return Number.isFinite(id) ? id : null;
}

async function nextCsrNumber(companyId: number): Promise<string> {
  const result = await pool.query(
    `SELECT csr_number FROM service_reports WHERE company_id = $1 ORDER BY id DESC LIMIT 1`,
    [companyId],
  );
  const last = result.rows[0]?.csr_number as string | undefined;
  const match = last?.match(/CSR-(\d+)/i);
  const next = match ? parseInt(match[1], 10) + 1 : 1;
  return `CSR-${String(next).padStart(4, "0")}`;
}

async function nextEmployeeCode(companyId: number): Promise<string> {
  const result = await pool.query(
    `SELECT employee_id FROM employees WHERE company_id = $1 ORDER BY id DESC LIMIT 1`,
    [companyId],
  );
  const last = result.rows[0]?.employee_id as string | undefined;
  const match = last?.match(/(\d+)$/);
  const next = match ? parseInt(match[1], 10) + 1 : 1;
  return `EMP-${String(next).padStart(4, "0")}`;
}

function generateSecureTemporaryPassword(): string {
  const uppers = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lowers = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const specials = "@#$%&*!";

  let pwd = "";
  pwd += uppers[Math.floor(Math.random() * uppers.length)];
  pwd += uppers[Math.floor(Math.random() * uppers.length)];
  pwd += lowers[Math.floor(Math.random() * lowers.length)];
  pwd += lowers[Math.floor(Math.random() * lowers.length)];
  pwd += lowers[Math.floor(Math.random() * lowers.length)];
  pwd += digits[Math.floor(Math.random() * digits.length)];
  pwd += digits[Math.floor(Math.random() * digits.length)];
  pwd += specials[Math.floor(Math.random() * specials.length)];
  pwd += digits[Math.floor(Math.random() * digits.length)];
  pwd += lowers[Math.floor(Math.random() * lowers.length)];

  return pwd.split("").sort(() => Math.random() - 0.5).join("");
}

async function generateUniqueAttendanceUsername(
  queryable: { query: (sql: string, params?: any[]) => Promise<any> },
  companyId: number,
  employeeCode: string,
  name: string,
): Promise<string> {
  const cleanCode = String(employeeCode || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  const baseUsername = cleanCode
    ? `emp_${cleanCode}`
    : `emp_${String(name || "user").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8)}`;

  let candidate = baseUsername;
  let counter = 1;
  while (true) {
    const existing = await queryable.query(
      `SELECT id FROM employees WHERE company_id = $1 AND LOWER(attendance_username) = LOWER($2) AND COALESCE(is_deleted, 0) = 0 LIMIT 1`,
      [companyId, candidate],
    );
    if (!existing.rows[0]) return candidate;
    candidate = `${baseUsername}_${counter}`;
    counter++;
  }
}

function buildInsert(
  table: string,
  companyId: number,
  body: Record<string, unknown>,
  allowedColumns: string[],
): { sql: string; values: unknown[] } {
  const snake = bodyToSnake(body);
  const cols = ["company_id"];
  const vals: unknown[] = [companyId];
  const placeholders: string[] = ["$1"];
  let idx = 2;

  for (const col of allowedColumns) {
    if (snake[col] === undefined) continue;
    cols.push(col);
    let val = snake[col];
    if (JSONB_COLUMNS.has(col) && val != null && typeof val !== "string") {
      val = JSON.stringify(val);
    }
    vals.push(val);
    placeholders.push(JSONB_COLUMNS.has(col) ? `$${idx}::jsonb` : `$${idx}`);
    idx++;
  }

  return {
    sql: `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${placeholders.join(", ")}) RETURNING *`,
    values: vals,
  };
}

function buildUpdate(
  table: string,
  id: number,
  companyId: number,
  body: Record<string, unknown>,
  allowedColumns: string[],
): { sql: string; values: unknown[] } | null {
  const snake = bodyToSnake(body);
  const sets: string[] = [];
  const vals: unknown[] = [];
  let idx = 1;

  for (const col of allowedColumns) {
    if (snake[col] === undefined) continue;
    let val = snake[col];
    if (JSONB_COLUMNS.has(col) && val != null && typeof val !== "string") {
      val = JSON.stringify(val);
    }
    sets.push(`${col} = $${idx}${JSONB_COLUMNS.has(col) ? "::jsonb" : ""}`);
    vals.push(val);
    idx++;
  }

  if (sets.length === 0) return null;

  vals.push(id, companyId);
  return {
    sql: `UPDATE ${table} SET ${sets.join(", ")} WHERE id = $${idx} AND company_id = $${idx + 1} RETURNING *`,
    values: vals,
  };
}

function calculateSingaporeCpf(params: {
  grossSalary: number;
  basicSalary?: number;
  age?: number;
  citizenshipStatus?: string;
  employeeRate?: number;
  employerRate?: number;
}) {
  const gross = Number(params.grossSalary) || 0;
  const age = params.age ?? 30;
  const cpfCeiling = 8000;
  const ordinaryWages = Math.min(gross, cpfCeiling);

  let employeeRate = params.employeeRate;
  let employerRate = params.employerRate;

  if (params.citizenshipStatus === "foreigner") {
    employeeRate = 0;
    employerRate = 0;
  } else {
    if (employeeRate == null) {
      if (age <= 55) employeeRate = 0.2;
      else if (age <= 60) employeeRate = 0.13;
      else if (age <= 65) employeeRate = 0.075;
      else employeeRate = 0.05;
    }
    if (employerRate == null) {
      if (age <= 55) employerRate = 0.17;
      else if (age <= 60) employerRate = 0.13;
      else if (age <= 65) employerRate = 0.09;
      else employerRate = 0.075;
    }
  }

  const employeeCpf = Math.round(ordinaryWages * employeeRate * 100) / 100;
  const employerCpf = Math.round(ordinaryWages * employerRate * 100) / 100;
  const netPay = Math.round((gross - employeeCpf) * 100) / 100;

  return {
    grossPay: gross,
    cpfApplicableSalary: ordinaryWages,
    employeeCpf,
    employerCpf,
    totalCpf: employeeCpf + employerCpf,
    employeeCpfRate: employeeRate * 100,
    employerCpfRate: employerRate * 100,
    netPay,
  };
}

function mapPayrollConfigRow(row: Record<string, unknown>, emp?: Record<string, unknown>) {
  const camel = formatRow(row);
  const allowances =
    (camel.allowances as Record<string, number>) ?? {};
  const deductions =
    (camel.deductions as Record<string, number>) ?? {};

  const baseSalary = Number(camel.baseSalary ?? 0);
  const storedOvertimeRate = camel.overtimeRate != null ? Number(camel.overtimeRate) : NaN;
  const overtimeRate = Number.isFinite(storedOvertimeRate) && storedOvertimeRate > 0
    ? String(storedOvertimeRate)
    : baseSalary > 0
      ? String(Math.round((baseSalary / 176) * 100) / 100)
      : "0";

  const effectiveFromRaw = camel.effectiveFrom ?? camel.createdAt;
  const effectiveFrom =
    effectiveFromRaw != null ? String(effectiveFromRaw).slice(0, 10) : undefined;

  return {
    id: camel.id,
    employeeId: camel.employeeId,
    employeeName: emp?.name ?? "",
    employeeEmail: emp?.email ?? "",
    department: emp?.department ?? "",
    designation: emp?.designation ?? "",
    nationality: emp?.nationality,
    baseSalary: String(camel.baseSalary ?? "0"),
    payrollPeriod: camel.payrollPeriod ?? "monthly",
    hourlyRate: camel.hourlyRate != null ? String(camel.hourlyRate) : undefined,
    overtimeRate,
    allowances,
    deductions,
    taxRate: camel.taxRate != null ? String(camel.taxRate) : "0.00",
    cpfRate: String(camel.cpfEmployeeRate ?? camel.cpfRate ?? "20"),
    cpfAmount: camel.cpfAmount != null ? String(camel.cpfAmount) : undefined,
    employerCpfRate: String(camel.cpfEmployerRate ?? camel.employerCpfRate ?? "17"),
    employerCpfAmount:
      camel.employerCpfAmount != null ? String(camel.employerCpfAmount) : undefined,
    netSalary: camel.netSalary != null ? String(camel.netSalary) : undefined,
    noOfWorkingDays: camel.noOfWorkingDays != null ? Number(camel.noOfWorkingDays) : undefined,
    isActive: camel.isActive ?? true,
    effectiveFrom,
    effectiveTo: camel.effectiveTo != null ? String(camel.effectiveTo).slice(0, 10) : undefined,
    createdAt: camel.createdAt,
    updatedAt: camel.updatedAt,
  };
}

function singaporeDateOnly(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Singapore",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(value);
  }
  const raw = String(value ?? "");
  if (!raw) return "";
  if (raw.includes("T")) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Singapore",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(parsed);
    }
  }
  return raw.slice(0, 10);
}

function mapPayrollRecordRow(row: Record<string, unknown>, emp?: Record<string, unknown>) {
  const camel = formatRow(row);
  const payPeriodStart = singaporeDateOnly(camel.payPeriodStart);
  const payPeriodEnd = singaporeDateOnly(camel.payPeriodEnd);
  const [yearStr, monthStr] = payPeriodStart.split("-");
  const derivedYear = parseInt(yearStr, 10);
  const derivedMonth = parseInt(monthStr, 10);
  const payrollYear = Number(camel.payrollYear) || derivedYear;
  const payrollMonth = Number(camel.payrollMonth) || derivedMonth;

  return {
    id: camel.id,
    employeeId: camel.employeeId,
    employeeName: emp?.name ?? "",
    employeeEmail: emp?.email ?? "",
    department: emp?.department ?? "",
    designation: emp?.designation ?? "",
    payrollConfigId: camel.payrollConfigId,
    payPeriodStart,
    payPeriodEnd,
    payrollYear: Number.isFinite(payrollYear) ? payrollYear : undefined,
    payrollMonth: Number.isFinite(payrollMonth) ? payrollMonth : undefined,
    baseSalary:
      camel.baseSalary != null && String(camel.baseSalary).trim() !== ""
        ? String(camel.baseSalary)
        : null,
    overtimeHours: String(camel.overtimeHours ?? "0.00"),
    overtimePay: String(camel.overtimePay ?? "0.00"),
    allowances:
      camel.allowances && typeof camel.allowances === "object" ? camel.allowances : {},
    deductions:
      camel.deductions && typeof camel.deductions === "object" ? camel.deductions : {},
    grossPay: String(camel.grossPay ?? "0"),
    taxDeduction: "0.00",
    cpfDeduction: String(camel.cpfEmployee ?? "0"),
    cpfEmployer: String(camel.cpfEmployer ?? "0"),
    netPay: String(camel.netPay ?? "0"),
    status: camel.status ?? "draft",
    paymentDate: camel.processedAt,
    notes: undefined,
    createdAt: camel.createdAt,
    updatedAt: camel.processedAt ?? camel.createdAt,
  };
}

async function fetchEmployeeMap(companyId: number): Promise<Map<number, Record<string, unknown>>> {
  const result = await pool.query(
    `SELECT * FROM employees WHERE company_id = $1`,
    [companyId],
  );
  const map = new Map<number, Record<string, unknown>>();
  for (const row of result.rows) {
    const formatted = formatRow(row);
    map.set(formatted.id as number, formatted);
  }
  return map;
}

function mapPayrollBody(body: Record<string, unknown>): Record<string, unknown> {
  const mapped = { ...body };
  // Frontend sends cpfRate / employerCpfRate — persist as company columns too.
  if (mapped.cpfRate != null && mapped.cpfEmployeeRate == null) {
    mapped.cpfEmployeeRate = mapped.cpfRate;
  }
  if (mapped.employerCpfRate != null && mapped.cpfEmployerRate == null) {
    mapped.cpfEmployerRate = mapped.employerCpfRate;
  }
  if (mapped.workingDays != null && mapped.noOfWorkingDays == null) {
    mapped.noOfWorkingDays = mapped.workingDays;
  }
  // UI-only fields — never persist
  delete mapped.workingDays;
  delete mapped.citizenshipStatus;
  delete mapped.citizenshipDisplay;
  delete mapped.dateOfBirth;
  delete mapped.age;
  return mapped;
}

const ASSET_COLUMNS = [
  "tag", "type", "category", "serial", "model", "manufacturer", "status", "condition",
  "assigned_to", "location", "vendor", "vendor_id", "invoice_number", "purchase_date",
  "warranty_expiry", "cost", "depreciation_start_date", "useful_life_years",
  "useful_life_unit", "depreciation_method", "residual_value", "depreciation_frequency",
  "depreciation_book", "asset_image", "description", "has_license",
  "disposal_date", "disposal_type", "disposal_journal_id",
];

const EMPLOYEE_COLUMNS = [
  "employee_id", "user_id", "name", "email", "phone", "gender", "address", "department",
  "designation", "supervisor_id", "worksite_id", "join_date", "status", "salary",
  "annual_salary", "employment_type", "work_type", "per_hour_charge", "nationality",
  "pr_status", "date_of_birth", "passport_number", "passport_expiry", "visa_number",
  "visa_expiry", "visa_type", "visa_remarks", "nric_number", "nric_expiry",
  "passport_scan", "visa_scan", "nric_scan", "bank_account", "bank_name",
  "demobilization_date", "demob_letter_name",
  "profile_photo", "attendance_username", "attendance_password", "attendance_password_hash", "attendance_status", "attendance_last_login",
];

let _empDemobColsPromise: Promise<void> | null = null;
async function ensureEmployeeDemobColumns() {
  if (!_empDemobColsPromise) {
    _empDemobColsPromise = (async () => {
      await pool.query(`ALTER TABLE employees ADD COLUMN IF NOT EXISTS demobilization_date timestamptz`).catch(() => {});
      await pool.query(`ALTER TABLE employees ADD COLUMN IF NOT EXISTS demob_letter_name text`).catch(() => {});
    })();
  }
  await _empDemobColsPromise;
}

const DEPENDENT_COLUMNS = [
  "employee_id", "name", "relationship", "passport_number", "passport_expiry",
  "visa_number", "visa_expiry", "visa_type",
];

const IR8A_EMPLOYER_COLUMNS = [
  "employer_name", "uen", "address", "signatory_name", "designation", "declaration_date", "signature",
];

const LICENSE_COLUMNS = [
  "asset_id", "name", "license_key", "type", "seats", "vendor_id", "purchase_date",
  "expiry_date", "cost", "renewal_cycle", "status", "notes",
];

const ASSIGNMENT_COLUMNS = ["asset_id", "employee_id", "date_assigned", "date_returned", "notes"];

const MAINTENANCE_COLUMNS = [
  "asset_id", "issue_description", "resolution", "service_date", "next_maintenance_date", "cost",
];

const PAYROLL_CONFIG_COLUMNS = [
  "employee_id", "base_salary", "payroll_period",
  "hourly_rate", "overtime_rate", "no_of_working_days",
  "cpf_employee_rate", "cpf_employer_rate",
  "tax_rate", "cpf_rate", "cpf_amount", "employer_cpf_rate", "employer_cpf_amount", "net_salary",
  "allowances", "deductions", "bank_name", "bank_account", "is_active",
  "effective_from", "effective_to",
];

const PAYROLL_RECORD_COLUMNS = [
  "employee_id", "payroll_config_id", "pay_period_start", "pay_period_end",
  "base_salary", "allowances", "deductions",
  "gross_pay", "net_pay", "cpf_employee", "cpf_employer", "status", "processed_at",
];

const SERVICE_REPORT_COLUMNS = [
  "csr_number", "customer_id", "customer_name", "customer_address", "customer_contact_person",
  "customer_phone", "customer_email", "support_requested_by", "support_request_date",
  "problem_description", "engineer_id", "service_date", "service_time", "hours_charged",
  "service_details", "remarks", "priority_level", "status", "created_by",
];

async function insertDependents(
  companyId: number,
  employeeId: number,
  dependents: Record<string, unknown>[] | undefined,
) {
  if (!dependents?.length) return;
  for (const dep of dependents) {
    const payload = { ...dep, employeeId };
    const { sql, values } = buildInsert("dependents", companyId, payload, DEPENDENT_COLUMNS);
    await pool.query(sql, values);
  }
}

// ── ASSETS ────────────────────────────────────────────────────────────────────

/** Heal newer Fixed Asset columns (image / depreciation / disposal settings) on tenant DBs. */
// Legacy disposals overwrote the description and appended a reversal marker.
function assetNotes(value: unknown, reversing = false) {
  if (typeof value !== "string") return value;
  if (value === "Disposal reversed") return null;
  const notes = value.replace(/ · Disposal reversed on \d{4}-\d{2}-\d{2}$/, "");
  if (!reversing && notes === value) return value;
  return /^Disposed on \d{4}-\d{2}-\d{2} · Type: [^·]+ · (?:Sale amount: S\$ [\d.]+ · )?NBV: S\$ -?[\d.]+ · Acc\. Dep: S\$/.test(notes)
    ? null : notes;
}

async function ensureAssetsSchema(): Promise<void> {
  for (const stmt of [
    `ALTER TABLE assets ADD COLUMN IF NOT EXISTS useful_life_unit TEXT`,
    `ALTER TABLE assets ADD COLUMN IF NOT EXISTS residual_value TEXT`,
    `ALTER TABLE assets ADD COLUMN IF NOT EXISTS depreciation_frequency TEXT`,
    `ALTER TABLE assets ADD COLUMN IF NOT EXISTS depreciation_book TEXT`,
    `ALTER TABLE assets ADD COLUMN IF NOT EXISTS asset_image TEXT`,
    `ALTER TABLE assets ADD COLUMN IF NOT EXISTS disposal_date TEXT`,
    `ALTER TABLE assets ADD COLUMN IF NOT EXISTS disposal_type TEXT`,
    `ALTER TABLE assets ADD COLUMN IF NOT EXISTS disposal_journal_id INTEGER`,
  ]) {
    await pool.query(stmt).catch(() => undefined);
  }
  await pool.query("ALTER TABLE assets ADD COLUMN IF NOT EXISTS disposal_note TEXT");
}

router.get("/assets", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    await ensureAssetsSchema();
    try {
      if (req.session.userId) {
        await backfillAssetDepreciationJEs(req.session.companyId!, req.session.userId);
      }
    } catch (err) {
      console.warn("asset depreciation journal backfill failed", err);
    }
    const result = await pool.query(
      `SELECT * FROM assets WHERE company_id = $1 ORDER BY id DESC`,
      [req.session.companyId],
    );
    res.json(formatRows(result.rows));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch assets" });
  }
});

router.get("/assets/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    await ensureAssetsSchema();
    const result = await pool.query(
      `SELECT * FROM assets WHERE id = $1 AND company_id = $2`,
      [id, req.session.companyId],
    );
    if (!result.rows[0]) { res.status(404).json({ error: "Asset not found" }); return; }
    res.json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch asset" });
  }
});

router.post("/assets", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    await ensureAssetsSchema();
    const tag = await nextDocNumber("fa", req.session.companyId!);
    const body = {
      status: "available",
      serial: "",
      type: "Asset",
      category: "Hardware",
      ...req.body,
      tag: (typeof req.body?.tag === "string" && req.body.tag.trim()) ? req.body.tag.trim() : tag,
    };
    if (!body.serial) body.serial = "";
    if (!body.type) body.type = "Asset";
    if (!body.category) body.category = "Hardware";
    // Don't insert blank image as NULL column noise
    if (body.assetImage == null || body.assetImage === "") delete body.assetImage;
    const { sql, values } = buildInsert("assets", req.session.companyId!, body, ASSET_COLUMNS);
    const result = await pool.query(sql, values);
    res.status(201).json(formatRow(result.rows[0]));
  } catch (err: any) {
    console.error("Asset creation error:", err);
    res.status(500).json({ error: err?.message ?? "Failed to create asset" });
  }
});

router.put("/assets/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    await ensureAssetsSchema();
    const updateBody = { ...req.body };
    if (typeof updateBody.description === "string" && updateBody.description.startsWith("Disposed on ")) {
      const current = await pool.query(
        "SELECT disposal_note FROM assets WHERE id = $1 AND company_id = $2",
        [id, req.session.companyId],
      );
      if (current.rows[0]?.disposal_note === updateBody.description) delete updateBody.description;
    }
    if ("serial" in updateBody && (updateBody.serial === null || updateBody.serial === undefined)) {
      updateBody.serial = "";
    }
    // Explicit empty/null clears the stored primary image.
    if ("assetImage" in updateBody && (updateBody.assetImage == null || updateBody.assetImage === "")) {
      updateBody.assetImage = null;
    }
    const built = buildUpdate("assets", id, req.session.companyId!, updateBody, ASSET_COLUMNS);
    if (!built) { res.status(400).json({ error: "No fields to update" }); return; }
    const result = await pool.query(built.sql, built.values);
    if (!result.rows[0]) { res.status(404).json({ error: "Asset not found" }); return; }
    res.json(formatRow(result.rows[0]));
  } catch (err: any) {
    console.error("Asset update error:", err);
    res.status(500).json({ error: err?.message ?? "Failed to update asset" });
  }
});

/** Dispose a fixed asset: validate dates, post disposal JE, set status=disposed, stop future dep. */
router.post("/assets/:id/dispose", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }

  const companyId = req.session.companyId!;
  const userId = req.session.userId!;
  const {
    disposalDate,
    disposalType,
    saleAmount,
    remarks,
  } = req.body as {
    disposalDate?: string;
    disposalType?: string;
    saleAmount?: number | string;
    remarks?: string;
  };

  if (!disposalDate || !/^\d{4}-\d{2}-\d{2}$/.test(disposalDate)) {
    res.status(400).json({ error: "Disposal date is required (YYYY-MM-DD)." });
    return;
  }
  if (!disposalType || !String(disposalType).trim()) {
    res.status(400).json({ error: "Disposal type is required." });
    return;
  }

  try {
    await ensureAssetsSchema();
    const existing = await pool.query(
      `SELECT * FROM assets WHERE id = $1 AND company_id = $2`,
      [id, companyId],
    );
    const row = existing.rows[0];
    if (!row) { res.status(404).json({ error: "Asset not found" }); return; }

    const status = String(row.status || "").toLowerCase();
    if (status === "disposed" || status === "retired") {
      res.status(409).json({ error: "This asset is already disposed. Reverse the disposal before disposing again." });
      return;
    }

    const purchaseRaw = row.purchase_date || row.purchaseDate || null;
    const startRaw = row.depreciation_start_date || row.depreciationStartDate || null;
    const disposalDt = new Date(`${disposalDate}T00:00:00`);
    if (Number.isNaN(disposalDt.getTime())) {
      res.status(400).json({ error: "Invalid disposal date." });
      return;
    }

    const dateChecks: { label: string; value: string }[] = [];
    if (purchaseRaw) dateChecks.push({ label: "Purchase Date", value: String(purchaseRaw).slice(0, 10) });
    if (startRaw) dateChecks.push({ label: "Available-for-use Date", value: String(startRaw).slice(0, 10) });
    for (const check of dateChecks) {
      const base = new Date(`${check.value}T00:00:00`);
      if (!Number.isNaN(base.getTime()) && disposalDt.getTime() <= base.getTime()) {
        res.status(400).json({
          error: `Disposal Date must be after the ${check.label} (${check.value}).`,
        });
        return;
      }
    }
    if (dateChecks.length === 0) {
      res.status(400).json({
        error: "Asset is missing Purchase Date / Available-for-use Date. Update the asset before disposing.",
      });
      return;
    }

    const isWriteOff = String(disposalType) === "write_off";
    const sale = isWriteOff ? 0 : Math.max(0, Number(saleAmount) || 0);
    if (String(disposalType) === "sale" && sale <= 0) {
      res.status(400).json({ error: "Sale amount is required for a sale disposal." });
      return;
    }

    const posted = await postAssetDisposalJE({
      companyId,
      userId,
      asset: row,
      assetId: id,
      disposalDate,
      disposalType: String(disposalType),
      saleAmount: sale,
      remarks: remarks ? String(remarks) : undefined,
    });

    const noteParts = [
      `Disposed on ${disposalDate}`,
      `Type: ${String(disposalType).replace(/_/g, " ")}`,
      !isWriteOff && sale > 0 ? `Sale amount: S$ ${sale.toFixed(2)}` : null,
      `NBV: S$ ${posted.books.nbv.toFixed(2)}`,
      `Acc. Dep: S$ ${posted.books.accDep.toFixed(2)}`,
      isWriteOff
        ? `Write-off expense: S$ ${posted.books.nbv.toFixed(2)}`
        : `${posted.gainLoss >= 0 ? "Gain" : "Loss"}: S$ ${Math.abs(posted.gainLoss).toFixed(2)}`,
      remarks?.trim() ? `Remarks: ${String(remarks).trim()}` : null,
      posted.journalEntryId ? `JE#${posted.journalEntryId}` : null,
    ].filter(Boolean);

    const updated = await pool.query(
      `UPDATE assets SET
         status = 'disposed',
         disposal_date = $1,
         disposal_type = $2,
         disposal_journal_id = $3,
         disposal_note = $4,
         assigned_to = NULL
       WHERE id = $5 AND company_id = $6
       RETURNING *`,
      [
        disposalDate,
        String(disposalType),
        posted.journalEntryId || null,
        noteParts.join(" · "),
        id,
        companyId,
      ],
    );

    res.json({
      asset: formatRow(updated.rows[0]),
      journalEntryId: posted.journalEntryId || null,
      books: posted.books,
      gainLoss: posted.gainLoss,
    });
  } catch (err: any) {
    console.error("Asset dispose error:", err);
    res.status(500).json({ error: err?.message ?? "Failed to dispose asset" });
  }
});

/** Reverse a disposal (restores Active/Available status + reverses JE). */
async function handleReverseDisposal(req: any, res: any): Promise<void> {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }

  const companyId = req.session.companyId!;
  const userId = req.session.userId!;
  const reversalDate =
    (typeof req.body?.reversalDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.body.reversalDate)
      ? req.body.reversalDate
      : new Date().toISOString().slice(0, 10));

  try {
    await ensureAssetsSchema();
    const existing = await pool.query(
      `SELECT * FROM assets WHERE id = $1 AND company_id = $2`,
      [id, companyId],
    );
    const row = existing.rows[0];
    if (!row) { res.status(404).json({ error: "Asset not found" }); return; }

    const status = String(row.status || "").toLowerCase();
    if (status !== "disposed" && status !== "retired") {
      res.status(400).json({ error: "Asset is not disposed." });
      return;
    }

    await reverseAssetDisposalJE({ companyId, userId, assetId: id, reversalDate });

    const updated = await pool.query(
      `UPDATE assets SET
         status = 'available',
         disposal_date = NULL,
         disposal_type = NULL,
         disposal_journal_id = NULL,
         disposal_note = NULL,
         description = $1
       WHERE id = $2 AND company_id = $3
       RETURNING *`,
      [assetNotes(row.description, true), id, companyId],
    );

    res.json({ asset: formatRow(updated.rows[0]), reversed: true });
  } catch (err: any) {
    console.error("Asset reverse-disposal error:", err);
    res.status(500).json({ error: err?.message ?? "Failed to reverse disposal" });
  }
}

router.post("/assets/:id/reverse-disposal", handleReverseDisposal);
router.delete("/assets/:id/dispose", handleReverseDisposal);

/** Update an asset disposal record: update date, type, sale amount, remarks, re-post JE. */
router.put("/assets/:id/dispose", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }

  const companyId = req.session.companyId!;
  const userId = req.session.userId!;
  const {
    disposalDate,
    disposalType,
    saleAmount,
    remarks,
  } = req.body as {
    disposalDate?: string;
    disposalType?: string;
    saleAmount?: number | string;
    remarks?: string;
  };

  if (!disposalDate || !/^\d{4}-\d{2}-\d{2}$/.test(disposalDate)) {
    res.status(400).json({ error: "Disposal date is required (YYYY-MM-DD)." });
    return;
  }
  if (!disposalType || !String(disposalType).trim()) {
    res.status(400).json({ error: "Disposal type is required." });
    return;
  }

  try {
    await ensureAssetsSchema();
    const existing = await pool.query(
      `SELECT * FROM assets WHERE id = $1 AND company_id = $2`,
      [id, companyId],
    );
    const row = existing.rows[0];
    if (!row) { res.status(404).json({ error: "Asset not found" }); return; }

    const isWriteOff = String(disposalType) === "write_off";
    const sale = isWriteOff ? 0 : Math.max(0, Number(saleAmount) || 0);

    // Reverse previous disposal JE if one existed
    await reverseAssetDisposalJE({ companyId, userId, assetId: id, reversalDate: disposalDate }).catch(() => undefined);

    // Re-post disposal JE
    const posted = await postAssetDisposalJE({
      companyId,
      userId,
      asset: row,
      assetId: id,
      disposalDate,
      disposalType: String(disposalType),
      saleAmount: sale,
      remarks: remarks ? String(remarks) : undefined,
    });

    const noteParts = [
      `Disposed on ${disposalDate}`,
      `Type: ${String(disposalType).replace(/_/g, " ")}`,
      !isWriteOff && sale > 0 ? `Sale amount: S$ ${sale.toFixed(2)}` : null,
      `NBV: S$ ${posted.books.nbv.toFixed(2)}`,
      `Acc. Dep: S$ ${posted.books.accDep.toFixed(2)}`,
      isWriteOff
        ? `Write-off expense: S$ ${posted.books.nbv.toFixed(2)}`
        : `${posted.gainLoss >= 0 ? "Gain" : "Loss"}: S$ ${Math.abs(posted.gainLoss).toFixed(2)}`,
      remarks?.trim() ? `Remarks: ${String(remarks).trim()}` : null,
      posted.journalEntryId ? `JE#${posted.journalEntryId}` : null,
    ].filter(Boolean);

    const updated = await pool.query(
      `UPDATE assets SET
         status = 'disposed',
         disposal_date = $1,
         disposal_type = $2,
         disposal_journal_id = $3,
         disposal_note = $4
       WHERE id = $5 AND company_id = $6
       RETURNING *`,
      [
        disposalDate,
        String(disposalType),
        posted.journalEntryId || null,
        noteParts.join(" · "),
        id,
        companyId,
      ],
    );

    res.json({
      asset: formatRow(updated.rows[0]),
      journalEntryId: posted.journalEntryId || null,
      books: posted.books,
      gainLoss: posted.gainLoss,
    });
  } catch (err: any) {
    console.error("Asset edit disposal error:", err);
    res.status(500).json({ error: err?.message ?? "Failed to update asset disposal" });
  }
});

router.delete("/assets/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const companyId = req.session.companyId!;
    await removeJournalEntriesForRef({ companyId, refType: "asset_depreciation", refId: id });
    await removeJournalEntriesForRef({
      companyId,
      refType: "asset_disposal",
      refId: id,
      alsoRefTypes: ["asset_disposal_reversal"],
    });
    const result = await pool.query(
      `DELETE FROM assets WHERE id = $1 AND company_id = $2 RETURNING id`,
      [id, companyId],
    );
    if (!result.rows[0]) { res.status(404).json({ error: "Asset not found" }); return; }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to delete asset" });
  }
});

// ── ASSET ASSIGNMENTS ─────────────────────────────────────────────────────────

router.get("/asset-assignments", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const result = await pool.query(
      `SELECT * FROM asset_assignments WHERE company_id = $1 ORDER BY id DESC`,
      [req.session.companyId],
    );
    res.json(formatRows(result.rows));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch asset assignments" });
  }
});

router.post("/asset-assignments", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const companyId = req.session.companyId!;
    const { sql, values } = buildInsert("asset_assignments", companyId, req.body, ASSIGNMENT_COLUMNS);
    const result = await pool.query(sql, values);
    const assignment = result.rows[0];
    if (assignment?.asset_id) {
      await pool.query(
        `UPDATE assets SET status = 'assigned' WHERE id = $1 AND company_id = $2`,
        [assignment.asset_id, companyId],
      );
    }
    res.status(201).json(formatRow(assignment));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to create asset assignment" });
  }
});

router.put("/asset-assignments/:id/return", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const companyId = req.session.companyId!;
    const dateReturned = req.body.dateReturned ?? new Date().toISOString();
    const result = await pool.query(
      `UPDATE asset_assignments SET date_returned = $1
       WHERE id = $2 AND company_id = $3 RETURNING *`,
      [dateReturned, id, companyId],
    );
    if (!result.rows[0]) { res.status(404).json({ error: "Assignment not found" }); return; }
    const assignment = result.rows[0];
    if (assignment.asset_id) {
      await pool.query(
        `UPDATE assets SET status = 'available', assigned_to = NULL WHERE id = $1 AND company_id = $2`,
        [assignment.asset_id, companyId],
      );
    }
    res.json(formatRow(assignment));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to return asset" });
  }
});

// ── MAINTENANCE ───────────────────────────────────────────────────────────────

router.get("/assets/:assetId/maintenance", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const assetId = parseId(req.params.assetId);
  if (assetId == null) { res.status(400).json({ error: "Invalid asset id" }); return; }
  try {
    const result = await pool.query(
      `SELECT * FROM maintenance_records WHERE asset_id = $1 AND company_id = $2 ORDER BY service_date DESC`,
      [assetId, req.session.companyId],
    );
    res.json(formatRows(result.rows));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch maintenance records" });
  }
});

router.post("/maintenance-records", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const { sql, values } = buildInsert(
      "maintenance_records",
      req.session.companyId!,
      req.body,
      MAINTENANCE_COLUMNS,
    );
    const result = await pool.query(sql, values);
    res.status(201).json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to create maintenance record" });
  }
});

router.put("/maintenance-records/:id/complete", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const built = buildUpdate(
      "maintenance_records",
      id,
      req.session.companyId!,
      { resolution: req.body.resolution, nextMaintenanceDate: req.body.nextMaintenanceDate, cost: req.body.cost },
      ["resolution", "next_maintenance_date", "cost"],
    );
    if (!built) { res.status(400).json({ error: "No fields to update" }); return; }
    const result = await pool.query(built.sql, built.values);
    if (!result.rows[0]) { res.status(404).json({ error: "Maintenance record not found" }); return; }
    res.json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to complete maintenance record" });
  }
});

// ── LICENSES ──────────────────────────────────────────────────────────────────

router.get("/licenses", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const result = await pool.query(
      `SELECT * FROM licenses WHERE company_id = $1 ORDER BY id DESC`,
      [req.session.companyId],
    );
    res.json(formatRows(result.rows));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch licenses" });
  }
});

router.get("/licenses/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const result = await pool.query(
      `SELECT * FROM licenses WHERE id = $1 AND company_id = $2`,
      [id, req.session.companyId],
    );
    if (!result.rows[0]) { res.status(404).json({ error: "License not found" }); return; }
    res.json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch license" });
  }
});

router.post("/licenses", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const { sql, values } = buildInsert("licenses", req.session.companyId!, req.body, LICENSE_COLUMNS);
    const result = await pool.query(sql, values);
    res.status(201).json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to create license" });
  }
});

router.put("/licenses/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const built = buildUpdate("licenses", id, req.session.companyId!, req.body, LICENSE_COLUMNS);
    if (!built) { res.status(400).json({ error: "No fields to update" }); return; }
    const result = await pool.query(built.sql, built.values);
    if (!result.rows[0]) { res.status(404).json({ error: "License not found" }); return; }
    res.json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to update license" });
  }
});

router.get("/ir8a/employers", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const result = await pool.query(
      `SELECT * FROM ir8a_employers WHERE company_id = $1 ORDER BY id DESC`,
      [req.session.companyId],
    );
    res.json(formatRows(result.rows));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch IR8A employers" });
  }
});

router.post("/ir8a/employers", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const { sql, values } = buildInsert("ir8a_employers", req.session.companyId!, req.body, IR8A_EMPLOYER_COLUMNS);
    const result = await pool.query(sql, values);
    res.status(201).json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to create IR8A employer" });
  }
});

router.put("/ir8a/employers/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const built = buildUpdate("ir8a_employers", id, req.session.companyId!, req.body, IR8A_EMPLOYER_COLUMNS);
    if (!built) { res.status(400).json({ error: "No fields to update" }); return; }
    const result = await pool.query(built.sql, built.values);
    if (!result.rows[0]) { res.status(404).json({ error: "Employer not found" }); return; }
    res.json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to update IR8A employer" });
  }
});

router.delete("/ir8a/employers/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const result = await pool.query(
      `DELETE FROM ir8a_employers WHERE id = $1 AND company_id = $2 RETURNING id`,
      [id, req.session.companyId],
    );
    if (!result.rows[0]) { res.status(404).json({ error: "Employer not found" }); return; }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to delete IR8A employer" });
  }
});

router.delete("/licenses/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const result = await pool.query(
      `DELETE FROM licenses WHERE id = $1 AND company_id = $2 RETURNING id`,
      [id, req.session.companyId],
    );
    if (!result.rows[0]) { res.status(404).json({ error: "License not found" }); return; }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to delete license" });
  }
});

// ── EMPLOYEES ───────────────────────────────────────────────────────────────

router.get("/employees", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const listSql = `SELECT e.*,
              COALESCE(docs.documents, '[]'::json) AS documents
       FROM employees e
       LEFT JOIN LATERAL (
         SELECT json_agg(
           json_build_object(
             'id', d.id,
             'documentType', d.document_type,
             'filePath', d.file_path
           )
           ORDER BY d.created_at DESC
         ) AS documents
         FROM employee_documents d
         WHERE d.employee_id = e.id AND d.company_id = e.company_id
       ) docs ON true
       WHERE e.company_id = $1
         AND COALESCE(e.is_deleted, 0) = 0
       ORDER BY COALESCE(e.created_at, e.join_date) DESC NULLS LAST, e.id DESC`;
    let result;
    try {
      result = await pool.query(listSql, [req.session.companyId]);
    } catch (err: any) {
      if (err?.code !== "42P01") throw err;
      result = await pool.query(
        `SELECT e.* FROM employees e
         WHERE e.company_id = $1
           AND COALESCE(e.is_deleted, 0) = 0
         ORDER BY COALESCE(e.created_at, e.join_date) DESC NULLS LAST, e.id DESC`,
        [req.session.companyId],
      );
    }
    res.json(formatRows(result.rows));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch employees" });
  }
});

router.get("/employees/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const result = await pool.query(
      `SELECT * FROM employees WHERE id = $1 AND company_id = $2 AND COALESCE(is_deleted, 0) = 0`,
      [id, req.session.companyId],
    );
    if (!result.rows[0]) { res.status(404).json({ error: "Employee not found" }); return; }
    res.json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch employee" });
  }
});

function escHtml(str: unknown): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendEmployeeCredentialsEmail(opts: {
  companyId: number;
  companyName?: string;
  employeeName: string;
  employeeCode: string;
  toEmail: string;
  attendanceUsername: string;
  attendancePassword: string;
}): Promise<{ sent: boolean; reason?: string }> {
  if (!opts.toEmail || !opts.toEmail.includes("@")) {
    return { sent: false, reason: "No valid email address on employee record" };
  }
  try {
    const [settingsRow] = await db.select().from(settingsTable).where(eq(settingsTable.companyId, opts.companyId)).limit(1);
    const settings = resolveSmtpSettings(settingsRow);
    if (!settings) {
      console.warn(`[attendance-email] SMTP settings not configured for company ${opts.companyId}. Email skipped.`);
      return { sent: false, reason: "Company SMTP settings not configured" };
    }

    let companyName = opts.companyName;
    if (!companyName) {
      try {
        const [comp] = await masterDb.select().from(companiesTable).where(eq(companiesTable.id, opts.companyId)).limit(1);
        companyName = comp?.name || "BizOne Singapore";
      } catch {
        companyName = "BizOne Singapore";
      }
    }

    const transporter = createMailTransporter(settings);
    const htmlBody = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>BizOne Attendance Login Credentials</title>
</head>
<body style="margin: 0; padding: 24px; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 14px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">
    
    <div style="background: linear-gradient(135deg, #1e40af 0%, #2563eb 100%); padding: 28px 32px; color: #ffffff;">
      <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: #93c5fd; margin-bottom: 6px;">
        ${escHtml(companyName)} • ATTENDANCE PORTAL
      </div>
      <h1 style="margin: 0; font-size: 22px; font-weight: 700; color: #ffffff;">
        Attendance Mobile App Credentials
      </h1>
      <p style="margin: 6px 0 0; font-size: 13px; color: #dbeafe;">
        Official Login Details for ${escHtml(opts.employeeName)}
      </p>
    </div>

    <div style="padding: 32px 32px 28px 32px;">
      <p style="margin: 0 0 16px; font-size: 15px; color: #1e293b;">
        Dear <strong>${escHtml(opts.employeeName)}</strong>,
      </p>
      <p style="margin: 0 0 20px; font-size: 14px; color: #475569; line-height: 1.6;">
        Your employee account has been created in <strong>${escHtml(companyName)}</strong>. You can now log in to the <strong>BizOne Attendance Mobile Application</strong> to clock in, clock out, and track your daily attendance records.
      </p>

      <div style="background: #f8fafc; border: 2px solid #e2e8f0; border-radius: 10px; padding: 20px 24px; margin: 24px 0;">
        <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; margin-bottom: 12px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px;">
          Your Mobile App Login Credentials
        </div>
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
          <tr>
            <td style="padding: 8px 0; color: #64748b; width: 42%; font-weight: 500;">Employee ID:</td>
            <td style="padding: 8px 0; color: #0f172a; font-weight: 700;">${escHtml(opts.employeeCode)}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #64748b; font-weight: 500;">Attendance Username:</td>
            <td style="padding: 8px 0;">
              <span style="font-family: 'Courier New', Courier, monospace; font-size: 15px; font-weight: 700; color: #2563eb; background: #eff6ff; padding: 4px 10px; border-radius: 6px; border: 1px solid #bfdbfe; display: inline-block;">
                ${escHtml(opts.attendanceUsername)}
              </span>
            </td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #64748b; font-weight: 500;">Password:</td>
            <td style="padding: 8px 0;">
              <span style="font-family: 'Courier New', Courier, monospace; font-size: 15px; font-weight: 700; color: #0f172a; background: #fef3c7; padding: 4px 10px; border-radius: 6px; border: 1px solid #fde68a; display: inline-block;">
                ${escHtml(opts.attendancePassword)}
              </span>
            </td>
          </tr>
        </table>
      </div>

      <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 14px 18px; margin-bottom: 24px;">
        <div style="font-weight: 600; font-size: 13px; color: #166534; margin-bottom: 4px;">
          ✓ How to log in
        </div>
        <ol style="margin: 0; padding-left: 20px; font-size: 12px; color: #15803d; line-height: 1.6;">
          <li>Open the BizOne Attendance Mobile App on your device.</li>
          <li>Enter your Attendance Username: <strong>${escHtml(opts.attendanceUsername)}</strong></li>
          <li>Enter the password provided above.</li>
          <li>Clock in at your scheduled time.</li>
        </ol>
      </div>

      <p style="margin: 0 0 4px; font-size: 13px; color: #64748b;">
        Best regards,
      </p>
      <p style="margin: 0; font-size: 14px; font-weight: 700; color: #1e293b;">
        ${escHtml(companyName)}
      </p>
    </div>

    <div style="background: #f8fafc; padding: 16px 32px; font-size: 11px; color: #94a3b8; text-align: center; border-top: 1px solid #e2e8f0;">
      This is an automated notification from BizOne Singapore. Please keep your login credentials secure.
    </div>
  </div>
</body>
</html>
    `;

    await transporter.sendMail({
      from: `"${companyName}" <${settings.smtpFrom || settings.smtpUser}>`,
      to: opts.toEmail,
      subject: `[${companyName}] Your Attendance Mobile App Login Credentials`,
      html: htmlBody,
    });
    console.log(`[attendance-email] Successfully sent credentials email to ${opts.toEmail} for employee ${opts.employeeCode}`);
    return { sent: true };
  } catch (err: any) {
    console.error("[attendance-email] Error sending credentials email:", err?.message || err);
    return { sent: false, reason: err?.message || "Failed to send email" };
  }
}

router.post("/employees", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    await ensureEmployeeDemobColumns();
    const companyId = req.session.companyId!;
    const { dependents, companyId: _ignoredCompanyId, ...rawBody } = req.body;
    const body: Record<string, unknown> = { ...rawBody };
    if (body.demobilizationDate) {
      body.status = "resigned";
      body.attendanceStatus = "inactive";
    }
    // Empty optional strings -> null (avoids enum/text quirks); omit blank scan payloads
    for (const key of Object.keys(body)) {
      if (body[key] === "") body[key] = null;
    }
    const sRes = await pool.query(
      `SELECT COALESCE(emp_prefix, 'EMP') AS emp_prefix, COALESCE(emp_counter, 0) AS emp_counter, COALESCE(emp_suffix, '') AS emp_suffix FROM settings WHERE company_id = $1 LIMIT 1`,
      [companyId],
    ).catch(() => ({ rows: [] as any[] }));
    const sRow = sRes.rows[0] || { emp_prefix: "EMP", emp_counter: 0, emp_suffix: "" };
    const nextNum = Number(sRow.emp_counter || 0) + 1;
    const expectedAutoId = `${sRow.emp_prefix ?? "EMP"}${nextNum}${sRow.emp_suffix ?? ""}`;
    let shouldBumpEmpCounter = false;
    if (!body.employeeId) {
      body.employeeId = expectedAutoId;
      shouldBumpEmpCounter = true;
    } else if (String(body.employeeId).trim() === expectedAutoId) {
      shouldBumpEmpCounter = true;
    }
    await persistEmployeeScanUploads(body, false);

    // Automatic Attendance Login Credentials Generation
    let generatedTempPassword = "";
    if (!body.attendanceUsername) {
      body.attendanceUsername = await generateUniqueAttendanceUsername(
        pool,
        companyId,
        String(body.employeeId || ""),
        String(body.name || "")
      );
    }
    if (!body.attendancePassword) {
      generatedTempPassword = generateSecureTemporaryPassword();
      body.attendancePassword = generatedTempPassword;
      body.attendancePasswordHash = await bcrypt.hash(generatedTempPassword, 10);
    } else {
      generatedTempPassword = String(body.attendancePassword);
      body.attendancePasswordHash = await bcrypt.hash(generatedTempPassword, 10);
    }
    if (!body.attendanceStatus) {
      body.attendanceStatus = "active";
    }

    const { sql, values } = buildInsert("employees", companyId, body, EMPLOYEE_COLUMNS);
    const result = await pool.query(sql, values);
    const employee = formatRow(result.rows[0]);
    if (shouldBumpEmpCounter) {
      await pool.query(
        `UPDATE settings SET emp_counter = $1 WHERE company_id = $2`,
        [nextNum, companyId],
      ).catch(() => {});
    }
    await insertDependents(companyId, employee.id as number, dependents);
    try {
      await syncPayrollConfigFromEmployee(pool, companyId, result.rows[0]);
    } catch (syncErr) {
      console.error("Failed to sync employee payroll config:", syncErr);
    }

    // Automatically send credentials to employee email
    let emailResult: { sent: boolean; reason?: string } = { sent: false, reason: "No email provided" };
    if (typeof body.email === "string" && body.email.includes("@")) {
      emailResult = await sendEmployeeCredentialsEmail({
        companyId,
        companyName: req.session.companyName,
        employeeName: String(body.name || ""),
        employeeCode: String(body.employeeId || ""),
        toEmail: body.email.trim(),
        attendanceUsername: String(body.attendanceUsername),
        attendancePassword: generatedTempPassword,
      });
    }

    if (generatedTempPassword) {
      (employee as any).attendanceCredentials = {
        username: body.attendanceUsername,
        temporaryPassword: generatedTempPassword,
        attendancePassword: generatedTempPassword,
        emailSent: emailResult.sent,
        emailSentTo: emailResult.sent ? (body.email as string).trim() : null,
        emailError: !emailResult.sent ? emailResult.reason : null,
      };
    }
    res.status(201).json(employee);
  } catch (err: any) {
    console.error("Failed to create employee:", err);
    res.status(500).json({ error: err?.message ?? "Failed to create employee", message: err?.message ?? "Failed to create employee" });
  }
});

router.put("/employees/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    await ensureEmployeeDemobColumns();
    const companyId = req.session.companyId!;
    const { dependents, ...body } = req.body;
    if (body.demobilizationDate) {
      body.status = "resigned";
      body.attendanceStatus = "inactive";
    }
    await persistEmployeeScanUploads(body, true);
    const photoChanged = Object.prototype.hasOwnProperty.call(body, "profilePhoto");
    const built = buildUpdate("employees", id, companyId, body, EMPLOYEE_COLUMNS);
    if (!built) { res.status(400).json({ error: "No fields to update" }); return; }
    const result = await pool.query(built.sql, built.values);
    if (!result.rows[0]) { res.status(404).json({ error: "Employee not found" }); return; }
    if (Array.isArray(dependents)) {
      await pool.query(`DELETE FROM dependents WHERE employee_id = $1 AND company_id = $2`, [id, companyId]);
      await insertDependents(companyId, id, dependents);
    }
    if (photoChanged) {
      await invalidateEmployeeFaceEmbedding(pool, companyId, id);
    }
    try {
      await syncPayrollConfigFromEmployee(pool, companyId, result.rows[0]);
    } catch (syncErr) {
      console.error("Failed to sync employee payroll config:", syncErr);
    }
    res.json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to update employee" });
  }
});

router.delete("/employees/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const companyId = req.session.companyId!;
    const { softDeleteById } = await import("../../lib/soft-delete.js");
    const ok = await softDeleteById(pool, "employees", { id, companyId });
    if (!ok) { res.status(404).json({ error: "Employee not found" }); return; }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to delete employee" });
  }
});

router.get("/employees/:employeeId/dependents", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const employeeId = parseId(req.params.employeeId);
  if (employeeId == null) { res.status(400).json({ error: "Invalid employee id" }); return; }
  try {
    const result = await pool.query(
      `SELECT * FROM dependents WHERE employee_id = $1 AND company_id = $2 ORDER BY id`,
      [employeeId, req.session.companyId],
    );
    res.json(formatRows(result.rows));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch dependents" });
  }
});

router.get("/employees/:id/files/:kind", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  const kind = String(req.params.kind || "").toLowerCase();
  const column =
    kind === "passport"
      ? "passport_scan"
      : kind === "visa"
      ? "visa_scan"
      : kind === "photo" || kind === "profile_photo" || kind === "profile-photo"
      ? "profile_photo"
      : kind === "nric"
      ? "nric_scan"
      : null;
  if (id == null || !column) {
    res.status(400).json({ error: "Invalid file" });
    return;
  }
  try {
    const result = await pool.query(
      `SELECT ${column} AS file_ref FROM employees WHERE id = $1 AND company_id = $2`,
      [id, req.session.companyId],
    );
    if (!result.rows[0]) {
      res.status(404).json({ error: "Employee not found" });
      return;
    }
    sendStoredEmployeeFile(res, result.rows[0].file_ref);
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to open file" });
  }
});

// ── EMPLOYEE ATTENDANCE CREDENTIALS ──────────────────────────────────────────

router.get("/employees/:id/attendance-credentials", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  const companyId = req.session.companyId!;
  try {
    const result = await pool.query(
      `SELECT id, employee_id, name, email, department, designation, profile_photo, attendance_username, attendance_password, attendance_password_hash, attendance_status, attendance_last_login
       FROM employees WHERE id = $1 AND company_id = $2 AND COALESCE(is_deleted, 0) = 0`,
      [id, companyId],
    );
    const emp = result.rows[0];
    if (!emp) { res.status(404).json({ error: "Employee not found" }); return; }

    let attUsername = emp.attendance_username;
    let attPassword = emp.attendance_password;
    let needUpdate = false;

    if (!attUsername) {
      attUsername = await generateUniqueAttendanceUsername(pool, companyId, emp.employee_id, emp.name);
      needUpdate = true;
    }
    if (!attPassword) {
      attPassword = generateSecureTemporaryPassword();
      const hash = await bcrypt.hash(attPassword, 10);
      await pool.query(
        `UPDATE employees SET attendance_username = $1, attendance_password = $2, attendance_password_hash = $3, attendance_status = COALESCE(attendance_status, 'active') WHERE id = $4 AND company_id = $5`,
        [attUsername, attPassword, hash, id, companyId],
      );
      needUpdate = false;
    } else if (needUpdate) {
      await pool.query(
        `UPDATE employees SET attendance_username = $1 WHERE id = $2 AND company_id = $3`,
        [attUsername, id, companyId],
      );
    }

    res.json({
      employeeId: emp.id,
      employeeCode: emp.employee_id,
      name: emp.name,
      email: emp.email,
      department: emp.department,
      designation: emp.designation,
      profilePhoto: emp.profile_photo,
      attendanceUsername: attUsername,
      attendancePassword: attPassword,
      attendanceStatus: emp.attendance_status || "active",
      attendanceLastLogin: emp.attendance_last_login,
      hasPassword: Boolean(attPassword || emp.attendance_password_hash),
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch attendance credentials" });
  }
});

router.post("/employees/:id/attendance-credentials/reset-password", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  const companyId = req.session.companyId!;
  const sendEmail = req.body?.sendEmail !== false;
  try {
    const result = await pool.query(
      `SELECT id, employee_id, name, email, attendance_username FROM employees WHERE id = $1 AND company_id = $2 AND COALESCE(is_deleted, 0) = 0`,
      [id, companyId],
    );
    const emp = result.rows[0];
    if (!emp) { res.status(404).json({ error: "Employee not found" }); return; }

    let attUsername = emp.attendance_username;
    if (!attUsername) {
      attUsername = await generateUniqueAttendanceUsername(pool, companyId, emp.employee_id, emp.name);
    }

    const tempPassword = typeof req.body?.customPassword === "string" && req.body.customPassword.trim()
      ? req.body.customPassword.trim()
      : generateSecureTemporaryPassword();
    const hash = await bcrypt.hash(tempPassword, 10);

    await pool.query(
      `UPDATE employees SET attendance_username = $1, attendance_password = $2, attendance_password_hash = $3, attendance_status = 'active' WHERE id = $4 AND company_id = $5`,
      [attUsername, tempPassword, hash, id, companyId],
    );

    let emailSent = false;
    let emailReason = "";
    if (sendEmail && emp.email && emp.email.includes("@")) {
      const emailRes = await sendEmployeeCredentialsEmail({
        companyId,
        companyName: req.session.companyName,
        employeeName: emp.name,
        employeeCode: emp.employee_id,
        toEmail: emp.email.trim(),
        attendanceUsername: attUsername,
        attendancePassword: tempPassword,
      });
      emailSent = emailRes.sent;
      emailReason = emailRes.reason || "";
    }

    res.json({
      success: true,
      attendanceUsername: attUsername,
      temporaryPassword: tempPassword,
      attendancePassword: tempPassword,
      emailSent,
      emailSentTo: emailSent ? emp.email.trim() : null,
      message: emailSent
        ? `New password generated and emailed to ${emp.email}`
        : "Temporary password generated successfully.",
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to reset password" });
  }
});

router.put("/employees/:id/attendance-credentials", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  const companyId = req.session.companyId!;
  const { attendanceUsername, attendanceStatus, attendancePassword, newPassword, sendEmail } = req.body || {};
  try {
    const empRes = await pool.query(
      `SELECT id, employee_id, name, email, attendance_username, attendance_password FROM employees WHERE id = $1 AND company_id = $2 AND COALESCE(is_deleted, 0) = 0`,
      [id, companyId],
    );
    const emp = empRes.rows[0];
    if (!emp) { res.status(404).json({ error: "Employee not found" }); return; }

    const updates: string[] = [];
    const values: any[] = [];
    let idx = 1;

    let finalUsername = emp.attendance_username;
    let finalPassword = emp.attendance_password;

    if (typeof attendanceUsername === "string" && attendanceUsername.trim()) {
      const cleanUsername = attendanceUsername.trim().toLowerCase();
      const duplicate = await pool.query(
        `SELECT id FROM employees WHERE company_id = $1 AND LOWER(attendance_username) = LOWER($2) AND id != $3 AND COALESCE(is_deleted, 0) = 0`,
        [companyId, cleanUsername, id],
      );
      if (duplicate.rows[0]) {
        res.status(400).json({ error: "This attendance username is already assigned to another employee" });
        return;
      }
      updates.push(`attendance_username = $${idx++}`);
      values.push(cleanUsername);
      finalUsername = cleanUsername;
    }

    if (attendanceStatus === "active" || attendanceStatus === "suspended") {
      updates.push(`attendance_status = $${idx++}`);
      values.push(attendanceStatus);
    }

    const passToSet = (attendancePassword || newPassword || "").trim();
    if (passToSet) {
      const hash = await bcrypt.hash(passToSet, 10);
      updates.push(`attendance_password = $${idx++}`);
      values.push(passToSet);
      updates.push(`attendance_password_hash = $${idx++}`);
      values.push(hash);
      finalPassword = passToSet;
    }

    if (updates.length === 0) {
      res.status(400).json({ error: "No fields to update" });
      return;
    }

    values.push(id, companyId);
    await pool.query(
      `UPDATE employees SET ${updates.join(", ")} WHERE id = $${idx++} AND company_id = $${idx++}`,
      values,
    );

    let emailSent = false;
    let emailReason = "";
    if (sendEmail && emp.email && emp.email.includes("@") && finalPassword) {
      const emailRes = await sendEmployeeCredentialsEmail({
        companyId,
        companyName: req.session.companyName,
        employeeName: emp.name,
        employeeCode: emp.employee_id,
        toEmail: emp.email.trim(),
        attendanceUsername: finalUsername,
        attendancePassword: finalPassword,
      });
      emailSent = emailRes.sent;
      emailReason = emailRes.reason || "";
    }

    res.json({
      success: true,
      message: emailSent
        ? `Credentials updated and emailed to ${emp.email}`
        : "Attendance credentials updated successfully",
      attendanceUsername: finalUsername,
      attendancePassword: finalPassword,
      emailSent,
      emailSentTo: emailSent ? emp.email.trim() : null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to update attendance credentials" });
  }
});

router.post("/employees/:id/attendance-credentials/send-email", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  const companyId = req.session.companyId!;
  try {
    const result = await pool.query(
      `SELECT id, employee_id, name, email, attendance_username, attendance_password FROM employees WHERE id = $1 AND company_id = $2 AND COALESCE(is_deleted, 0) = 0`,
      [id, companyId],
    );
    const emp = result.rows[0];
    if (!emp) { res.status(404).json({ error: "Employee not found" }); return; }

    if (!emp.email || !emp.email.includes("@")) {
      res.status(400).json({ error: "Employee does not have a valid email address." });
      return;
    }

    let attUsername = emp.attendance_username;
    let attPassword = emp.attendance_password;

    if (!attUsername || !attPassword) {
      if (!attUsername) attUsername = await generateUniqueAttendanceUsername(pool, companyId, emp.employee_id, emp.name);
      if (!attPassword) attPassword = generateSecureTemporaryPassword();
      const hash = await bcrypt.hash(attPassword, 10);
      await pool.query(
        `UPDATE employees SET attendance_username = $1, attendance_password = $2, attendance_password_hash = $3 WHERE id = $4 AND company_id = $5`,
        [attUsername, attPassword, hash, id, companyId],
      );
    }

    const emailRes = await sendEmployeeCredentialsEmail({
      companyId,
      companyName: req.session.companyName,
      employeeName: emp.name,
      employeeCode: emp.employee_id,
      toEmail: emp.email.trim(),
      attendanceUsername: attUsername,
      attendancePassword: attPassword,
    });

    if (!emailRes.sent) {
      res.status(500).json({ error: emailRes.reason || "Failed to send email. Please verify company SMTP settings." });
      return;
    }

    res.json({
      success: true,
      emailSentTo: emp.email.trim(),
      message: `Login credentials successfully emailed to ${emp.email}`,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to send credentials email" });
  }
});

// ── MOBILE ATTENDANCE APP AUTH & OPERATIONS ─────────────────────────────────

router.post(["/attendance/login", "/auth/mobile/login"], async (req, res): Promise<void> => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    res.status(400).json({ error: "Username and password are required" });
    return;
  }
  const cleanLogin = String(username).trim().toLowerCase();

  try {
    const { openCompanyPool } = await import("../../lib/company-database.js");
    const companies = await masterDb.select().from(companiesTable);

    const empResults = await Promise.all(
      companies.map(async (company) => {
        const tenantPool = await openCompanyPool(company.id);
        if (!tenantPool) return null;
        try {
          const resEmp = await tenantPool.query(
            `SELECT e.*
             FROM employees e
             WHERE (LOWER(e.attendance_username) = LOWER($1) OR LOWER(e.email) = LOWER($1) OR LOWER(e.employee_id) = LOWER($1))
               AND COALESCE(e.is_deleted, 0) = 0
             LIMIT 1`,
            [cleanLogin],
          );
          if (resEmp.rows[0]) {
            return {
              emp: {
                ...resEmp.rows[0],
                company_id: resEmp.rows[0].company_id || company.id,
                company_name: company.name,
                company_slug: company.slug,
              },
              targetPool: tenantPool,
            };
          }
        } catch {
          // Ignore missing table
        }
        return null;
      }),
    );

    const foundEmp = empResults.find(Boolean);
    let emp: any = foundEmp?.emp || null;
    let targetPool: any = foundEmp?.targetPool || pool;

    if (!emp) {
      try {
        const result = await pool.query(
          `SELECT e.*, c.name AS company_name, c.slug AS company_slug
           FROM employees e
           LEFT JOIN companies c ON c.id = e.company_id
           WHERE (LOWER(e.attendance_username) = LOWER($1) OR LOWER(e.email) = LOWER($1) OR LOWER(e.employee_id) = LOWER($1))
             AND COALESCE(e.is_deleted, 0) = 0
           LIMIT 1`,
          [cleanLogin],
        );
        emp = result.rows[0] || null;
      } catch {
        // Master DB may not have employees table
      }
    }

    if (!emp) {
      // Check if credentials belong to a Customer Supervisor
      let sup: any = null;
      for (const company of companies) {
        const tenantPool = await openCompanyPool(company.id);
        if (!tenantPool) continue;
        try {
          const resSup = await tenantPool.query(
            `SELECT s.*, c.name AS customer_name
             FROM customer_supervisors s
             LEFT JOIN customers c ON c.id = s.customer_id
             WHERE (LOWER(s.username) = LOWER($1) OR LOWER(s.email) = LOWER($1))
             LIMIT 1`,
            [cleanLogin],
          );
          if (resSup.rows[0]) {
            sup = {
              ...resSup.rows[0],
              company_id: resSup.rows[0].company_id || company.id,
              company_name: company.name,
            };
            break;
          }
        } catch {
          // Ignore missing table
        }
      }

      if (sup && sup.password_hash) {
        const supMatches = await bcrypt.compare(String(password), sup.password_hash);
        if (supMatches) {
          req.session.userId = sup.id;
          (req.session as any).supervisorId = sup.id;
          (req.session as any).customerId = sup.customer_id;
          req.session.companyId = sup.company_id;
          (req.session as any).isSupervisor = true;
          req.session.userRole = "supervisor";

          res.json({
            success: true,
            role: "supervisor",
            message: "Supervisor login successful",
            token: req.sessionID,
            supervisor: {
              id: sup.id,
              name: sup.name,
              username: sup.username,
              email: sup.email,
              phone: sup.phone,
              customerId: sup.customer_id,
              customerName: sup.customer_name,
              companyId: sup.company_id,
              companyName: sup.company_name,
            },
          });
          return;
        }
      }

      res.status(401).json({ error: "Invalid username or password" });
      return;
    }

    if (emp.attendance_status === "suspended" || emp.status === "terminated") {
      res.status(403).json({ error: "Account is inactive or suspended. Please contact your company administrator." });
      return;
    }

    if (!emp.attendance_password_hash) {
      res.status(401).json({ error: "Attendance login password has not been generated. Please contact your administrator." });
      return;
    }

    const matches = await bcrypt.compare(String(password), emp.attendance_password_hash);
    if (!matches) {
      res.status(401).json({ error: "Invalid username or password" });
      return;
    }

    await targetPool.query(`UPDATE employees SET attendance_last_login = NOW() WHERE id = $1`, [emp.id]);

    const assignment = await resolveEmployeeWorksite(targetPool, Number(emp.company_id), Number(emp.id));
    req.session.userId = emp.user_id || emp.id;
    req.session.employeeId = emp.id;
    req.session.companyId = emp.company_id;
    req.session.isEmployee = true;
    req.session.attendanceUsername = emp.attendance_username;

    res.json({
      success: true,
      role: "employee",
      message: "Login successful",
      token: req.sessionID,
      employee: {
        id: emp.id,
        employeeId: emp.employee_id,
        name: emp.name,
        email: emp.email,
        phone: emp.phone,
        department: emp.department,
        designation: emp.designation,
        companyId: emp.company_id,
        companyName: emp.company_name,
        profilePhoto: emp.profile_photo,
        attendanceUsername: emp.attendance_username,
        customerId: assignment?.customerId ?? null,
        customerName: assignment?.customerName || undefined,
        supervisorId: assignment?.supervisorId ?? null,
        workType: emp.work_type,
        status: emp.status,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Login failed" });
  }
});

function requireEmployee(req: Request, res: Response): { employeeId: number; companyId: number } | null {
  const employeeId = req.session?.employeeId;
  const companyId = req.session?.companyId;
  if (!employeeId || !companyId) {
    res.status(401).json({ error: "Authentication required for attendance mobile app" });
    return null;
  }
  return { employeeId, companyId };
}

router.get("/attendance/me", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;
  try {
    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(auth.companyId)) || pool;
    const result = await tenantPool.query(
      `SELECT e.id, e.employee_id, e.name, e.email, e.phone, e.department, e.designation, e.profile_photo, e.attendance_username, e.attendance_last_login, c.name as company_name
       FROM employees e
       LEFT JOIN companies c ON c.id = e.company_id
       WHERE e.id = $1 AND e.company_id = $2 AND COALESCE(e.is_deleted, 0) = 0`,
      [auth.employeeId, auth.companyId],
    );
    const emp = result.rows[0];
    if (!emp) { res.status(404).json({ error: "Employee not found" }); return; }
    const assignment = await resolveEmployeeWorksite(tenantPool, auth.companyId, auth.employeeId);
    res.json({
      ...formatRow(emp),
      customerId: assignment?.customerId ?? null,
      customerName: assignment?.customerName || undefined,
      supervisorId: assignment?.supervisorId ?? null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch profile" });
  }
});

router.get("/attendance/my-records", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;
  try {
    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(auth.companyId)) || pool;
    const result = await tenantPool.query(
      `SELECT id, TO_CHAR(attendance_date, 'YYYY-MM-DD') AS attendance_date,
              clock_in_time, clock_out_time, check_in_time, check_out_time,
              normal_hours, overtime_hours, status, approval_status,
              worksite_name, location_status, clock_in_distance, clock_out_distance,
              clock_in_verified, clock_out_verified, created_at
       FROM employee_attendance
       WHERE company_id = $1 AND employee_id = $2
       ORDER BY attendance_date DESC, id DESC
       LIMIT 100`,
      [auth.companyId, auth.employeeId],
    );
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch attendance records" });
  }
});

router.get("/attendance/today", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;
  const dateParam = typeof req.query.date === "string" ? req.query.date.trim() : "";
  try {
    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(auth.companyId)) || pool;
    const result = dateParam
      ? await tenantPool.query(
          `SELECT * FROM employee_attendance
           WHERE company_id = $1 AND employee_id = $2 AND attendance_date = $3::date
           ORDER BY id DESC LIMIT 1`,
          [auth.companyId, auth.employeeId, dateParam],
        )
      : await tenantPool.query(
          `SELECT * FROM employee_attendance
           WHERE company_id = $1 AND employee_id = $2
             AND attendance_date = CURRENT_DATE
           ORDER BY id DESC LIMIT 1`,
          [auth.companyId, auth.employeeId],
        );
    res.json(result.rows[0] || null);
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch today's attendance" });
  }
});

const MAX_GPS_ACCURACY_METERS = Number(process.env.MAX_GPS_ACCURACY_METERS || 150);
const MAX_GPS_AGE_MS = Number(process.env.MAX_GPS_AGE_MS || 5 * 60 * 1000);

function haversineDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function validateGpsPayload(body: any):
  | { ok: true; lat: number; lng: number; accuracy: number; timestamp: number }
  | { ok: false; status: number; code: string; error: string } {
  const lat = Number(body?.latitude);
  const lng = Number(body?.longitude);
  const accuracy = Number(body?.accuracy);
  const timestamp = Number(body?.timestamp);

  if (body?.isMocked === true) {
    return {
      ok: false,
      status: 403,
      code: "MOCK_LOCATION",
      error: "Mocked GPS location is not permitted for attendance.",
    };
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_COORDINATES",
      error: "Valid GPS coordinates are required.",
    };
  }
  if (Number.isFinite(accuracy) && accuracy > MAX_GPS_ACCURACY_METERS) {
    return {
      ok: false,
      status: 400,
      code: "POOR_ACCURACY",
      error: "Unable to verify your exact location. Please move to an open area and retry.",
    };
  }
  if (Number.isFinite(timestamp) && Math.abs(Date.now() - timestamp) > MAX_GPS_AGE_MS) {
    return {
      ok: false,
      status: 400,
      code: "STALE_LOCATION",
      error: "Location timestamp is stale. Please refresh your GPS location and retry.",
    };
  }
  return { ok: true, lat, lng, accuracy, timestamp: Number.isFinite(timestamp) ? timestamp : Date.now() };
}

function missingSupervisorPin(worksite: { supervisorId?: number | null; latitude: number | null; longitude: number | null } | null) {
  return Boolean(worksite?.supervisorId) && (worksite?.latitude == null || worksite?.longitude == null);
}

function requestedAttendanceDate(body: any): string | null {
  const raw = typeof body?.attendanceDate === "string" ? body.attendanceDate.trim() : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}

function readClockLocation(
  body: any,
  worksite: { latitude: number | null; longitude: number | null; allowedRadius: number } | null,
) {
  const hasGps = body?.latitude != null && body?.latitude !== "" && body?.longitude != null && body?.longitude !== "";
  if (worksite?.latitude != null && worksite?.longitude != null && !hasGps) {
    return {
      ok: false as const,
      status: 400,
      code: "GPS_REQUIRED",
      error: "Turn on GPS. You must be at your supervisor's worksite to clock in or clock out.",
    };
  }
  if (!hasGps) return { ok: true as const, present: false as const };
  const gps = validateGpsPayload(body);
  if (!gps.ok) return gps;
  let distance: number | null = null;
  let verified = false;
  let locationStatus = "RECORDED";
  if (worksite?.latitude != null && worksite?.longitude != null) {
    distance = Math.round(haversineDistanceMeters(gps.lat, gps.lng, worksite.latitude, worksite.longitude));
    const radius = worksite.allowedRadius > 0 ? worksite.allowedRadius : 200;
    verified = distance <= radius;
    locationStatus = verified ? "INSIDE" : "OUTSIDE";
    if (!verified) {
      return {
        ok: false as const,
        status: 403,
        code: "OUTSIDE_WORKSITE",
        error: "You are outside the allowed worksite. Move closer and try again.",
      };
    }
  }
  return { present: true as const, ...gps, ok: true as const, distance, verified, locationStatus };
}

async function resolveEmployeeWorksite(tenantPool: any, companyId: number, employeeId: number) {
  await ensureAttendanceApprovalColumns(tenantPool);
  const employeeResult = await tenantPool.query(
    `SELECT * FROM employees
     WHERE id = $1 AND company_id = $2 AND COALESCE(is_deleted, 0) = 0
     LIMIT 1`,
    [employeeId, companyId],
  );
  const employee = employeeResult.rows[0];
  if (!employee) return null;

  let assignment: any = null;
  const assignmentTable = await tenantPool.query(
    `SELECT to_regclass('employee_customer_assignments') AS table_name`,
  );
  if (assignmentTable.rows[0]?.table_name) {
    const assignmentResult = await tenantPool.query(
      `       SELECT a.customer_id, c.name AS customer_name, c.address AS customer_address,
              a.worksite_id, a.site_location, a.supervisor_id
       FROM employee_customer_assignments a
       LEFT JOIN customers c ON c.id = a.customer_id AND c.company_id = a.company_id
       WHERE a.employee_id = $1 AND a.company_id = $2 AND a.status = 'active'
       ORDER BY a.id DESC
       LIMIT 1`,
      [employeeId, companyId],
    );
    assignment = assignmentResult.rows[0] || null;
  }

  let employeeWorksiteId = employee.worksite_id != null ? Number(employee.worksite_id) : null;
  let supervisorId =
    employee.supervisor_id != null
      ? Number(employee.supervisor_id)
      : assignment?.supervisor_id != null
        ? Number(assignment.supervisor_id)
        : null;
  if (supervisorId == null && tenantPool !== pool) {
    try {
      const masterEmployee = await pool.query(
        `SELECT supervisor_id, worksite_id
         FROM employees
         WHERE id = $1 AND company_id = $2 AND COALESCE(is_deleted, 0) = 0
         LIMIT 1`,
        [employeeId, companyId],
      );
      const masterRow = masterEmployee.rows[0];
      if (masterRow?.supervisor_id != null) supervisorId = Number(masterRow.supervisor_id);
      if (employeeWorksiteId == null && masterRow?.worksite_id != null) {
        employeeWorksiteId = Number(masterRow.worksite_id);
      }
    } catch {
      // The company database is the only source when the shared database has no matching employee.
    }
  }
  let supervisor: any = null;
  if (supervisorId != null) {
    supervisor = await loadSupervisorLocation(tenantPool, companyId, supervisorId, employeeWorksiteId);
  }

  const customerIdValue = assignment?.customer_id ?? supervisor?.customer_id ?? null;
  const worksiteIdValue = supervisor?.pin_worksite_id ?? assignment?.worksite_id ?? supervisor?.worksite_id ?? employeeWorksiteId ?? null;
  const customerName = assignment?.customer_name || supervisor?.customer_name || "";
  const latitude =
    supervisor?.pin_latitude != null
      ? Number(supervisor.pin_latitude)
      : supervisor?.supervisor_latitude != null
        ? Number(supervisor.supervisor_latitude)
        : null;
  const longitude =
    supervisor?.pin_longitude != null
      ? Number(supervisor.pin_longitude)
      : supervisor?.supervisor_longitude != null
        ? Number(supervisor.supervisor_longitude)
        : null;
  const allowedRadius = Number(supervisor?.pin_radius || supervisor?.allowed_radius || 200);
  return {
    customerId: customerIdValue == null ? null : Number(customerIdValue),
    customerName,
    supervisorId,
    supervisorName: supervisor?.name || "",
    worksiteId: worksiteIdValue == null ? null : Number(worksiteIdValue),
    worksiteName: supervisor?.pin_name || supervisor?.worksite || customerName || "Assigned Worksite",
    siteAddress:
      supervisor?.pin_address ||
      assignment?.site_location ||
      supervisor?.worksite_address ||
      assignment?.customer_address ||
      supervisor?.customer_address ||
      "",
    latitude,
    longitude,
    allowedRadius,
  };
}

async function loadSupervisorLocation(
  db: any,
  companyId: number,
  supervisorId: number,
  worksiteId: number | null,
) {
  const sources = db === pool ? [pool] : [db, pool];
  let fallback: any = null;
  for (const source of sources) {
    const row = await querySupervisorPin(source, companyId, supervisorId, worksiteId);
    if (!row) continue;
    if (row.pin_latitude != null && row.pin_longitude != null) return row;
    if (row.supervisor_latitude != null && row.supervisor_longitude != null) return row;
    if (!fallback) fallback = row;
  }
  return fallback;
}

async function querySupervisorPin(
  db: any,
  companyId: number,
  supervisorId: number,
  worksiteId: number | null,
) {
  try {
    const result = await db.query(
      `SELECT cs.id, cs.name, cs.customer_id, cs.worksite, cs.worksite_id, cs.worksite_address,
              cs.latitude AS supervisor_latitude, cs.longitude AS supervisor_longitude, cs.allowed_radius,
              c.name AS customer_name, c.address AS customer_address,
              w.id AS pin_worksite_id, w.name AS pin_name, w.address AS pin_address,
              w.latitude AS pin_latitude, w.longitude AS pin_longitude, w.radius AS pin_radius
       FROM customer_supervisors cs
       LEFT JOIN customers c ON c.id = cs.customer_id AND c.company_id = cs.company_id
       LEFT JOIN worksites w ON w.company_id = cs.company_id
         AND w.id = COALESCE(cs.worksite_id, $3)
       WHERE cs.id = $1 AND cs.company_id = $2
       LIMIT 1`,
      [supervisorId, companyId, worksiteId],
    );
    return result.rows[0] || null;
  } catch {
    try {
      const result = await db.query(
        `SELECT cs.id, cs.name, cs.customer_id, cs.worksite, cs.worksite_id, cs.worksite_address,
                cs.latitude AS supervisor_latitude, cs.longitude AS supervisor_longitude, cs.allowed_radius,
                c.name AS customer_name, c.address AS customer_address,
                NULL::integer AS pin_worksite_id, NULL::text AS pin_name, NULL::text AS pin_address,
                NULL::float8 AS pin_latitude, NULL::float8 AS pin_longitude, NULL::float8 AS pin_radius
         FROM customer_supervisors cs
         LEFT JOIN customers c ON c.id = cs.customer_id AND c.company_id = cs.company_id
         WHERE cs.id = $1 AND cs.company_id = $2
         LIMIT 1`,
        [supervisorId, companyId],
      );
      return result.rows[0] || null;
    } catch {
      return null;
    }
  }
}

router.get("/attendance/worksite", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;
  try {
    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(auth.companyId)) || pool;
    const worksite = await resolveEmployeeWorksite(tenantPool, auth.companyId, auth.employeeId);
    if (!worksite?.supervisorId) {
      res.status(404).json({
        code: "NO_SUPERVISOR",
        error: "No Supervisor or Worksite is assigned to your account. Please contact your administrator.",
      });
      return;
    }
    res.json({ worksite });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to retrieve worksite" });
  }
});

router.get("/attendance/face/challenge", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;
  res.json({ success: true, ...createLivenessChallenge() });
});

router.post("/attendance/face/verify", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;
  const mode = req.body?.mode === "out" ? "out" : "in";
  const frames = Array.isArray(req.body?.frames)
    ? req.body.frames
    : Array.isArray(req.body?.liveFramesBase64)
      ? req.body.liveFramesBase64
      : [];
  try {
    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(auth.companyId)) || pool;
    const result = await verifyEmployeeFace({
      db: tenantPool,
      employeeId: auth.employeeId,
      companyId: auth.companyId,
      mode,
      frames,
      challengeId: typeof req.body?.challengeId === "string" ? req.body.challengeId : undefined,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error, success: false });
      return;
    }
    res.json({
      success: true,
      faceToken: result.faceToken,
      distance: result.distance,
      model: result.model,
      message: result.message,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Face verification failed" });
  }
});

router.post("/attendance/clock-in", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;

  const { dayType, clockInTime } = req.body || {};
  const now = new Date();
  const displayTime =
    clockInTime ||
    now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });

  try {
    const faceCheck = consumeFaceToken({
      token: req.body?.faceToken || req.body?.faceVerificationToken,
      employeeId: auth.employeeId,
      companyId: auth.companyId,
      mode: "in",
    });
    if (!faceCheck.ok) {
      res.status(faceCheck.status).json({ code: faceCheck.code, error: faceCheck.error });
      return;
    }

    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(auth.companyId)) || pool;
    await ensureAttendanceApprovalColumns(tenantPool);

    const attendanceDate = requestedAttendanceDate(req.body);
    const existing = await tenantPool.query(
      `SELECT id, clock_in_time, check_in_time FROM employee_attendance
       WHERE company_id = $1 AND employee_id = $2
         AND attendance_date = COALESCE($3::date, CURRENT_DATE)
       ORDER BY id DESC LIMIT 1`,
      [auth.companyId, auth.employeeId, attendanceDate],
    );
    if (existing.rows[0]?.clock_in_time || existing.rows[0]?.check_in_time) {
      res.status(400).json({ code: "DUPLICATE_CLOCK_IN", error: "You have already clocked in today." });
      return;
    }

    const worksite = await resolveEmployeeWorksite(tenantPool, auth.companyId, auth.employeeId);
    if (missingSupervisorPin(worksite)) {
      res.status(400).json({
        code: "WORKSITE_NOT_CONFIGURED",
        error: "Your supervisor's Google Map location is not saved. Open that supervisor, set the map pin, and save the customer.",
      });
      return;
    }
    const location = readClockLocation(req.body, worksite);
    if (!location.ok) {
      res.status(location.status).json({ code: location.code, error: location.error });
      return;
    }

    const result = await tenantPool.query(
      `INSERT INTO employee_attendance
        (company_id, employee_id, attendance_date, clock_in_time, check_in_time, status, day_type,
         customer_id, supervisor_id, worksite_id, worksite_name, worksite_address,
         worksite_latitude, worksite_longitude, allowed_radius,
         clock_in_latitude, clock_in_longitude, clock_in_accuracy, clock_in_distance,
         clock_in_verified, location_status,
         approval_status, source)
       VALUES ($1, $2, COALESCE($19::date, CURRENT_DATE), $3, NOW(), 'present', $4,
               $5, $6, $7, $8, $9,
               $10, $11, $12,
               $13, $14, $15, $16,
               $17, $18,
               'PENDING', 'mobile')
       RETURNING *`,
      [
        auth.companyId,
        auth.employeeId,
        displayTime,
        dayType || "Normal Day",
        worksite?.customerId || null,
        worksite?.supervisorId || null,
        worksite?.worksiteId || null,
        worksite?.worksiteName || "On-Site",
        worksite?.siteAddress || null,
        worksite?.latitude ?? null,
        worksite?.longitude ?? null,
        worksite?.allowedRadius ?? null,
        location.present ? location.lat : null,
        location.present ? location.lng : null,
        location.present ? location.accuracy : null,
        location.present ? location.distance : null,
        location.present ? location.verified : false,
        location.present ? location.locationStatus : null,
        attendanceDate,
      ],
    );

    res.status(201).json({
      success: true,
      message: "Clock In completed.",
      record: result.rows[0],
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to clock in" });
  }
});

router.post("/attendance/clock-out", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;

  const { clockOutTime, normalHours, overtimeHours } = req.body || {};
  const now = new Date();
  const displayTime =
    clockOutTime ||
    now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });

  try {
    const faceCheck = consumeFaceToken({
      token: req.body?.faceToken || req.body?.faceVerificationToken,
      employeeId: auth.employeeId,
      companyId: auth.companyId,
      mode: "out",
    });
    if (!faceCheck.ok) {
      res.status(faceCheck.status).json({ code: faceCheck.code, error: faceCheck.error });
      return;
    }

    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(auth.companyId)) || pool;
    await ensureAttendanceApprovalColumns(tenantPool);

    const attendanceDate = requestedAttendanceDate(req.body);
    const existing = await tenantPool.query(
      `SELECT id, clock_in_time, check_in_time, clock_out_time, check_out_time
       FROM employee_attendance
       WHERE company_id = $1 AND employee_id = $2
         AND TO_CHAR(attendance_date, 'YYYY-MM-DD') = COALESCE($3, TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD'))
       ORDER BY id DESC LIMIT 1`,
      [auth.companyId, auth.employeeId, attendanceDate],
    );
    const row = existing.rows[0];
    if (!row || (!row.clock_in_time && !row.check_in_time)) {
      res.status(400).json({ code: "NO_CLOCK_IN", error: "You must Clock In before Clocking Out." });
      return;
    }
    if (row.clock_out_time || row.check_out_time) {
      res.status(400).json({ code: "DUPLICATE_CLOCK_OUT", error: "You have already clocked out today." });
      return;
    }

    const worksite = await resolveEmployeeWorksite(tenantPool, auth.companyId, auth.employeeId);
    if (missingSupervisorPin(worksite)) {
      res.status(400).json({
        code: "WORKSITE_NOT_CONFIGURED",
        error: "Your supervisor's Google Map location is not saved. Open that supervisor, set the map pin, and save the customer.",
      });
      return;
    }
    const location = readClockLocation(req.body, worksite);
    if (!location.ok) {
      res.status(location.status).json({ code: location.code, error: location.error });
      return;
    }

    const result = await tenantPool.query(
      `UPDATE employee_attendance
       SET clock_out_time = $1,
           check_out_time = NOW(),
           normal_hours = COALESCE($2, normal_hours),
           overtime_hours = COALESCE($3, overtime_hours),
           clock_out_latitude = $4,
           clock_out_longitude = $5,
           clock_out_accuracy = $6,
           clock_out_distance = $7,
           clock_out_verified = $8
       WHERE id = $9
       RETURNING *`,
      [
        displayTime,
        normalHours ?? null,
        overtimeHours ?? null,
        location.present ? location.lat : null,
        location.present ? location.lng : null,
        location.present ? location.accuracy : null,
        location.present ? location.distance : null,
        location.present ? location.verified : false,
        row.id,
      ],
    );

    res.json({
      success: true,
      message: "Clock Out completed.",
      record: result.rows[0],
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to clock out" });
  }
});

router.get("/employees/:employeeId/documents", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const employeeId = parseId(req.params.employeeId);
  if (employeeId == null) { res.status(400).json({ error: "Invalid employee id" }); return; }
  try {
    const result = await pool.query(
      `SELECT * FROM employee_documents WHERE employee_id = $1 AND company_id = $2 ORDER BY created_at DESC`,
      [employeeId, req.session.companyId],
    );
    res.json(formatRows(result.rows));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch employee documents" });
  }
});

router.get("/documents/:id/file", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  try {
    const result = await pool.query(
      `SELECT file_path FROM employee_documents WHERE id = $1 AND company_id = $2`,
      [id, req.session.companyId],
    );
    if (!result.rows[0]) {
      res.status(404).json({ error: "Document not found" });
      return;
    }
    sendStoredEmployeeFile(res, result.rows[0].file_path);
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to open file" });
  }
});

router.get("/documents/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const result = await pool.query(
      `SELECT * FROM employee_documents WHERE id = $1 AND company_id = $2`,
      [id, req.session.companyId],
    );
    if (!result.rows[0]) { res.status(404).json({ error: "Document not found" }); return; }
    res.json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch document" });
  }
});

router.post("/documents", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const companyId = req.session.companyId!;
    const { employeeId, documentType, issueDate, expiryDate, notes, fileData } = req.body ?? {};

    const parsedEmployeeId = parseInt(String(employeeId), 10);
    if (!parsedEmployeeId || Number.isNaN(parsedEmployeeId)) {
      res.status(400).json({ error: "Employee is required" });
      return;
    }
    if (!documentType) {
      res.status(400).json({ error: "Document type is required" });
      return;
    }
    if (!fileData) {
      res.status(400).json({ error: "File data is required" });
      return;
    }

    const employeeCheck = await pool.query(
      `SELECT id FROM employees WHERE id = $1 AND company_id = $2`,
      [parsedEmployeeId, companyId],
    );
    if (!employeeCheck.rows[0]) {
      res.status(404).json({ error: "Employee not found" });
      return;
    }

    const filePath = await saveEmployeeDocumentUpload(fileData, `document-${documentType}`);
    const result = await pool.query(
      `INSERT INTO employee_documents
        (company_id, employee_id, document_type, file_path, issue_date, expiry_date, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        companyId,
        parsedEmployeeId,
        documentType,
        filePath,
        issueDate ? new Date(issueDate) : null,
        expiryDate ? new Date(expiryDate) : null,
        notes || null,
      ],
    );
    res.status(201).json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to create document" });
  }
});

router.post("/dependents", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const { sql, values } = buildInsert("dependents", req.session.companyId!, req.body, DEPENDENT_COLUMNS);
    const result = await pool.query(sql, values);
    res.status(201).json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to create dependent" });
  }
});

router.put("/dependents/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const built = buildUpdate("dependents", id, req.session.companyId!, req.body, DEPENDENT_COLUMNS);
    if (!built) { res.status(400).json({ error: "No fields to update" }); return; }
    const result = await pool.query(built.sql, built.values);
    if (!result.rows[0]) { res.status(404).json({ error: "Dependent not found" }); return; }
    res.json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to update dependent" });
  }
});

router.delete("/dependents/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const result = await pool.query(
      `DELETE FROM dependents WHERE id = $1 AND company_id = $2 RETURNING id`,
      [id, req.session.companyId],
    );
    if (!result.rows[0]) { res.status(404).json({ error: "Dependent not found" }); return; }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to delete dependent" });
  }
});

// ── PAYROLL CONFIGS ───────────────────────────────────────────────────────────

async function listPayrollConfigs(companyId: number) {
  const result = await pool.query(
    `SELECT DISTINCT ON (ep.employee_id)
       ep.*, e.name, e.email, e.department, e.designation, e.nationality
     FROM employee_payroll ep
     LEFT JOIN employees e ON e.id = ep.employee_id
     WHERE ep.company_id = $1
     ORDER BY ep.employee_id, ep.is_active DESC, ep.id DESC`,
    [companyId],
  );
  return result.rows.map((row) => {
    const { name, email, department, designation, nationality, ...configRow } = row;
    return mapPayrollConfigRow(configRow, { name, email, department, designation, nationality });
  });
}

router.get("/employee-payroll", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    res.json(await listPayrollConfigs(req.session.companyId!));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch employee payroll configs" });
  }
});

router.get("/payroll/configs", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    res.json(await listPayrollConfigs(req.session.companyId!));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch payroll configs" });
  }
});

async function syncMonthlySalaryFromPayroll(
  companyId: number,
  row: { employee_id: number; base_salary: string | number },
) {
  const employeeType = await pool.query<{ work_type: string | null }>(
    `SELECT work_type FROM employees WHERE id = $1 AND company_id = $2`,
    [row.employee_id, companyId],
  );
  if (employeeType.rows[0]?.work_type === "hourly") return;
  await syncEmployeeSalaryFromPayrollConfig(pool, companyId, row);
}

async function monthPayrollAlreadyExists(
  companyId: number,
  employeeId: number,
  year: number,
  month: number,
): Promise<boolean> {
  if (!employeeId || !year || month < 1 || month > 12) return false;
  try {
    await repairPayrollMonthSnapshots(pool);
  } catch {
    // best effort
  }
  const existing = await pool.query<{ id: number }>(
    `SELECT id FROM payroll_records
     WHERE company_id = $1 AND employee_id = $2
       AND (
         (payroll_year = $3 AND payroll_month = $4)
         OR (
           EXTRACT(YEAR FROM (pay_period_start AT TIME ZONE 'Asia/Singapore')) = $3
           AND EXTRACT(MONTH FROM (pay_period_start AT TIME ZONE 'Asia/Singapore')) = $4
         )
       )
     ORDER BY id DESC
     LIMIT 1`,
    [companyId, employeeId, year, month],
  );
  return Boolean(existing.rows[0]);
}

async function savePayrollConfig(
  companyId: number,
  body: Record<string, unknown>,
  opts?: { allowExistingMonth?: boolean },
) {
  if (body.isActive == null) body.isActive = true;
  const employeeId = Number(body.employeeId);
  const payrollMonth = Number(body.payrollMonth);
  const payrollYear = Number(body.payrollYear);
  delete body.payrollMonth;
  delete body.payrollYear;
  delete body.allowExistingMonth;

  const hasMonth =
    Number.isFinite(payrollMonth)
    && payrollMonth >= 1
    && payrollMonth <= 12
    && Number.isFinite(payrollYear)
    && payrollYear > 0;

  if (
    hasMonth
    && Number.isFinite(employeeId)
    && !opts?.allowExistingMonth
    && (await monthPayrollAlreadyExists(companyId, employeeId, payrollYear, payrollMonth))
  ) {
    const err = new Error(
      "Already month completed. This month's payroll is already created. Use Edit to change it.",
    ) as Error & { status?: number };
    err.status = 409;
    throw err;
  }

  const existing = Number.isFinite(employeeId)
    ? await pool.query<{ id: number }>(
      `SELECT id FROM employee_payroll
         WHERE company_id = $1 AND employee_id = $2
         ORDER BY is_active DESC, id DESC
         LIMIT 1`,
      [companyId, employeeId],
    )
    : { rows: [] as { id: number }[] };

  let row: Record<string, unknown>;
  if (existing.rows[0]) {
    const id = existing.rows[0].id;
    const built = buildUpdate("employee_payroll", id, companyId, body, PAYROLL_CONFIG_COLUMNS);
    if (!built) throw new Error("No fields to update");
    const sql = built.sql.replace(" SET ", " SET updated_at = NOW(), ");
    const result = await pool.query(sql, built.values);
    row = result.rows[0];
    await pool.query(
      `UPDATE employee_payroll
       SET is_active = false, updated_at = NOW()
       WHERE company_id = $1 AND employee_id = $2 AND id <> $3`,
      [companyId, employeeId, id],
    );
  } else {
    const { sql, values } = buildInsert("employee_payroll", companyId, body, PAYROLL_CONFIG_COLUMNS);
    const result = await pool.query(sql, values);
    row = result.rows[0];
  }

  if (body.baseSalary != null) {
    try {
      await syncMonthlySalaryFromPayroll(companyId, row as { employee_id: number; base_salary: string | number });
    } catch (syncErr) {
      console.error("Failed to sync employee salary from payroll config:", syncErr);
    }
  }

  // Persist the selected month snapshot so Create Payroll is once-per-month.
  // Process Payroll still handles payment/processing separately.
  if (hasMonth && Number.isFinite(employeeId) && row?.id != null) {
    try {
      await savePayrollMonthSnapshot(
        pool,
        companyId,
        Number(row.id),
        employeeId,
        payrollMonth,
        payrollYear,
        Number(body.baseSalary ?? row.base_salary) || 0,
        body.allowances ?? row.allowances,
        body.deductions ?? row.deductions,
      );
    } catch (snapErr) {
      console.error("Failed to save payroll month snapshot:", snapErr);
      throw snapErr;
    }
  }

  const empMap = await fetchEmployeeMap(companyId);
  return mapPayrollConfigRow(row, empMap.get(row.employee_id as number));
}

router.post("/employee-payroll", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const companyId = req.session.companyId!;
    const saved = await savePayrollConfig(companyId, mapPayrollBody(req.body), {
      allowExistingMonth: false,
    });
    res.status(201).json(saved);
  } catch (err: any) {
    res.status(err?.status || 500).json({ error: err?.message ?? "Failed to create payroll config" });
  }
});

router.post("/payroll/configs", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const companyId = req.session.companyId!;
    const saved = await savePayrollConfig(companyId, mapPayrollBody(req.body), {
      allowExistingMonth: false,
    });
    res.status(201).json(saved);
  } catch (err: any) {
    res.status(err?.status || 500).json({ error: err?.message ?? "Failed to create payroll config" });
  }
});

async function updatePayrollConfigById(
  companyId: number,
  id: number,
  body: Record<string, unknown>,
) {
  const payrollMonth = Number(body.payrollMonth);
  const payrollYear = Number(body.payrollYear);
  delete body.payrollMonth;
  delete body.payrollYear;
  delete body.allowExistingMonth;

  const built = buildUpdate("employee_payroll", id, companyId, body, PAYROLL_CONFIG_COLUMNS);
  if (!built) throw Object.assign(new Error("No fields to update"), { status: 400 });
  const sql = built.sql.replace(" SET ", " SET updated_at = NOW(), ");
  const result = await pool.query(sql, built.values);
  if (!result.rows[0]) throw Object.assign(new Error("Payroll config not found"), { status: 404 });

  if (body.baseSalary != null) {
    try {
      await syncMonthlySalaryFromPayroll(companyId, result.rows[0]);
    } catch (syncErr) {
      console.error("Failed to sync employee salary from payroll config:", syncErr);
    }
  }

  const hasMonth =
    Number.isFinite(payrollMonth)
    && payrollMonth >= 1
    && payrollMonth <= 12
    && Number.isFinite(payrollYear)
    && payrollYear > 0;
  if (hasMonth) {
    await savePayrollMonthSnapshot(
      pool,
      companyId,
      id,
      Number(result.rows[0].employee_id),
      payrollMonth,
      payrollYear,
      Number(body.baseSalary ?? result.rows[0].base_salary) || 0,
      body.allowances ?? result.rows[0].allowances,
      body.deductions ?? result.rows[0].deductions,
    );
  }

  const empMap = await fetchEmployeeMap(companyId);
  return mapPayrollConfigRow(result.rows[0], empMap.get(result.rows[0].employee_id));
}

router.put("/employee-payroll/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const saved = await updatePayrollConfigById(
      req.session.companyId!,
      id,
      mapPayrollBody(req.body),
    );
    res.json(saved);
  } catch (err: any) {
    res.status(err?.status || 500).json({ error: err?.message ?? "Failed to update payroll config" });
  }
});

router.put("/payroll/configs/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const saved = await updatePayrollConfigById(
      req.session.companyId!,
      id,
      mapPayrollBody(req.body),
    );
    res.json(saved);
  } catch (err: any) {
    res.status(err?.status || 500).json({ error: err?.message ?? "Failed to update payroll config" });
  }
});

async function deletePayrollConfigForCompany(
  companyId: number,
  id: number,
  force: boolean,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const configResult = await pool.query<{ employee_id: number }>(
    `SELECT id, employee_id FROM employee_payroll WHERE id = $1 AND company_id = $2`,
    [id, companyId],
  );
  const config = configResult.rows[0];
  if (!config) {
    return { status: 404, body: { error: "Payroll config not found" } };
  }

  const relatedRecords = await pool.query<{ id: number }>(
    `SELECT id FROM payroll_records
     WHERE company_id = $1
       AND (payroll_config_id = $2 OR employee_id = $3)`,
    [companyId, id, config.employee_id],
  );

  if (relatedRecords.rows.length > 0 && !force) {
    return {
      status: 409,
      body: {
        error: "Payroll config has related payroll records",
        message: "Payroll config has related payroll records",
      },
    };
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    if (force && relatedRecords.rows.length > 0) {
      for (const row of relatedRecords.rows) {
        await removeJournalEntriesForRef({ companyId, refType: "payroll", refId: row.id });
      }
      await client.query(
        `DELETE FROM payroll_records
         WHERE company_id = $1
           AND (payroll_config_id = $2 OR employee_id = $3)`,
        [companyId, id, config.employee_id],
      );
    }

    const deleted = await client.query(
      `DELETE FROM employee_payroll WHERE id = $1 AND company_id = $2 RETURNING id`,
      [id, companyId],
    );
    if (!deleted.rows[0]) {
      await client.query("ROLLBACK");
      return { status: 404, body: { error: "Payroll config not found" } };
    }

    await client.query("COMMIT");
    return { status: 200, body: { success: true } };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

async function handleDeletePayrollConfig(req: Request, res: Response): Promise<void> {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const force = req.query.force === "true";
    const result = await deletePayrollConfigForCompany(req.session.companyId!, id, force);
    res.status(result.status).json(result.body);
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to delete payroll config" });
  }
}

router.delete("/payroll/configs/:id", handleDeletePayrollConfig);
router.delete("/employee-payroll/:id", handleDeletePayrollConfig);

// ── PAYROLL RECORDS ───────────────────────────────────────────────────────────

async function listPayrollRecords(companyId: number) {
  try {
    await repairPayrollMonthSnapshots(pool);
  } catch (err) {
    console.error("Failed to repair payroll month snapshots:", err);
  }
  const result = await pool.query(
    `SELECT pr.*, e.name, e.email, e.department, e.designation
     FROM payroll_records pr
     LEFT JOIN employees e ON e.id = pr.employee_id
     WHERE pr.company_id = $1
     ORDER BY pr.id DESC`,
    [companyId],
  );
  return result.rows.map((row) => {
    const { name, email, department, designation, ...recordRow } = row;
    return mapPayrollRecordRow(recordRow, { name, email, department, designation });
  });
}

router.get("/payroll-records", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    res.json(await listPayrollRecords(req.session.companyId!));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch payroll records" });
  }
});

router.get("/payroll/records", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    res.json(await listPayrollRecords(req.session.companyId!));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch payroll records" });
  }
});

async function createPayrollRecordFromBody(companyId: number, body: Record<string, unknown>) {
  const employeeId = body.employeeId as number;
  const configResult = await pool.query(
    `SELECT * FROM employee_payroll WHERE employee_id = $1 AND company_id = $2 AND is_active = true LIMIT 1`,
    [employeeId, companyId],
  );
  const config = configResult.rows[0];
  const baseSalary = config ? Number(config.base_salary) : 0;
  const allowances = config?.allowances && typeof config.allowances === "object" ? config.allowances : {};
  const allowanceMetaKeys = new Set([
    "hourlyNormalRate",
    "hourlyNormalHours",
    "hourlyActualHours",
    "hourlyNormalPay",
    "perHourCharge",
    "normalWorkingDays",
    "actualWorkingDays",
    "hourlyOtDays",
    "hourlyOtRate",
    "assignedCustomerId",
    "assignedCustomerName",
  ]);
  const allowanceSum = Object.entries(allowances as Record<string, unknown>).reduce<number>(
    (sum, [key, value]) => (allowanceMetaKeys.has(key) ? sum : sum + (Number(value) || 0)),
    0,
  );
  const calc = calculateSingaporeCpf({
    grossSalary: baseSalary + allowanceSum,
    basicSalary: baseSalary,
    employeeRate: config?.cpf_employee_rate ? Number(config.cpf_employee_rate) / 100 : undefined,
    employerRate: config?.cpf_employer_rate ? Number(config.cpf_employer_rate) / 100 : undefined,
  });

  const payload = {
    employeeId,
    payrollConfigId: config?.id,
    payPeriodStart: body.payPeriodStart,
    payPeriodEnd: body.payPeriodEnd,
    baseSalary,
    allowances,
    deductions: config?.deductions && typeof config.deductions === "object" ? config.deductions : {},
    grossPay: calc.grossPay,
    netPay: calc.netPay,
    cpfEmployee: calc.employeeCpf,
    cpfEmployer: calc.employerCpf,
    status: "draft",
  };

  const { sql, values } = buildInsert("payroll_records", companyId, payload, PAYROLL_RECORD_COLUMNS);
  const result = await pool.query(sql, values);
  return result.rows[0];
}

router.post("/payroll-records", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const companyId = req.session.companyId!;
    const row = await createPayrollRecordFromBody(companyId, req.body);
    const empMap = await fetchEmployeeMap(companyId);
    res.status(201).json(mapPayrollRecordRow(row, empMap.get(row.employee_id)));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to create payroll record" });
  }
});

router.post("/payroll/records", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const companyId = req.session.companyId!;
    const row = await createPayrollRecordFromBody(companyId, req.body);
    const empMap = await fetchEmployeeMap(companyId);
    res.status(201).json(mapPayrollRecordRow(row, empMap.get(row.employee_id)));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to create payroll record" });
  }
});

router.put("/payroll-records/:id/status", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const companyId = req.session.companyId!;
    const status = req.body.status ?? "draft";
    const processedAt = ["paid", "approved"].includes(status) ? new Date().toISOString() : null;
    const result = await pool.query(
      `UPDATE payroll_records SET status = $1, processed_at = COALESCE($2, processed_at)
       WHERE id = $3 AND company_id = $4 RETURNING *`,
      [status, processedAt, id, companyId],
    );
    if (!result.rows[0]) { res.status(404).json({ error: "Payroll record not found" }); return; }
    const empMap = await fetchEmployeeMap(companyId);
    res.json(mapPayrollRecordRow(result.rows[0], empMap.get(result.rows[0].employee_id)));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to update payroll record status" });
  }
});

router.put("/payroll/records/:id/status", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const companyId = req.session.companyId!;
    const status = req.body.status ?? "draft";
    const processedAt = ["paid", "approved"].includes(status) ? new Date().toISOString() : null;
    const result = await pool.query(
      `UPDATE payroll_records SET status = $1, processed_at = COALESCE($2, processed_at)
       WHERE id = $3 AND company_id = $4 RETURNING *`,
      [status, processedAt, id, companyId],
    );
    if (!result.rows[0]) { res.status(404).json({ error: "Payroll record not found" }); return; }
    const empMap = await fetchEmployeeMap(companyId);
    res.json(mapPayrollRecordRow(result.rows[0], empMap.get(result.rows[0].employee_id)));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to update payroll record status" });
  }
});

router.get("/payroll/summary", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const companyId = req.session.companyId!;
    const [configs, records] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS count FROM employee_payroll WHERE company_id = $1 AND is_active = true`, [companyId]),
      pool.query(`SELECT status, gross_pay, net_pay, cpf_employee FROM payroll_records WHERE company_id = $1`, [companyId]),
    ]);

    let totalGrossPay = 0;
    let totalNetPay = 0;
    let totalCpfDeduction = 0;
    let paidRecords = 0;
    let pendingRecords = 0;
    let draftRecords = 0;

    for (const row of records.rows) {
      totalGrossPay += Number(row.gross_pay ?? 0);
      totalNetPay += Number(row.net_pay ?? 0);
      totalCpfDeduction += Number(row.cpf_employee ?? 0);
      if (row.status === "paid") paidRecords++;
      else if (row.status === "pending") pendingRecords++;
      else if (row.status === "draft") draftRecords++;
    }

    res.json({
      totalEmployees: configs.rows[0]?.count ?? 0,
      totalGrossPay: Math.round(totalGrossPay * 100) / 100,
      totalNetPay: Math.round(totalNetPay * 100) / 100,
      totalTaxDeduction: 0,
      totalCpfDeduction: Math.round(totalCpfDeduction * 100) / 100,
      paidRecords,
      pendingRecords,
      draftRecords,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch payroll summary" });
  }
});

router.post("/payroll/calculate", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const result = calculateSingaporeCpf({
      grossSalary: Number(req.body.grossSalary ?? req.body.baseSalary ?? 0),
      basicSalary: Number(req.body.baseSalary ?? req.body.grossSalary ?? 0),
      age: Number(req.body.age ?? 30),
      citizenshipStatus: req.body.citizenshipStatus,
      employeeRate: req.body.employeeRate != null ? Number(req.body.employeeRate) / 100 : undefined,
      employerRate: req.body.employerRate != null ? Number(req.body.employerRate) / 100 : undefined,
    });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to calculate payroll" });
  }
});

router.post("/payroll/process/individual", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  await processIndividualPayrollCompany(req, res, pool);
});

router.post("/payroll/process/batch", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  await batchProcessPayrollCompany(req, res, pool);
});

// ── ATTENDANCE APP PAYSLIPS (processed payroll + handwritten signature) ─────

router.get("/payslips", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;
  try {
    const rows = await listEmployeeMobilePayslips(auth.companyId, auth.employeeId);
    res.json(rows);
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to load payslips" });
  }
});

router.post("/payslips/generate", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;
  const month = Number(req.body?.month);
  const year = Number(req.body?.year);
  if (!year || !month || month < 1 || month > 12) {
    res.status(400).json({ error: "Select a valid month." });
    return;
  }
  try {
    const detail = await openEmployeeMobilePayslip(auth.companyId, auth.employeeId, year, month);
    if (!detail) {
      res.status(404).json({ error: "Payroll for this month has not been processed yet." });
      return;
    }
    res.json(detail);
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Could not open payslip." });
  }
});

router.get("/payslips/:id/pdf", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;
  const id = parseId(req.params.id);
  if (id == null) {
    res.status(400).json({ error: "Invalid payslip." });
    return;
  }
  try {
    const file = await renderEmployeeMobilePayslipPdf(auth.companyId, auth.employeeId, id);
    if (!file) {
      res.status(404).json({ error: "Payslip not found." });
      return;
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${file.filename}"`);
    res.setHeader("Content-Length", String(file.buffer.length));
    res.setHeader("Cache-Control", "no-store");
    res.status(200).end(file.buffer);
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Could not open payslip." });
  }
});

router.get("/payslips/:id", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;
  const id = parseId(req.params.id);
  if (id == null) {
    res.status(400).json({ error: "Invalid payslip." });
    return;
  }
  try {
    const detail = await getEmployeeMobilePayslip(auth.companyId, auth.employeeId, id);
    if (!detail) {
      res.status(404).json({ error: "Payslip not found." });
      return;
    }
    res.json(detail);
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Could not load payslip." });
  }
});

router.post("/payslips/:id/signature", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;
  const id = parseId(req.params.id);
  if (id == null) {
    res.status(400).json({ error: "Invalid payslip." });
    return;
  }

  let strokes: unknown = req.body?.strokes;
  if (!Array.isArray(strokes) && typeof req.body?.signatureBase64 === "string") {
    try {
      const parsed = JSON.parse(req.body.signatureBase64);
      if (Array.isArray(parsed)) strokes = parsed;
    } catch {
      strokes = null;
    }
  }
  const width = Number(req.body?.width) || 320;
  const height = Number(req.body?.height) || 120;

  try {
    const detail = await saveEmployeeMobilePayslipSignature(
      auth.companyId,
      auth.employeeId,
      id,
      strokes,
      width,
      height,
    );
    if (!detail) {
      res.status(400).json({ error: "Draw your signature before submitting." });
      return;
    }
    res.json({
      success: true,
      message: "Signature saved on your payslip.",
      ...detail,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Could not submit signature." });
  }
});

router.post("/payroll/payslips/download-config", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  await downloadPayslipForConfigCompany(req, res, pool);
});

router.post("/payroll/payslips/download-batch", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  await downloadPayslipsBatchForPeriodCompany(req, res, pool);
});

router.post("/payroll/payslips/download", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  await downloadPayslipsCompany(req, res, pool);
});

router.post("/payroll/payslips/view", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  await viewPayslipCompany(req, res, pool);
});

router.post("/payroll/payslips/preview", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  await previewPayslipCompany(req, res, pool);
});

// ── SERVICE REPORTS ───────────────────────────────────────────────────────────

router.get("/service-reports", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const result = await pool.query(
      `SELECT * FROM service_reports WHERE company_id = $1 ORDER BY id DESC`,
      [req.session.companyId],
    );
    res.json(formatRows(result.rows));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch service reports" });
  }
});

router.get("/service-reports/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const result = await pool.query(
      `SELECT * FROM service_reports WHERE id = $1 AND company_id = $2`,
      [id, req.session.companyId],
    );
    if (!result.rows[0]) { res.status(404).json({ error: "Service report not found" }); return; }
    res.json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch service report" });
  }
});

router.post("/service-reports", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const companyId = req.session.companyId!;
    const body = { ...req.body };
    if (!body.csrNumber) {
      body.csrNumber = await nextCsrNumber(companyId);
    }
    if (!body.createdBy && req.session.userId) {
      body.createdBy = req.session.userId;
    }
    const { sql, values } = buildInsert("service_reports", companyId, body, SERVICE_REPORT_COLUMNS);
    const result = await pool.query(sql, values);
    res.status(201).json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to create service report" });
  }
});

router.put("/service-reports/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const body = { ...req.body };
    delete body.csrNumber;
    const built = buildUpdate("service_reports", id, req.session.companyId!, body, SERVICE_REPORT_COLUMNS.filter((c) => c !== "csr_number"));
    if (!built) { res.status(400).json({ error: "No fields to update" }); return; }
    const sql = built.sql.replace(" SET ", " SET updated_at = NOW(), ");
    const result = await pool.query(sql, built.values);
    if (!result.rows[0]) { res.status(404).json({ error: "Service report not found" }); return; }
    res.json(formatRow(result.rows[0]));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to update service report" });
  }
});

router.delete("/service-reports/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const id = parseId(req.params.id);
  if (id == null) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const result = await pool.query(
      `DELETE FROM service_reports WHERE id = $1 AND company_id = $2 RETURNING id`,
      [id, req.session.companyId],
    );
    if (!result.rows[0]) { res.status(404).json({ error: "Service report not found" }); return; }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to delete service report" });
  }
});

// ── Running numbers preview (employee / service report) ───────────────────────

async function currentRunningNumber(
  companyId: number,
  type: "employee" | "service_report",
): Promise<{ type: string; prefix: string; suffix: string; currentNumber: number; numberLength: number }> {
  if (type === "employee") {
    const result = await pool.query(
      `SELECT employee_id FROM employees WHERE company_id = $1 ORDER BY id DESC LIMIT 1`,
      [companyId],
    );
    const last = result.rows[0]?.employee_id as string | undefined;
    const match = last?.match(/(\d+)$/);
    return { type, prefix: "EMP-", suffix: "", currentNumber: match ? parseInt(match[1], 10) : 0, numberLength: 4 };
  }
  const result = await pool.query(
    `SELECT csr_number FROM service_reports WHERE company_id = $1 ORDER BY id DESC LIMIT 1`,
    [companyId],
  );
  const last = result.rows[0]?.csr_number as string | undefined;
  const match = last?.match(/CSR-(\d+)/i);
  return { type, prefix: "CSR-", suffix: "", currentNumber: match ? parseInt(match[1], 10) : 0, numberLength: 4 };
}

router.get("/running-numbers", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const companyId = req.session.companyId!;
    const [employee, serviceReport] = await Promise.all([
      currentRunningNumber(companyId, "employee"),
      currentRunningNumber(companyId, "service_report"),
    ]);
    res.json([employee, serviceReport]);
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch running numbers" });
  }
});

router.get("/companies/active", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  try {
    const result = await pool.query(
      `SELECT c.id, c.name, true AS is_active
       FROM companies c
       ORDER BY c.name`,
    );
    res.json(result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      isActive: row.is_active ?? true,
    })));
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to fetch companies" });
  }
});

// ── EMPLOYEE SUBMISSION & SUPERVISOR APPROVAL WORKFLOW ──────────────────────

async function ensureAttendanceApprovalColumns(tenantPool: any): Promise<void> {
  const statements = [
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS clock_in_time TEXT`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS clock_out_time TEXT`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS normal_hours NUMERIC(6,2) DEFAULT 0`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS overtime_hours NUMERIC(6,2) DEFAULT 0`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS notes TEXT`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS approval_status TEXT DEFAULT 'PENDING'`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS customer_id INTEGER`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS supervisor_id INTEGER`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS approved_by INTEGER`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS rejection_reason TEXT`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS supervisor_signature TEXT`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS work_from TEXT`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS work_to TEXT`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS worksite TEXT`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS day_type TEXT DEFAULT 'Normal'`,
    `ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS worksite_address TEXT`,
    `ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION`,
    `ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION`,
    `ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS allowed_radius DOUBLE PRECISION DEFAULT 200`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS worksite_id INTEGER`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS worksite_name TEXT`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS worksite_address TEXT`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS worksite_latitude DOUBLE PRECISION`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS worksite_longitude DOUBLE PRECISION`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS allowed_radius DOUBLE PRECISION`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS clock_in_latitude DOUBLE PRECISION`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS clock_in_longitude DOUBLE PRECISION`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS clock_in_accuracy DOUBLE PRECISION`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS clock_in_distance DOUBLE PRECISION`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS clock_in_verified BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS clock_out_latitude DOUBLE PRECISION`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS clock_out_longitude DOUBLE PRECISION`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS clock_out_accuracy DOUBLE PRECISION`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS clock_out_distance DOUBLE PRECISION`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS clock_out_verified BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE employee_attendance ADD COLUMN IF NOT EXISTS location_status TEXT`,
  ];
  for (const sql of statements) {
    await tenantPool.query(sql).catch(() => undefined);
  }
}

function requireSupervisor(
  req: Request,
  res: Response,
): { supervisorId: number; customerId: number; companyId: number } | null {
  const s = req.session as any;
  if (!s?.isSupervisor || !s?.supervisorId || !s?.companyId) {
    res.status(401).json({ error: "Supervisor authentication required" });
    return null;
  }
  return {
    supervisorId: Number(s.supervisorId),
    customerId: Number(s.customerId || 0),
    companyId: Number(s.companyId),
  };
}

router.post("/attendance/submit", async (req, res): Promise<void> => {
  const auth = requireEmployee(req, res);
  if (!auth) return;

  const { date, clockInTime, clockOutTime, normalHours, overtimeHours, notes, worksite, dayType } =
    req.body || {};
  const targetDate = date || new Date().toISOString().split("T")[0];

  try {
    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(auth.companyId)) || pool;
    await ensureAttendanceApprovalColumns(tenantPool);

    const assignment = await resolveEmployeeWorksite(tenantPool, auth.companyId, auth.employeeId);
    const assignedCustomerId = assignment?.customerId ?? null;
    const assignedSupervisorId = assignment?.supervisorId ?? null;
    const resolvedWorksite = worksite || assignment?.worksiteName || "On-Site";

    const existing = await tenantPool.query(
      `SELECT id, approval_status FROM employee_attendance
       WHERE company_id = $1 AND employee_id = $2 AND attendance_date = $3::date
       LIMIT 1`,
      [auth.companyId, auth.employeeId, targetDate],
    );

    let record;
    if (existing.rows[0]) {
      if (existing.rows[0].approval_status === "APPROVED") {
        res.status(400).json({ error: "Attendance for this date is already approved." });
        return;
      }
      const upd = await tenantPool.query(
        `UPDATE employee_attendance
         SET clock_in_time = COALESCE($1, clock_in_time),
             clock_out_time = COALESCE($2, clock_out_time),
             normal_hours = COALESCE($3, normal_hours),
             overtime_hours = COALESCE($4, overtime_hours),
             notes = COALESCE($5, notes),
             worksite = COALESCE($6, worksite),
             customer_id = COALESCE($7, customer_id),
             supervisor_id = COALESCE($8, supervisor_id),
             day_type = COALESCE($9, day_type),
             approval_status = 'PENDING',
             submitted_at = NOW()
         WHERE id = $10
         RETURNING *`,
        [
          clockInTime || null,
          clockOutTime || null,
          normalHours ?? null,
          overtimeHours ?? null,
          notes || null,
          resolvedWorksite,
          assignedCustomerId,
          assignedSupervisorId,
          dayType || "Normal Day",
          existing.rows[0].id,
        ],
      );
      record = upd.rows[0];
    } else {
      const ins = await tenantPool.query(
        `INSERT INTO employee_attendance
         (company_id, employee_id, attendance_date, status, clock_in_time, clock_out_time, normal_hours, overtime_hours, notes, worksite, customer_id, supervisor_id, day_type, approval_status, submitted_at)
         VALUES ($1, $2, $3::date, 'present', $4, $5, $6, $7, $8, $9, $10, $11, $12, 'PENDING', NOW())
         RETURNING *`,
        [
          auth.companyId,
          auth.employeeId,
          targetDate,
          clockInTime || null,
          clockOutTime || null,
          normalHours ?? 0,
          overtimeHours ?? 0,
          notes || null,
          resolvedWorksite,
          assignedCustomerId,
          assignedSupervisorId,
          dayType || "Normal Day",
        ],
      );
      record = ins.rows[0];
    }

    res.json({ success: true, message: "Attendance submitted for supervisor approval", record });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to submit attendance" });
  }
});

router.get("/supervisor/dashboard", async (req, res): Promise<void> => {
  const sup = requireSupervisor(req, res);
  if (!sup) return;

  try {
    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(sup.companyId)) || pool;
    await ensureAttendanceApprovalColumns(tenantPool);

    const empRes = await tenantPool.query(
      `SELECT DISTINCT ON (e.id)
              e.id, e.employee_id, e.name, e.department, e.designation, e.email, e.profile_photo,
              COALESCE(c.name, ea.worksite, 'Assigned Site') AS customer_name,
              ea.id AS attendance_id, ea.attendance_date, ea.status AS attendance_status,
              ea.clock_in_time, ea.clock_out_time, ea.normal_hours, ea.overtime_hours,
              ea.worksite_name, ea.clock_in_verified, ea.clock_out_verified,
              ea.clock_in_distance, ea.clock_out_distance, ea.location_status,
              COALESCE(ea.approval_status, 'PENDING') AS approval_status
       FROM employees e
       LEFT JOIN customer_supervisors assigned_sup
         ON assigned_sup.id = e.supervisor_id AND assigned_sup.company_id = e.company_id
       LEFT JOIN customers c
         ON c.id = assigned_sup.customer_id AND c.company_id = e.company_id
       LEFT JOIN employee_attendance ea
         ON ea.employee_id = e.id AND ea.company_id = e.company_id AND ea.attendance_date >= CURRENT_DATE - INTERVAL '1 day'
       WHERE e.company_id = $1
         AND COALESCE(e.is_deleted, 0) = 0
         AND e.supervisor_id = $2
       ORDER BY e.id, ea.attendance_date DESC, ea.id DESC`,
      [sup.companyId, sup.supervisorId],
    );

    const employees = empRes.rows;
    const totalAssigned = employees.length;
    const presentCount = employees.filter((r) => r.clock_in_time || r.attendance_status === "present").length;
    const absentCount = Math.max(0, totalAssigned - presentCount);

    const countsRes = await tenantPool.query(
      `SELECT
         COUNT(*) FILTER (WHERE COALESCE(ea.approval_status, 'PENDING') = 'PENDING') AS pending_count,
         COUNT(*) FILTER (WHERE ea.approval_status = 'APPROVED') AS approved_count,
         COUNT(*) FILTER (WHERE ea.approval_status = 'REJECTED') AS rejected_count
       FROM employee_attendance ea
       INNER JOIN employees e
         ON e.id = ea.employee_id AND e.company_id = ea.company_id AND COALESCE(e.is_deleted, 0) = 0
       WHERE ea.company_id = $1
         AND e.supervisor_id = $2`,
      [sup.companyId, sup.supervisorId],
    );
    const counts = countsRes.rows[0] || {};

    res.json({
      summary: {
        totalAssigned,
        presentCount,
        absentCount,
        pendingApprovals: Number(counts.pending_count || 0),
        approvedTimesheets: Number(counts.approved_count || 0),
        rejectedTimesheets: Number(counts.rejected_count || 0),
      },
      employees: employees.map((r) => ({
        id: r.id,
        employeeCode: r.employee_id,
        name: r.name,
        department: r.department,
        designation: r.designation,
        customerName: r.customer_name,
        attendanceId: r.attendance_id,
        attendanceStatus: r.attendance_status || "Not Marked",
        clockInTime: r.clock_in_time,
        clockOutTime: r.clock_out_time,
        totalHours: Number(r.normal_hours || 0) + Number(r.overtime_hours || 0),
        approvalStatus: r.attendance_id ? r.approval_status : "NOT_SUBMITTED",
        worksiteName: r.worksite_name || r.customer_name || "Assigned Site",
        clockInVerified: Boolean(r.clock_in_verified),
        clockOutVerified: Boolean(r.clock_out_verified),
        clockInDistance: r.clock_in_distance != null ? Number(r.clock_in_distance) : null,
        clockOutDistance: r.clock_out_distance != null ? Number(r.clock_out_distance) : null,
        locationStatus: r.location_status || "UNVERIFIED",
      })),
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to load supervisor dashboard" });
  }
});

router.get("/supervisor/timesheets", async (req, res): Promise<void> => {
  const sup = requireSupervisor(req, res);
  if (!sup) return;

  const { status, employeeId, date } = req.query as {
    status?: string;
    employeeId?: string;
    date?: string;
  };

  try {
    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(sup.companyId)) || pool;
    await ensureAttendanceApprovalColumns(tenantPool);

    const params: any[] = [sup.companyId, sup.supervisorId];
    let whereExtra = "";
    if (status && status !== "ALL") {
      params.push(status.toUpperCase());
      whereExtra += ` AND COALESCE(ea.approval_status, 'PENDING') = $${params.length}`;
    }
    if (employeeId) {
      params.push(Number(employeeId));
      whereExtra += ` AND ea.employee_id = $${params.length}`;
    }
    if (date) {
      params.push(date);
      whereExtra += ` AND ea.attendance_date = $${params.length}::date`;
    }

    const result = await tenantPool.query(
      `SELECT ea.id AS attendance_id, ea.attendance_date, ea.clock_in_time, ea.clock_out_time,
              COALESCE(ea.normal_hours, 0) AS normal_hours,
              COALESCE(ea.overtime_hours, 0) AS overtime_hours,
              COALESCE(ea.approval_status, 'PENDING') AS approval_status,
              ea.rejection_reason,
              COALESCE(ea.work_from, ea.attendance_date::text) AS work_from,
              COALESCE(ea.work_to, ea.attendance_date::text) AS work_to,
              COALESCE(ea.worksite_name, ea.worksite, c.name, 'On-Site') AS worksite,
              COALESCE(ea.day_type, 'Normal') AS day_type,
              ea.supervisor_signature,
              ea.clock_in_verified, ea.clock_out_verified,
              ea.clock_in_distance, ea.clock_out_distance, ea.location_status,
              e.id AS employee_id, e.employee_id AS employee_code, e.name AS employee_name
       FROM employee_attendance ea
       INNER JOIN employees e
         ON e.id = ea.employee_id AND e.company_id = ea.company_id AND COALESCE(e.is_deleted, 0) = 0
       LEFT JOIN customer_supervisors assigned_sup
         ON assigned_sup.id = e.supervisor_id AND assigned_sup.company_id = e.company_id
       LEFT JOIN customers c
         ON c.id = COALESCE(assigned_sup.customer_id, ea.customer_id) AND c.company_id = ea.company_id
       WHERE ea.company_id = $1
         AND e.supervisor_id = $2 ${whereExtra}
       ORDER BY ea.attendance_date DESC, ea.id DESC
       LIMIT 100`,
      params,
    );

    const records = result.rows.map((r) => {
      const normalDay = Number(r.normal_hours || 0);
      const otDay = Number(r.overtime_hours || 0);
      const days = r.clock_in_time ? 1 : 0;
      const normalTotal = normalDay * days;
      const otTotal = otDay * days;
      const totalHours = normalTotal + otTotal;

      return {
        attendanceId: r.attendance_id,
        employeeId: r.employee_id,
        employeeCode: r.employee_code,
        approvalStatus: r.approval_status,
        rejectionReason: r.rejection_reason,
        // 13 Required Timesheet Management Columns
        employee: r.employee_name,
        workFrom: r.work_from,
        workTo: r.work_to,
        worksite: r.worksite,
        timeIn: r.clock_in_time || "--:--",
        timeOut: r.clock_out_time || "--:--",
        days,
        normalPerDay: normalDay,
        otPerDay: otDay,
        normalTotal,
        otTotal,
        dayType: r.day_type,
        totalHours,
        supervisorSignature:
          typeof r.supervisor_signature === "string" && r.supervisor_signature.trim()
            ? r.supervisor_signature
            : null,
        clockInVerified: Boolean(r.clock_in_verified),
        clockOutVerified: Boolean(r.clock_out_verified),
        clockInDistance: r.clock_in_distance != null ? Number(r.clock_in_distance) : null,
        clockOutDistance: r.clock_out_distance != null ? Number(r.clock_out_distance) : null,
        locationStatus: r.location_status || "UNVERIFIED",
      };
    });

    res.json({ records });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to load supervisor timesheets" });
  }
});

router.post("/supervisor/attendance/:id/approve", async (req, res): Promise<void> => {
  const sup = requireSupervisor(req, res);
  if (!sup) return;

  const attendanceId = Number(req.params.id);
  if (!attendanceId) {
    res.status(400).json({ error: "Invalid attendance ID" });
    return;
  }

  const signatureSvg = signatureStrokesToSvg(
    req.body?.strokes,
    Number(req.body?.width),
    Number(req.body?.height),
  );
  if (!signatureSvg) {
    res.status(400).json({ error: "Draw your signature before submitting." });
    return;
  }

  try {
    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(sup.companyId)) || pool;
    await ensureAttendanceApprovalColumns(tenantPool);
    const client = await tenantPool.connect();

    try {
      await client.query("BEGIN");

      const check = await client.query(
        `SELECT ea.*
         FROM employee_attendance ea
         INNER JOIN employees e
           ON e.id = ea.employee_id AND e.company_id = ea.company_id AND COALESCE(e.is_deleted, 0) = 0
         WHERE ea.id = $1 AND ea.company_id = $2
           AND e.supervisor_id = $3
         LIMIT 1`,
        [attendanceId, sup.companyId, sup.supervisorId],
      );

      const row = check.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        res.status(404).json({ error: "Attendance record not found for your assigned employees" });
        return;
      }

      if (row.approval_status === "APPROVED") {
        await client.query("ROLLBACK");
        res.status(400).json({ error: "Attendance record is already approved" });
        return;
      }

      const updated = await client.query(
        `UPDATE employee_attendance
         SET approval_status = 'APPROVED',
             approved_by = $1,
             approved_at = NOW(),
             supervisor_id = $1,
             customer_id = COALESCE(customer_id, $2),
             rejection_reason = NULL,
             supervisor_signature = $3
         WHERE id = $4
         RETURNING *`,
        [sup.supervisorId, sup.customerId || null, signatureSvg, attendanceId],
      );

      // Ensure employee-customer link exists so Timesheet Management auto-populates Customer & Supervisor
      if (sup.customerId && row.employee_id) {
        await client.query(
          `INSERT INTO customer_employees (company_id, customer_id, employee_id)
           VALUES ($1, $2, $3)
           ON CONFLICT (company_id, customer_id, employee_id) DO NOTHING`,
          [sup.companyId, sup.customerId, row.employee_id],
        ).catch(() => undefined);
      }

      await client.query("COMMIT");
      res.json({
        success: true,
        message: "Attendance approved and synced to Timesheet Management",
        record: updated.rows[0],
      });
    } catch (txErr) {
      await client.query("ROLLBACK");
      throw txErr;
    } finally {
      client.release();
    }
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to approve attendance" });
  }
});

router.post("/supervisor/attendance/:id/reject", async (req, res): Promise<void> => {
  const sup = requireSupervisor(req, res);
  if (!sup) return;

  const attendanceId = Number(req.params.id);
  const rejectionReason = String(req.body?.rejectionReason || "").trim();
  if (!attendanceId) {
    res.status(400).json({ error: "Invalid attendance ID" });
    return;
  }
  if (!rejectionReason) {
    res.status(400).json({ error: "Rejection reason is required" });
    return;
  }

  try {
    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(sup.companyId)) || pool;

    const check = await tenantPool.query(
      `SELECT ea.id
       FROM employee_attendance ea
       INNER JOIN employees e
         ON e.id = ea.employee_id AND e.company_id = ea.company_id AND COALESCE(e.is_deleted, 0) = 0
       WHERE ea.id = $1 AND ea.company_id = $2
         AND e.supervisor_id = $3`,
      [attendanceId, sup.companyId, sup.supervisorId],
    );

    if (!check.rows[0]) {
      res.status(404).json({ error: "Attendance record not found for your assigned employees" });
      return;
    }

    const updated = await tenantPool.query(
      `UPDATE employee_attendance
       SET approval_status = 'REJECTED',
           rejection_reason = $1,
           supervisor_id = $2
       WHERE id = $3
       RETURNING *`,
      [rejectionReason, sup.supervisorId, attendanceId],
    );

    res.json({
      success: true,
      message: "Attendance rejected",
      record: updated.rows[0],
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Failed to reject attendance" });
  }
});

router.get("/timesheets/approved-attendance", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const companyId = req.session.companyId!;
    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(companyId)) || pool;
    await ensureAttendanceApprovalColumns(tenantPool);
    const employeeIdParam = req.query.employeeId ? Number(req.query.employeeId) : null;
    const params: any[] = [companyId];
    let empFilter = "";
    if (employeeIdParam && Number.isFinite(employeeIdParam)) {
      params.push(employeeIdParam);
      empFilter = `AND ea.employee_id = $${params.length}`;
    }

    const result = await tenantPool.query(
      `SELECT
         ea.id,
         ea.employee_id,
         e.employee_id AS employee_code,
         e.name AS employee_name,
         COALESCE(ea.customer_id, ce.customer_id) AS customer_id,
         c.name AS customer_name,
         ea.supervisor_id AS supervisor_id,
         cs.name AS supervisor_name,
         TO_CHAR(ea.attendance_date, 'YYYY-MM-DD') AS attendance_date,
         ea.clock_in_time,
         ea.clock_out_time,
         ea.normal_hours,
         ea.overtime_hours,
         COALESCE(NULLIF(cs.worksite, ''), NULLIF(ea.worksite, ''), '') AS worksite,
         ea.day_type,
         ea.notes,
         ea.approved_at,
         ea.supervisor_signature
       FROM employee_attendance ea
       INNER JOIN employees e ON e.id = ea.employee_id AND COALESCE(e.is_deleted, 0) = 0
       LEFT JOIN customer_employees ce ON ce.employee_id = ea.employee_id AND ce.company_id = ea.company_id
       LEFT JOIN customers c ON c.id = COALESCE(ea.customer_id, ce.customer_id) AND c.company_id = ea.company_id
       LEFT JOIN customer_supervisors cs ON cs.id = ea.supervisor_id AND cs.company_id = ea.company_id
       WHERE ea.company_id = $1
         AND ea.approval_status = 'APPROVED'
         ${empFilter}
       ORDER BY ea.attendance_date DESC, ea.id DESC`,
      params,
    );

    const records = result.rows.map((r: any) => {
      const normalHours = Number(r.normal_hours ?? 0);
      const otHours = Number(r.overtime_hours ?? 0);
      return {
        id: Number(r.id),
        employeeId: Number(r.employee_id),
        employeeCode: r.employee_code || "",
        employeeName: r.employee_name || "",
        customerId: r.customer_id ? Number(r.customer_id) : null,
        customerName: r.customer_name || "",
        supervisorId: r.supervisor_id ? Number(r.supervisor_id) : null,
        supervisorName: r.supervisor_name || "",
        attendanceDate: r.attendance_date ? String(r.attendance_date).slice(0, 10) : "",
        clockInTime: r.clock_in_time || null,
        clockOutTime: r.clock_out_time || null,
        normalHours,
        otHours,
        worksite: r.worksite || "",
        dayType: r.day_type || "Normal",
        notes: r.notes || "",
        approvedAt: r.approved_at || null,
        supervisorSignature:
          typeof r.supervisor_signature === "string" && r.supervisor_signature.trim()
            ? r.supervisor_signature
            : null,
      };
    });

    res.json({ records });
  } catch (err: any) {
    console.error("[timesheets] approved-attendance failed:", err);
    res.status(500).json({ error: err?.message ?? "Failed to fetch approved attendance" });
  }
});

router.get("/timesheets/employee-attendance-dates", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const companyId = req.session.companyId!;
    const employeeId = Number(req.query.employeeId);
    if (!Number.isFinite(employeeId) || employeeId <= 0) {
      res.status(400).json({ error: "Valid employeeId is required" });
      return;
    }
    const from = typeof req.query.from === "string" ? req.query.from.slice(0, 10) : "";
    const to = typeof req.query.to === "string" ? req.query.to.slice(0, 10) : "";
    const { openCompanyPool } = await import("../../lib/company-database.js");
    const tenantPool = (await openCompanyPool(companyId)) || pool;
    await ensureAttendanceApprovalColumns(tenantPool);

    const params: any[] = [companyId, employeeId];
    let dateFilter = "";
    if (from) {
      params.push(from);
      dateFilter += ` AND ea.attendance_date::date >= $${params.length}::date`;
    }
    if (to) {
      params.push(to);
      dateFilter += ` AND ea.attendance_date::date <= $${params.length}::date`;
    }

    const result = await tenantPool.query(
      `SELECT DISTINCT TO_CHAR(ea.attendance_date, 'YYYY-MM-DD') AS attendance_date, ea.day_type
       FROM employee_attendance ea
       WHERE ea.company_id = $1
         AND ea.employee_id = $2
         AND LOWER(COALESCE(ea.status, 'present')) = 'present'
         AND UPPER(COALESCE(ea.approval_status, 'PENDING')) <> 'REJECTED'
         ${dateFilter}
       ORDER BY attendance_date ASC`,
      params,
    );

    const records = result.rows
      .map((r: any) => ({
        attendanceDate: r.attendance_date ? String(r.attendance_date).slice(0, 10) : "",
        dayType: r.day_type || "Normal",
      }))
      .filter((r: any) => Boolean(r.attendanceDate));

    const dates = Array.from(new Set(records.map((r: any) => r.attendanceDate))).sort();
    res.json({ dates, presentDays: dates.length, records });
  } catch (err: any) {
    console.error("[timesheets] employee-attendance-dates failed:", err);
    res.status(500).json({ error: err?.message ?? "Failed to fetch attendance dates" });
  }
});

export default router;
