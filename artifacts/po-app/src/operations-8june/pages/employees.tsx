import { registerSampleImport } from "@/lib/ai-agent-page-action";
import { useState, useEffect, Fragment, useMemo, useRef } from "react";
import { useLocation } from "wouter";
import { useAiAgentActions } from "@/hooks/useAiAgentActions";
import {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
  ManagementEmptyState,
} from "@/operations-8june/components/layout/ManagementPageUI";
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { FormModalShell, ModalCancelButton, ModalSaveButton } from "@/operations-8june/components/forms/FormModalShell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Employee } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { usePagination } from "@/hooks/use-pagination";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import {
  exportEmployeesToExcel,
  exportEmployeesToPdf,
  downloadEmployeeImportTemplate,
  parseEmployeeImportExcel,
  sampleEmployeeCsvFile,
} from "@/operations-8june/lib/employee-export";
import { apiRequest } from "@/operations-8june/lib/queryClient";

import {
  Plus,
  FileText,
  Eye,
  EyeOff,
  Edit2,
  Download,
  Upload,
  ChevronDown,
  KeyRound,
  Wrench,
  Copy,
  Check,
  ShieldCheck,
  Smartphone,
  RefreshCw,
  Mail,
  Send,
  CheckCircle2,
  Users,
  Briefcase,
  Search,
  Layers,
  Calendar,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  EntityViewDialog,
  EntityViewField,
  EntityViewFieldGrid,
  EntityViewStatusBadge,
  formatViewDate,
} from "@/operations-8june/components/ui/entity-view-dialog";
import DocumentForm from "@/operations-8june/components/forms/DocumentForm";
import {
  EmployeeScanFile,
  EmployeeUploadedDocuments,
} from "@/operations-8june/components/employees/EmployeeFiles";

export default function EmployeesPage() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [searchTerm, setSearchTerm] = useState("");
  const [statusTab, setStatusTab] = useState<"all" | "active" | "inactive">("all");
  const [cardFilter, setCardFilter] = useState<"all" | "departments" | "designations" | "newJoinings">("all");

  const isJoinedThisMonth = (employee: Employee) => {
    if (!employee.joinDate) return false;
    const d = new Date(employee.joinDate);
    const now = new Date();
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  };
  const [isDocumentFormOpen, setIsDocumentFormOpen] = useState(false);
  const [documentFormPending, setDocumentFormPending] = useState(false);
  const [isViewDialogOpen, setIsViewDialogOpen] = useState(false);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(null);
  const [credentialsEmployee, setCredentialsEmployee] = useState<Employee | null>(null);
  
  // Fetch employees
  const { data: employees = [], isLoading, isError, error } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });
  
  const handleViewEmployee = (id: number) => {
    setSelectedEmployeeId(id);
    setIsViewDialogOpen(true);
  };

  const handleEditEmployee = (id: number) => {
    setLocation(`/employees/${id}/edit`);
  };
  
  const handleAddDocument = (id: number) => {
    setSelectedEmployeeId(id);
    setIsDocumentFormOpen(true);
  };

  const handleOpenCredentials = (emp: Employee) => {
    setCredentialsEmployee(emp);
  };

  useAiAgentActions({
    viewEmployee: handleViewEmployee,
    editEmployee: handleEditEmployee,
    credentialsEmployee: (id) => {
      const emp = employees.find((e) => e.id === id);
      if (!emp) return !isLoading; // false = still loading, Veda retries
      handleOpenCredentials(emp);
      return true;
    },
    documentEmployee: handleAddDocument,
  });

  const isActiveEmployee = (employee: Employee) => {
    const status = String(employee.status ?? "active").toLowerCase();
    return status === "active" || status === "";
  };

  const employeeStats = useMemo(() => {
    const departments = new Set(
      employees.map((e) => String(e.department ?? "").trim()).filter(Boolean),
    );
    const designations = new Set(
      employees.map((e) => String(e.designation ?? "").trim()).filter(Boolean),
    );
    const now = new Date();
    const newJoinings = employees.filter((e) => {
      if (!e.joinDate) return false;
      const d = new Date(e.joinDate);
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    }).length;
    const activeCount = employees.filter(isActiveEmployee).length;
    const inactiveCount = employees.length - activeCount;
    return {
      total: employees.length,
      departments: departments.size,
      designations: designations.size,
      newJoinings,
      activeCount,
      inactiveCount,
    };
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    let filtered = employees.filter((employee) => {
      const active = isActiveEmployee(employee);
      if (statusTab === "active" && !active) return false;
      if (statusTab === "inactive" && active) return false;
      if (cardFilter === "newJoinings" && !isJoinedThisMonth(employee)) return false;
      if (!q) return true;
      return [
        employee.employeeId,
        employee.name,
        employee.department,
        employee.designation,
        employee.nationality,
        employee.passportNumber,
        employee.visaNumber,
        employee.status,
      ].some((value) => String(value ?? "").toLowerCase().includes(q));
    });

    // Recent first (created/join), then natural Employee ID order as tiebreaker
    const ts = (e: Employee) => {
      const raw = (e as any).createdAt || e.joinDate;
      const t = raw ? new Date(raw).getTime() : 0;
      return Number.isFinite(t) ? t : 0;
    };
    const naturalId = (id: string | null | undefined) => {
      const s = String(id ?? "");
      return s.replace(/(\d+)/g, (n) => n.padStart(12, "0"));
    };

    filtered = [...filtered].sort((a, b) => {
      const tb = ts(b) - ts(a);
      if (tb !== 0) return tb;
      if (b.id !== a.id) return b.id - a.id;
      return naturalId(a.employeeId).localeCompare(naturalId(b.employeeId));
    });

    // Departments / Designations cards: one employee row per unique value
    if (cardFilter === "departments" || cardFilter === "designations") {
      const seen = new Set<string>();
      const unique: Employee[] = [];
      for (const emp of filtered) {
        const key =
          cardFilter === "departments"
            ? String(emp.department ?? "").trim().toLowerCase()
            : String(emp.designation ?? "").trim().toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        unique.push(emp);
      }
      return unique;
    }

    return filtered;
  }, [employees, searchTerm, statusTab, cardFilter]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filteredEmployees);

  useEffect(() => {
    setPage(1);
  }, [statusTab, searchTerm, cardFilter, setPage]);


  const handleExport = (formatType: "excel" | "pdf") => {
    if (filteredEmployees.length === 0) {
      toast({
        title: "No data to export",
        description: "There are no employees matching the current search to export.",
        variant: "destructive",
      });
      return;
    }

    try {
      if (formatType === "excel") {
        exportEmployeesToExcel(filteredEmployees);
        toast({
          title: "Export successful",
          description: "Employee data has been downloaded as an Excel file.",
        });
      } else {
        exportEmployeesToPdf(filteredEmployees);
        toast({
          title: "Export successful",
          description: "Employee data has been downloaded as a PDF file.",
        });
      }
    } catch {
      toast({
        title: "Export failed",
        description: "Unable to download the employee report. Please try again.",
        variant: "destructive",
      });
    }
  };

  const queryClient = useQueryClient();
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFileName, setImportFileName] = useState("");
  const [importPreviewRows, setImportPreviewRows] = useState<Record<string, any>[]>([]);

  /** Read a file (picked, or the built-in sample) into the import preview. Returns the row count. */
  const loadImportFile = async (file: File): Promise<number> => {
    try {
      const rows = await parseEmployeeImportExcel(file);
      if (rows.length === 0) {
        toast({
          title: "No rows found",
          description: "The selected Excel file has no valid employee rows.",
          variant: "destructive",
        });
        return 0;
      }
      setImportFileName(file.name);
      setImportPreviewRows(rows);
      setImportModalOpen(true);
      return rows.length;
    } catch {
      toast({
        title: "Import failed",
        description: "Unable to read the Excel file. Please use the provided template.",
        variant: "destructive",
      });
      return 0;
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await loadImportFile(file);
  };

  /** The built-in 3-row sample CSV, without the computer's file window. */
  const loadSampleImport = () => loadImportFile(sampleEmployeeCsvFile());

  useEffect(() => registerSampleImport(async () => {
    const sample = sampleEmployeeCsvFile();
    const rows = await loadImportFile(sample);
    return { ok: rows > 0, rows, label: sample.name };
  }), []);

  const confirmImport = async () => {
    if (importPreviewRows.length === 0) return;
    setImporting(true);
    try {
      let successCount = 0;
      let failCount = 0;
      // Rows without an Employee ID take the next number from the company's sequence: one at a
      // time, so parallel requests never claim the same number.
      const BATCH_SIZE = importPreviewRows.some((r) => !r.employeeId) ? 1 : 5;
      for (let i = 0; i < importPreviewRows.length; i += BATCH_SIZE) {
        const batch = importPreviewRows.slice(i, i + BATCH_SIZE);
        const results = await Promise.allSettled(
          batch.map((row) => apiRequest("POST", "/api/employees", row)),
        );
        for (const r of results) {
          if (r.status === "fulfilled") successCount++;
          else failCount++;
        }
      }
      await queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      setImportModalOpen(false);
      setImportPreviewRows([]);
      toast({
        title: "Import complete",
        description: `${successCount} employee(s) imported${failCount > 0 ? `, ${failCount} failed` : ""}.`,
        variant: failCount > 0 && successCount === 0 ? "destructive" : "default",
      });
    } finally {
      setImporting(false);
    }
  };
  
  return (
    <>
      <input
        ref={importInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={handleImportFile}
      />
      <Dialog open={importModalOpen} onOpenChange={(open) => { if (!importing) setImportModalOpen(open); }}>
        <DialogContent className="max-w-4xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>
              Import Employees Preview {importFileName ? `— ${importFileName}` : ""} ({importPreviewRows.length})
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-auto border rounded-md">
            <Table>
              <TableHeader className="bg-muted/50 sticky top-0">
                <TableRow>
                  <TableHead className="w-10">#</TableHead>
                  <TableHead>Employee ID</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Designation</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Nationality</TableHead>
                  <TableHead>Join Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {importPreviewRows.map((row, idx) => (
                  <TableRow key={idx}>
                    <TableCell className="text-muted-foreground">{idx + 1}</TableCell>
                    <TableCell className="font-mono text-xs">{row.employeeId || "—"}</TableCell>
                    <TableCell className="font-medium">{row.name || "—"}</TableCell>
                    <TableCell>{row.department || "—"}</TableCell>
                    <TableCell>{row.designation || "—"}</TableCell>
                    <TableCell>{row.email || "—"}</TableCell>
                    <TableCell>{row.phone || "—"}</TableCell>
                    <TableCell>{row.nationality || "—"}</TableCell>
                    <TableCell>{row.joinDate ? format(new Date(row.joinDate), "dd MMM yyyy") : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <DialogFooter className="pt-2 sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-[#2563EB]"
              disabled={importing}
              onClick={() => void loadSampleImport()}
            >
              <FileText className="mr-2 h-4 w-4" />
              Use Sample Employee CSV
            </Button>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              disabled={importing}
              onClick={() => setImportModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-[#2563EB] text-white hover:bg-[#1D4ED8]"
              disabled={importing || importPreviewRows.length === 0}
              onClick={confirmImport}
            >
              <Upload className="mr-2 h-4 w-4" />
              {importing ? "Importing..." : `Import (${importPreviewRows.length})`}
            </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ManagementPageHeader
        title="Employees"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]"
              onClick={() => downloadEmployeeImportTemplate()}
            >
              <Download className="h-4 w-4 text-[#2563EB]" />
              Download Template
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]"
                  disabled={importing}
                >
                  <Upload className="h-4 w-4 text-[#2563EB]" />
                  {importing ? "Importing..." : "Import"}
                  <ChevronDown className="h-4 w-4 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[140px] p-0.5">
                <DropdownMenuItem
                  onClick={() => importInputRef.current?.click()}
                  className="cursor-pointer px-2.5 py-1.5 text-sm"
                >
                  Excel
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => void loadSampleImport()}
                  className="cursor-pointer px-2.5 py-1.5 text-sm"
                >
                  Use Sample Employee CSV
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]"
                  disabled={filteredEmployees.length === 0}
                >
                  <Download className="h-4 w-4 text-[#2563EB]" />
                  Export
                  <ChevronDown className="h-4 w-4 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-[var(--radix-dropdown-menu-trigger-width)] !min-w-[var(--radix-dropdown-menu-trigger-width)] p-0.5">
                <DropdownMenuItem
                  onClick={() => handleExport("excel")}
                  className="cursor-pointer px-2.5 py-1 text-sm"
                >
                  Excel
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => handleExport("pdf")}
                  className="cursor-pointer px-2.5 py-1 text-sm"
                >
                  PDF
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={{
                backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                backgroundColor: "#2B7BE8",
                borderColor: "transparent",
              }}
              onClick={() => setLocation("/employees/new")}
            >
              <Plus className="mr-2 h-4 w-4" /> Create Employee
            </Button>
          </div>
        }
      />

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            key: "all" as const,
            label: "Total Employees",
            value: employeeStats.total,
            icon: Users,
            iconWrap: "bg-[#E8F1FF]",
            iconColor: "text-[#2563EB]",
          },
          {
            key: "departments" as const,
            label: "Departments",
            value: employeeStats.departments,
            icon: Layers,
            iconWrap: "bg-[#E7F8EF]",
            iconColor: "text-[#16A34A]",
          },
          {
            key: "designations" as const,
            label: "Designations",
            value: employeeStats.designations,
            icon: Briefcase,
            iconWrap: "bg-[#E8F1FF]",
            iconColor: "text-[#2563EB]",
          },
          {
            key: "newJoinings" as const,
            label: "New Joinings (This Month)",
            value: employeeStats.newJoinings,
            icon: Calendar,
            iconWrap: "bg-[#F3E8FF]",
            iconColor: "text-[#9333EA]",
          },
        ].map((stat) => (
          <button
            key={stat.key}
            type="button"
            onClick={() => {
              setCardFilter(stat.key);
              if (stat.key === "all") setStatusTab("all");
            }}
            className={cn(
              "rounded-2xl border bg-white px-5 py-4 text-left shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition-all",
              cardFilter === stat.key
                ? "border-[#93C5FD] ring-2 ring-[#BFDBFE]"
                : "border-[#E8EEF5] hover:border-[#BFDBFE]",
            )}
          >
            <div className="flex items-center gap-3.5">
              <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-full", stat.iconWrap)}>
                <stat.icon className={cn("h-5 w-5", stat.iconColor)} strokeWidth={2} />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-[#64748B]">{stat.label}</p>
                <p className="mt-0.5 text-[28px] font-bold leading-none tracking-tight text-[#0F172A]">{stat.value}</p>
              </div>
            </div>
          </button>
        ))}
      </div>

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
          <div className="flex flex-col gap-3 border-b border-[#E8EDF5] px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setStatusTab("all")}
                className={cn(
                  "inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
                  statusTab === "all"
                    ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
                    : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
                )}
              >
                <Users className="h-4 w-4" />
                All Employees ({employeeStats.total})
              </button>
              <button
                type="button"
                onClick={() => setStatusTab("active")}
                className={cn(
                  "inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
                  statusTab === "active"
                    ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
                    : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
                )}
              >
                <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
                Active ({employeeStats.activeCount})
              </button>
              <button
                type="button"
                onClick={() => setStatusTab("inactive")}
                className={cn(
                  "inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
                  statusTab === "inactive"
                    ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
                    : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
                )}
              >
                <span className="h-2 w-2 rounded-full bg-[#94A3B8]" />
                Inactive ({employeeStats.inactiveCount})
              </button>
            </div>

            <div className="relative w-full min-w-[260px] max-w-md lg:w-[380px]">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                placeholder="Search by ID, name, department or designation..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-10 w-full rounded-xl border border-[#E5E7EB] bg-white pl-10 pr-3 text-sm text-gray-700 shadow-none outline-none transition-all duration-200 focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>

          {isLoading ? (
            <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
          ) : isError ? (
            <p className="py-16 text-center text-sm text-red-600">
              {error instanceof Error ? error.message : "Could not load employees."}
            </p>
          ) : employees.length > 0 && filteredEmployees.length > 0 ? (
            <ManagementTableContainer>
              <Table className="w-full border-collapse">
                <TableHeader>
                  <TableRow className="border-0 hover:bg-transparent">
                    {[
                      "Employee ID",
                      "Name",
                      "Department",
                      "Designation",
                      "Joining Date",
                      "Nationality",
                      "Actions",
                    ].map((label, index, arr) => (
                      <TableHead
                        key={label}
                        className={cn(
                          "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
                          index === 0 && "rounded-l-xl",
                          index === arr.length - 1 && "rounded-r-xl",
                          label === "Actions" && "w-px",
                        )}
                      >
                        {label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedItems.map((employee) => (
                    <TableRow
                      key={employee.id}
                      className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]"
                    >
                      <TableCell className="px-4 py-3.5 text-left text-[16px] font-semibold text-[#111827]">
                        <button
                          type="button"
                          onClick={() => handleViewEmployee(employee.id)}
                          className="text-left transition-colors hover:text-[#2563EB] hover:underline"
                        >
                          {employee.employeeId}
                        </button>
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-left text-[16px] text-[#475569]">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E2E8F0] bg-[#F1F5F9] text-xs font-bold text-[#64748B]">
                            {(employee as any).profilePhoto ? (
                              <img
                                src={
                                  (employee as any).profilePhoto.startsWith("data:") ||
                                  (employee as any).profilePhoto.startsWith("http")
                                    ? (employee as any).profilePhoto
                                    : `/api/employees/${employee.id}/files/photo`
                                }
                                alt={employee.name}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              (employee.name || "E").charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate font-medium text-[#475569]">{employee.name}</div>
                            <div className="truncate text-xs text-[#94A3B8]">{employee.designation || "—"}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-left text-[16px] text-[#475569]">
                        {employee.department || "—"}
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-left text-[16px] text-[#475569]">{employee.designation || "—"}</TableCell>
                      <TableCell className="whitespace-nowrap px-4 py-3.5 text-left text-[16px] text-[#475569]">
                        {employee.joinDate
                          ? format(new Date(employee.joinDate), "MMM d, yyyy")
                          : "—"}
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-left text-[16px] text-[#475569]">
                        {employee.nationality?.trim() || "—"}
                      </TableCell>
                      <TableCell className="w-px whitespace-nowrap px-4 py-3.5">
                        <div className="flex items-center justify-start gap-0.5">
                          <button
                            type="button"
                            title="View employee"
                            aria-label={`View ${employee.name}`}
                            data-veda-action="view"
                            data-veda-row-id={employee.id}
                            onClick={() => handleViewEmployee(employee.id)}
                            className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#64748B] shadow-none hover:text-[#0F172A]"
                          >
                            <Eye className="h-4 w-4" strokeWidth={1.8} />
                          </button>
                          <button
                            type="button"
                            title="Edit employee"
                            aria-label={`Edit ${employee.name}`}
                            data-veda-action="edit"
                            data-veda-row-id={employee.id}
                            onClick={() => handleEditEmployee(employee.id)}
                            className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#2B7BE8] shadow-none hover:text-[#1D4ED8]"
                          >
                            <Edit2 className="h-4 w-4" strokeWidth={1.8} />
                          </button>
                          <button
                            type="button"
                            title="Attendance Login Credentials"
                            aria-label={`Credentials ${employee.name}`}
                            data-veda-action="credentials"
                            data-veda-row-id={employee.id}
                            onClick={() => handleOpenCredentials(employee)}
                            className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#C2783B] shadow-none hover:text-[#9A5B20]"
                          >
                            <Wrench className="h-4 w-4" strokeWidth={1.8} />
                          </button>
                          <button
                            type="button"
                            title="Add document"
                            aria-label={`Document ${employee.name}`}
                            data-veda-action="document"
                            data-veda-row-id={employee.id}
                            onClick={() => handleAddDocument(employee.id)}
                            className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#2F8F4E] shadow-none hover:text-[#166534]"
                          >
                            <FileText className="h-4 w-4" strokeWidth={1.8} />
                          </button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ManagementTableContainer>
          ) : (
            <ManagementEmptyState
              title={
                searchTerm || statusTab !== "all" || cardFilter !== "all"
                  ? "No results found"
                  : "No employees found"
              }
              description={
                searchTerm || statusTab !== "all" || cardFilter !== "all"
                  ? "Try adjusting your search, status, or card filter."
                  : "Get started by creating a new employee."
              }
              action={
                !searchTerm && statusTab === "all" && cardFilter === "all" ? (
                  <Button
                    className="border-0 text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
                    style={{
                      backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                      backgroundColor: "#2B7BE8",
                      borderColor: "transparent",
                    }}
                    onClick={() => setLocation("/employees/new")}
                  >
                    <Plus className="mr-2 h-4 w-4" /> Add Employee
                  </Button>
                ) : undefined
              }
            />
          )}
      </ManagementTableCard>
      
      {/* Document Form Dialog */}
      <Dialog open={isDocumentFormOpen} onOpenChange={setIsDocumentFormOpen}>
        <FormModalShell
          title={
            selectedEmployeeId
              ? `Add document — ${employees.find((e) => e.id === selectedEmployeeId)?.name ?? "Employee"}`
              : "Add document"
          }
          maxWidth="max-w-5xl"
          onClose={() => setIsDocumentFormOpen(false)}
          footer={
            <>
              <ModalCancelButton onClick={() => setIsDocumentFormOpen(false)} />
              <ModalSaveButton
                type="button"
                onClick={() => {
                  const formEl = document.getElementById("document-form") as HTMLFormElement | null;
                  formEl?.requestSubmit();
                }}
                loading={documentFormPending}
                label="Save"
                loadingLabel="Saving..."
              />
            </>
          }
        >
          <DocumentForm
            employeeId={selectedEmployeeId || undefined}
            isOpen={isDocumentFormOpen}
            onClose={() => setIsDocumentFormOpen(false)}
            onSuccess={() => setIsDocumentFormOpen(false)}
            formId="document-form"
            hideShell
            onPendingChange={setDocumentFormPending}
          />
        </FormModalShell>
      </Dialog>

      <EntityViewDialog
        open={isViewDialogOpen}
        onOpenChange={setIsViewDialogOpen}
        title="Employee Details"
        onClose={() => setIsViewDialogOpen(false)}
        maxWidth="max-w-2xl"
      >
        {selectedEmployeeId && (
          <EmployeeViewDetails employeeId={selectedEmployeeId} />
        )}
      </EntityViewDialog>

      <AttendanceCredentialsModal
        employee={credentialsEmployee}
        isOpen={!!credentialsEmployee}
        onClose={() => setCredentialsEmployee(null)}
      />
    </>
  );
}

// Employee View Component
function EmployeeViewDetails({ employeeId }: { employeeId: number }) {
  // Find employee from the list instead of making a separate API call
  const { data: employees } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });
  
  // Fetch dependents for this employee
  const { data: dependents = [] } = useQuery<any[]>({
    queryKey: ["/api/employees", employeeId, "dependents"],
  });
  
  const employee = employees?.find(emp => emp.id === employeeId);
  const isLoading = !employees;

  if (isLoading) {
    return (
      <p className="py-10 text-center text-sm text-[#6B7280]">Loading...</p>
    );
  }



  if (!employee) {
    return <div className="text-center py-10">Employee not found</div>;
  }

  const getExpiryStatus = (expiryDate?: Date | string | null) => {
    if (!expiryDate) return null;
    const today = new Date();
    const expiry = new Date(expiryDate);
    const diffTime = expiry.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays < 0) return { status: 'expired', color: 'text-red-600', days: Math.abs(diffDays) };
    if (diffDays <= 60) return { status: 'expiring', color: 'text-yellow-600', days: diffDays };
    return { status: 'valid', color: 'text-green-600', days: diffDays };
  };

  const passportStatus = getExpiryStatus(employee.passportExpiry);
  const visaStatus = getExpiryStatus(employee.visaExpiry);

  const expiryBadgeVariant = (status: string | undefined) => {
    if (status === "expired") return "danger" as const;
    if (status === "expiring") return "warning" as const;
    return "valid" as const;
  };

  return (
    <div className="space-y-6">
      {/* Employee Profile Header with Photograph */}
      <div className="flex items-center gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
        <div className="h-16 w-16 rounded-full border-2 border-slate-300 bg-white overflow-hidden flex items-center justify-center text-slate-400 font-bold text-xl shrink-0 shadow-sm">
          {(employee as any).profilePhoto ? (
            <img
              src={
                (employee as any).profilePhoto.startsWith("data:") ||
                (employee as any).profilePhoto.startsWith("http")
                  ? (employee as any).profilePhoto
                  : `/api/employees/${employee.id}/files/photo`
              }
              alt={employee.name}
              className="h-full w-full object-cover"
            />
          ) : (
            (employee.name || "E").charAt(0).toUpperCase()
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-bold text-slate-900 truncate">{employee.name}</h3>
            <EntityViewStatusBadge status={employee.status} />
          </div>
          <div className="text-xs text-slate-500 font-mono mt-0.5">
            ID: {employee.employeeId} • {employee.department} • {employee.designation}
          </div>
          <div className="text-xs text-blue-600 mt-1 flex items-center gap-1.5 font-medium">
            <KeyRound className="h-3.5 w-3.5" />
            <span>Attendance Username: <strong>{(employee as any).attendanceUsername || "emp_" + employee.employeeId.toLowerCase().replace(/[^a-z0-9]/g, "")}</strong></span>
          </div>
        </div>
      </div>

      <EntityViewFieldGrid>
      <EntityViewField label="Employee ID" value={employee.employeeId} />
      <EntityViewField label="Name" value={employee.name} />
      <EntityViewField label="Email" value={(employee as any).email} />
      <EntityViewField label="Phone" value={(employee as any).phone} />
      <EntityViewField label="Gender" value={(employee as any).gender} />
      <EntityViewField
        label="Date of Birth"
        value={(employee as any).dateOfBirth ? formatViewDate((employee as any).dateOfBirth) : "-"}
      />
      <EntityViewField
        label="Joining Date"
        value={employee.joinDate ? formatViewDate(employee.joinDate) : "-"}
      />
      <EntityViewField label="Department" value={employee.department} />
      <EntityViewField label="Designation" value={employee.designation} />
      <EntityViewField
        label="Work Type"
        value={
          (employee as any).employmentType === "full_time"
            ? "Full time"
            : (employee as any).employmentType === "part_time"
              ? "Part time"
              : (employee as any).employmentType === "hourly"
                ? "Hourly"
                : "-"
        }
      />
      <EntityViewField
        label="Salary Type"
        value={
          (employee as any).workType === "hourly"
            ? "Hourly"
            : (employee as any).workType === "monthly"
              ? "Monthly"
              : "-"
        }
      />
      <EntityViewField
        label="Per hour charge"
        value={(employee as any).workType === "hourly" ? (employee as any).perHourCharge || "-" : "-"}
      />
      <EntityViewField label="Monthly Salary" value={(employee as any).salary || "-"} />
      <EntityViewField label="Annual Salary" value={(employee as any).annualSalary || "-"} />
      <EntityViewField label="Address" value={(employee as any).address} fullWidth />
      <EntityViewField
        label="Status"
        value={
          <EntityViewStatusBadge
            status={employee.status}
            variant={employee.status === "active" ? "valid" : "neutral"}
          />
        }
      />
      {employee.passportNumber ? (
        <>
          <EntityViewField label="Passport Number" value={employee.passportNumber} />
          <EntityViewField
            label="Passport Expiry"
            value={
              employee.passportExpiry ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  {formatViewDate(employee.passportExpiry)}
                  {passportStatus ? (
                    <EntityViewStatusBadge
                      status={
                        passportStatus.status === "expired"
                          ? `Expired ${passportStatus.days} days ago`
                          : passportStatus.status === "expiring"
                            ? `Expires in ${passportStatus.days} days`
                            : `Valid for ${passportStatus.days} days`
                      }
                      variant={expiryBadgeVariant(passportStatus.status)}
                    />
                  ) : null}
                </span>
              ) : (
                "-"
              )
            }
          />
        </>
      ) : null}
      {employee.visaNumber ? (
        <>
          <EntityViewField label="Visa Number" value={employee.visaNumber} />
          <EntityViewField label="Visa Type" value={employee.visaType} />
          <EntityViewField
            label="Visa Expiry"
            value={
              employee.visaExpiry ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  {formatViewDate(employee.visaExpiry)}
                  {visaStatus ? (
                    <EntityViewStatusBadge
                      status={
                        visaStatus.status === "expired"
                          ? `Expired ${visaStatus.days} days ago`
                          : visaStatus.status === "expiring"
                            ? `Expires in ${visaStatus.days} days`
                            : `Valid for ${visaStatus.days} days`
                      }
                      variant={expiryBadgeVariant(visaStatus.status)}
                    />
                  ) : null}
                </span>
              ) : (
                "-"
              )
            }
          />
          {employee.visaRemarks ? (
            <EntityViewField label="Visa Remarks" value={employee.visaRemarks} fullWidth />
          ) : null}
        </>
      ) : null}
      {employee.passportScan ? (
        <EntityViewField
          label="Passport scan"
          value={
            <EmployeeScanFile
              value={employee.passportScan}
              href={`/api/employees/${employee.id}/files/passport`}
            />
          }
        />
      ) : null}
      {employee.bankAccount ? (
        <EntityViewField label="Bank Account" value={employee.bankAccount} />
      ) : null}
      {employee.visaScan ? (
        <EntityViewField
          label="Visa scan"
          value={
            <EmployeeScanFile
              value={employee.visaScan}
              href={`/api/employees/${employee.id}/files/visa`}
            />
          }
        />
      ) : null}
      <EmployeeUploadedDocuments employeeId={employee.id} />
      {dependents.map((dependent, index) => {
        const depPassportStatus = getExpiryStatus(dependent.passportExpiry);
        const depVisaStatus = getExpiryStatus(dependent.visaExpiry);

        return (
          <Fragment key={dependent.id}>
            <EntityViewField
              label={`Dependent ${index + 1} Name`}
              value={dependent.name}
              fullWidth
            />
            <EntityViewField label="Relationship" value={dependent.relationship} />
            {dependent.passportNumber ? (
              <EntityViewField label="Passport Number" value={dependent.passportNumber} />
            ) : null}
            {dependent.passportExpiry ? (
              <EntityViewField
                label="Passport Expiry"
                value={
                  <span className="inline-flex flex-wrap items-center gap-2">
                    {formatViewDate(dependent.passportExpiry)}
                    {depPassportStatus ? (
                      <EntityViewStatusBadge
                        status={
                          depPassportStatus.status === "valid"
                            ? `Valid ${depPassportStatus.days}d`
                            : depPassportStatus.status === "expiring"
                              ? `${depPassportStatus.days}d left`
                              : "Expired"
                        }
                        variant={expiryBadgeVariant(depPassportStatus.status)}
                      />
                    ) : null}
                  </span>
                }
              />
            ) : null}
            {dependent.visaNumber ? (
              <EntityViewField label="Visa Number" value={dependent.visaNumber} />
            ) : null}
            {dependent.visaType ? (
              <EntityViewField label="Visa Type" value={dependent.visaType} />
            ) : null}
            {dependent.visaExpiry ? (
              <EntityViewField
                label="Visa Expiry"
                value={
                  <span className="inline-flex flex-wrap items-center gap-2">
                    {formatViewDate(dependent.visaExpiry)}
                    {depVisaStatus ? (
                      <EntityViewStatusBadge
                        status={
                          depVisaStatus.status === "valid"
                            ? `Valid ${depVisaStatus.days}d`
                            : depVisaStatus.status === "expiring"
                              ? `${depVisaStatus.days}d left`
                              : "Expired"
                        }
                        variant={expiryBadgeVariant(depVisaStatus.status)}
                      />
                    ) : null}
                  </span>
                }
              />
            ) : null}
          </Fragment>
        );
      })}
      </EntityViewFieldGrid>
    </div>
  );
}

// Attendance Credentials Management Dialog
function AttendanceCredentialsModal({
  employee,
  isOpen,
  onClose,
}: {
  employee: Employee | null;
  isOpen: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const { data: creds, isLoading, refetch } = useQuery<{
    employeeId: number;
    employeeCode: string;
    name: string;
    email: string;
    department: string;
    designation: string;
    profilePhoto?: string | null;
    attendanceUsername: string;
    attendancePassword?: string | null;
    attendanceStatus: string;
    attendanceLastLogin?: string | null;
    hasPassword: boolean;
  }>({
    queryKey: ["/api/employees", employee?.id, "attendance-credentials"],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/employees/${employee!.id}/attendance-credentials`);
      return res.json();
    },
    enabled: !!employee?.id && isOpen,
  });

  // Sync state whenever credentials load or modal reopens
  useEffect(() => {
    if (creds) {
      setUsername(creds.attendanceUsername || (employee as any)?.attendanceUsername || "");
      setPassword(creds.attendancePassword || (employee as any)?.attendancePassword || "");
    }
  }, [creds, employee]);

  const handleCopy = (text: string, field: string, label: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    toast({ title: "Copied to clipboard", description: `${label} copied` });
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleGeneratePassword = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%";
    let res = "";
    for (let i = 0; i < 10; i++) {
      res += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setPassword(res);
    setShowPassword(true);
    toast({
      title: "New Password Generated",
      description: "Click 'Save & Send Email' or 'Save Changes' to apply.",
    });
  };

  const handleSave = async (sendEmail = false) => {
    if (!employee) return;
    if (!username.trim()) {
      toast({ title: "Username Required", description: "Please enter an attendance username", variant: "destructive" });
      return;
    }
    if (!password.trim()) {
      toast({ title: "Password Required", description: "Please enter an attendance password", variant: "destructive" });
      return;
    }

    setIsSaving(true);
    try {
      const res = await apiRequest("PUT", `/api/employees/${employee.id}/attendance-credentials`, {
        attendanceUsername: username.trim(),
        attendancePassword: password.trim(),
        sendEmail,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update credentials");

      toast({
        title: "Credentials Saved",
        description: data.message || "Attendance credentials updated successfully.",
      });
      refetch();
    } catch (err: any) {
      toast({
        title: "Error",
        description: err.message || "Failed to update attendance credentials",
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSendEmail = async () => {
    if (!employee) return;
    if (!employeeEmail) {
      toast({
        title: "No Email Address",
        description: "This employee does not have an email address recorded. Please edit the employee to add an email.",
        variant: "destructive",
      });
      return;
    }

    setIsSendingEmail(true);
    try {
      const res = await apiRequest("POST", `/api/employees/${employee.id}/attendance-credentials/send-email`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send email");

      toast({
        title: "Email Sent Successfully",
        description: data.message || `Credentials emailed to ${employeeEmail}`,
      });
      refetch();
    } catch (err: any) {
      toast({
        title: "Email Delivery Failed",
        description: err.message || "Failed to send email. Check SMTP settings.",
        variant: "destructive",
      });
    } finally {
      setIsSendingEmail(false);
    }
  };

  const employeeEmail = creds?.email || employee?.email || "";
  const photo = creds?.profilePhoto || (employee as any)?.profilePhoto;

  const fieldLabelClass = "text-[13px] font-semibold text-[#334155]";
  const inputClass =
    "h-11 rounded-xl border-[#E2E8F0] bg-white px-3 text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25";
  const modalShellClass = cn(
    "gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl",
    "shadow-[0_24px_64px_rgba(15,23,42,0.22)]",
    "[&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8",
    "[&>button]:items-center [&>button]:justify-center [&>button]:rounded-full",
    "[&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100",
    "[&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC] [&>button]:focus:ring-[#3B82F6]/30",
  );
  const iconBtnClass =
    "h-10 w-10 shrink-0 rounded-xl border-[#E2E8F0] bg-white p-0 text-[#334155] hover:bg-[#F8FAFC]";
  const actionBtnClass =
    "h-10 shrink-0 gap-1.5 rounded-xl border-[#E2E8F0] bg-white px-3 text-[12px] font-semibold text-[#334155] hover:bg-[#F8FAFC]";

  return (
    <Dialog open={isOpen} onOpenChange={(open) => {
      if (!open) {
        onClose();
      }
    }}>
      <DialogContent className={cn(modalShellClass, "sm:max-w-[560px]")}>
        <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
          <div
            className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
            aria-hidden
          />
          <DialogHeader className="relative space-y-0 text-left">
            <div className="flex items-start gap-3 pr-10">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                <KeyRound className="h-5 w-5" strokeWidth={2.1} />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                  Attendance Login Credentials
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                  Credentials for BizOne Attendance Mobile Application
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div className="flex items-center gap-3.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E2E8F0] bg-white text-sm font-bold text-[#64748B]">
              {photo ? (
                <img
                  src={
                    photo.startsWith("data:") || photo.startsWith("http")
                      ? photo
                      : `/api/employees/${employee?.id}/files/photo`
                  }
                  alt={employee?.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                (employee?.name || "E").charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-bold text-[#0F172A]">{employee?.name}</span>
                <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  {creds?.attendanceStatus === "suspended" ? "Suspended" : "Active"}
                </span>
              </div>
              <div className="mt-0.5 font-mono text-xs text-[#64748B]">
                ID: {employee?.employeeId} • {employee?.department || "Department"} • {employee?.designation || "Staff"}
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-[#3B82F6]">
                <Mail className="h-3.5 w-3.5" />
                <span className="truncate">{employeeEmail || "No email provided"}</span>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className={fieldLabelClass}>Username</Label>
            <div className="flex items-center gap-2">
              <Input
                value={isLoading ? "Loading..." : username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter username"
                className={cn(inputClass, "font-mono")}
              />
              <Button
                type="button"
                variant="outline"
                disabled={!username}
                title="Copy username"
                aria-label="Copy username"
                onClick={() => handleCopy(username, "username", "Username")}
                className={iconBtnClass}
              >
                {copiedField === "username" ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className={fieldLabelClass}>Password</Label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Input
                  type={showPassword ? "text" : "password"}
                  value={isLoading ? "Loading..." : password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className={cn(inputClass, "pr-9 font-mono")}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2.5 top-3 text-[#94A3B8] hover:text-[#64748B]"
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={!password}
                title="Copy password"
                aria-label="Copy password"
                onClick={() => handleCopy(password, "password", "Password")}
                className={iconBtnClass}
              >
                {copiedField === "password" ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleGeneratePassword}
                title="Generate new random password"
                className={actionBtnClass}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Generate
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-xl border-2 border-[#CBD5E1] bg-white px-5 text-[13px] font-semibold text-[#334155] shadow-sm transition-colors hover:border-[#94A3B8] hover:bg-[#F8FAFC]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!employeeEmail || isSendingEmail || isSaving}
            onClick={handleSendEmail}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border-2 border-[#CBD5E1] bg-white px-5 text-[13px] font-semibold text-[#334155] shadow-sm transition-colors hover:border-[#94A3B8] hover:bg-[#F8FAFC] disabled:opacity-50"
          >
            <Send className={`h-3.5 w-3.5 ${isSendingEmail ? "animate-spin" : ""}`} />
            {isSendingEmail ? "Sending..." : "Resend Email"}
          </button>
          <button
            type="button"
            disabled={isSaving || isSendingEmail}
            onClick={() => handleSave(true)}
            className="h-10 rounded-xl border-0 px-5 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] transition-opacity hover:opacity-95 disabled:opacity-50"
            style={{
              backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
              backgroundColor: "#2B7BE8",
            }}
          >
            {isSaving ? "Saving..." : "Save & Send Email"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
