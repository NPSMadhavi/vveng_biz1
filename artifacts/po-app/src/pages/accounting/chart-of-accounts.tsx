import { OptionalMark } from "@/components/optional-mark";
import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import { Plus, Search, Edit2, Trash2, BookOpen, ShieldCheck, Landmark } from "lucide-react";
import { CashBankOpeningDialog } from "@/components/cash-bank-opening-dialog";
import { cn } from "@/lib/utils";
import { usePagination } from "@/hooks/use-pagination";
import { ListPagination } from "@/components/list-pagination";
import {
  ManagementTableCard,
  ManagementTableContainer,
} from "@/operations-8june/components/layout/ManagementPageUI";
import {
  acctFilterLabelClass,
  acctInputClass,
  acctPageTitleClass,
  acctPillActiveClass,
  acctPillIdleClass,
  acctTdClass,
  acctTdStrongClass,
  acctThClass,
  acctToolbarClass,
  acctTrClass,
} from "@/pages/accounting/accounting-ui";
import {
  STANDARD_ACCOUNT_TYPES,
  type CustomAccountType,
  loadCustomAccountTypes,
  saveCustomAccountTypes,
  slugifyAccountType,
  mergeAccountTypes,
} from "@/lib/account-types";

interface Account {
  id: number;
  companyId: number;
  code: string;
  name: string;
  type: string;
  subType: string;
  description: string | null;
  isActive: boolean;
  isSystem: boolean;
  createdAt: string;
}

const ACCOUNT_TYPES = STANDARD_ACCOUNT_TYPES;
type AccountType = (typeof ACCOUNT_TYPES)[number];

const coaFieldLabelClass = "text-[13px] font-semibold text-[#334155]";
const coaInputClass =
  "h-11 rounded-xl border-[#E2E8F0] bg-white px-3 text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25";
const coaModalShellClass = cn(
  "gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl",
  "shadow-[0_24px_64px_rgba(15,23,42,0.22)]",
  "[&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8",
  "[&>button]:items-center [&>button]:justify-center [&>button]:rounded-full",
  "[&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100",
  "[&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC] [&>button]:focus:ring-[#3B82F6]/30",
);

const SUB_TYPES: Record<AccountType, { value: string; label: string }[]> = {
  asset:     [{ value: "current_asset", label: "Current Asset" }, { value: "fixed_asset", label: "Fixed Asset" }],
  liability: [{ value: "current_liability", label: "Current Liability" }, { value: "long_term_liability", label: "Long-term Liability" }],
  equity:    [{ value: "share_capital", label: "Share Capital" }, { value: "retained_earnings", label: "Retained Earnings" }],
  revenue:   [{ value: "sales", label: "Sales Revenue" }, { value: "other_income", label: "Other Income" }],
  expense:   [{ value: "cost_of_sales", label: "Cost of Sales" }, { value: "operating_expense", label: "Operating Expense" }],
};

const TYPE_META: Record<AccountType, { label: string; color: string; bg: string; headerBg: string }> = {
  asset:     { label: "Assets",       color: "text-blue-700",   bg: "bg-blue-100 text-blue-700",     headerBg: "bg-blue-50 border-blue-200" },
  liability: { label: "Liabilities",  color: "text-red-700",    bg: "bg-red-100 text-red-700",       headerBg: "bg-red-50 border-red-200" },
  equity:    { label: "Equity",       color: "text-purple-700", bg: "bg-purple-100 text-purple-700", headerBg: "bg-purple-50 border-purple-200" },
  revenue:   { label: "Revenue",      color: "text-emerald-700",bg: "bg-emerald-100 text-emerald-700", headerBg: "bg-emerald-50 border-emerald-200" },
  expense:   { label: "Expenses",     color: "text-amber-700",  bg: "bg-amber-100 text-amber-700",   headerBg: "bg-amber-50 border-amber-200" },
};

const CUSTOM_TYPE_META = {
  color: "text-slate-700",
  bg: "bg-slate-100 text-slate-700",
  headerBg: "bg-slate-50 border-slate-200",
};

function getSubTypes(type: string): { value: string; label: string }[] {
  if ((ACCOUNT_TYPES as readonly string[]).includes(type)) {
    return SUB_TYPES[type as AccountType];
  }
  return [{ value: type, label: "General" }];
}

function subTypeLabel(subType: string): string {
  for (const arr of Object.values(SUB_TYPES)) {
    const found = arr.find(s => s.value === subType);
    if (found) return found.label;
  }
  return subType.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
}

async function fetchAccounts(): Promise<Account[]> {
  const res = await fetch("/api/accounts", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch chart of accounts");
  return res.json();
}

async function saveAccount(data: Partial<Account>, id?: number): Promise<Account> {
  const url = id ? `/api/accounts/${id}` : "/api/accounts";
  const res = await fetch(url, {
    method: id ? "PUT" : "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data),
  });
  if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Failed to save account"); }
  return res.json();
}

async function deleteAccount(id: number): Promise<void> {
  const res = await fetch(`/api/accounts/${id}`, { method: "DELETE", credentials: "include" });
  if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Failed to delete account"); }
}

const blankForm = (): Partial<Account> => ({
  code: "", name: "", type: "asset", subType: "current_asset", description: "", isActive: true,
});

export default function ChartOfAccounts() {
  const { canManage, selectedCompany } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [obDialogOpen, setObDialogOpen] = useState(false);
  const [filterType, setFilterType] = useState<string>("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<Partial<Account>>(blankForm());
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [customTypes, setCustomTypes] = useState<CustomAccountType[]>([]);
  const [createTypeOpen, setCreateTypeOpen] = useState(false);
  const [newTypeLabel, setNewTypeLabel] = useState("");

  const { data: accounts = [], isLoading, error } = useQuery({
    queryKey: ["accounts"],
    queryFn: fetchAccounts,
  });

  useEffect(() => {
    setCustomTypes(loadCustomAccountTypes(selectedCompany?.id));
  }, [selectedCompany?.id]);

  const availableTypes = useMemo(
    () => mergeAccountTypes(customTypes, accounts.map((a) => a.type)),
    [customTypes, accounts],
  );

  function typeMeta(type: string) {
    if ((ACCOUNT_TYPES as readonly string[]).includes(type)) {
      return TYPE_META[type as AccountType];
    }
    const custom = availableTypes.find((t) => t.value === type);
    return {
      label: custom?.label || type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      ...CUSTOM_TYPE_META,
    };
  }

  function handleCreateAccountType() {
    const label = newTypeLabel.trim();
    const value = slugifyAccountType(label);
    if (!label || !value) {
      toast({ title: "Account type name is required", variant: "destructive" });
      return;
    }
    if (availableTypes.some((t) => t.value === value)) {
      toast({ title: "That account type already exists", variant: "destructive" });
      return;
    }
    const next = [...customTypes, { value, label }];
    setCustomTypes(next);
    saveCustomAccountTypes(selectedCompany?.id, next);
    setForm((f) => ({ ...f, type: value, subType: value }));
    setNewTypeLabel("");
    setCreateTypeOpen(false);
    toast({ title: "Account type created." });
  }

  const saveMutation = useMutation({
    mutationFn: (payload: { data: Partial<Account>; id?: number }) => saveAccount(payload.data, payload.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      setDialogOpen(false);
      toast({ title: editingId ? "Account updated." : "Account created." });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
    onSettled: () => setSaving(false),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteAccount,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      toast({ title: "Account deleted." });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: number; isActive: boolean }) => saveAccount({ isActive }, id),
    onSuccess: (_, { isActive }) => {
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      toast({ title: isActive ? "Account activated." : "Account deactivated." });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  function openAdd() {
    setEditingId(null);
    setForm(blankForm());
    setDialogOpen(true);
  }

  function openEdit(acc: Account) {
    setEditingId(acc.id);
    setForm({ code: acc.code, name: acc.name, type: acc.type, subType: acc.subType, description: acc.description || "" });
    setDialogOpen(true);
  }

  async function handleSave() {
    if (!form.code?.trim() && !editingId) {
      toast({ title: "Account code is required", variant: "destructive" }); return;
    }
    if (!form.name?.trim()) {
      toast({ title: "Account name is required", variant: "destructive" }); return;
    }
    setSaving(true);
    saveMutation.mutate({ data: form, id: editingId ?? undefined });
  }

  const filtered = useMemo(() => accounts.filter(a => {
    if (!showInactive && !a.isActive) return false;
    if (filterType !== "all" && a.type !== filterType) return false;
    if (search) {
      const q = search.toLowerCase();
      return a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q);
    }
    return true;
  }), [accounts, showInactive, filterType, search]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);

  const byType = availableTypes.map(({ value: type }) => ({
    type,
    accounts: paginatedItems.filter(a => a.type === type),
  })).filter(g => g.accounts.length > 0);

  if (error) return (
    <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3 text-center">
      <BookOpen className="h-12 w-12 text-muted-foreground/40" />
      <h2 className="text-xl font-semibold">Chart of Accounts</h2>
      <p className="text-muted-foreground text-sm max-w-sm">
        {(error as any)?.message?.includes("Singapore")
          ? "Accounting features are only available for Singapore companies."
          : "Failed to load accounts. Please try again."}
      </p>
    </div>
  );

  return (
    <div className="space-y-5 animate-in fade-in duration-300 pb-20">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={acctPageTitleClass}>Chart of Accounts</h1>
        {canManage && (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              className="h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]"
              onClick={() => setObDialogOpen(true)}
            >
              <Landmark className="h-4 w-4 text-[#2563EB]" /> Opening Balances
            </Button>
            <Button
              className="h-10 gap-2 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={{
                backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                backgroundColor: "#2B7BE8",
                borderColor: "transparent",
              }}
              onClick={openAdd}
            >
              <Plus className="h-4 w-4" /> Add Account
            </Button>
          </div>
        )}
      </div>

      <CashBankOpeningDialog open={obDialogOpen} onOpenChange={setObDialogOpen} />

      <ManagementTableCard>
        <div className={acctToolbarClass}>
          <div className="flex min-w-0 flex-1 flex-wrap items-end gap-2.5">
            <div className="relative min-w-[220px] flex-1 max-w-md space-y-1">
              <label className={acctFilterLabelClass}>Search</label>
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  placeholder="Search code or name…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className={cn(acctInputClass, "pl-10")}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setFilterType("all")}
                className={filterType === "all" ? acctPillActiveClass : acctPillIdleClass}
              >
                All
              </button>
              {availableTypes.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setFilterType(t.value)}
                  className={filterType === t.value ? acctPillActiveClass : acctPillIdleClass}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {canManage && (
              <div className="ml-auto flex items-center gap-2 pb-1">
                <span className="text-sm text-[#64748B]">Show inactive</span>
                <Switch checked={showInactive} onCheckedChange={setShowInactive} />
              </div>
            )}
          </div>
        </div>

        {isLoading ? (
          <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
        ) : byType.length === 0 ? (
          <p className="py-16 text-center text-sm text-[#6B7280]">
            No accounts match your filter.
          </p>
        ) : (
          <div className="space-y-0">
          {byType.map(({ type, accounts: group }) => {
            const meta = typeMeta(type);
            return (
              <div key={type} className="border-b border-[#E8EDF5] last:border-b-0">
                <div className="flex items-center justify-between border-b border-[#E8EDF5] bg-[#F8FAFC] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-bold uppercase tracking-wider text-[#64748B]">
                      {meta.label}
                    </h2>
                    <Badge variant="secondary" className="text-xs">{group.length}</Badge>
                  </div>
                  <span className="text-xs font-semibold uppercase text-[#94A3B8]">
                    {type}
                  </span>
                </div>
                <ManagementTableContainer>
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="border-0">
                        {(["Code", "Name", "Sub-type", "Status", ...(canManage ? ["Actions"] : [])] as string[]).map((label, index, arr) => (
                          <th
                            key={label}
                            className={acctThClass({
                              first: index === 0,
                              last: index === arr.length - 1,
                              align: label === "Actions" ? "right" : "left",
                              className: label === "Sub-type" ? "hidden sm:table-cell" : label === "Status" ? "hidden md:table-cell" : undefined,
                            })}
                          >
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {group.map(acc => (
                        <tr
                          key={acc.id}
                          className={cn(acctTrClass, !acc.isActive && "opacity-50")}
                        >
                          <td className={acctTdStrongClass}>
                            {acc.code}
                          </td>
                          <td className={acctTdClass}>
                            <div className="flex items-center gap-2">
                              <span className={cn("font-semibold text-[#111827]", !acc.isActive && "line-through")}>
                                {acc.name}
                              </span>
                              {acc.isSystem && (
                                <span title="System account — cannot be deleted">
                                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                                </span>
                              )}
                            </div>
                            {acc.description && (
                              <p className="mt-0.5 text-sm text-[#94A3B8]">{acc.description}</p>
                            )}
                          </td>
                          <td className={cn(acctTdClass, "hidden sm:table-cell")}>
                            <span className="rounded-lg border border-[#E2E8F0] bg-white px-2 py-0.5 text-sm font-medium text-[#475569]">
                              {subTypeLabel(acc.subType)}
                            </span>
                          </td>
                          <td className={cn(acctTdClass, "hidden md:table-cell")}>
                            {acc.isActive
                              ? <Badge variant="outline" className="text-xs border-emerald-300 text-emerald-700 bg-emerald-50">Active</Badge>
                              : <Badge variant="secondary" className="text-xs">Inactive</Badge>
                            }
                          </td>
                          {canManage && (
                            <td className="px-4 py-3.5">
                              <div className="flex items-center justify-end gap-1">
                                <Button
                                  variant="ghost" size="sm"
                                  className="h-8 w-8 p-0 text-[#64748B] hover:text-[#0F172A]"
                                  title="Edit account"
                                  onClick={() => openEdit(acc)}
                                >
                                  <Edit2 className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost" size="sm"
                                  className={cn(
                                    "h-8 px-2 text-sm",
                                    acc.isActive
                                      ? "text-[#64748B] hover:text-orange-600"
                                      : "text-[#64748B] hover:text-emerald-600"
                                  )}
                                  title={acc.isActive ? "Deactivate" : "Activate"}
                                  onClick={() => toggleActiveMutation.mutate({ id: acc.id, isActive: !acc.isActive })}
                                >
                                  {acc.isActive ? "Deactivate" : "Activate"}
                                </Button>
                                {!acc.isSystem && (
                                  <Button
                                    variant="ghost" size="sm"
                                    className="h-8 w-8 p-0 text-[#64748B] hover:text-destructive"
                                    title="Delete account"
                                    onClick={() => setDeleteId(acc.id)}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ManagementTableContainer>
              </div>
            );
          })}
          <ListPagination page={page} totalPages={totalPages} onPageChange={setPage} />
          </div>
        )}
      </ManagementTableCard>

      {/* Add / Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className={cn(coaModalShellClass, "sm:max-w-[520px]")}>
          <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
            <div
              className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
              aria-hidden
            />
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  {editingId ? <Edit2 className="h-5 w-5" strokeWidth={2.1} /> : <Plus className="h-5 w-5" strokeWidth={2.1} />}
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                    {editingId ? "Edit Account" : "Add Account"}
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                    {editingId
                      ? "Update account details in your chart of accounts."
                      : "Create a new ledger account for your company books."}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>

          <div className="space-y-4 px-6 py-5">
            {!editingId && (
              <div className="space-y-1.5">
                <Label htmlFor="acc-code" className={coaFieldLabelClass}>
                  Account Code <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="acc-code"
                  placeholder="e.g. 1050"
                  value={form.code || ""}
                  onChange={e => setForm(f => ({ ...f, code: e.target.value }))}
                  className={coaInputClass}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="acc-name" className={coaFieldLabelClass}>
                Account Name <span className="text-red-500">*</span>
              </Label>
              <Input
                id="acc-name"
                placeholder="e.g. Cash at Bank - USD"
                value={form.name || ""}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                className={coaInputClass}
              />
            </div>
            {!editingId && (
              <div className="space-y-1.5">
                <Label className={coaFieldLabelClass}>
                  Account Type <span className="text-red-500">*</span>
                </Label>
                <Select
                  value={form.type || "asset"}
                  onValueChange={(v) => {
                    if (v === "__create_type__") {
                      setNewTypeLabel("");
                      setCreateTypeOpen(true);
                      return;
                    }
                    const firstSub = getSubTypes(v)[0]?.value || v;
                    setForm((f) => ({ ...f, type: v, subType: firstSub }));
                  }}
                >
                  <SelectTrigger className={coaInputClass}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__create_type__" className="font-medium text-[#2563EB]">
                      <span className="inline-flex items-center gap-2">
                        <Plus className="h-3.5 w-3.5" />
                        Create
                      </span>
                    </SelectItem>
                    {availableTypes.map((t) => (
                      <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label className={coaFieldLabelClass}>Sub-type</Label>
              <Select
                value={form.subType || ""}
                onValueChange={v => setForm(f => ({ ...f, subType: v }))}
              >
                <SelectTrigger className={coaInputClass}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {getSubTypes(form.type || "asset").map(s => (
                    <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="acc-desc" className={coaFieldLabelClass}>
                Description <OptionalMark />
              </Label>
              <Textarea
                id="acc-desc"
                rows={3}
                placeholder="Optional notes about this account…"
                value={form.description || ""}
                onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                className="min-h-[88px] resize-none rounded-xl border-[#E2E8F0] bg-white px-3 text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
            <button
              type="button"
              onClick={() => setDialogOpen(false)}
              className="h-10 rounded-xl border-2 border-[#CBD5E1] bg-white px-5 text-[13px] font-semibold text-[#334155] shadow-sm transition-colors hover:border-[#94A3B8] hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="h-10 rounded-xl border-0 px-5 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] transition-opacity hover:opacity-95 disabled:opacity-50"
              style={{
                backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                backgroundColor: "#2B7BE8",
              }}
            >
              {saving ? "Saving…" : editingId ? "Save Changes" : "Create Account"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Account Type */}
      <Dialog open={createTypeOpen} onOpenChange={setCreateTypeOpen}>
        <DialogContent className={cn(coaModalShellClass, "sm:max-w-[420px]")}>
          <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
            <div
              className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
              aria-hidden
            />
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <Plus className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                    Create Account Type
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                    Add a custom account type for your chart of accounts.
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>
          <div className="space-y-4 px-6 py-5">
            <div className="space-y-1.5">
              <Label className={coaFieldLabelClass}>
                Type Name <span className="text-red-500">*</span>
              </Label>
              <Input
                placeholder="e.g. Other Assets"
                value={newTypeLabel}
                onChange={(e) => setNewTypeLabel(e.target.value)}
                className={coaInputClass}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleCreateAccountType();
                  }
                }}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
            <button
              type="button"
              onClick={() => setCreateTypeOpen(false)}
              className="h-10 rounded-xl border-2 border-[#CBD5E1] bg-white px-5 text-[13px] font-semibold text-[#334155] shadow-sm transition-colors hover:border-[#94A3B8] hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCreateAccountType}
              className="h-10 rounded-xl border-0 px-5 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] transition-opacity hover:opacity-95"
              style={{
                backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                backgroundColor: "#2B7BE8",
              }}
            >
              Create
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={deleteId !== null} onOpenChange={open => { if (!open) setDeleteId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this account?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove the account. If it has any journal entries you won't be able to delete it — deactivate it instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (deleteId !== null) { deleteMutation.mutate(deleteId); setDeleteId(null); } }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
