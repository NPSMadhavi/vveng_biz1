import { useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import { useAiAgentActions } from "@/hooks/useAiAgentActions";
import { apiRequest } from "@/operations-8june/lib/queryClient";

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
    <label className="mb-1.5 block text-sm font-medium text-[#475569]">
      {children} <span className="text-[#EF4444]">*</span>
    </label>
  );
}

function Explain({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex gap-2">
      <span className="mt-0.5 text-[#2563EB]">✓</span>
      <div>
        <p className="text-sm font-semibold text-[#1E3A5F]">{title}</p>
        <p className="text-sm text-[#64748B]">{text}</p>
      </div>
    </div>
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

  function onFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onChange(String(reader.result || ""));
    reader.readAsDataURL(file);
  }

  return (
    <div>
      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={onFile} />
      <button
        type="button"
        className="flex h-24 w-full items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-white px-3"
        onClick={() => inputRef.current?.click()}
      >
        {value ? (
          <img src={value} alt="Uploaded signature" className="max-h-20 max-w-full object-contain" />
        ) : (
          <span className="text-sm text-[#94A3B8]">Click to upload signature</span>
        )}
      </button>
      {value ? (
        <button type="button" className="mt-2 text-xs font-medium text-[#2563EB]" onClick={() => onChange("")}>
          Remove signature
        </button>
      ) : null}
    </div>
  );
}

export default function Ir8aEmployersPage() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { selectedCompany } = useAuth();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<EmployerForm>(() => emptyForm(null));

  const { data: employers = [], isLoading } = useQuery<Ir8aEmployer[]>({
    queryKey: ["/api/ir8a/employers"],
  });
  const workingYear = useWorkingYearBounds();
  const visibleEmployers = employers;

  useAiAgentActions({
    viewEmployer: (id) => {
      if (isLoading) return false;
      const target = employers.find((e) => e.id === id);
      if (!target) return false;
      openEdit(target);
      return true;
    },
    editEmployer: (id) => {
      if (isLoading) return false;
      const target = employers.find((e) => e.id === id);
      if (!target) return false;
      openEdit(target);
      return true;
    },
  });

  const createMutation = useMutation({
    mutationFn: async (payload: EmployerForm) => {
      const response = await apiRequest("POST", "/api/ir8a/employers", payload);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ir8a/employers"] });
      toast({ title: "Employer added" });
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
      toast({ title: "Employer updated" });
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
      toast({ title: "Employer removed" });
    },
    onError: (error: Error) => {
      toast({ title: "Could not remove employer", description: error.message, variant: "destructive" });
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
      !form.signatoryName.trim() && "Name",
      !form.designation.trim() && "Designation",
      !form.declarationDate && "Date",
      !form.signature && "Signature",
    ].filter(Boolean);
    if (missing.length) {
      toast({ title: "Fill the required fields", description: missing.join(", "), variant: "destructive" });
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

  const inputClass = "w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#111827] outline-none focus:border-[#2563EB]";

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              if (showForm) {
                closeForm();
                return;
              }
              if (window.history.length > 1) {
                window.history.back();
              } else {
                setLocation("/payroll/ir8a");
              }
            }}
            aria-label="Back"
            className="h-9 w-9 text-[#2563EB] hover:bg-[#EFF6FF] border border-[#E5E7EB] rounded-lg shadow-sm"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h1 className="text-2xl font-bold tracking-tight text-[#2563EB]">Employer's (IR8A)</h1>
        </div>
        {!showForm ? (
          <Button type="button" data-veda-action="create_employer" className="gap-2 bg-[#2563EB] hover:bg-[#1D4ED8]" onClick={openForm}>
            <Plus className="h-4 w-4" /> Create Employee
          </Button>
        ) : null}
      </div>

      {showForm ? (
        <div className="space-y-4">
          <section className="rounded-2xl border border-[#E8EEF8] bg-white p-6">
            <div className="mb-5">
              <h2 className="text-xl font-bold text-[#1E3A5F]">
                {editingId ? "Edit Employer Details" : "Employer Details"}
              </h2>
              <p className="text-sm text-[#64748B]">Provide your company details as registered with IRAS.</p>
            </div>
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <FieldLabel>Employer Name</FieldLabel>
                  <input className={inputClass} value={form.employerName} onChange={(event) => update("employerName", event.target.value)} />
                </div>
                <div>
                  <FieldLabel>UEN / Tax Reference No.</FieldLabel>
                  <input className={inputClass} value={form.uen} onChange={(event) => update("uen", event.target.value)} />
                </div>
              </div>
              <div>
                <FieldLabel>Address</FieldLabel>
                <textarea className={`${inputClass} min-h-24 resize-y`} value={form.address} onChange={(event) => update("address", event.target.value)} />
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-[#E8EEF8] bg-white p-6">
            <div className="mb-5">
              <h2 className="text-xl font-bold text-[#1E3A5F]">Employer's Declaration</h2>
              <p className="text-sm text-[#64748B]">This section is to be signed/confirmed by the employer.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <FieldLabel>Name</FieldLabel>
                <input className={inputClass} value={form.signatoryName} onChange={(event) => update("signatoryName", event.target.value)} />
              </div>
              <div>
                <FieldLabel>Date</FieldLabel>
                <input type="date" className={inputClass} value={form.declarationDate} onChange={(event) => update("declarationDate", event.target.value)} />
              </div>
              <div>
                <FieldLabel>Designation</FieldLabel>
                <input className={inputClass} value={form.designation} onChange={(event) => update("designation", event.target.value)} />
              </div>
              <div>
                <FieldLabel>Signature</FieldLabel>
                <SignatureUpload value={form.signature} onChange={(value) => update("signature", value)} />
              </div>
            </div>
          </section>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={closeForm}>Cancel</Button>
            <Button
              type="button"
              className="bg-[#2563EB] hover:bg-[#1D4ED8]"
              disabled={createMutation.isPending || updateMutation.isPending}
              onClick={save}
            >
              {editingId
                ? updateMutation.isPending
                  ? "Updating..."
                  : "Update Employer"
                : createMutation.isPending
                  ? "Saving..."
                  : "Save"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-[#F9FAFB] text-left text-xs text-[#6B7280]">
                  <th className="px-4 py-3 font-medium">Employer Name</th>
                  <th className="px-3 py-3 font-medium">UEN / Tax Reference No.</th>
                  <th className="px-3 py-3 font-medium">Address</th>
                  <th className="px-3 py-3 font-medium">Name</th>
                  <th className="px-3 py-3 font-medium">Designation</th>
                  <th className="px-3 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-[#6B7280]">Loading employers...</td>
                  </tr>
                ) : visibleEmployers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-[#6B7280]">No employers yet. Use Create Employee to create one.</td>
                  </tr>
                ) : (
                  visibleEmployers.map((employer) => (
                    <tr key={employer.id} className="border-b border-[#F3F4F6] last:border-b-0">
                      <td className="px-4 py-3 font-medium text-[#111827]">{employer.employerName}</td>
                      <td className="px-3 py-3 text-[#374151]">{employer.uen}</td>
                      <td className="max-w-[240px] px-3 py-3 text-[#374151]">{employer.address}</td>
                      <td className="px-3 py-3 text-[#374151]">{employer.signatoryName}</td>
                      <td className="px-3 py-3 text-[#374151]">{employer.designation}</td>
                      <td className="px-3 py-3 text-[#374151]">{formatDisplayDate(employer.declarationDate)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-[#2563EB] hover:bg-blue-50"
                            aria-label={`Edit ${employer.employerName}`}
                            onClick={() => openEdit(employer)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-[#DC2626] hover:bg-red-50"
                            aria-label={`Remove ${employer.employerName}`}
                            onClick={() => deleteMutation.mutate(employer.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
