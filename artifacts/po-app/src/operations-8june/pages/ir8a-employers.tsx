import { useMemo, useRef, useState } from "react";
import { recordVisibleInWorkingYear } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Building2,
  ChevronDown,
  CloudUpload,
  Download,
  Edit2,
  Eye,
  PenLine,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
  ManagementEmptyState,
} from "@/operations-8june/components/layout/ManagementPageUI";
import { cn } from "@/lib/utils";
import {
  ModalCancelButton,
  ModalSaveButton,
} from "@/operations-8june/components/forms/FormModalShell";
import {
  EntityViewDialog,
  EntityViewField,
  EntityViewFieldGrid,
} from "@/operations-8june/components/ui/entity-view-dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import { useAiAgentActions } from "@/hooks/useAiAgentActions";
import { usePagination } from "@/hooks/use-pagination";
import { StringDatePicker } from "@/operations-8june/components/ui/date-picker";
import { apiRequest } from "@/operations-8june/lib/queryClient";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import "jspdf-autotable";
import { format } from "date-fns";

type Ir8aEmployer = {
  id: number;
  employerName: string;
  uen: string;
  address: string;
  signatoryName: string;
  designation: string;
  declarationDate?: string | null;
  signature?: string | null;
  createdAt?: string | null;
};

type EmployerForm = {
  employerName: string;
  uen: string;
  address: string;
  signatoryName: string;
  designation: string;
  declarationDate: string;
  signature: string;
};

function todayInput() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function formatDisplayDate(value?: string | null) {
  if (!value) return "—";
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return value;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function emptyForm(company?: { name?: string; registrationNo?: string; address?: string } | null): EmployerForm {
  return {
    employerName: company?.name?.trim() || "",
    uen: company?.registrationNo?.trim() || "",
    address: company?.address?.trim() || "",
    signatoryName: "",
    designation: "",
    declarationDate: todayInput(),
    signature: "",
  };
}

function FieldLabel({ children }: { children: string }) {
  return (
    <label className="mb-1.5 block text-[17px] font-semibold text-[#334155]">
      {children} <span className="text-[#DC2626]">*</span>
    </label>
  );
}

function SignatureUpload({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  function applyFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => onChange(String(reader.result || ""));
    reader.readAsDataURL(file);
  }

  return (
    <div className="max-w-md rounded-xl border border-[#E8EEF5] bg-white p-3">
      <div className="mb-2 flex items-start gap-2">
        <PenLine className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" strokeWidth={1.9} />
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[#0F172A]">Signature</div>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[#64748B]">
            Upload the authorized signatory signature image.
          </p>
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,image/*"
        className="hidden"
        onChange={(event) => {
          applyFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          applyFile(event.dataTransfer.files?.[0]);
        }}
        className="flex w-full flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed border-[#CBD5E1] bg-[#FAFBFC] px-2 py-2.5 text-center transition-colors hover:border-[#93C5FD] hover:bg-[#F8FBFF]"
      >
        {value ? (
          <img src={value} alt="Uploaded signature" className="max-h-10 max-w-full object-contain" />
        ) : (
          <>
            <CloudUpload className="h-4 w-4 text-[#2563EB]" strokeWidth={1.6} />
            <div className="text-[11px] text-[#475569]">
              Drag &amp; drop or{" "}
              <span className="font-semibold text-[#2563EB]">click to upload</span>
            </div>
            <div className="text-[10px] text-[#94A3B8]">PDF, JPG, PNG (max 5 MB)</div>
          </>
        )}
      </button>
      {value ? (
        <button
          type="button"
          className="mt-1.5 text-[11px] font-semibold text-[#2563EB] hover:underline"
          onClick={() => onChange("")}
        >
          Remove signature
        </button>
      ) : null}
    </div>
  );
}

export default function Ir8aEmployersPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { selectedCompany } = useAuth();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<EmployerForm>(() => emptyForm(null));
  const [searchTerm, setSearchTerm] = useState("");
  const [viewEmployer, setViewEmployer] = useState<Ir8aEmployer | null>(null);

  const { data: employers = [], isLoading } = useQuery<Ir8aEmployer[]>({
    queryKey: ["/api/ir8a/employers"],
  });
  const workingYear = useWorkingYearBounds();
  const visibleEmployers = useMemo(
    () => employers.filter((employer) => recordVisibleInWorkingYear(employer.createdAt, workingYear)),
    [employers, workingYear],
  );

  const filteredEmployers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return visibleEmployers;
    return visibleEmployers.filter((emp) =>
      [
        emp.employerName,
        emp.uen,
        emp.address,
        emp.signatoryName,
        emp.designation,
      ].some((val) => String(val || "").toLowerCase().includes(q)),
    );
  }, [visibleEmployers, searchTerm]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filteredEmployers, 10);

  const createMutation = useMutation({
    mutationFn: async (payload: EmployerForm) => {
      const response = await apiRequest("POST", "/api/ir8a/employers", payload);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ir8a/employers"] });
      toast({ title: "Employer created successfully" });
      closeForm();
    },
    onError: (error: Error) => {
      toast({ title: "Could not save employer", description: error.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: number; payload: EmployerForm }) => {
      const response = await apiRequest("PUT", `/api/ir8a/employers/${id}`, payload);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ir8a/employers"] });
      toast({ title: "Employer updated successfully" });
      closeForm();
    },
    onError: (error: Error) => {
      toast({ title: "Could not update employer", description: error.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/ir8a/employers/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ir8a/employers"] });
      toast({ title: "Employer removed successfully" });
    },
    onError: (error: Error) => {
      toast({ title: "Could not remove employer", description: error.message, variant: "destructive" });
    },
  });

  // Veda: open one employer's view or edit dialog (false = list still loading, try again).
  const employerById = (id: number) => (isLoading ? undefined : employers.find((e) => e.id === id) ?? null);
  useAiAgentActions({
    viewEmployer: (id) => {
      const employer = employerById(id);
      if (employer === undefined) return false;
      if (employer) setViewEmployer(employer);
      return true;
    },
    editEmployer: (id) => {
      const employer = employerById(id);
      if (employer === undefined) return false;
      if (employer) openEdit(employer);
      return true;
    },
  });

  function openForm() {
    setEditingId(null);
    setForm(emptyForm(selectedCompany));
    setShowForm(true);
  }

  function openEdit(employer: Ir8aEmployer) {
    setEditingId(employer.id);
    setForm({
      employerName: employer.employerName || "",
      uen: employer.uen || "",
      address: employer.address || "",
      signatoryName: employer.signatoryName || "",
      designation: employer.designation || "",
      declarationDate: employer.declarationDate
        ? employer.declarationDate.slice(0, 10)
        : todayInput(),
      signature: employer.signature || "",
    });
    setShowForm(true);
  }

  function closeForm() {
    setEditingId(null);
    setShowForm(false);
  }

  function update(field: keyof EmployerForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function save() {
    const missing = [
      !form.employerName.trim() && "Employer Name",
      !form.uen.trim() && "UEN / Tax Reference No.",
      !form.address.trim() && "Address",
      !form.signatoryName.trim() && "Signatory Name",
      !form.designation.trim() && "Designation",
      !form.declarationDate && "Declaration Date",
      !form.signature && "Signature",
    ].filter(Boolean);
    if (missing.length) {
      toast({ title: "Fill required fields", description: missing.join(", "), variant: "destructive" });
      return;
    }
    const payload = {
      ...form,
      employerName: form.employerName.trim(),
      uen: form.uen.trim(),
      address: form.address.trim(),
      signatoryName: form.signatoryName.trim(),
      designation: form.designation.trim(),
    };
    if (editingId) {
      updateMutation.mutate({ id: editingId, payload });
    } else {
      createMutation.mutate(payload);
    }
  }

  const handleExport = (formatType: "excel" | "pdf") => {
    if (filteredEmployers.length === 0) {
      toast({
        title: "No data to export",
        description: "There are no employers to export.",
        variant: "destructive",
      });
      return;
    }

    try {
      if (formatType === "excel") {
        const data = filteredEmployers.map((emp) => ({
          "Employer Name": emp.employerName || "—",
          "UEN / Tax Reference No.": emp.uen || "—",
          Address: emp.address || "—",
          "Signatory Name": emp.signatoryName || "—",
          Designation: emp.designation || "—",
          "Declaration Date": formatDisplayDate(emp.declarationDate),
        }));
        const worksheet = XLSX.utils.json_to_sheet(data);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Employers");
        XLSX.writeFile(workbook, `employers-${format(new Date(), "yyyy-MM-dd")}.xlsx`);
        toast({ title: "Export successful", description: "Downloaded as Excel." });
      } else {
        const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        doc.setFontSize(16);
        doc.setTextColor(30, 58, 138);
        doc.text("Employer Declarations (IR8A)", 14, 15);
        (doc as any).autoTable({
          startY: 22,
          head: [["Employer Name", "UEN / Tax Ref No.", "Address", "Signatory Name", "Designation", "Declaration Date"]],
          body: filteredEmployers.map((emp) => [
            emp.employerName || "—",
            emp.uen || "—",
            emp.address || "—",
            emp.signatoryName || "—",
            emp.designation || "—",
            formatDisplayDate(emp.declarationDate),
          ]),
          headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: "bold" },
          styles: { fontSize: 8, cellPadding: 2 },
        });
        doc.save(`employers-${format(new Date(), "yyyy-MM-dd")}.pdf`);
        toast({ title: "Export successful", description: "Downloaded as PDF." });
      }
    } catch {
      toast({ title: "Export failed", description: "Could not export employers.", variant: "destructive" });
    }
  };

  const fieldClass =
    "h-11 rounded-xl border-[#E2E8F0] bg-white px-3 text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25";
  const fieldGridClass = "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3";

  return (
    <>
      {showForm ? (
        <div className="space-y-6 pb-8">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <button
                type="button"
                onClick={closeForm}
                className="mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-[#1E3A8A] transition-opacity hover:opacity-75"
                aria-label="Back to Employers"
              >
                <ArrowLeft className="h-6 w-6" />
              </button>
              <div className="min-w-0">
                <h1 className="text-2xl font-bold tracking-tight text-[#1E3A8A]">
                  {editingId ? "Edit Employer" : "Create Employer"}
                </h1>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[#E4EBF7] bg-white p-6 shadow-[0_4px_16px_rgba(30,58,138,0.06)] space-y-6">
            <div className="border-b border-[#EEF2F8] pb-4">
              <h2 className="text-lg font-bold text-[#1E3A5F]">Employer Details</h2>
            </div>
            <div className={fieldGridClass}>
              <div>
                <FieldLabel>Employer Name</FieldLabel>
                <Input
                  className={fieldClass}
                  placeholder=""
                  value={form.employerName}
                  onChange={(event) => update("employerName", event.target.value)}
                />
              </div>
              <div>
                <FieldLabel>UEN / Tax Reference No.</FieldLabel>
                <Input
                  className={fieldClass}
                  placeholder=""
                  value={form.uen}
                  onChange={(event) => update("uen", event.target.value)}
                />
              </div>
              <div>
                <FieldLabel>Address</FieldLabel>
                <Input
                  className={fieldClass}
                  placeholder=""
                  value={form.address}
                  onChange={(event) => update("address", event.target.value)}
                />
              </div>
            </div>

            <div className="border-b border-[#EEF2F8] pb-4 pt-2">
              <h2 className="text-lg font-bold text-[#1E3A5F]">Employer's Declaration</h2>
            </div>
            <div className={fieldGridClass}>
              <div>
                <FieldLabel>Signatory Name</FieldLabel>
                <Input
                  className={fieldClass}
                  placeholder=""
                  value={form.signatoryName}
                  onChange={(event) => update("signatoryName", event.target.value)}
                />
              </div>
              <div>
                <FieldLabel>Designation</FieldLabel>
                <Input
                  className={fieldClass}
                  placeholder=""
                  value={form.designation}
                  onChange={(event) => update("designation", event.target.value)}
                />
              </div>
              <div>
                <FieldLabel>Declaration Date</FieldLabel>
                <StringDatePicker
                  value={form.declarationDate}
                  onChange={(val) => update("declarationDate", val || "")}
                  className={cn(fieldClass, "w-full shadow-none hover:bg-white")}
                  placeholder=""
                />
              </div>
              <div>
                <SignatureUpload value={form.signature} onChange={(value) => update("signature", value)} />
              </div>
            </div>

            <div className="flex justify-end gap-3 border-t border-[#EEF2F8] pt-6">
              <ModalCancelButton onClick={closeForm} />
              <ModalSaveButton
                type="button"
                onClick={save}
                loading={createMutation.isPending || updateMutation.isPending}
                label={editingId ? "Update Employer" : "Save Employer"}
                loadingLabel={editingId ? "Updating..." : "Saving..."}
              />
            </div>
          </div>
        </div>
      ) : (
        <>
          <ManagementPageHeader
            title="Employer's (IR8A)"
            titleClassName="!text-[32px] leading-tight !text-[#1E3A8A]"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      className="h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]"
                      disabled={filteredEmployers.length === 0}
                    >
                      <Download className="h-4 w-4 text-[#2563EB]" />
                      Export
                      <ChevronDown className="h-4 w-4 opacity-60" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-[var(--radix-dropdown-menu-trigger-width)] !min-w-[var(--radix-dropdown-menu-trigger-width)] p-0.5"
                  >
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
                  onClick={openForm}
                >
                  <Plus className="mr-2 h-4 w-4" /> Create Employer
                </Button>
              </div>
            }
          />

          <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
            <div className="flex flex-col gap-3 border-b border-[#E8EDF5] px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-sm font-semibold text-[#2563EB]">
                  <Building2 className="h-4 w-4" />
                  All Employers ({visibleEmployers.length})
                </span>
              </div>
              <div className="relative w-full min-w-[260px] max-w-md lg:w-[380px]">
                <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  placeholder="Search by name, UEN, signatory or designation..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[#E5E7EB] bg-white pl-10 pr-3 text-sm text-gray-700 shadow-none outline-none transition-all duration-200 focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>

            {isLoading ? (
              <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
            ) : visibleEmployers.length > 0 && filteredEmployers.length > 0 ? (
              <ManagementTableContainer>
                <Table className="w-full border-collapse">
                  <TableHeader>
                    <TableRow className="border-0 hover:bg-transparent">
                      {[
                        "Employer Name",
                        "UEN / Tax Reference No.",
                        "Address",
                        "Signatory Name",
                        "Designation",
                        "Declaration Date",
                        "Actions",
                      ].map((label, index, arr) => (
                        <TableHead
                          key={label}
                          className={cn(
                            "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
                            index === 0 && "rounded-l-xl",
                            index === arr.length - 1 && "rounded-r-xl w-px",
                          )}
                        >
                          {label}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedItems.map((employer) => (
                      <TableRow
                        key={employer.id}
                        className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]"
                      >
                        <TableCell className="px-4 py-3.5 text-left text-base font-semibold text-[#111827]">
                          <button
                            type="button"
                            onClick={() => setViewEmployer(employer)}
                            className="text-left transition-colors hover:text-[#2563EB] hover:underline"
                          >
                            {employer.employerName}
                          </button>
                        </TableCell>
                        <TableCell className="px-4 py-3.5 text-left text-base text-[#475569]">
                          {employer.uen || "—"}
                        </TableCell>
                        <TableCell className="max-w-[240px] truncate px-4 py-3.5 text-left text-base text-[#475569]">
                          {employer.address || "—"}
                        </TableCell>
                        <TableCell className="px-4 py-3.5 text-left text-base text-[#475569]">
                          {employer.signatoryName || "—"}
                        </TableCell>
                        <TableCell className="px-4 py-3.5 text-left text-base text-[#475569]">
                          {employer.designation || "—"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap px-4 py-3.5 text-left text-base text-[#475569]">
                          {formatDisplayDate(employer.declarationDate)}
                        </TableCell>
                        <TableCell className="w-px whitespace-nowrap px-4 py-3.5">
                          <div className="flex items-center justify-start gap-0.5">
                            <button
                              type="button"
                              title="View employer"
                              aria-label={`View ${employer.employerName}`}
                              onClick={() => setViewEmployer(employer)}
                              className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#64748B] shadow-none hover:text-[#0F172A]"
                            >
                              <Eye className="h-4 w-4" strokeWidth={1.8} />
                            </button>
                            <button
                              type="button"
                              title="Edit employer"
                              aria-label={`Edit ${employer.employerName}`}
                              onClick={() => openEdit(employer)}
                              className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#2B7BE8] shadow-none hover:text-[#1D4ED8]"
                            >
                              <Edit2 className="h-4 w-4" strokeWidth={1.8} />
                            </button>
                            <button
                              type="button"
                              title="Delete employer"
                              aria-label={`Delete ${employer.employerName}`}
                              onClick={() => deleteMutation.mutate(employer.id)}
                              className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#DC2626] shadow-none hover:text-[#B91C1C]"
                            >
                              <Trash2 className="h-4 w-4" strokeWidth={1.8} />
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
                title={searchTerm ? "No results found" : "No employers found"}
                description={
                  searchTerm
                    ? "Try adjusting your search terms."
                    : "Get started by creating a new employer declaration record."
                }
                action={
                  !searchTerm ? (
                    <Button
                      className="border-0 text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
                      style={{
                        backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                        backgroundColor: "#2B7BE8",
                        borderColor: "transparent",
                      }}
                      onClick={openForm}
                    >
                      <Plus className="mr-2 h-4 w-4" /> Add Employer
                    </Button>
                  ) : undefined
                }
              />
            )}
          </ManagementTableCard>
        </>
      )}

      {/* View Employer Dialog */}
      <EntityViewDialog
        open={viewEmployer != null}
        onOpenChange={(open) => !open && setViewEmployer(null)}
        title="Employer Details"
        onClose={() => setViewEmployer(null)}
        maxWidth="max-w-2xl"
      >
        {viewEmployer && (
          <div className="space-y-6">
            <EntityViewFieldGrid columns={2}>
              <EntityViewField label="Employer Name" value={viewEmployer.employerName || "—"} />
              <EntityViewField
                label="UEN / Tax Reference No."
                value={
                  <span className="inline-flex rounded-full bg-[#E2E8FB] px-2.5 py-1 text-[13px] font-bold text-[#1E3A8A]">
                    {viewEmployer.uen || "—"}
                  </span>
                }
              />
            </EntityViewFieldGrid>

            <EntityViewField label="Address" value={viewEmployer.address || "—"} />

            <div className="rounded-xl border border-[#EEF2F8] bg-[#F8FAFC] p-4 space-y-4">
              <h3 className="text-sm font-bold text-[#1E3A5F]">Employer's Declaration</h3>
              <EntityViewFieldGrid columns={2}>
                <EntityViewField label="Signatory Name" value={viewEmployer.signatoryName || "—"} />
                <EntityViewField label="Designation" value={viewEmployer.designation || "—"} />
                <EntityViewField label="Declaration Date" value={formatDisplayDate(viewEmployer.declarationDate)} />
              </EntityViewFieldGrid>

              {viewEmployer.signature && (
                <div>
                  <p className="mb-2 text-xs font-semibold text-[#5B6B94]">Signature</p>
                  <div className="flex h-24 max-w-xs items-center justify-center rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
                    <img
                      src={viewEmployer.signature}
                      alt="Employer Signature"
                      className="max-h-20 max-w-full object-contain"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </EntityViewDialog>
    </>
  );
}
