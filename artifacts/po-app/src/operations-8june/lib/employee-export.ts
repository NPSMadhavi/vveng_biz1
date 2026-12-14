import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import "jspdf-autotable";
import { format } from "date-fns";

export type EmployeeExportRow = {
  employeeId?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  gender?: string | null;
  address?: string | null;
  department?: string | null;
  designation?: string | null;
  joinDate?: string | Date | null;
  dateOfBirth?: string | Date | null;
  status?: string | null;
  salary?: string | number | null;
  annualSalary?: string | number | null;
  nationality?: string | null;
  prStatus?: string | null;
  passportNumber?: string | null;
  passportExpiry?: string | Date | null;
  visaNumber?: string | null;
  visaExpiry?: string | Date | null;
  visaType?: string | null;
  nricNumber?: string | null;
  nricExpiry?: string | Date | null;
  visaRemarks?: string | null;
};

function fmtDate(value?: string | Date | null): string {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return format(d, "dd MMM yyyy");
}

function fmtText(value?: string | number | null): string {
  if (value == null || value === "") return "";
  return String(value);
}

function toSheetRows(employees: EmployeeExportRow[]) {
  return employees.map((e) => ({
    "Employee ID": fmtText(e.employeeId),
    Name: fmtText(e.name),
    Email: fmtText(e.email),
    Phone: fmtText(e.phone),
    Gender: fmtText(e.gender),
    Department: fmtText(e.department),
    Designation: fmtText(e.designation),
    "Join Date": fmtDate(e.joinDate),
    "Date of Birth": fmtDate(e.dateOfBirth),
    Status: fmtText(e.status),
    Salary: fmtText(e.salary),
    "Annual Salary": fmtText(e.annualSalary),
    Nationality: fmtText(e.nationality),
    "PR Status": fmtText(e.prStatus),
    Address: fmtText(e.address),
    "Passport Number": fmtText(e.passportNumber),
    "Passport Expiry": fmtDate(e.passportExpiry),
    "Visa Number": fmtText(e.visaNumber),
    "Visa Type": fmtText(e.visaType),
    "NRIC/IC Number": fmtText(e.nricNumber),
    "Visa Remarks": fmtText(e.visaRemarks),
  }));
}

function fileStamp() {
  return format(new Date(), "yyyy-MM-dd");
}

export function exportEmployeesToExcel(employees: EmployeeExportRow[]) {
  const rows = toSheetRows(employees);
  const worksheet = XLSX.utils.json_to_sheet(rows.length ? rows : [{}]);
  const colCount = Object.keys(rows[0] ?? { A: "" }).length || 1;
  worksheet["!cols"] = Array.from({ length: colCount }, () => ({ wch: 18 }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Employees");
  XLSX.writeFile(workbook, `employees-${fileStamp()}.xlsx`);
}

export function exportEmployeesToPdf(employees: EmployeeExportRow[]) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const dateLabel = format(new Date(), "dd MMM yyyy");

  doc.setFontSize(14);
  doc.setTextColor(37, 99, 235);
  doc.text("Employees Report", 14, 14);
  doc.setFontSize(9);
  doc.setTextColor(107, 114, 128);
  doc.text(`Generated: ${dateLabel}  |  Total: ${employees.length}`, 14, 20);

  (doc as any).autoTable({
    startY: 24,
    head: [[
      "Employee ID",
      "Name",
      "Email",
      "Phone",
      "Gender",
      "Department",
      "Designation",
      "Join Date",
      "Status",
      "Salary",
      "Nationality",
    ]],
    body: employees.map((e) => [
      fmtText(e.employeeId),
      fmtText(e.name),
      fmtText(e.email),
      fmtText(e.phone),
      fmtText(e.gender),
      fmtText(e.department),
      fmtText(e.designation),
      fmtDate(e.joinDate),
      fmtText(e.status),
      fmtText(e.salary),
      fmtText(e.nationality),
    ]),
    styles: { fontSize: 7, cellPadding: 1.5, overflow: "linebreak" },
    headStyles: {
      fillColor: [59, 130, 246],
      textColor: 255,
      fontStyle: "bold",
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 10, right: 10 },
  });

  const lastY = (doc as any).lastAutoTable?.finalY ?? 30;
  const needNewPage = lastY > 170;
  if (needNewPage) doc.addPage();

  const sectionY = needNewPage ? 14 : lastY + 10;
  doc.setFontSize(11);
  doc.setTextColor(17, 24, 39);
  doc.text("Identity & Documents", 14, sectionY);

  (doc as any).autoTable({
    startY: sectionY + 4,
    head: [[
      "Employee ID",
      "Name",
      "Passport",
      "Passport Expiry",
      "Visa / Permit",
      "Visa Expiry",
      "NRIC/IC",
      "NRIC Expiry",
      "Address",
    ]],
    body: employees.map((e) => [
      fmtText(e.employeeId),
      fmtText(e.name),
      fmtText(e.passportNumber),
      fmtDate(e.passportExpiry),
      fmtText(e.visaNumber),
      fmtDate(e.visaExpiry),
      fmtText(e.nricNumber),
      fmtDate(e.nricExpiry),
      fmtText(e.address),
    ]),
    styles: { fontSize: 7, cellPadding: 1.5, overflow: "linebreak" },
    headStyles: {
      fillColor: [59, 130, 246],
      textColor: 255,
      fontStyle: "bold",
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 10, right: 10 },
  });

  doc.save(`employees-${fileStamp()}.pdf`);
}

export const EMPLOYEE_TEMPLATE_HEADERS = [
  "Employee ID",
  "Name",
  "Email",
  "Phone",
  "Gender",
  "Department",
  "Designation",
  "Join Date",
  "Date of Birth",
  "Status",
  "Salary",
  "Annual Salary",
  "Nationality",
  "PR Status",
  "Address",
  "Passport Number",
  "Passport Expiry",
  "Visa Number",
  "Visa Type",
  "NRIC/IC Number",
  "Visa Remarks",
] as const;

export function downloadEmployeeImportTemplate() {
  const emptyRow: Record<string, string> = {};
  for (const h of EMPLOYEE_TEMPLATE_HEADERS) emptyRow[h] = "";
  const worksheet = XLSX.utils.json_to_sheet([emptyRow], {
    header: [...EMPLOYEE_TEMPLATE_HEADERS],
  });
  worksheet["!cols"] = EMPLOYEE_TEMPLATE_HEADERS.map(() => ({ wch: 20 }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Employees");
  XLSX.writeFile(workbook, "employee-import-template.xlsx");
}

function parseExcelDateToIso(val: unknown): string | null {
  if (val == null || val === "") return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString();
  }
  if (typeof val === "number") {
    // Excel serial date number
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const s = String(val).trim();
  if (!s) return null;
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * A built-in 3-row employee CSV in the import template's columns, for trying the import (or the
 * assistant's "import sample employees") without picking a file from the computer. Fictional
 * people and example.com addresses. Employee ID is blank: the company's own numbering applies.
 */
export const SAMPLE_EMPLOYEE_CSV_NAME = "sample-employees.csv";
export const SAMPLE_EMPLOYEE_CSV = [
  "Employee ID,Name,Email,Phone,Gender,Department,Designation,Join Date,Date of Birth,Status,Salary,Annual Salary,Nationality",
  ",Alex Tan,alex.tan@example.com,+65 81234567,Male,Operations,Operations Executive,2026-01-05,1994-03-12,active,4200,50400,Singapore",
  ",Mei Ling Wong,meiling.wong@example.com,+65 82345678,Female,Finance,Accounts Assistant,2026-02-02,1997-08-21,active,3800,45600,Singapore",
  ",Rahul Nair,rahul.nair@example.com,+65 83456789,Male,Engineering,Software Engineer,2026-03-02,1992-11-30,active,6500,78000,Foreigner",
].join("\n");

/** The sample CSV as a File, read by the same parser as an uploaded file. */
export function sampleEmployeeCsvFile(): File {
  return new File([SAMPLE_EMPLOYEE_CSV], SAMPLE_EMPLOYEE_CSV_NAME, { type: "text/csv" });
}

export async function parseEmployeeImportExcel(file: File): Promise<Record<string, any>[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array", cellDates: true });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return [];
  const ws = wb.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: "" });

  return rawRows
    .map((r) => {
      const get = (key: string) => {
        const direct = r[key];
        if (direct !== undefined && direct !== "") return direct;
        const found = Object.keys(r).find((k) => k.trim().toLowerCase() === key.toLowerCase());
        return found ? r[found] : "";
      };

      const name = String(get("Name") || "").trim();
      const employeeId = String(get("Employee ID") || "").trim();
      if (!name && !employeeId) return null;

      const joinDateIso = parseExcelDateToIso(get("Join Date")) || new Date().toISOString();
      const salaryRaw = get("Salary");
      const annualRaw = get("Annual Salary");

      return {
        employeeId: employeeId || undefined,
        name,
        email: String(get("Email") || "").trim(),
        phone: String(get("Phone") || "").trim(),
        gender: String(get("Gender") || "").trim() || undefined,
        department: String(get("Department") || "").trim(),
        designation: String(get("Designation") || "").trim(),
        joinDate: joinDateIso,
        dateOfBirth: parseExcelDateToIso(get("Date of Birth")),
        status: String(get("Status") || "active").trim().toLowerCase() || "active",
        salary: salaryRaw !== "" && salaryRaw != null ? String(salaryRaw).trim() : undefined,
        annualSalary: annualRaw !== "" && annualRaw != null ? String(annualRaw).trim() : undefined,
        nationality: String(get("Nationality") || "").trim() || "Singapore",
        prStatus: String(get("PR Status") || "").trim() || undefined,
        address: String(get("Address") || "").trim() || undefined,
        passportNumber: String(get("Passport Number") || "").trim() || undefined,
        passportExpiry: parseExcelDateToIso(get("Passport Expiry")),
        visaNumber: String(get("Visa Number") || "").trim() || undefined,
        visaType: String(get("Visa Type") || "").trim() || undefined,
        visaExpiry: parseExcelDateToIso(get("Visa Expiry")),
        nricNumber: String(get("NRIC/IC Number") || "").trim() || undefined,
        nricExpiry: parseExcelDateToIso(get("NRIC Expiry")),
        visaRemarks: String(get("Visa Remarks") || "").trim() || undefined,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);
}
