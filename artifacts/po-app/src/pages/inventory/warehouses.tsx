import { useEffect, useState, useMemo } from "react";
import { useSearch } from "wouter";
import { inventoryApi } from "@/lib/inventory-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Plus, Pencil, Trash2, Search, Warehouse } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  InventoryPageHeader,
  InventoryStatusBadge,
  ManagementTableCard,
  inventoryCreateButtonClass,
  inventoryCreateButtonStyle,
  inventoryFieldClass,
  inventoryThClass,
  inventoryTrClass,
} from "./inventory-page-ui";
import { usePagination } from "@/hooks/use-pagination";
import { cn } from "@/lib/utils";
import { CountrySelect } from "@/operations-8june/components/forms/CountrySelect";
import { SingaporePhoneInput } from "@/components/singapore-phone-input";
import {
  formatSingaporePhoneForApi,
  parseSingaporePhoneDigits,
} from "@/lib/singapore-phone";

const EMPTY = {
  code: "",
  name: "",
  address: "",
  city: "",
  state: "",
  pinCode: "",
  country: "Singapore",
  contactPerson: "",
  contactNumber: "",
  email: "",
  salesPerson: "",
  isActive: true,
  description: "",
  remarks: "",
};

const whFieldLabelClass = "text-[17px] font-semibold text-[#334155]";
const whInputClass =
  "h-11 rounded-xl border-[#E2E8F0] bg-white px-3 text-[15px] text-[#0F172A] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25";
const whModalShellClass = cn(
  "gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl",
  "shadow-[0_24px_64px_rgba(15,23,42,0.22)]",
  "max-h-[90vh] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
  "[&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8",
  "[&>button]:items-center [&>button]:justify-center [&>button]:rounded-full",
  "[&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100",
  "[&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC] [&>button]:focus:ring-[#3B82F6]/30",
);

export default function WarehousesPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const query = useSearch();
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editRow, setEditRow] = useState<any>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    setLoadError("");
    try {
      const warehouses = await inventoryApi.getWarehouses(search || undefined);
      if (!Array.isArray(warehouses)) throw new Error("The warehouse list returned an unexpected response.");
      setRows(warehouses.filter((row) => row && typeof row === "object"));
    } catch (e: any) {
      setLoadError(e.message || "The warehouse list could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function openCreate() {
    setEditRow(null);
    setForm({ ...EMPTY });
    setDialogOpen(true);
  }

  useEffect(() => {
    if (new URLSearchParams(query).get("vedaNew") === "1") openCreate();
  }, [query]);

  function openEdit(row: any) {
    setEditRow(row);
    setForm({
      code: row.code || "",
      name: row.name || "",
      address: row.address || "",
      city: row.city || "",
      state: row.state || "",
      pinCode: row.pinCode || "",
      country: row.country || "Singapore",
      contactPerson: row.contactPerson || "",
      contactNumber: parseSingaporePhoneDigits(row.contactNumber || ""),
      email: row.email || "",
      salesPerson: row.salesPerson || "",
      isActive: row.isActive ?? true,
      description: row.description || "",
      remarks: row.remarks || "",
    });
    setDialogOpen(true);
  }

  function updateField<K extends keyof typeof EMPTY>(key: K, value: (typeof EMPTY)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSave() {
    if (
      !form.code.trim() ||
      !form.name.trim() ||
      !form.address.trim() ||
      !form.city.trim() ||
      !form.pinCode.trim() ||
      !form.country.trim()
    ) {
      toast({
        title: "Missing required fields",
        description: "Warehouse code, name, address, city, postal code and country are required.",
        variant: "destructive",
      });
      return;
    }
    if (!/^\d{6}$/.test(form.pinCode.trim())) {
      toast({
        title: "Invalid postal code",
        description: "Postal code must be 6 digits.",
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      const phoneDigits = parseSingaporePhoneDigits(form.contactNumber || "");
      const payload = {
        ...form,
        contactNumber: phoneDigits ? formatSingaporePhoneForApi(phoneDigits) : "",
      };
      if (editRow) await inventoryApi.updateWarehouse(editRow.id, payload);
      else await inventoryApi.createWarehouse(payload);
      toast({
        title: editRow ? "Warehouse updated" : "Warehouse created",
        description: "Warehouse saved successfully.",
      });
      setDialogOpen(false);
      load();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteId) return;
    try {
      await inventoryApi.deleteWarehouse(deleteId);
      toast({ title: "Deleted", description: "Warehouse deleted." });
      setDeleteId(null);
      load();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    }
  }

  const filtered = useMemo(() => rows.filter((r) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      [r.code, r.name, r.city].some((value) => String(value ?? "").toLowerCase().includes(q))
    );
  }), [rows, search]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);

  return (
    <div className="space-y-6 pb-8">
      <InventoryPageHeader
        title="Warehouses"
        action={
          <Button
            className={cn("gap-2", inventoryCreateButtonClass)}
            style={inventoryCreateButtonStyle}
            onClick={openCreate}
          >
            <Plus className="h-4 w-4" /> Create Warehouse
          </Button>
        }
      />

      <div className="mb-4 rounded-xl border border-[#E8EDF5] bg-white p-4 shadow-sm">
        <div className="relative max-w-sm">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <Input
            placeholder="Search warehouses..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={cn("pl-10", inventoryFieldClass)}
          />
        </div>
      </div>

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        {loading ? (
          <p className="px-5 py-16 text-center text-sm text-[#6B7280]">Loading...</p>
        ) : loadError ? (
          <div role="alert" className="space-y-2 px-5 py-8">
            <p>{loadError}</p>
            <Button variant="outline" onClick={load}>Try again</Button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-[#6B7280]">
            <Warehouse className="mx-auto mb-3 h-10 w-10 opacity-40" />
            <p>No warehouses found.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-0">
                  <th className={cn(inventoryThClass, "rounded-l-xl")}>Code</th>
                  <th className={inventoryThClass}>Name</th>
                  <th className={inventoryThClass}>City</th>
                  <th className={inventoryThClass}>Contact</th>
                  <th className={inventoryThClass}>Contact Number</th>
                  <th className={inventoryThClass}>Status</th>
                  <th className={cn(inventoryThClass, "rounded-r-xl")}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map((r) => (
                  <tr key={r.id} className={inventoryTrClass}>
                    <td className="px-4 py-3.5 font-mono text-[#111827]">
                      {r.code}
                      {r.isDefault ? (
                        <Badge className="ml-2" variant="secondary">
                          Default
                        </Badge>
                      ) : null}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-[#111827]">{r.name}</td>
                    <td className="px-4 py-3.5 text-[#475569]">{r.city || "-"}</td>
                    <td className="px-4 py-3.5 text-[#475569]">{r.contactPerson || "-"}</td>
                    <td className="px-4 py-3.5 text-[#475569]">{r.contactNumber || "-"}</td>
                    <td className="px-4 py-3.5">
                      <InventoryStatusBadge status={r.isActive ? "active" : "inactive"} />
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex gap-1">
                        <Button size="icon" variant="ghost" aria-label={`Edit warehouse ${r.name || r.code}`} onClick={() => openEdit(r)}>
                          <Pencil className="h-4 w-4 text-[#2B7BE8]" />
                        </Button>
                        <Button size="icon" variant="ghost" aria-label={`Delete warehouse ${r.name || r.code}`} onClick={() => setDeleteId(r.id)}>
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ManagementTableCard>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className={cn(whModalShellClass, "flex flex-col overflow-hidden sm:max-w-[560px]")}>
          <div className="relative shrink-0 overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-3.5 pt-4">
            <div
              className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
              aria-hidden
            />
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <Warehouse className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[21px] font-bold tracking-tight text-[#0F172A]">
                    {editRow ? "Edit Warehouse" : "New Warehouse"}
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-[14px] text-[#64748B]">
                    {editRow
                      ? "Update warehouse details in your system"
                      : "Add a new warehouse to your system"}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>

          <div className="space-y-3 px-6 py-3.5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className={whFieldLabelClass}>
                  Warehouse Code <span className="text-[#EF4444]">*</span>
                </Label>
                <Input
                  value={form.code}
                  onChange={(e) => updateField("code", e.target.value)}
                  placeholder="Enter warehouse code"
                  autoFocus
                  className={whInputClass}
                />
              </div>
              <div className="space-y-1.5">
                <Label className={whFieldLabelClass}>
                  Warehouse Name <span className="text-[#EF4444]">*</span>
                </Label>
                <Input
                  value={form.name}
                  onChange={(e) => updateField("name", e.target.value)}
                  placeholder="Enter warehouse name"
                  className={whInputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className={whFieldLabelClass}>
                  City <span className="text-[#EF4444]">*</span>
                </Label>
                <Input
                  value={form.city}
                  onChange={(e) => updateField("city", e.target.value)}
                  placeholder="Enter city"
                  className={whInputClass}
                />
              </div>
              <div className="space-y-1.5">
                <Label className={whFieldLabelClass}>
                  Postal Code <span className="text-[#EF4444]">*</span>
                </Label>
                <Input
                  inputMode="numeric"
                  maxLength={6}
                  value={form.pinCode}
                  onChange={(e) => updateField("pinCode", e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="Enter postal code"
                  className={whInputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className={whFieldLabelClass}>
                  Country <span className="text-[#EF4444]">*</span>
                </Label>
                <CountrySelect
                  value={form.country}
                  onChange={(v) => updateField("country", v)}
                  singleChevron
                  className={cn(whInputClass, "focus:ring-0")}
                />
              </div>
              <div className="space-y-1.5">
                <Label className={whFieldLabelClass}>
                  Status <span className="text-[#EF4444]">*</span>
                </Label>
                <Select
                  value={form.isActive ? "active" : "inactive"}
                  onValueChange={(v) => updateField("isActive", v === "active")}
                >
                  <SelectTrigger className={cn(whInputClass, "focus:ring-0")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className={whFieldLabelClass}>Contact Person</Label>
                <Input
                  value={form.contactPerson}
                  onChange={(e) => updateField("contactPerson", e.target.value)}
                  placeholder="Enter contact person"
                  className={whInputClass}
                />
              </div>
              <div className="space-y-1.5">
                <Label className={whFieldLabelClass}>Contact Number</Label>
                <SingaporePhoneInput
                  value={form.contactNumber}
                  onChange={(digits) => updateField("contactNumber", digits)}
                  placeholder="Enter contact number"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className={whFieldLabelClass}>
                Address <span className="text-[#EF4444]">*</span>
              </Label>
              <Textarea
                rows={3}
                value={form.address}
                onChange={(e) => updateField("address", e.target.value)}
                placeholder="Enter address"
                className="min-h-[84px] resize-y rounded-xl border-[#E2E8F0] px-3 py-2.5 text-[15px] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25"
              />
            </div>

            <div className="space-y-1.5">
              <Label className={whFieldLabelClass}>Description</Label>
              <Textarea
                rows={3}
                value={form.description}
                onChange={(e) => updateField("description", e.target.value)}
                placeholder="Enter notes (optional)"
                className="min-h-[84px] resize-y rounded-xl border-[#E2E8F0] px-3 py-2.5 text-[15px] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25"
              />
            </div>
          </div>

          <DialogFooter className="flex shrink-0 flex-row items-center justify-end gap-3 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-3 sm:justify-end sm:space-x-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
              className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 text-[17px] font-semibold text-[#334155] hover:bg-[#F8FAFC]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              className={cn(inventoryCreateButtonClass, "px-5")}
              style={inventoryCreateButtonStyle}
              onClick={handleSave}
              disabled={saving}
            >
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteId != null} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete warehouse?</AlertDialogTitle>
            <AlertDialogDescription>Only empty warehouses can be deleted.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-600 text-white hover:bg-red-700">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
