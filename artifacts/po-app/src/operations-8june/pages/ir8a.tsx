import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { recordVisibleInWorkingYear } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePagination } from "@/hooks/use-pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { mapEmployeeResidency } from "@/operations-8june/types/singapore-payroll";
import {
  buildIr8aLine,
  ir8aStatusClass,
  money,
  type Ir8aEmployeeRow,
  type Ir8aLine,
  type Ir8aPayrollConfigRow,
  type Ir8aPayrollRecord,
} from "@/operations-8june/lib/ir8a-data";
import {
  Users,
  DollarSign,
  Shield,
  FileText,
  Search,
  Download,
  CheckCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/auth-context";
import { downloadIr8aForm, Ir8aFormView, type Ir8aOfficialFormData } from "@/operations-8june/pages/ir8a-form-view";
import { Ir8aGenerateDialog } from "@/operations-8june/pages/ir8a-generate-dialog";
import {
  ManagementEmptyState,
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
} from "@/operations-8june/components/layout/ManagementPageUI";

function attentionIssue(line: Ir8aLine) {
  const employee = line.employee;
  if (!String(employee.nricNumber || "").trim()) return "Missing NRIC / FIN";
  if (!String(employee.designation || "").trim()) return "Missing Designation";
  if (!String(employee.joinDate || "").trim()) return "Missing Date of Commencement";
  const { residencyType } = mapEmployeeResidency({
    nationality: employee.nationality,
    prStatus: employee.prStatus,
  });
  if (line.employeeCpf <= 0 && line.employerCpf <= 0 && residencyType !== "foreigner") return "Missing CPF Data";
  return null;
}

type EmployeeRow = Ir8aEmployeeRow;
type PayrollRecord = Ir8aPayrollRecord;
type PayrollConfigRow = Ir8aPayrollConfigRow;

function formDataFor(
  line: Ir8aLine,
  year: number,
  company: {
    name?: string | null;
    registrationNo?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
  } | null,
  employer?: {
    employerName?: string | null;
    uen?: string | null;
    address?: string | null;
    signatoryName?: string | null;
    designation?: string | null;
    declarationDate?: string | null;
    signature?: string | null;
  } | null,
): Ir8aOfficialFormData {
  const emp = line.employee;
  const bank =
    [emp.bankName, emp.bankAccount].map((v) => String(v || "").trim()).filter(Boolean).join(" — ") || "";
  const employerContact = [company?.phone?.trim(), company?.email?.trim()].filter(Boolean).join(" / ");
  return {
    year,
    employerName: employer?.employerName?.trim() || company?.name?.trim() || "",
    employerUen: employer?.uen?.trim() || company?.registrationNo?.trim() || "",
    employerAddress: employer?.address?.trim() || company?.address?.trim() || "",
    employerContact,
    employeeName: emp.name?.trim() || "",
    nric: emp.nricNumber?.trim() || emp.passportNumber?.trim() || "",
    dateOfBirth: emp.dateOfBirth || null,
    gender: emp.gender?.trim() || "",
    residentialAddress: emp.address?.trim() || "",
    designation: emp.designation?.trim() || "",
    commencement: emp.joinDate || null,
    cessation: null,
    bank,
    grossSalary: line.grossSalary,
    bonus: line.bonus,
    directorsFees: line.directorsFees,
    fees: line.fees,
    allowances: line.allowances,
    otherPayments: line.otherPayments,
    gross: line.gross,
    employeeCpf: line.employeeCpf,
    employerCpf: line.employerCpf,
    benefitsInKind: line.benefitsInKind,
    shareOption: line.shareOption,
    retirementBenefits: line.retirementBenefits,
    incomeTaxBorne: line.incomeTaxBorneByEmployee,
    incomeTaxBorneByEmployer: false,
    signatoryName: employer?.signatoryName?.trim() || "",
    signatoryDesignation: employer?.designation?.trim() || "",
    declarationDate: employer?.declarationDate || "",
    signature: employer?.signature || "",
  };
}

export default function Ir8aPage() {
  const { selectedCompany } = useAuth();
  const [, setLocation] = useLocation();
  const workingYear = useWorkingYearBounds();
  // Year of Assessment = Financial / income year + 1 (e.g. FY 2026 → YA 2027)
  const [year, setYear] = useState(String(new Date().getFullYear() + 1));
  useEffect(() => {
    if (workingYear.active) setYear(String(workingYear.year + 1));
  }, [workingYear.active, workingYear.year]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [submittedIds, setSubmittedIds] = useState<number[]>([]);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [generatePhase, setGeneratePhase] = useState<"running" | "done">("running");
  const [generateRun, setGenerateRun] = useState(0);
  const [processed, setProcessed] = useState(0);
  const [progressPercent, setProgressPercent] = useState(0);
  const [checkedAttention, setCheckedAttention] = useState<number[]>([]);
  const [formOpen, setFormOpen] = useState(false);

  const { data: employees = [], isLoading: employeesLoading } = useQuery<EmployeeRow[]>({
    queryKey: ["/api/employees"],
  });
  const { data: payrollRecords = [], isLoading: recordsLoading } = useQuery<PayrollRecord[]>({
    queryKey: ["/api/payroll/records"],
  });
  const { data: payrollConfigs = [] } = useQuery<PayrollConfigRow[]>({
    queryKey: ["/api/payroll/configs"],
  });
  const { data: ir8aEmployers = [] } = useQuery<{
    employerName?: string | null;
    uen?: string | null;
    address?: string | null;
    signatoryName?: string | null;
    designation?: string | null;
    declarationDate?: string | null;
    signature?: string | null;
  }[]>({
    queryKey: ["/api/ir8a/employers"],
  });

  const assessmentYear = Number(year);
  const incomeYear = assessmentYear > 0 ? assessmentYear - 1 : 0;
  const visibleEmployees = useMemo(
    () => employees.filter((employee) => recordVisibleInWorkingYear(employee.joinDate || employee.createdAt, workingYear)),
    [employees, workingYear],
  );
  const lines = useMemo(
    () => visibleEmployees.map((employee) => {
      const config = payrollConfigs.find(
        (item) => Number(item.employeeId) === Number(employee.id) && item.isActive !== false,
      ) || payrollConfigs.find((item) => Number(item.employeeId) === Number(employee.id));
      return buildIr8aLine(employee, payrollRecords, config, incomeYear, submittedIds.includes(employee.id));
    }),
    [visibleEmployees, payrollRecords, payrollConfigs, incomeYear, submittedIds],
  );
  const linesRef = useRef(lines);
  linesRef.current = lines;

  useEffect(() => {
    if (!generateOpen || generatePhase !== "running") return;
    const duration = 2800;
    const started = Date.now();
    setProcessed(0);
    setProgressPercent(0);
    const timer = window.setInterval(() => {
      const count = linesRef.current.length;
      const ratio = Math.min(1, (Date.now() - started) / duration);
      setProgressPercent(Math.round(ratio * 100));
      setProcessed(count === 0 ? 0 : Math.min(count, Math.round(ratio * count)));
      if (ratio >= 1) {
        window.clearInterval(timer);
        setProcessed(count);
        setProgressPercent(100);
        setGeneratePhase("done");
      }
    }, 80);
    return () => window.clearInterval(timer);
  }, [generateOpen, generatePhase, generateRun]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lines.filter((line) => {
      if (statusFilter !== "all" && line.status !== statusFilter) return false;
      if (!q) return true;
      const employee = line.employee;
      return [employee.name, employee.employeeId, employee.nricNumber]
        .some((value) => String(value || "").toLowerCase().includes(q));
    });
  }, [lines, search, statusFilter]);

  const { page, setPage, totalPages, paginatedItems, totalItems } = usePagination(filtered, 10);
  const selected = lines.find((line) => line.employee.id === selectedId) || null;
  const readyCount = lines.filter((line) => line.status === "Ready" || line.status === "Submitted").length;
  const pendingCount = lines.length - readyCount;
  const activeCount = employees.filter((employee) => String(employee.status || "active") === "active").length;
  const totalGross = lines.reduce((sum, line) => sum + line.gross, 0);
  const totalCpf = lines.reduce((sum, line) => sum + line.employeeCpf + line.employerCpf, 0);
  const attention = lines.flatMap((line) => {
    const issue = attentionIssue(line);
    if (!issue) return [];
    return [{
      id: line.employee.id,
      name: line.employee.name || "—",
      nric: line.employee.nricNumber || "—",
      issue,
    }];
  });
  const formData = selected ? formDataFor(selected, assessmentYear, selectedCompany, ir8aEmployers[0]) : null;

  function openEmployee(id: number) {
    setSelectedId(id);
  }

  function startGenerate() {
    setProcessed(0);
    setProgressPercent(0);
    setGeneratePhase("running");
    setGenerateRun((run) => run + 1);
    setGenerateOpen(true);
  }

  function openForm(print: boolean) {
    if (!selected) return;
    setFormOpen(true);
    if (!print) return;
    if (formData) downloadIr8aForm(formData);
  }

  return (
    <>
      <ManagementPageHeader
        title="IR8A – Employment Income Declaration"
        titleClassName="!text-[32px] leading-tight !text-[#1E3A8A]"
        action={
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <div className="flex flex-col items-end gap-0.5">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-[#64748B]">Year of Assessment</span>
                <Select value={year} onValueChange={setYear}>
                  <SelectTrigger className="h-10 w-[120px] rounded-xl border-2 border-[#93C5FD] bg-[#EFF6FF] px-3 text-sm font-semibold text-[#1D4ED8] shadow-[0_2px_8px_rgba(43,123,232,0.18)] hover:bg-[#DBEAFE]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[2024, 2025, 2026, 2027, 2028, 2029].map((value) => (
                      <SelectItem key={value} value={String(value)}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <span className="text-[12px] font-medium text-[#94A3B8]">Income year (FY) {incomeYear || "—"}</span>
            </div>
          </div>
        }
      />

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            key: "employees",
            label: "Total Employees",
            value: employeesLoading ? "—" : String(lines.length || employees.length),
            hint: `${activeCount} Active employees`,
            icon: Users,
            iconWrap: "bg-[#E8F1FF]",
            iconColor: "text-[#2563EB]",
          },
          {
            key: "gross",
            label: "Total Gross Employment Income",
            value: recordsLoading ? "—" : `SGD ${money(totalGross)}`,
            hint: "Annual",
            icon: DollarSign,
            iconWrap: "bg-[#E7F8EF]",
            iconColor: "text-[#16A34A]",
          },
          {
            key: "cpf",
            label: "Total CPF Contribution",
            value: recordsLoading ? "—" : `SGD ${money(totalCpf)}`,
            hint: "Annual",
            icon: Shield,
            iconWrap: "bg-[#E8F1FF]",
            iconColor: "text-[#2563EB]",
          },
          {
            key: "status",
            label: "IR8A Status",
            value: `${readyCount} Ready / ${pendingCount} Pending`,
            hint: lines.length > 0 ? `${Math.round((readyCount / lines.length) * 100)}% ready` : "No records yet",
            icon: FileText,
            iconWrap: "bg-[#FFF4E5]",
            iconColor: "text-[#EA580C]",
          },
        ].map((stat) => (
          <div
            key={stat.key}
            className="rounded-2xl border border-[#E8EEF5] bg-white px-5 py-4 text-left shadow-[0_2px_10px_rgba(15,23,42,0.04)]"
          >
            <div className="flex items-start gap-3.5">
              <span className={cn("mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full", stat.iconWrap)}>
                <stat.icon className={cn("h-5 w-5", stat.iconColor)} strokeWidth={2} />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-[#64748B]">{stat.label}</p>
                <p className="mt-1 text-[18px] font-bold leading-snug tracking-tight text-[#0F172A]">{stat.value}</p>
                <p className="mt-1.5 text-xs text-[#94A3B8]">{stat.hint}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        <div className="flex flex-col gap-3 border-b border-[#E8EDF5] px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full min-w-[240px] max-w-md">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              placeholder="Search by name, NRIC or employee code..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-10 w-full rounded-xl border border-[#E5E7EB] bg-white pl-10 pr-3 text-sm text-gray-700 shadow-none outline-none transition-all duration-200 focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-10 w-[160px] rounded-xl border-[#E5E7EB] bg-white px-3 text-sm font-semibold text-[#374151] hover:bg-[#F9FAFB]">
                <SelectValue placeholder="All Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="Ready">Ready</SelectItem>
                <SelectItem value="Check">Check</SelectItem>
                <SelectItem value="Pending">Pending</SelectItem>
                <SelectItem value="Submitted">Submitted</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {employeesLoading || recordsLoading ? (
          <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
        ) : filtered.length === 0 ? (
          <ManagementEmptyState
            title="No employees found"
            description="Try adjusting your search or status filter."
          />
        ) : (
          <ManagementTableContainer>
            <Table className="w-full border-collapse">
              <TableHeader>
                <TableRow className="border-0 hover:bg-transparent">
                  <TableHead className="h-12 w-10 border-0 bg-[#E8F0FE] px-4 text-left text-sm font-semibold text-[#1E3A8A] rounded-l-xl" />
                  {[
                    { label: "Employee", align: "text-left" },
                    { label: "NRIC / FIN", align: "text-left" },
                    { label: "Gross Income (SGD)", align: "text-right" },
                    { label: "CPF (SGD)", align: "text-right" },
                    { label: "Status", align: "text-right" },
                  ].map((col, index, arr) => (
                    <TableHead
                      key={col.label}
                      className={cn(
                        "h-12 border-0 bg-[#E8F0FE] px-4 text-sm font-semibold text-[#1E3A8A]",
                        col.align,
                        index === arr.length - 1 && "rounded-r-xl",
                      )}
                    >
                      {col.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedItems.map((line) => {
                  const employee = line.employee;
                  const selectedRow = selectedId === employee.id;
                  return (
                    <TableRow
                      key={employee.id}
                      className={cn(
                        "cursor-pointer border-b border-[#E8EDF5] bg-white transition-colors hover:bg-[#F8FAFC]",
                        selectedRow && "bg-[#EFF6FF]",
                      )}
                      onClick={() => openEmployee(employee.id)}
                    >
                      <TableCell className="px-4 py-3.5" onClick={(event) => event.stopPropagation()}>
                        <Checkbox
                          checked={selectedRow}
                          onCheckedChange={() => openEmployee(employee.id)}
                          aria-label={`Open IR8A for ${employee.name || "employee"}`}
                        />
                      </TableCell>
                      <TableCell className="px-4 py-3.5">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-[#0F172A]">
                            {employee.name || "—"}
                          </div>
                          <div className="truncate text-xs text-[#94A3B8]">
                            ID: {employee.employeeId || "—"}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-sm text-[#475569]">
                        {employee.nricNumber || "—"}
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-right text-sm font-semibold tabular-nums text-[#0F172A]">
                        {money(line.gross)}
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-right text-sm font-semibold tabular-nums text-[#0F172A]">
                        {money(line.employeeCpf + line.employerCpf)}
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-right">
                        <span
                          className={cn(
                            "inline-flex items-center justify-center rounded-full px-3 py-1 text-xs font-semibold",
                            ir8aStatusClass(line.status),
                          )}
                        >
                          {line.status}
                        </span>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </ManagementTableContainer>
        )}
      </ManagementTableCard>

      <Dialog open={selected != null && !generateOpen && !formOpen} onOpenChange={(open) => !open && setSelectedId(null)}>
        <DialogContent className="max-h-[92vh] w-[min(1080px,calc(100vw-2rem))] max-w-none overflow-y-auto">
          {selected && (
            <>
              <DialogHeader className="space-y-3 pr-8">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <DialogTitle className="text-lg">IR8A – Employee Details</DialogTitle>
                    <p className="mt-1 text-sm text-[#6B7280]">
                      {selected.employee.name} <span className="mx-1">|</span> {selected.employee.employeeId || "—"} <span className="mx-1">|</span> {selected.employee.nricNumber || "—"} <span className="mx-1">|</span> {selected.employee.designation || "—"}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#EFF6FF] px-3 py-1 text-xs font-semibold text-[#2563EB]">YA {year}</span>
                </div>
              </DialogHeader>

              <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(260px,0.8fr)]">
                  <div className="space-y-3">
                    <StatementTable
                      title="Employment Income (As per IR8A)"
                      leftHeader="Type of Income"
                      rows={[
                        { label: "1. Gross Salary, Wages and Other Employment Income", value: selected.grossSalary },
                        { label: "2. Bonus", value: selected.bonus },
                        { label: "3. Director's Fees", value: selected.directorsFees },
                        { label: "4. Fees (including Commissions)", value: selected.fees },
                        { label: "5. Allowances", value: selected.allowances },
                        { label: "6. Other Payments", value: selected.otherPayments },
                        { label: "Gross Employment Income", value: selected.gross, emphasize: true, accent: true },
                      ]}
                    />
                    <StatementTable
                      title="CPF Contributions"
                      leftHeader="Type"
                      rows={[
                        { label: "Employee CPF Contribution", value: selected.employeeCpf },
                        { label: "Employer CPF Contribution", value: selected.employerCpf },
                      ]}
                    />
                    <StatementTable
                      title="Other Income / Benefits"
                      leftHeader="Type of Income"
                      rows={[
                        { label: "1. Benefits-in-Kind", value: selected.benefitsInKind },
                        { label: "2. Share Option / Other Income", value: selected.shareOption },
                        { label: "3. Retirement Benefits", value: selected.retirementBenefits },
                        { label: "4. Income Tax Borne by Employee", value: selected.incomeTaxBorneByEmployee },
                        {
                          label: "Total – Other Income / Benefits",
                          value: selected.benefitsInKind + selected.shareOption + selected.retirementBenefits + selected.incomeTaxBorneByEmployee,
                          emphasize: true,
                          accent: true,
                        },
                      ]}
                    />
                  </div>
                  <div className="space-y-3">
                    <StatementTable
                      title="Employee Information"
                      leftHeader="Field"
                      rightHeader="Details"
                      rows={[
                        { label: "Name", value: selected.employee.name || "—" },
                        { label: "NRIC / FIN", value: selected.employee.nricNumber || "—" },
                        { label: "Employee ID", value: selected.employee.employeeId || "—" },
                        { label: "Designation", value: selected.employee.designation || "—" },
                      ]}
                    />
                    <div className="flex flex-col gap-2">
                      <Button
                        type="button"
                        className="w-full justify-center gap-2 bg-[#2563EB] hover:bg-[#1D4ED8]"
                        onClick={startGenerate}
                      >
                        <FileText className="h-4 w-4" /> Generate IR8A
                      </Button>
                    </div>
                    <Section title="Validation" source="" tone="amber">
                      <div className="space-y-2">
                        {selected.checks.map((check) => (
                          <div key={check.label} className="flex items-center gap-2 text-sm text-[#374151]">
                            <CheckCircle2 className={cn("h-4 w-4", check.ok ? "text-emerald-600" : "text-amber-500")} />
                            {check.label}
                          </div>
                        ))}
                      </div>
                    </Section>
                  </div>
                </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Ir8aGenerateDialog
        open={generateOpen}
        onOpenChange={setGenerateOpen}
        year={year}
        onYearChange={setYear}
        phase={generatePhase}
        processed={processed}
        total={lines.length}
        percent={progressPercent}
        successCount={Math.max(lines.length - attention.length, 0)}
        attention={attention}
        checkedIds={checkedAttention}
        onToggle={(id) => {
          setCheckedAttention((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
        }}
        onToggleAll={(checked) => {
          setCheckedAttention(checked ? attention.map((row) => row.id) : []);
        }}
        onView={() => openForm(false)}
        onDownload={() => openForm(true)}
        onUpdate={(id) => {
          setGenerateOpen(false);
          setFormOpen(false);
          setSelectedId(null);
          setLocation(`/employees/${id}/edit`);
        }}
      />
      <Ir8aFormView
        open={formOpen && formData != null}
        onOpenChange={setFormOpen}
        data={formData}
      />
    </>
  );
}

function Section({
  title,
  source,
  tone,
  children,
}: {
  title: string;
  source: string;
  tone: "emerald" | "sky" | "violet" | "amber";
  children: ReactNode;
}) {
  const tones = {
    emerald: "border-emerald-100 bg-emerald-50/60",
    sky: "border-sky-100 bg-sky-50/60",
    violet: "border-violet-100 bg-violet-50/60",
    amber: "border-amber-100 bg-amber-50/70",
  };
  return (
    <div className={cn("rounded-xl border p-4", tones[tone])}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#111827]">{title}</h3>
        {source ? <span className="text-xs text-[#6B7280]">{source} · Auto</span> : null}
      </div>
      {children}
    </div>
  );
}

function StatementTable({
  title,
  leftHeader,
  rightHeader = "Amount (S$)",
  rows,
}: {
  title: string;
  leftHeader: string;
  rightHeader?: string;
  rows: { label: string; value: number | string; emphasize?: boolean; accent?: boolean }[];
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-[#D7E6F5] bg-white">
      <div className="bg-[#E7F1FC] px-4 py-2.5">
        <h3 className="text-sm font-semibold text-[#111827]">{title}</h3>
      </div>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-[#E5E7EB]">
            <th className="px-4 py-3 text-left font-bold text-[#2563EB]">{leftHeader}</th>
            <th className="px-4 py-3 text-right font-bold text-[#2563EB]">{rightHeader}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.label}
              className={cn(
                "border-b border-[#EEF2F6] last:border-b-0",
                row.emphasize && "bg-[#E7F1FC]",
              )}
            >
              <td className={cn("px-4 py-3", row.accent ? "font-bold text-[#2563EB]" : "text-[#111827]", row.emphasize && "font-bold")}>{row.label}</td>
              <td className={cn("px-4 py-3 text-right", row.accent ? "font-bold text-[#2563EB]" : "text-[#111827]", row.emphasize && "font-bold", typeof row.value === "number" && "tabular-nums")}>
                {typeof row.value === "number" ? money(row.value) : row.value}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
