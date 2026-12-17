import { jsPDF } from "jspdf";
import { asEarningMap, splitEarnings } from "@/operations-8june/lib/payroll-earnings";

export type PayslipPdfData = {
  companyName: string;
  companyAddress: string;
  employeeName: string;
  employeeDbId: number;
  employeeCode: string;
  icNo: string;
  department: string;
  jobTitle: string;
  month: number;
  year: number;
  payPeriodStart: string;
  payPeriodEnd: string;
  salaryPayDate?: string | null;
  basicRate: number;
  workingDays: number | null;
  basicPay: number;
  overtime: number;
  allowance: number;
  bonus: number;
  otherIncome: number;
  grossPay: number;
  employeeCpf: number;
  netPay: number;
  employerCpf: number;
  otherDeductions: number;
};

function money(value: string | number | null | undefined): string {
  const num = parseFloat(String(value ?? 0));
  return (Number.isFinite(num) ? num : 0).toFixed(2);
}

function workingDays(value: number | null | undefined): string {
  if (value == null) return "";
  const num = parseFloat(String(value));
  return (Number.isFinite(num) ? num : 0).toFixed(2);
}

function monthShort(month: number, year: number): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const safeMonth = month >= 1 && month <= 12 ? month : 1;
  return `${months[safeMonth - 1]}-${year}`;
}

function shortDate(isoDate: string): string {
  const normalized = String(isoDate || "").slice(0, 10);
  const [yearStr, monthStr, dayStr] = normalized.split("-");
  if (!yearStr || !monthStr || !dayStr) return normalized;
  return `${dayStr}.${monthStr}.${yearStr}`;
}

function defaultSalaryPayDate(payPeriodEnd: string): string {
  const normalized = String(payPeriodEnd || "").slice(0, 10);
  const [yearStr, monthStr] = normalized.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return normalized;
  }
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-05`;
}

function monthFull(month: number): string {
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  return months[month - 1] || `Month${month}`;
}

export function payslipPdfFilename(employeeName: string, month: number, year: number): string {
  const safeName =
    employeeName
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "Employee";
  return `Payslip_${safeName}_${monthFull(month)}_${year}.pdf`;
}

function setTimes(doc: jsPDF, style: "normal" | "bold" = "normal", size = 10.5) {
  doc.setFont("times", style);
  doc.setFontSize(size);
  doc.setTextColor(0, 0, 0);
}

function drawBox(doc: jsPDF, x: number, y: number, w: number, h: number) {
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.55);
  doc.setFillColor(255, 255, 255);
  doc.rect(x, y, w, h, "FD");
}

function fitText(doc: jsPDF, text: string, maxW: number, startSize: number, minSize = 7): number {
  let size = startSize;
  doc.setFontSize(size);
  while (size > minSize && doc.getTextWidth(text) > maxW) {
    size -= 0.4;
    doc.setFontSize(size);
  }
  return size;
}

/**
 * Exact layout from reference PDF measurements (A4, Times).
 * Columns ~20% / 40% / 40%. Large gap between Basic Pay and Overtime.
 */
export async function generatePayslip_PDF(
  data: PayslipPdfData,
  options?: { returnBase64?: boolean; returnBlob?: boolean; filename?: string },
): Promise<string | Blob | void> {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();

  // Match reference table: ~28–565pt of 595pt page → ~10mm side margins
  const tableX = 10;
  const tableW = pageW - 20;
  const col1 = tableW * 0.2;
  const col2 = tableW * 0.4;
  const col12 = col1 + col2;
  const col3 = tableW * 0.4;
  const x2 = tableX + col1;
  const x3 = tableX + col12;

  const companyName = data.companyName || "";
  const companyAddress = data.companyAddress || "";
  const employeeName = data.employeeName || "";
  const period = `${shortDate(data.payPeriodStart)} - ${shortDate(data.payPeriodEnd)}`;
  const salaryPayRaw =
    data.salaryPayDate && String(data.salaryPayDate).trim()
      ? String(data.salaryPayDate).slice(0, 10)
      : defaultSalaryPayDate(data.payPeriodEnd);
  const salaryPayDate = shortDate(salaryPayRaw);
  const allowanceDisplay =
    (Number(data.allowance) || 0) + (Number(data.bonus) || 0) + (Number(data.otherIncome) || 0);

  let y = 14;

  setTimes(doc, "bold", 16.5);
  doc.setTextColor(62, 103, 197);
  const nameLines = doc.splitTextToSize(companyName, tableW) as string[];
  doc.text(nameLines, pageW / 2, y, { align: "center" });
  y += nameLines.length * 6.5 + 1.5;

  setTimes(doc, "normal", 11);
  doc.setTextColor(0, 0, 0);
  if (companyAddress) {
    const addrLines = doc.splitTextToSize(companyAddress, tableW) as string[];
    doc.text(addrLines, pageW / 2, y, { align: "center" });
    y += addrLines.length * 5 + 8;
  } else {
    y += 6;
  }

  // Header: PAYSLIP | month + period (one cell, no middle vertical line)
  const headerH = 8;
  drawBox(doc, tableX, y, tableW, headerH);
  doc.setLineWidth(0.55);
  doc.line(x2, y, x2, y + headerH);
  setTimes(doc, "bold", 12);
  doc.text("PAYSLIP", tableX + 2.5, y + 5.5);
  doc.text(monthShort(data.month, data.year), x2 + 2.5, y + 5.5);
  fitText(doc, period, col3 - 4, 12);
  doc.text(period, tableX + tableW - 3, y + 5.5, { align: "right" });
  y += headerH;

  // Employee | Salary Pay Date
  const empRows: { label: string; value: string; underline?: boolean }[] = [
    { label: "Name :", value: employeeName, underline: true },
    { label: "IC NO :", value: data.icNo || "", underline: true },
    { label: "Employee Code :", value: data.employeeCode || "" },
    { label: "Department :", value: data.department || "" },
    { label: "Job Title :", value: data.jobTitle || "" },
  ];
  const labelW = col12 * 0.36;
  const valueW = col12 - labelW - 4;
  let empInner = 4;
  let firstRowH = 7.3;
  setTimes(doc, "normal", 10.5);
  empRows.forEach((row, idx) => {
    const lines = doc.splitTextToSize(row.value || " ", valueW) as string[];
    const rh = Math.max(5.8, lines.length * 4.8);
    if (idx === 0) firstRowH = rh + 1.5;
    empInner += rh;
  });
  const empH = Math.max(32, empInner);
  const payDateH = firstRowH;

  // Heights from reference PDF (pt→mm)
  const cpfH = 61.4; // 174pt
  const otherH = 7.8; // 22pt
  const payBlockH = cpfH + otherH;
  const grossH = 7.1; // 20pt
  const netH = 20.5; // 58pt

  // Left: employee box; Right: Salary Pay Date box + CPF Deduction box below it
  drawBox(doc, tableX, y, col12, empH);
  drawBox(doc, x3, y, col3, payDateH);
  drawBox(doc, x3, y + payDateH, col3, empH - payDateH + cpfH);
  doc.setLineWidth(0.55);
  doc.line(tableX + labelW, y, tableX + labelW, y + empH);

  let rowY = y + 5.5;
  for (const row of empRows) {
    setTimes(doc, "normal", 10.5);
    doc.text(row.label, tableX + 2.5, rowY);
    setTimes(doc, "bold", 10.5);
    const lines = doc.splitTextToSize(row.value || "", valueW) as string[];
    doc.text(lines, tableX + labelW + 2.5, rowY);
    const rowH = Math.max(5.8, lines.length * 4.8);
    if (row.underline) {
      doc.setLineWidth(0.55);
      doc.line(tableX + labelW, rowY + 1.8, tableX + col12, rowY + 1.8);
    }
    rowY += rowH;
  }

  setTimes(doc, "bold", 10.5);
  doc.text(`Salary Pay Date : ${salaryPayDate}`, x3 + 2.5, y + 5.5);

  const payTop = y + empH;
  drawBox(doc, tableX, payTop, col12, payBlockH);
  // Other row only on right (CPF already inside merged Salary Pay Date box)
  drawBox(doc, x3, payTop + cpfH, col3, otherH);

  setTimes(doc, "normal", 10.5);
  doc.text("Payment :", tableX + 2.5, payTop + 6);

  const topItems = [
    { label: "Basic Rate", value: money(data.basicRate) },
    { label: "Working Days", value: workingDays(data.workingDays) },
    { label: "Basic Pay", value: money(data.basicPay) },
  ];
  let payY = payTop + 18;
  for (const item of topItems) {
    setTimes(doc, "normal", 10.5);
    doc.text(item.label, tableX + 2.5, payY);
    doc.text(item.value, tableX + col12 - 2.5, payY, { align: "right" });
    payY += 6.2;
  }

  // Large gap; Allowance aligns with Other row
  const allowY = payTop + cpfH + 5.5;
  setTimes(doc, "normal", 10.5);
  doc.text("Overtime", tableX + 2.5, allowY - 6.2);
  doc.text(money(data.overtime), tableX + col12 - 2.5, allowY - 6.2, { align: "right" });
  doc.text("Allowance", tableX + 2.5, allowY);
  doc.text(money(allowanceDisplay), tableX + col12 - 2.5, allowY, { align: "right" });

  // CPF Deduction inside box below Salary Pay Date
  const cpfTop = y + empH;
  setTimes(doc, "bold", 10.5);
  doc.text("CPF Deduction :", x3 + 2.5, cpfTop + 6);
  setTimes(doc, "normal", 10.5);
  doc.text(`Employee CPF = SGD ${money(data.employeeCpf)}`, x3 + 2.5, cpfTop + 22);
  doc.text(`Employer CPF = SGD ${money(data.employerCpf)}`, x3 + 2.5, cpfTop + 28.2);

  doc.text(`Other : ${money(data.otherDeductions)}`, x3 + 2.5, allowY);
  y = payTop + payBlockH;

  // Gross + Net merged (no line below Gross); Monthly Gross + empty merged (no line below Monthly Gross)
  drawBox(doc, tableX, y, col12, grossH + netH);
  drawBox(doc, x3, y, col3, grossH + netH);

  setTimes(doc, "bold", 10.5);
  doc.text("Gross pay", tableX + 2.5, y + 4.8);
  doc.text(money(data.grossPay), tableX + col12 - 2.5, y + 4.8, { align: "right" });
  doc.text(`Monthly Gross : SGD ${money(data.grossPay)}`, x3 + 2.5, y + 4.8);

  setTimes(doc, "normal", 10.5);
  doc.text("Employee CPF", tableX + 2.5, y + grossH + 5.5);
  doc.text(money(data.employeeCpf), tableX + col12 - 2.5, y + grossH + 5.5, { align: "right" });
  setTimes(doc, "bold", 11);
  doc.text("Net Pay", tableX + 2.5, y + grossH + 15.5);
  doc.text(money(data.netPay), tableX + col12 - 2.5, y + grossH + 15.5, { align: "right" });
  y += grossH + netH;

  // Signature — Employee left, name left, company left
  const sigH = 25.4; // 72pt
  drawBox(doc, tableX, y, col1, sigH);
  drawBox(doc, x2, y, col2, sigH);
  drawBox(doc, x3, y, col3, sigH);

  setTimes(doc, "normal", 10.5);
  doc.text("Employee", tableX + 2.5, y + sigH - 4, { align: "left" });

  const lineY = y + sigH - 10;
  doc.setLineWidth(0.55);
  doc.line(x2, lineY, x2 + col2, lineY);
  doc.line(x3, lineY, x3 + col3, lineY);

  setTimes(doc, "bold", 10.5);
  const empSigSize = fitText(doc, employeeName, col2 - 5, 10.5, 7);
  doc.setFontSize(empSigSize);
  doc.text(employeeName, x2 + 2.5, lineY + 5, { align: "left" });
  const coSigSize = fitText(doc, companyName, col3 - 5, 10.5, 7);
  doc.setFontSize(coSigSize);
  doc.text(companyName, x3 + 2.5, lineY + 5, { align: "left" });

  y += sigH + 8;
  setTimes(doc, "bold", 10.5);
  doc.text("***Computer Generated Payslip, No Signature Required***", pageW / 2, y, {
    align: "center",
  });

  const filename = options?.filename || payslipPdfFilename(employeeName, data.month, data.year);
  if (options?.returnBase64) return doc.output("datauristring").split(",")[1];
  if (options?.returnBlob) return doc.output("blob");

  const blob = doc.output("blob");
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
}

function sumComponentMap(value: unknown): number {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
  return Object.values(value as Record<string, unknown>).reduce<number>(
    (sum, item) => sum + (Number(item) || 0),
    0,
  );
}

export function isPayslipPdfData(value: unknown): value is PayslipPdfData {
  if (!value || typeof value !== "object") return false;
  const data = value as PayslipPdfData;
  return Boolean(data.employeeName) && Number(data.month) > 0 && Number(data.year) > 0;
}

export function buildPayslipPdfData(input: {
  config: {
    employeeId: number;
    employeeName: string;
    department: string;
    designation: string;
    baseSalary: string;
    allowances?: Record<string, number> | null;
    deductions?: Record<string, number> | null;
    cpfAmount?: string;
    employerCpfAmount?: string;
  };
  employee?: {
    id?: number;
    employeeId?: string;
    name?: string;
    department?: string;
    designation?: string;
    nricNumber?: string | null;
    passportNumber?: string | null;
  } | null;
  record: {
    payPeriodStart?: string;
    payPeriodEnd?: string;
    grossPay?: string | number;
    netPay?: string | number;
    cpfDeduction?: string | number;
    cpfEmployee?: string | number;
    cpfEmployer?: string | number;
    overtimePay?: string | number;
    overtimeHours?: string | number;
    baseSalary?: string | number;
    allowances?: Record<string, number> | null;
    deductions?: Record<string, number> | null;
  };
  company?: { name?: string | null; address?: string | null } | null;
  month: number;
  year: number;
  payPeriodStart: string;
  payPeriodEnd: string;
}): PayslipPdfData {
  const { config, employee, record, company, month, year, payPeriodStart, payPeriodEnd } = input;
  const storedBasic = Number(record.baseSalary);
  const hasStoredBasic =
    record.baseSalary != null &&
    String(record.baseSalary).trim() !== "" &&
    Number.isFinite(storedBasic) &&
    storedBasic > 0;
  const recordEarnings = asEarningMap(record.allowances);
  const hasRecordEarnings = Object.values(recordEarnings).some((value) => Number(value) > 0);
  const earnings = splitEarnings(
    hasStoredBasic || hasRecordEarnings ? recordEarnings : config.allowances || {},
  );
  const overtime = Number(record.overtimePay) || 0;
  const baseSalary = hasStoredBasic ? storedBasic : Number(config.baseSalary) || 0;
  const recordOvertime = overtime;
  return {
    companyName: company?.name || "",
    companyAddress: company?.address || "",
    employeeName: employee?.name || config.employeeName,
    employeeDbId: Number(employee?.id ?? config.employeeId),
    employeeCode: employee?.employeeId || String(config.employeeId),
    icNo: employee?.nricNumber || employee?.passportNumber || "",
    department: employee?.department || config.department || "",
    jobTitle: employee?.designation || config.designation || "",
    month,
    year,
    payPeriodStart: String(record.payPeriodStart || payPeriodStart).slice(0, 10),
    payPeriodEnd: String(record.payPeriodEnd || payPeriodEnd).slice(0, 10),
    basicRate: baseSalary,
    workingDays: null,
    basicPay: baseSalary,
    overtime: recordOvertime > 0 ? recordOvertime : earnings.overtime,
    allowance: earnings.allowances,
    bonus: earnings.bonus,
    otherIncome: earnings.otherIncome,
    grossPay: Number(record.grossPay) || 0,
    employeeCpf:
      record.cpfDeduction != null || record.cpfEmployee != null
        ? Number(record.cpfDeduction ?? record.cpfEmployee) || 0
        : Number(config.cpfAmount) || 0,
    netPay: Number(record.netPay) || 0,
    employerCpf:
      record.cpfEmployer != null
        ? Number(record.cpfEmployer) || 0
        : Number(config.employerCpfAmount) || 0,
    otherDeductions: sumComponentMap(record.deductions != null ? record.deductions : {}),
  };
}
