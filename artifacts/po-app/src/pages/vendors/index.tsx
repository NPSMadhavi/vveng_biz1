import { useState, useMemo, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { AddressAutocomplete } from "@/components/address-autocomplete";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { Plus, Edit2, Trash2, MapPin, Globe, Info, ChevronsUpDown, Check, Search, Building2, ArrowLeft } from "lucide-react";
import {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
  ManagementEmptyState,
  ManagementStatusPill,
} from "@/operations-8june/components/layout/ManagementPageUI";
import { CountrySelect } from "@/operations-8june/components/forms/CountrySelect";
import { ModalCancelButton, ModalSaveButton } from "@/operations-8june/components/forms/FormModalShell";
import type { PartyUsage } from "@/lib/party-usage";
import { SingaporePhoneInput } from "@/components/singapore-phone-input";
import { formatSingaporePhoneForApi, parseSingaporePhoneDigits } from "@/lib/singapore-phone";
import { useGetSettings } from "@workspace/api-client-react";
import { useAuth } from "@/contexts/auth-context";
import { CURRENCIES } from "@/lib/currencies";
import { isInternationalParty } from "@/lib/countries";
import { usePagination } from "@/hooks/use-pagination";
import { cn } from "@/lib/utils";

interface Vendor {
  id: number;
  companyId: number;
  name: string;
  address: string | null;
  postalCode: string | null;
  country: string | null;
  contactPerson: string | null;
  contactEmail: string | null;
  phone: string | null;
  currency: string | null;
  gstRegistered: boolean;
  gstNo: string | null;
  usageType?: PartyUsage;
  isActive: boolean;
  createdAt: string;
}

const blank = (): Partial<Vendor> => ({
  name: "", address: "", postalCode: "", country: "Singapore", contactPerson: "",
  contactEmail: "", phone: "", currency: "SGD", gstRegistered: false, gstNo: "", usageType: "general", isActive: true,
});

const formLabelClass = "text-[17px] font-semibold text-[#334155]";
const fieldItemClass = "space-y-1.5";
/** Two fields per row (same idea as Customers page, forced to 2 cols). */
const fieldGridClass = "grid min-w-0 grid-cols-1 items-start gap-4 sm:grid-cols-2";
const createButtonStyle = {
  backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
  backgroundColor: "#2B7BE8",
  borderColor: "transparent",
} as const;

async function fetchVendors(): Promise<Vendor[]> {
  const res = await fetch("/api/vendors", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch vendors");
  return res.json();
}

async function saveVendor(data: Partial<Vendor>, id?: number): Promise<Vendor> {
  const url = id ? `/api/vendors/${id}` : "/api/vendors";
  const res = await fetch(url, {
    method: id ? "PUT" : "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data),
  });
  if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Failed to save"); }
  return res.json();
}

async function deleteVendor(id: number) {
  const res = await fetch(`/api/vendors/${id}`, { method: "DELETE", credentials: "include" });
  if (!res.ok) throw new Error("Failed to delete");
}

function formatAddress(vendor: Vendor): string {
  const parts = [vendor.address, vendor.postalCode].filter(Boolean);
  return parts.join(", ") || "—";
}

type StatusTab = "all" | "active" | "inactive";

export default function VendorsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusTab, setStatusTab] = useState<StatusTab>("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Vendor | null>(null);
  const [form, setForm] = useState<Partial<Vendor>>(blank());
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [currencyOpen, setCurrencyOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) setSearch(q);
  }, []);

  const { selectedCompany, canManage } = useAuth();
  const companyCountry = selectedCompany?.country ?? "";

  const { data: settings } = useGetSettings({});
  const companyGstRate = settings?.gstRate ?? 9;
  const taxLabel = (settings as any)?.taxLabel ?? "GST";

  const isInternational = isInternationalParty(form.country, companyCountry);

  const { data: vendors = [], isLoading } = useQuery({
    queryKey: ["vendors"],
    queryFn: fetchVendors,
  });

  const mutation = useMutation({
    mutationFn: (data: Partial<Vendor>) => saveVendor(data, editing?.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["vendors"] });
      setDialogOpen(false);
      toast({ title: editing ? "Updated" : "Created", description: `Vendor ${editing ? "updated" : "created"} successfully.` });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteVendor,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["vendors"] });
      setDeleteId(null);
      toast({ title: "Deleted", description: "Vendor removed." });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const openNew = () => { setEditing(null); setForm(blank()); setDialogOpen(true); };
  const openEdit = (v: Vendor) => { setEditing(v); setForm({ ...v }); setDialogOpen(true); };
  const setField = (k: keyof Vendor, val: any) => setForm(p => ({ ...p, [k]: val }));

  const mutationRef = useRef(mutation);
  mutationRef.current = mutation;
  const formRef = useRef(form);
  formRef.current = form;
  const vendorsRef = useRef(vendors);
  vendorsRef.current = vendors;

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ type?: string; mode?: string; id?: number }>).detail || {};
      if (detail.type && detail.type !== "vendor") return;
      if (detail.mode === "edit" && detail.id) {
        const v = vendorsRef.current.find((x) => x.id === detail.id);
        if (v) openEdit(v);
        else openNew();
      } else {
        openNew();
      }
    };
    const onFill = (e: Event) => {
      const fields = (e as CustomEvent<Record<string, unknown>>).detail;
      if (!fields || typeof fields !== "object") return;
      setDialogOpen(true);
      setForm((prev) => {
        const next = { ...prev };
        for (const [k, v] of Object.entries(fields)) {
          const key = (k === "vendorName" || k === "vendor_name" || k === "supplierName" ? "name" : k) as keyof Vendor;
          (next as any)[key] = v;
        }
        return next;
      });
    };
    const onAction = (e: Event) => {
      const action = (e as CustomEvent<{ action?: string }>).detail?.action;
      if (action === "save") {
        setDialogOpen(true);
        mutationRef.current.mutate(formRef.current);
      }
    };
    window.addEventListener("veda:open-directory-form", onOpen as EventListener);
    window.addEventListener("veda:fill-form", onFill as EventListener);
    window.addEventListener("veda:form-action", onAction as EventListener);
    return () => {
      window.removeEventListener("veda:open-directory-form", onOpen as EventListener);
      window.removeEventListener("veda:fill-form", onFill as EventListener);
      window.removeEventListener("veda:form-action", onAction as EventListener);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("vedaNew") === "1") {
      openNew();
      params.delete("vedaNew");
      const qs = params.toString();
      window.history.replaceState({}, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
    }
  }, []);

  const tabCounts = useMemo(() => {
    const active = vendors.filter((v) => v.isActive !== false).length;
    return {
      all: vendors.length,
      active,
      inactive: vendors.length - active,
    };
  }, [vendors]);

  const filtered = useMemo(() => vendors.filter((v) => {
    if (statusTab === "active" && v.isActive === false) return false;
    if (statusTab === "inactive" && v.isActive !== false) return false;
    const q = search.toLowerCase();
    return v.name.toLowerCase().includes(q) ||
      (v.country || "").toLowerCase().includes(q) ||
      (v.contactEmail || "").toLowerCase().includes(q) ||
      (v.postalCode || "").includes(search);
  }), [vendors, search, statusTab]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);

  useEffect(() => {
    setPage(1);
  }, [search, statusTab, setPage]);

  const effectiveGst = (v: Vendor) => {
    if (!v.gstRegistered) return "0%";
    return `${companyGstRate}%`;
  };

  const closeForm = () => {
    setDialogOpen(false);
    setEditing(null);
  };

  const handleSave = () => {
    const digits = parseSingaporePhoneDigits(form.phone || "");
    mutation.mutate({
      ...form,
      phone: digits ? formatSingaporePhoneForApi(digits) : "",
    });
  };

  const tabBtn = (active: boolean) =>
    cn(
      "inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
      active
        ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
        : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
    );

  return (
    <>
      {!dialogOpen ? (
      <>
      <ManagementPageHeader
        title="Vendors"
        action={
          <Button
            className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
            style={createButtonStyle}
            onClick={openNew}
          >
            <Plus className="mr-2 h-4 w-4" /> Create Vendor
          </Button>
        }
      />

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        <div className="flex flex-col gap-3 border-b border-[#E8EDF5] px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setStatusTab("all")} className={tabBtn(statusTab === "all")}>
              <Building2 className="h-4 w-4" />
              All Vendors ({tabCounts.all})
            </button>
            <button type="button" onClick={() => setStatusTab("active")} className={tabBtn(statusTab === "active")}>
              <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
              Active ({tabCounts.active})
            </button>
            <button type="button" onClick={() => setStatusTab("inactive")} className={tabBtn(statusTab === "inactive")}>
              <span className="h-2 w-2 rounded-full bg-[#94A3B8]" />
              Inactive ({tabCounts.inactive})
            </button>
          </div>
          <div className="relative w-full min-w-[260px] max-w-md lg:w-[380px]">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              placeholder="Search by name, country, email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 w-full rounded-xl border border-[#E5E7EB] bg-white pl-10 pr-3 text-sm text-gray-700 shadow-none outline-none transition-all duration-200 focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
            />
          </div>
        </div>

        {isLoading ? (
          <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
        ) : vendors.length > 0 && filtered.length > 0 ? (
          <ManagementTableContainer>
            <Table className="w-full border-collapse">
              <TableHeader>
                <TableRow className="border-0 hover:bg-transparent">
                  {["Name", "Country", "Currency", "Contact", taxLabel, "GST No", "Status", "Actions"].map((label, index, arr) => (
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
                {paginatedItems.map((v) => (
                  <TableRow
                    key={v.id}
                    className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]"
                  >
                    <TableCell className="px-4 py-3.5 text-left text-base font-semibold text-[#111827]">
                      <button
                        type="button"
                        onClick={() => openEdit(v)}
                        className="text-left transition-colors hover:text-[#2563EB] hover:underline"
                      >
                        {v.name}
                      </button>
                      {(v.address || v.postalCode) && (
                        <div className="mt-0.5 flex items-center gap-1 text-xs font-normal text-[#6B7280]">
                          <MapPin className="h-2.5 w-2.5 shrink-0" />
                          <span className="max-w-[200px] truncate">{formatAddress(v)}</span>
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-left text-base text-[#475569]">{v.country || "—"}</TableCell>
                    <TableCell className="px-4 py-3.5 text-left text-base text-[#475569]">
                      {v.currency
                        ? <Badge variant="outline" className="font-mono text-xs">{v.currency}</Badge>
                        : "—"}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-left text-base text-[#475569]">
                      <div className="text-sm text-[#111827]">{v.contactPerson || "—"}</div>
                      <div className="text-xs text-[#6B7280]">{v.contactEmail || ""}</div>
                    </TableCell>
                    <TableCell className="px-4 py-3.5">
                      {v.gstRegistered
                        ? <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">{effectiveGst(v)}</Badge>
                        : <Badge variant="outline">0% (N/A)</Badge>}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 font-mono text-sm text-[#475569]">{v.gstNo || "—"}</TableCell>
                    <TableCell className="px-4 py-3.5">
                      <ManagementStatusPill active={v.isActive} />
                    </TableCell>
                    <TableCell className="w-px whitespace-nowrap px-4 py-3.5">
                      <div className="flex items-center justify-start gap-0.5">
                        <button
                          type="button"
                          title="Edit vendor"
                          onClick={() => openEdit(v)}
                          className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#2B7BE8] shadow-none hover:text-[#1D4ED8]"
                        >
                          <Edit2 className="h-4 w-4" strokeWidth={1.8} />
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            title="Delete vendor"
                            onClick={() => setDeleteId(v.id)}
                            className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#EF4444] shadow-none hover:text-[#DC2626]"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.8} />
                          </button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ManagementTableContainer>
        ) : (
          <ManagementEmptyState
            title={search || statusTab !== "all" ? "No results found" : "No vendors yet"}
            description={
              search || statusTab !== "all"
                ? "Try adjusting your search or filter."
                : "Add your first vendor to start auto-filling purchase orders."
            }
            action={
              !search && statusTab === "all" ? (
                <Button
                  className="border-0 text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
                  style={createButtonStyle}
                  onClick={openNew}
                >
                  <Plus className="mr-2 h-4 w-4" /> Create Vendor
                </Button>
              ) : undefined
            }
          />
        )}
      </ManagementTableCard>
      </>
      ) : (
      <div className="mx-auto w-full max-w-4xl space-y-6 pb-8">
        <div className="flex items-start gap-3 min-w-0">
          <button
            type="button"
            onClick={closeForm}
            className="mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-[#1E3A8A] transition-opacity hover:opacity-75"
            aria-label="Back"
          >
            <ArrowLeft className="h-6 w-6" />
          </button>
          <div className="min-w-0">
            <h1 className="text-[32px] font-bold leading-tight tracking-tight text-[#1E3A8A]">
              {editing ? "Edit Vendor" : "New Vendor"}
            </h1>
          </div>
        </div>

        <div
          data-veda-form="true"
          className={cn(
            "rounded-2xl border border-[#E2E9F5] bg-white p-4 shadow-[0_4px_16px_rgba(43,123,232,0.06)] md:p-5",
            "[&_input:not([type=checkbox]):not([type=radio])]:h-11 [&_input:not([type=checkbox]):not([type=radio])]:rounded-xl [&_input:not([type=checkbox]):not([type=radio])]:border-[#D6E4F5] [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:text-[#0F172A] [&_input:not([type=checkbox]):not([type=radio])]:shadow-[0_1px_2px_rgba(43,123,232,0.08)] [&_input:not([type=checkbox]):not([type=radio])]:placeholder:text-[#94A3B8] [&_input:not([type=checkbox]):not([type=radio])]:hover:border-[#BFDBFE] [&_input:not([type=checkbox]):not([type=radio])]:focus-visible:border-[#2B7BE8] [&_input:not([type=checkbox]):not([type=radio])]:focus-visible:ring-[#2B7BE8]/25",
            "[&_textarea]:rounded-xl [&_textarea]:border-[#D6E4F5] [&_textarea]:bg-white [&_textarea]:text-[#0F172A] [&_textarea]:shadow-[0_1px_2px_rgba(43,123,232,0.08)] [&_textarea]:placeholder:text-[#94A3B8] [&_textarea]:hover:border-[#BFDBFE] [&_textarea]:focus-visible:border-[#2B7BE8] [&_textarea]:focus-visible:ring-[#2B7BE8]/25",
            "[&_[role=combobox]]:h-11 [&_[role=combobox]]:rounded-xl [&_[role=combobox]]:border-[#D6E4F5] [&_[role=combobox]]:bg-white [&_[role=combobox]]:text-[#0F172A] [&_[role=combobox]]:shadow-[0_1px_2px_rgba(43,123,232,0.08)] [&_[role=combobox]]:hover:border-[#BFDBFE]",
          )}
        >
          <div className="space-y-5">
            <div className={fieldGridClass}>
              <div className={fieldItemClass}>
                <Label className={formLabelClass}>
                  Company / Vendor Name <span className="text-[#DC2626]">*</span>
                </Label>
                <Input
                  value={form.name || ""}
                  onChange={(e) => setField("name", e.target.value)}
                  placeholder="Vendor company name"
                  autoFocus
                />
              </div>
              <div className={fieldItemClass}>
                <Label className={formLabelClass}>Country</Label>
                <CountrySelect
                  value={form.country || ""}
                  onChange={(v) => {
                    const intl = isInternationalParty(v, companyCountry);
                    setForm((p) => ({
                      ...p,
                      country: v,
                      gstRegistered: intl ? false : p.gstRegistered,
                      gstNo: intl ? "" : p.gstNo,
                    }));
                  }}
                  hideChevron
                  className="h-11 shadow-sm"
                />
              </div>

              <div className={fieldItemClass}>
                <Label className={formLabelClass}>Contact Number</Label>
                <SingaporePhoneInput
                  value={form.phone || ""}
                  onChange={(digits) => setField("phone", digits)}
                  placeholder=""
                />
              </div>
              <div className={fieldItemClass}>
                <Label className={formLabelClass}>Address</Label>
                <AddressAutocomplete
                  value={form.address || ""}
                  onChange={(v) => setField("address", v)}
                  onPostalCodeChange={(v) => setField("postalCode", v.replace(/\D/g, "").slice(0, 6))}
                  country={form.country || undefined}
                  placeholder=""
                  rows={1}
                  className="min-h-11 rounded-xl border-[#D6E4F5] bg-white shadow-[0_1px_2px_rgba(43,123,232,0.08)] hover:border-[#BFDBFE] focus-visible:border-[#2B7BE8] focus-visible:ring-[#2B7BE8]/25"
                />
              </div>

              <div className={fieldItemClass}>
                <Label className={formLabelClass}>Postal Code</Label>
                <Input
                  value={form.postalCode || ""}
                  inputMode="numeric"
                  maxLength={6}
                  onChange={(e) => setField("postalCode", e.target.value.replace(/\D/g, "").slice(0, 6))}
                />
              </div>
              <div className={fieldItemClass}>
                <Label className={formLabelClass}>Default Currency</Label>
                <Popover open={currencyOpen} onOpenChange={setCurrencyOpen} modal={false}>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      role="combobox"
                      aria-expanded={currencyOpen}
                      className="h-11 w-full justify-between rounded-xl border-[#D6E4F5] font-normal shadow-[0_1px_2px_rgba(43,123,232,0.08)]"
                    >
                      <span className={form.currency ? "text-foreground" : "text-muted-foreground"}>
                        {form.currency
                          ? CURRENCIES.find((c) => c.code === form.currency)?.label ?? form.currency
                          : "Select currency (optional)"}
                      </span>
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                    <Command>
                      <CommandInput placeholder="Search currency…" />
                      <CommandList>
                        <CommandEmpty>No currency found.</CommandEmpty>
                        <CommandGroup>
                          {CURRENCIES.map((c) => (
                            <CommandItem
                              key={c.code}
                              value={c.label}
                              onSelect={() => {
                                setField("currency", c.code);
                                setCurrencyOpen(false);
                              }}
                            >
                              <Check className={`mr-2 h-4 w-4 ${form.currency === c.code ? "opacity-100" : "opacity-0"}`} />
                              {c.label}
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>

              <div className={fieldItemClass}>
                <Label className={formLabelClass}>Contact Person</Label>
                <Input
                  value={form.contactPerson || ""}
                  onChange={(e) => setField("contactPerson", e.target.value)}
                />
              </div>
              <div className={fieldItemClass}>
                <Label className={formLabelClass}>Contact Email</Label>
                <Input
                  type="email"
                  value={form.contactEmail || ""}
                  onChange={(e) => setField("contactEmail", e.target.value)}
                />
              </div>

              {isInternational ? (
                <div className="col-span-full flex min-w-0 gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3">
                  <Globe className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
                  <div>
                    <p className="text-sm font-medium text-blue-800">International — GST N/A</p>
                    <p className="mt-1 text-xs text-blue-700">
                      {form.country} is outside {companyCountry || "your company country"} — zero-rated (0%).
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-4">
                    <div className={fieldItemClass}>
                      <Label className={formLabelClass}>Active</Label>
                      <div className="flex h-11 items-center gap-2">
                        <Switch checked={form.isActive !== false} onCheckedChange={(v) => setField("isActive", v)} />
                        <span className="text-sm text-[#94A3B8]">
                          {form.isActive !== false ? "Active" : "Inactive"}
                        </span>
                      </div>
                    </div>
                    <div className={fieldItemClass}>
                      <Label className={formLabelClass}>GST Registered</Label>
                      <div className="flex h-11 items-center gap-2">
                        <Switch
                          checked={form.gstRegistered || false}
                          onCheckedChange={(v) => setField("gstRegistered", v)}
                        />
                        <span className="whitespace-nowrap text-sm text-[#94A3B8]">
                          {form.gstRegistered ? "Enabled" : "Disabled"}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className={fieldItemClass}>
                    <Label className={formLabelClass}>GST No</Label>
                    <Input
                      value={form.gstNo || ""}
                      onChange={(e) => setField("gstNo", e.target.value)}
                      placeholder="e.g. 200812581D"
                      disabled={!form.gstRegistered}
                      className={!form.gstRegistered ? "opacity-50" : undefined}
                    />
                  </div>
                </>
              )}
            </div>

            {!form.country && (
              <div className="flex items-center gap-2 px-1 text-xs text-[#64748B]">
                <Info className="h-3.5 w-3.5 shrink-0" />
                Select a country to determine if GST applies to this vendor.
              </div>
            )}
          </div>
        </div>

        <div className={`flex w-full items-center gap-3 ${editing && canManage ? "justify-between" : "justify-end"}`}>
          {editing && canManage ? (
            <button
              type="button"
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-[#EF4444] transition-colors hover:bg-[#FEF2F2]"
              onClick={() => setDeleteId(editing.id)}
              aria-label="Delete vendor"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-3">
            <ModalCancelButton onClick={closeForm} />
            <ModalSaveButton
              type="button"
              onClick={() => {
                if (!form.name?.trim()) {
                  toast({ title: "Company / Vendor name is required", variant: "destructive" });
                  return;
                }
                handleSave();
              }}
              loading={mutation.isPending}
              label={editing ? "Save Changes" : "Save Vendor"}
              loadingLabel="Saving…"
            />
          </div>
        </div>
      </div>
      )}

      <AlertDialog open={deleteId !== null} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Vendor</AlertDialogTitle>
            <AlertDialogDescription>This will permanently remove this vendor from your directory. Documents already created will not be affected.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive hover:bg-destructive/90" onClick={() => deleteId && deleteMutation.mutate(deleteId)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
