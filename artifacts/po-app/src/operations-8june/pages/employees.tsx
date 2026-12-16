import { useState, useEffect, Fragment, useMemo, useRef } from "react";
import { useLocation } from "wouter";
import { useAiAgentActions } from "@/hooks/useAiAgentActions";
import { registerSampleImport } from "@/lib/ai-agent-page-action";
import {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
  ManagementEmptyState,
  ManagementSearchBar,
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
  Copy,
  Check,
  ShieldCheck,
  Smartphone,
  RefreshCw,
  Mail,
  Send,
  CheckCircle2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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

  const filteredEmployees = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const filtered = employees.filter((employee) => {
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

    return [...filtered].sort((a, b) => {
      const tb = ts(b) - ts(a);
      if (tb !== 0) return tb;
      if (b.id !== a.id) return b.id - a.id;
      return naturalId(a.employeeId).localeCompare(naturalId(b.employeeId));
    });
  }, [employees, searchTerm]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filteredEmployees);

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

  // The assistant's "import sample employees" (pageAction import, source sample) loads it here.
  const loadImportFileRef = useRef(loadImportFile);
  loadImportFileRef.current = loadImportFile;
  useEffect(() => registerSampleImport(async () => {
    const rows = await loadImportFileRef.current(sampleEmployeeCsvFile());
    return { ok: rows > 0, rows, label: "sample employee CSV" };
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
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-9 gap-2 border-[#E5E7EB] bg-white px-3 text-sm text-[#374151] hover:bg-[#F9FAFB] shadow-sm"
              onClick={() => downloadEmployeeImportTemplate()}
            >
              <Download className="h-4 w-4" />
              Download Template
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="h-9 gap-2 border-[#E5E7EB] bg-white px-3 text-sm text-[#374151] hover:bg-[#F9FAFB] shadow-sm"
                  disabled={importing}
                >
                  <Upload className="h-4 w-4" />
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
                  className="h-9 gap-2 border-[#E5E7EB] bg-white px-3 text-sm text-[#374151] hover:bg-[#F9FAFB] shadow-sm"
                  disabled={filteredEmployees.length === 0}
                >
                  <Download className="h-4 w-4" />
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
              className="bg-[#2563EB] text-white shadow-sm hover:bg-[#2563EB]"
              onClick={() => setLocation("/employees/new")}
            >
              <Plus className="mr-2 h-4 w-4" /> Create Employee
            </Button>
          </div>
        }
      />

      <ManagementSearchBar
        value={searchTerm}
        onChange={setSearchTerm}
        placeholder="Search..."
      />

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
          {isLoading ? (
            <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
          ) : isError ? (
            <p className="py-16 text-center text-sm text-red-600">
              {error instanceof Error ? error.message : "Could not load employees."}
            </p>
          ) : employees.length > 0 && filteredEmployees.length > 0 ? (
            <ManagementTableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee ID</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Designation</TableHead>
                    <TableHead>Joining Date</TableHead>
                    <TableHead>Nationality</TableHead>
                    <TableHead className="w-px text-left">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedItems.map((employee) => (
                    <TableRow key={employee.id}>
                      <TableCell className="font-medium text-[#111827]">
                        <button
                          type="button"
                          onClick={() => handleViewEmployee(employee.id)}
                          className="text-left transition-colors hover:text-[#2563EB] hover:underline"
                        >
                          {employee.employeeId}
                        </button>
                      </TableCell>
                      <TableCell className="text-[#444651]">
                        <div className="flex items-center gap-2.5">
                          <div className="h-8 w-8 rounded-full border border-slate-200 bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center font-bold text-xs text-slate-500 shadow-xs">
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
                          <span className="font-medium text-[#111827]">{employee.name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-[#444651]">{employee.department}</TableCell>
                      <TableCell className="text-[#444651]">{employee.designation}</TableCell>
                      <TableCell className="whitespace-nowrap text-[#444651]">
                        {employee.joinDate
                          ? format(new Date(employee.joinDate), "MMM d, yyyy")
                          : "—"}
                      </TableCell>
                      <TableCell className="text-[#444651]">
                        {employee.nationality?.trim() || "—"}
                      </TableCell>
                      <TableCell className="w-px whitespace-nowrap">
                        <div className="flex items-center justify-start gap-2">
                          <button
                            type="button"
                            title="View employee"
                            aria-label={`View ${employee.name}`}
                            data-veda-action="view"
                            data-veda-row-id={employee.id}
                            onClick={() => handleViewEmployee(employee.id)}
                            className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-100 text-gray-600 transition-colors hover:bg-gray-200 active:scale-95"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            title="Edit employee"
                            aria-label={`Edit ${employee.name}`}
                            data-veda-action="edit"
                            data-veda-row-id={employee.id}
                            onClick={() => handleEditEmployee(employee.id)}
                            className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-50 text-[#2563EB] transition-colors hover:bg-blue-100 active:scale-95"
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            title="Attendance Login Credentials"
                            aria-label={`Credentials ${employee.name}`}
                            data-veda-action="credentials"
                            data-veda-row-id={employee.id}
                            onClick={() => handleOpenCredentials(employee)}
                            className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-50 text-amber-700 transition-colors hover:bg-amber-100 active:scale-95"
                          >
                            <KeyRound className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            title="Add document"
                            aria-label={`Document ${employee.name}`}
                            data-veda-action="document"
                            data-veda-row-id={employee.id}
                            onClick={() => handleAddDocument(employee.id)}
                            className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 transition-colors hover:bg-emerald-100 active:scale-95"
                          >
                            <FileText className="h-4 w-4" />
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
              title={searchTerm ? "No results found" : "No employees found"}
              description={
                searchTerm
                  ? "Try adjusting your search terms."
                  : "Get started by creating a new employee."
              }
              action={
                !searchTerm ? (
                  <Button
                    className="bg-[#2563EB] text-white shadow-sm hover:bg-[#2563EB]"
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

  return (
    <Dialog open={isOpen} onOpenChange={(open) => {
      if (!open) {
        onClose();
      }
    }}>
      <DialogContent className="max-w-lg p-0 overflow-hidden rounded-2xl border-0 shadow-2xl">
        <div className="bg-gradient-to-br from-blue-600 via-blue-700 to-blue-800 p-6 text-white">
          <div className="flex items-center gap-3.5">
            <div className="h-12 w-12 rounded-full bg-white/20 backdrop-blur border border-white/30 flex items-center justify-center shrink-0">
              <KeyRound className="h-6 w-6 text-white" />
            </div>
            <div>
              <h3 className="text-lg font-bold">Attendance Login Credentials</h3>
              <p className="text-xs text-blue-100">
                Credentials for BizOne Attendance Mobile Application
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-4 bg-white">
          {/* Employee Summary Card */}
          <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="h-12 w-12 rounded-full border border-slate-300 bg-white overflow-hidden shrink-0 flex items-center justify-center text-slate-500 font-bold text-sm shadow-xs">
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
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-sm text-slate-900 truncate">{employee?.name}</span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {creds?.attendanceStatus === "suspended" ? "Suspended" : "Active"}
                </span>
              </div>
              <div className="text-xs text-slate-500 font-mono mt-0.5">
                ID: {employee?.employeeId} • {employee?.department || "Department"} • {employee?.designation || "Staff"}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-blue-700 mt-1 font-medium">
                <Mail className="h-3.5 w-3.5 text-blue-500" />
                <span className="truncate">{employeeEmail || "No email provided"}</span>
              </div>
            </div>
          </div>

          {/* Attendance Username Section */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">Attendance App Username</label>
              <span className="text-[11px] text-slate-500">Unique mobile login ID</span>
            </div>
            <div className="flex items-center gap-2">
              <Input
                value={isLoading ? "Loading..." : username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter attendance username"
                className="font-mono text-xs bg-white border-slate-300 text-slate-900 font-semibold"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!username}
                onClick={() => handleCopy(username, "username", "Username")}
                className="h-9 px-3 gap-1.5 text-xs shrink-0 border-slate-300 hover:bg-slate-50 font-medium"
              >
                {copiedField === "username" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 text-slate-600" />}
                {copiedField === "username" ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>

          {/* Attendance Password Section */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">Attendance App Password</label>
              <span className="text-[11px] text-amber-700 font-medium">Auto-generated & emailed</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Input
                  type={showPassword ? "text" : "password"}
                  value={isLoading ? "Loading..." : password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="font-mono text-xs bg-amber-50/50 border-amber-300 text-slate-900 font-bold pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!password}
                onClick={() => handleCopy(password, "password", "Password")}
                className="h-9 px-3 gap-1.5 text-xs shrink-0 border-slate-300 hover:bg-slate-50 font-medium"
              >
                {copiedField === "password" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 text-slate-600" />}
                {copiedField === "password" ? "Copied" : "Copy"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleGeneratePassword}
                title="Generate new random password"
                className="h-9 px-3 gap-1.5 text-xs shrink-0 border-amber-400 text-amber-800 hover:bg-amber-50 font-medium"
              >
                <RefreshCw className="h-3.5 w-3.5 text-amber-600" />
                Generate
              </Button>
            </div>
          </div>

          {/* Email Delivery Info Box */}
          <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200 text-xs text-blue-900 space-y-1">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold">
                <Mail className="h-4 w-4 text-blue-600" />
                <span>Email Delivery: {employeeEmail || "No email configured"}</span>
              </div>
              {employeeEmail && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] bg-blue-100 text-blue-800 font-medium">
                  Auto-sent on create
                </span>
              )}
            </div>
            <p className="text-[11px] text-blue-700 leading-relaxed">
              Login credentials are automatically emailed to this address. You can update credentials or resend the email at any time.
            </p>
          </div>

          {/* Quick Copy Full Details Button */}
          <Button
            type="button"
            variant="outline"
            className="w-full gap-2 text-xs border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-medium"
            onClick={() => {
              const message = `BizOne Attendance App Login Credentials\nEmployee: ${employee?.name} (${employee?.employeeId})\nEmail: ${employeeEmail}\nUsername: ${username}\nPassword: ${password}\n\nPlease download and log in to the BizOne Attendance Mobile Application.`;
              handleCopy(message, "all", "All credentials");
            }}
          >
            {copiedField === "all" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 text-slate-600" />}
            {copiedField === "all" ? "All Credentials Copied!" : "Copy Full Details for WhatsApp / Email"}
          </Button>

          {/* Action Buttons */}
          <div className="pt-2 border-t flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="text-xs px-4"
            >
              Close
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={!employeeEmail || isSendingEmail || isSaving}
                onClick={handleSendEmail}
                className="gap-1.5 text-xs border-blue-300 text-blue-700 hover:bg-blue-50 font-medium"
              >
                <Send className={`h-3.5 w-3.5 ${isSendingEmail ? "animate-spin" : ""}`} />
                {isSendingEmail ? "Sending..." : "Resend Email"}
              </Button>
              <Button
                type="button"
                disabled={isSaving || isSendingEmail}
                onClick={() => handleSave(true)}
                className="gap-1.5 text-xs bg-blue-600 hover:bg-blue-700 text-white font-medium"
              >
                <Check className="h-3.5 w-3.5" />
                {isSaving ? "Saving..." : "Save & Send Email"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
