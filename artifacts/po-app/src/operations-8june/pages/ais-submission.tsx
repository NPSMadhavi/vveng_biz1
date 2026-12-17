import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import "jspdf-autotable";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SyncBridgeDatePicker } from "@/components/ui/sync-bridge-date-picker";
import { usePagination } from "@/hooks/use-pagination";
import { ListPagination } from "@/components/list-pagination";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  buildIr8aLine,
  ir8aStatusClass,
  money,
  type Ir8aEmployeeRow,
  type Ir8aPayrollConfigRow,
  type Ir8aPayrollRecord,
} from "@/operations-8june/lib/ir8a-data";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Send,
} from "lucide-react";

const IRAS_AIS_URL =
  "https://www.iras.gov.sg/taxes/individual-income-tax/employers/auto-inclusion-scheme-(ais)-for-employment-income";

type SubmissionHistoryItem = {
  id: string;
  year: number;
  employeeCount: number;
  totalIncome: number;
  submittedAt: string;
};

function parseYearFromSearch(search: string): string {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const year = Number(params.get("year"));
  return Number.isFinite(year) && year >= 2000 ? String(year) : "";
}

export default function AisSubmissionPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const search = useSearch();
  const [year, setYear] = useState(() => parseYearFromSearch(search) || String(new Date().getFullYear() + 1));
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [submittedIds, setSubmittedIds] = useState<number[]>([]);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<SubmissionHistoryItem[]>([]);
  const [lastSubmittedAt, setLastSubmittedAt] = useState<string | null>(null);

  const { data: employees = [], isLoading: employeesLoading } = useQuery<Ir8aEmployeeRow[]>({
    queryKey: ["/api/employees"],
  });
  const { data: payrollRecords = [], isLoading: recordsLoading } = useQuery<Ir8aPayrollRecord[]>({
    queryKey: ["/api/payroll/records"],
  });
  const { data: payrollConfigs = [] } = useQuery<Ir8aPayrollConfigRow[]>({
    queryKey: ["/api/payroll/configs"],
  });

  const assessmentYear = year ? Number(year) : null;
  const incomeYear = assessmentYear != null && Number.isFinite(assessmentYear) ? assessmentYear - 1 : null;
  const hasYear = incomeYear != null && Number.isFinite(incomeYear);

  const lines = useMemo(() => {
    if (!hasYear || incomeYear == null) return [];
    return employees.map((employee) => {
      const config =
        payrollConfigs.find(
          (item) => Number(item.employeeId) === Number(employee.id) && item.isActive !== false,
        ) || payrollConfigs.find((item) => Number(item.employeeId) === Number(employee.id));
      return buildIr8aLine(
        employee,
        payrollRecords,
        config,
        incomeYear,
        submittedIds.includes(employee.id),
      );
    });
  }, [employees, payrollRecords, payrollConfigs, incomeYear, hasYear, submittedIds]);

  const departments = useMemo(() => {
    const values = new Set<string>();
    for (const line of lines) {
      const dept = String(line.employee.department || "").trim();
      if (dept) values.add(dept);
    }
    return [...values].sort((a, b) => a.localeCompare(b));
  }, [lines]);

  const filtered = useMemo(() => {
    if (departmentFilter === "all") return lines;
    return lines.filter(
      (line) => String(line.employee.department || "").trim() === departmentFilter,
    );
  }, [lines, departmentFilter]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered, 5);

  useEffect(() => {
    if (!hasYear) {
      setSelectedIds([]);
      setStep(1);
      return;
    }
    setSelectedIds(employees.map((employee) => employee.id));
    setStep((current) => (current === 3 ? 3 : 2));
    setPage(1);
    // Re-load table selection whenever assessment year changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally keyed by year only
  }, [year, hasYear, setPage]);

  const totalIncome = lines.reduce((sum, line) => sum + line.gross, 0);
  const allSubmitted = lines.length > 0 && lines.every((line) => line.status === "Submitted");
  const anySubmitted = submittedIds.length > 0;
  const pageIds = paginatedItems.map((line) => line.employee.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));

  function handleYearChange(value: string) {
    setYear(value);
    if (!value) {
      setSelectedIds([]);
      setStep(1);
      setDepartmentFilter("all");
    }
  }

  function toggleAllPage(checked: boolean) {
    setSelectedIds((current) => {
      if (checked) {
        const next = new Set(current);
        for (const id of pageIds) next.add(id);
        return [...next];
      }
      return current.filter((id) => !pageIds.includes(id));
    });
  }

  function toggleOne(id: number, checked: boolean) {
    setSelectedIds((current) =>
      checked ? (current.includes(id) ? current : [...current, id]) : current.filter((item) => item !== id),
    );
  }

  function handleSubmit() {
    if (!hasYear || assessmentYear == null) {
      toast({
        title: "Select assessment year",
        description: "Choose an assessment year to load employee data before submitting.",
        variant: "destructive",
      });
      return;
    }
    const targets = selectedIds.length > 0 ? selectedIds : lines.map((line) => line.employee.id);
    if (targets.length === 0) {
      toast({
        title: "No employees to submit",
        description: "There are no employees available for AIS submission.",
        variant: "destructive",
      });
      return;
    }
    const submittedLines = lines.filter((line) => targets.includes(line.employee.id));
    const total = submittedLines.reduce((sum, line) => sum + line.gross, 0);
    const submittedAt = new Date().toISOString();
    setSubmittedIds((current) => {
      const next = new Set(current);
      for (const id of targets) next.add(id);
      return [...next];
    });
    setLastSubmittedAt(submittedAt);
    setHistory((current) => [
      {
        id: `${assessmentYear}-${submittedAt}`,
        year: assessmentYear,
        employeeCount: submittedLines.length,
        totalIncome: total,
        submittedAt,
      },
      ...current,
    ]);
    setStep(3);
    toast({
      title: "AIS submitted to IRAS",
      description: `Submitted ${submittedLines.length} employee(s) for YA ${assessmentYear}.`,
    });
  }

  const handleExport = (formatType: "excel" | "pdf") => {
    if (filtered.length === 0) {
      toast({
        title: "No data to export",
        description: "There are no employees for the selected year to export.",
        variant: "destructive",
      });
      return;
    }

    try {
      if (formatType === "excel") {
        const data = filtered.map((line) => ({
          "Employee ID": line.employee.employeeId || "—",
          "Employee Name": line.employee.name || "—",
          "NRIC / FIN": line.employee.nricNumber || "—",
          Department: line.employee.department || "—",
          Designation: line.employee.designation || "—",
          "Employment Income (SGD)": Number(line.gross || 0),
          "CPF (SGD)": Number((line.employeeCpf || 0) + (line.employerCpf || 0)),
          Status: line.status,
          "Assessment Year": assessmentYear || "—",
        }));
        const worksheet = XLSX.utils.json_to_sheet(data);
        worksheet["!cols"] = [
          { wch: 15 },
          { wch: 25 },
          { wch: 16 },
          { wch: 18 },
          { wch: 18 },
          { wch: 24 },
          { wch: 16 },
          { wch: 14 },
          { wch: 16 },
        ];
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, `AIS YA${assessmentYear || ""}`);
        XLSX.writeFile(
          workbook,
          `ais-submission-YA${assessmentYear || "all"}-${format(new Date(), "yyyy-MM-dd")}.xlsx`,
        );
        toast({
          title: "Export successful",
          description: "AIS submission data has been downloaded as an Excel file.",
        });
      } else {
        const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        const dateLabel = format(new Date(), "dd MMM yyyy");

        doc.setFontSize(16);
        doc.setTextColor(37, 99, 235);
        doc.text(
          `Auto-Inclusion Scheme (AIS) Submission - YA ${assessmentYear || "—"}`,
          14,
          15,
        );
        doc.setFontSize(9);
        doc.setTextColor(107, 114, 128);
        doc.text(
          `Generated: ${dateLabel}  |  Total Employees: ${filtered.length}  |  Total Income: SGD ${money(
            filtered.reduce((s, l) => s + l.gross, 0),
          )}`,
          14,
          21,
        );

        (doc as any).autoTable({
          startY: 25,
          head: [[
            "Employee ID",
            "Employee Name",
            "NRIC / FIN",
            "Department",
            "Gross Income (S$)",
            "Total CPF (S$)",
            "Status",
          ]],
          body: filtered.map((line) => [
            line.employee.employeeId || "—",
            line.employee.name || "—",
            line.employee.nricNumber || "—",
            line.employee.department || "—",
            money(line.gross),
            money(line.employeeCpf + line.employerCpf),
            line.status,
          ]),
          headStyles: {
            fillColor: [37, 99, 235],
            textColor: 255,
            fontStyle: "bold",
          },
          styles: { fontSize: 8, cellPadding: 2 },
          columnStyles: {
            4: { halign: "right" },
            5: { halign: "right" },
          },
        });

        doc.save(
          `ais-submission-YA${assessmentYear || "all"}-${format(new Date(), "yyyy-MM-dd")}.pdf`,
        );
        toast({
          title: "Export successful",
          description: "AIS submission report has been downloaded as a PDF file.",
        });
      }
    } catch {
      toast({
        title: "Export failed",
        description: "Unable to export AIS submission. Please try again.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (window.history.length > 1) {
                window.history.back();
              } else {
                setLocation("/payroll/ir8a");
              }
            }}
            aria-label="Back to IR8A"
            className="flex items-center justify-center p-0.5 text-[#1D4ED8] transition-colors hover:text-[#1E40AF]"
          >
            <ArrowLeft className="h-6 w-6 stroke-[2.5]" />
          </button>
          <h1 className="text-2xl font-bold tracking-tight text-[#1D4ED8]">AIS Submission</h1>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="h-10 gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
                disabled={filtered.length === 0}
              >
                <Download className="h-4 w-4" />
                Export
                <ChevronDown className="h-4 w-4 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => handleExport("excel")} className="gap-2 cursor-pointer">
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                Excel
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleExport("pdf")} className="gap-2 cursor-pointer">
                <FileText className="h-4 w-4 text-red-600" />
                PDF
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <a
            href={IRAS_AIS_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#2563EB] hover:underline"
          >
            Learn more about AIS (IRAS)
            <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      </div>

      {/* Stepper Card */}
      <div className="rounded-2xl border border-slate-100 bg-white px-8 py-5 shadow-sm">
        <div className="flex items-center justify-between">
          {/* Step 1 */}
          <div className="flex items-center gap-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#2563EB] text-white">
              <Check className="h-4 w-4 stroke-[3]" />
            </div>
            <span className="text-sm font-bold text-[#0F172A]">Select Year</span>
          </div>
          <div className="mx-6 h-[1.5px] flex-1 bg-slate-200" />
          {/* Step 2 */}
          <div className="flex items-center gap-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#2563EB] text-xs font-bold text-white">
              2
            </div>
            <span className="text-sm font-bold text-[#0F172A]">Review Data</span>
          </div>
          <div className="mx-6 h-[1.5px] flex-1 bg-slate-200" />
          {/* Step 3 */}
          <div className="flex items-center gap-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F1F5F9] text-xs font-bold text-slate-500">
              3
            </div>
            <span className="text-sm font-medium text-slate-500">Submit to IRAS</span>
          </div>
        </div>
      </div>

      {/* Two-Column Layout */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.75fr)_minmax(320px,1fr)] items-start">
        {/* Left Column */}
        <div className="space-y-6 rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
          {/* Top row */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Assessment Year</label>
              <Select value={year} onValueChange={handleYearChange}>
                <SelectTrigger className="h-11 w-44 rounded-xl border border-slate-200 bg-white text-sm font-medium text-[#0F172A] shadow-sm">
                  <SelectValue placeholder="Select year" />
                </SelectTrigger>
                <SelectContent>
                  {[2024, 2025, 2026, 2027, 2028, 2029].map((y) => (
                    <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-2.5">
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[#10B981] text-white">
                <Check className="h-3.5 w-3.5 stroke-[3]" />
              </div>
              <div>
                <p className="text-xs font-semibold text-[#059669]">Last Submission Status</p>
                <p className="text-sm font-bold text-[#065F46]">
                  {lastSubmittedAt
                    ? `Submitted ${new Date(lastSubmittedAt).toLocaleDateString()}`
                    : "Not submitted yet"}
                </p>
              </div>
            </div>
          </div>

          {/* Subheader Filter Row */}
          <div className="flex items-center justify-between pt-1">
            <p className="text-sm font-bold text-[#0F172A]">
              Total Employees: <span className="ml-1.5 font-bold text-[#2563EB]">{hasYear ? lines.length : 0}</span>
            </p>
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-medium text-slate-500">Department</span>
              <Select
                value={departmentFilter}
                onValueChange={(value) => {
                  setDepartmentFilter(value);
                  setPage(1);
                }}
                disabled={!hasYear}
              >
                <SelectTrigger className="h-10 w-48 rounded-xl border border-slate-200 bg-white text-sm font-medium text-[#0F172A] shadow-sm">
                  <SelectValue placeholder="All Departments" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Departments</SelectItem>
                  {departments.map((dept) => (
                    <SelectItem key={dept} value={dept}>
                      {dept}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs font-semibold text-slate-600">
                  <th className="w-10 pb-3 pr-2">
                    <Checkbox
                      checked={allPageSelected}
                      onCheckedChange={(checked) => toggleAllPage(checked === true)}
                      aria-label="Select all employees on this page"
                      disabled={!hasYear}
                      className="rounded-md border-slate-300 data-[state=checked]:bg-[#2563EB] data-[state=checked]:border-[#2563EB]"
                    />
                  </th>
                  <th className="pb-3 px-3 font-semibold text-slate-600">Employee ID</th>
                  <th className="pb-3 px-3 font-semibold text-slate-600">Names</th>
                  <th className="pb-3 px-3 font-semibold text-slate-600">Department</th>
                  <th className="pb-3 px-3 text-right font-semibold text-slate-600">Employment Income (SGD)</th>
                  <th className="pb-3 pl-3 pr-1 text-right font-semibold text-slate-600">Status</th>
                </tr>
              </thead>
              <tbody>
                {!hasYear ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                      Select an assessment year to load employee AIS records.
                    </td>
                  </tr>
                ) : employeesLoading || recordsLoading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                      Loading employees...
                    </td>
                  </tr>
                ) : paginatedItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                      No employees found for this filter.
                    </td>
                  </tr>
                ) : (
                  paginatedItems.map((line) => {
                    const employee = line.employee;
                    const checked = selectedIds.includes(employee.id);
                    return (
                      <tr key={employee.id} className="border-b border-slate-50/80 transition-colors hover:bg-slate-50/60">
                        <td className="py-3.5 pr-2">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(value) => toggleOne(employee.id, value === true)}
                            aria-label={`Select ${employee.name || "employee"}`}
                            className="rounded-md border-slate-300 data-[state=checked]:bg-[#2563EB] data-[state=checked]:border-[#2563EB]"
                          />
                        </td>
                        <td className="py-3.5 px-3 font-bold text-[#0F172A] text-sm">{employee.employeeId || "—"}</td>
                        <td className="py-3.5 px-3 font-bold text-[#0F172A] text-sm">{employee.name || "—"}</td>
                        <td className="py-3.5 px-3 text-slate-600 text-sm">{employee.department || "—"}</td>
                        <td className="py-3.5 px-3 text-right font-bold text-[#0F172A] text-sm tabular-nums">{money(line.gross)}</td>
                        <td className="py-3.5 pl-3 pr-1 text-right">
                          <span className={cn("inline-flex items-center justify-center rounded-full px-4 py-1 text-xs font-semibold", ir8aStatusClass(line.status))}>
                            {line.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {hasYear && totalPages > 1 && (
            <div className="flex items-center justify-end gap-1.5 pt-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                aria-label="Previous page"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F1F5F9] text-slate-500 transition-colors hover:bg-slate-200 disabled:opacity-40 disabled:hover:bg-[#F1F5F9]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPage(p)}
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-lg text-xs font-semibold transition-colors",
                    p === page
                      ? "bg-[#2563EB] text-white shadow-sm"
                      : "bg-[#F8FAFC] text-slate-600 hover:bg-slate-100"
                  )}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                aria-label="Next page"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F1F5F9] text-slate-500 transition-colors hover:bg-slate-200 disabled:opacity-40 disabled:hover:bg-[#F1F5F9]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Right Column */}
        <div className="space-y-4">
          <div className="space-y-5 rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-[#2563EB]" />
              <h2 className="text-base font-bold text-[#0F172A]">AIS Submission Details</h2>
            </div>
            <div className="space-y-4 pt-1">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-normal text-slate-500">Assessment Year</span>
                <span className="text-sm font-bold text-[#0F172A]">{year || "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-normal text-slate-500">No. of Employees</span>
                <span className="text-sm font-bold text-[#0F172A]">{hasYear ? String(lines.length) : "0"}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-normal text-slate-500">Total Employment Income</span>
                <span className="text-sm font-bold text-[#0F172A]">SGD {money(hasYear ? totalIncome : 0)}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-normal text-slate-500">Submission Status</span>
                <span
                  className={cn(
                    "inline-flex rounded-full px-3.5 py-1 text-xs font-semibold",
                    allSubmitted
                      ? "bg-emerald-50 text-emerald-700"
                      : anySubmitted
                        ? "bg-amber-50 text-amber-700"
                        : "bg-[#FEF2F2] text-[#EF4444]",
                  )}
                >
                  {allSubmitted ? "Submitted" : anySubmitted ? "Partially Submitted" : "Not Submitted"}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <Button
              type="button"
              className="h-12 w-full gap-2 rounded-xl bg-[#2563EB] text-sm font-semibold text-white shadow-md hover:bg-[#1D4ED8]"
              onClick={handleSubmit}
              disabled={!hasYear || lines.length === 0}
            >
              <Send className="h-4 w-4" />
              Submit AIS to IRAS
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-12 w-full gap-2 rounded-xl border-2 border-[#2563EB] bg-white text-sm font-semibold text-[#2563EB] hover:bg-blue-50"
              onClick={() => setHistoryOpen(true)}
            >
              <Eye className="h-4 w-4" />
              View Submission History
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>AIS Submission History</DialogTitle>
          </DialogHeader>
          {history.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#6B7280]">No AIS submissions yet for this session.</p>
          ) : (
            <div className="overflow-hidden rounded-lg border border-[#E5E7EB]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-[#F9FAFB] text-left text-xs text-[#6B7280]">
                    <th className="px-3 py-2 font-medium">YA</th>
                    <th className="px-3 py-2 font-medium">Employees</th>
                    <th className="px-3 py-2 text-right font-medium">Total Income</th>
                    <th className="px-3 py-2 text-right font-medium">Submitted</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((item) => (
                    <tr key={item.id} className="border-b last:border-b-0">
                      <td className="px-3 py-2 font-medium">{item.year}</td>
                      <td className="px-3 py-2">{item.employeeCount}</td>
                      <td className="px-3 py-2 text-right tabular-nums">SGD {money(item.totalIncome)}</td>
                      <td className="px-3 py-2 text-right text-[#6B7280]">
                        {new Date(item.submittedAt).toLocaleString("en-SG")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
