import { useState, useMemo } from "react";
import { isoInBounds } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import { Plus, Search, Eye, Pencil, ReceiptText, Percent, Wallet } from "lucide-react";
import { cn, fmtDate } from "@/lib/utils";
import { usePagination } from "@/hooks/use-pagination";
import {
  ManagementPageHeader,
  ManagementTableCard,
  inventoryCreateButtonClass,
  inventoryCreateButtonStyle,
  inventorySelectTriggerClass,
  inventoryThClass,
  inventoryTrClass,
  InventoryKpiCard,
} from "@/pages/inventory/inventory-page-ui";

interface Expense {
  id: number;
  companyId: number;
  expenseDate: string;
  vendorName: string;
  description: string;
  category: string;
  accountId?: number | null;
  amount: string;
  gstTreatment?: string;
  gstAmount: string;
  gstClaimable: boolean;
  isDeductible: boolean;
  deductiblePct: number;
  currency: string;
  paymentMethod: string | null;
  status: string;
  createdBy: number;
  createdAt: string;
}

interface Account {
  id: number;
  code: string;
  name: string;
  isActive: boolean;
}

const GST_LABELS: Record<string, string> = {
  none: "None",
  standard_rated: "Standard-Rated (9%)",
  zero_rated:     "Zero-Rated (0%)",
  exempt:         "Exempt",
  out_of_scope:   "Out of Scope",
};

const GST_COLORS: Record<string, string> = {
  standard_rated: "bg-blue-100 text-blue-700",
  zero_rated:     "bg-cyan-100 text-cyan-700",
  exempt:         "bg-gray-100 text-gray-600",
  out_of_scope:   "bg-orange-100 text-orange-700",
};

const LEGACY_CATEGORY_LABELS: Record<string, string> = {
  staff_costs: "Staff Costs",
  rental: "Rental",
  professional_fees: "Professional Fees",
  advertising: "Advertising & Marketing",
  office_supplies: "Office Supplies",
  utilities: "Utilities",
  travel: "Travel & Transport",
  entertainment: "Entertainment (S14C)",
  motor_vehicle_private: "Motor Vehicle (Private)",
  motor_vehicle_commercial: "Motor Vehicle (Commercial)",
  training: "Training & Development",
  insurance: "Insurance",
  bank_charges: "Bank Charges",
  other: "Other Expenses",
};

async function fetchExpenses(): Promise<Expense[]> {
  const res = await fetch("/api/expenses", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch expenses");
  return res.json();
}

async function fetchAccounts(): Promise<Account[]> {
  const res = await fetch("/api/accounts", { credentials: "include" });
  if (!res.ok) return [];
  return res.json();
}

async function deleteExpense(id: number): Promise<void> {
  const res = await fetch(`/api/expenses/${id}`, { method: "DELETE", credentials: "include" });
  if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Failed to delete"); }
}

function fmtMoney(currency: string, amount: string) {
  return `${currency} ${parseFloat(amount).toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function ExpensesList() {
  const [, setLocation] = useLocation();
  const { canManage } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [ledgerFilter, setLedgerFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const { data: expenses = [], isLoading, error } = useQuery({
    queryKey: ["expenses"],
    queryFn: fetchExpenses,
    refetchOnMount: "always",
  });

  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: fetchAccounts,
  });

  const accountById = useMemo(() => {
    const map = new Map<number, Account>();
    for (const a of accounts) map.set(a.id, a);
    return map;
  }, [accounts]);

  const accountByCode = useMemo(() => {
    const map = new Map<string, Account>();
    for (const a of accounts) map.set(a.code, a);
    return map;
  }, [accounts]);

  function ledgerLabel(exp: Expense) {
    if (exp.accountId && accountById.has(exp.accountId)) {
      const a = accountById.get(exp.accountId)!;
      return `${a.code} — ${a.name}`;
    }
    if (exp.category && accountByCode.has(exp.category)) {
      const a = accountByCode.get(exp.category)!;
      return `${a.code} — ${a.name}`;
    }
    return LEGACY_CATEGORY_LABELS[exp.category] ?? exp.category;
  }

  const deleteMutation = useMutation({
    mutationFn: deleteExpense,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["expenses"] });
      toast({ title: "Expense deleted." });
      setDeleteId(null);
    },
    onError: (e: Error) => toast({ title: e.message, variant: "destructive" }),
  });

  const workingYear = useWorkingYearBounds();
  const filtered = useMemo(() => expenses.filter(e => {
    if (workingYear.active && !isoInBounds(e.expenseDate || e.createdAt, workingYear.from, workingYear.to)) return false;
    if (statusFilter !== "all" && e.status !== statusFilter) return false;
    if (ledgerFilter !== "all") {
      const id = Number(ledgerFilter);
      if (e.accountId !== id && accountByCode.get(e.category)?.id !== id) return false;
    }
    if (search) {
      const q = search.toLowerCase();
      return e.vendorName.toLowerCase().includes(q) || e.description.toLowerCase().includes(q) || ledgerLabel(e).toLowerCase().includes(q);
    }
    return true;
  }), [expenses, statusFilter, ledgerFilter, search, accountById, accountByCode, workingYear.active, workingYear.from, workingYear.to]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);

  const totalAmount = filtered.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
  const totalGst = filtered.reduce((s, e) => s + (parseFloat(e.gstAmount) || 0), 0);
  const totalDeductible = filtered.reduce((s, e) => {
    const net = (parseFloat(e.amount) || 0) - (parseFloat(e.gstAmount) || 0);
    return s + (e.isDeductible ? net * e.deductiblePct / 100 : 0);
  }, 0);

  const th = cn(inventoryThClass, "h-14 text-[17px]");

  return (
    <div className="space-y-6">
      <ManagementPageHeader
        title="Expenses"
        action={
          <Button
            className={cn(inventoryCreateButtonClass, "h-12 px-5 text-[15px]")}
            style={inventoryCreateButtonStyle}
            onClick={() => setLocation("/accounting/expenses/new")}
          >
            <Plus className="mr-2 h-5 w-5" /> New Expense
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <InventoryKpiCard
          label="Total Expenses"
          value={`SGD ${totalAmount.toLocaleString("en-SG", { minimumFractionDigits: 2 })}`}
          icon={ReceiptText}
          tone="orange"
          hint={`${filtered.length} records`}
        />
        <InventoryKpiCard
          label="GST Claimable"
          value={`SGD ${totalGst.toLocaleString("en-SG", { minimumFractionDigits: 2 })}`}
          icon={Percent}
          tone="blue"
          hint="Input tax recoverable"
        />
        <InventoryKpiCard
          label="Tax Deductible Amount"
          value={`SGD ${totalDeductible.toLocaleString("en-SG", { minimumFractionDigits: 2 })}`}
          icon={Wallet}
          tone="green"
          hint="IRAS allowable deduction"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-md">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <Input
            placeholder="Search vendor or description…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-12 rounded-xl border-[#E2E8F0] bg-white pl-10 text-[15px] placeholder:text-[#94A3B8] focus-visible:border-[#2B7BE8] focus-visible:ring-[#2B7BE8]/25"
          />
        </div>
        <Select value={ledgerFilter} onValueChange={setLedgerFilter}>
          <SelectTrigger className={cn(inventorySelectTriggerClass, "h-12 w-[260px] text-[15px]")}>
            <SelectValue placeholder="All Categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Ledgers</SelectItem>
            {accounts.filter((a) => a.isActive).map((a) => (
              <SelectItem key={a.id} value={String(a.id)}>{a.code} — {a.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className={cn(inventorySelectTriggerClass, "h-12 w-[160px] text-[15px]")}>
            <SelectValue placeholder="All Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="draft">Draft</SelectItem>
            <SelectItem value="confirmed">Confirmed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        {isLoading ? (
          <p className="py-16 text-center text-[15px] text-[#6B7280]">Loading…</p>
        ) : error ? (
          <p className="py-16 text-center text-[15px] text-destructive">Failed to load expenses.</p>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <ReceiptText className="mx-auto mb-2 h-10 w-10 text-[#94A3B8] opacity-50" />
            <p className="text-[15px] text-[#6B7280]">No expenses found.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse text-[15px]">
              <thead>
                <tr className="border-0">
                  <th className={cn(th, "rounded-l-xl")}>Date</th>
                  <th className={th}>Vendor / Payee</th>
                  <th className={th}>Ledger</th>
                  <th className={cn(th, "text-right")}>Amount</th>
                  <th className={th}>GST Treatment</th>
                  <th className={cn(th, "text-right")}>GST</th>
                  <th className={cn(th, "text-center")}>Deductible</th>
                  <th className={cn(th, "text-center")}>Status</th>
                  <th className={cn(th, "rounded-r-xl text-right")}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map((exp) => (
                  <tr
                    key={exp.id}
                    className={cn(inventoryTrClass, "cursor-pointer last:border-0")}
                    onClick={() => setLocation(`/accounting/expenses/${exp.id}`)}
                  >
                    <td className="px-4 py-4 text-[#475569]">{fmtDate(exp.expenseDate)}</td>
                    <td className="px-4 py-4">
                      <div className="font-semibold text-[#111827]">{exp.vendorName}</div>
                      <div className="mt-0.5 max-w-[220px] truncate text-xs text-[#6B7280]">{exp.description}</div>
                    </td>
                    <td className="px-4 py-4">
                      <Badge variant="outline" className="text-xs">{ledgerLabel(exp)}</Badge>
                    </td>
                    <td className="px-4 py-4 text-right font-mono text-[#111827]">{fmtMoney(exp.currency, exp.amount)}</td>
                    <td className="px-4 py-4">
                      <span className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${GST_COLORS[exp.gstTreatment ?? "standard_rated"] ?? ""}`}>
                        {GST_LABELS[exp.gstTreatment ?? "standard_rated"] ?? exp.gstTreatment}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-right font-mono text-[#2563EB]">
                      {parseFloat(exp.gstAmount) > 0 ? fmtMoney(exp.currency, exp.gstAmount) : <span className="text-[#94A3B8]">—</span>}
                    </td>
                    <td className="px-4 py-4 text-center">
                      {exp.isDeductible ? (
                        <Badge className="bg-green-100 text-xs text-green-800 hover:bg-green-100">
                          {exp.deductiblePct === 100 ? "100%" : `${exp.deductiblePct}%`}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="border-red-300 text-xs text-red-600">Non-deductible</Badge>
                      )}
                    </td>
                    <td className="px-4 py-4 text-center">
                      {exp.status === "confirmed" ? (
                        <Badge className="bg-emerald-100 text-xs text-emerald-800 hover:bg-emerald-100">Confirmed</Badge>
                      ) : (
                        <Badge variant="outline" className="text-xs text-[#64748B]">Draft</Badge>
                      )}
                    </td>
                    <td className="px-4 py-4 text-right">
                      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                        <Button size="icon" variant="ghost" className="h-9 w-9 text-[#2B7BE8]" title="View" onClick={() => setLocation(`/accounting/expenses/${exp.id}`)}>
                          <Eye className="h-4 w-4" />
                        </Button>
                        {canManage && (
                          <Button size="icon" variant="ghost" className="h-9 w-9 text-[#2B7BE8]" title="Edit" onClick={() => setLocation(`/accounting/expenses/${exp.id}`)}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ManagementTableCard>

      <AlertDialog open={deleteId !== null} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete expense?</AlertDialogTitle>
            <AlertDialogDescription>This action cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteId && deleteMutation.mutate(deleteId)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
