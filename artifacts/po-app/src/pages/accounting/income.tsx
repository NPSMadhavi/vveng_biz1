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
import { Plus, Search, Eye, Pencil, TrendingUp, Receipt, Percent } from "lucide-react";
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

interface IncomeRecord {
  id: number;
  companyId: number;
  incomeDate: string;
  payerName: string;
  description: string;
  category: string;
  amount: string;
  gstAmount: string;
  gstTreatment: string;
  currency: string;
  paymentMethod: string | null;
  status: string;
  reference: string | null;
  createdAt: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  rental_income:    "Rental Income",
  interest_income:  "Interest Income",
  dividend_income:  "Dividend Income",
  grant_subsidy:    "Government Grant / Subsidy",
  commission_income:"Commission Income",
  service_fee:      "Service Fee (Non-trade)",
  royalty_income:   "Royalty Income",
  gain_on_disposal: "Gain on Disposal of Asset",
  forex_gain:       "Foreign Exchange Gain",
  other_income:     "Other Income",
};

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

function fmtMoney(currency: string, amount: string) {
  return `${currency} ${parseFloat(amount).toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function fetchIncome(): Promise<IncomeRecord[]> {
  const res = await fetch("/api/income", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch income records");
  return res.json();
}

async function deleteIncome(id: number): Promise<void> {
  const res = await fetch(`/api/income/${id}`, { method: "DELETE", credentials: "include" });
  if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Failed to delete"); }
}

export default function IncomeList() {
  const [, setLocation] = useLocation();
  const { canManage } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const { data: records = [], isLoading, error } = useQuery({
    queryKey: ["income"],
    queryFn: fetchIncome,
    refetchOnMount: "always",
  });

  const deleteMutation = useMutation({
    mutationFn: deleteIncome,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["income"] });
      toast({ title: "Income record deleted." });
      setDeleteId(null);
    },
    onError: (e: Error) => toast({ title: e.message, variant: "destructive" }),
  });

  const workingYear = useWorkingYearBounds();
  const filtered = useMemo(() => records.filter(r => {
    if (workingYear.active && !isoInBounds(r.incomeDate || r.createdAt, workingYear.from, workingYear.to)) return false;
    if (statusFilter !== "all" && r.status !== statusFilter) return false;
    if (categoryFilter !== "all" && r.category !== categoryFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return r.payerName.toLowerCase().includes(q) || r.description.toLowerCase().includes(q);
    }
    return true;
  }), [records, statusFilter, categoryFilter, search, workingYear.active, workingYear.from, workingYear.to]);

  const ledgerOptions = useMemo(() => {
    const seen = new Set<string>();
    const opts: { value: string; label: string }[] = [];
    for (const r of records) {
      if (!r.category || seen.has(r.category)) continue;
      seen.add(r.category);
      opts.push({ value: r.category, label: CATEGORY_LABELS[r.category] ?? r.category });
    }
    return opts.sort((a, b) => a.label.localeCompare(b.label));
  }, [records]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);

  const totalAmount = filtered.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
  const totalGst    = filtered.reduce((s, r) => s + (parseFloat(r.gstAmount) || 0), 0);
  const totalStdRated = filtered.filter(r => r.gstTreatment === "standard_rated").reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);

  const statusBadge = (status: string) => {
    if (status === "confirmed") return <Badge className="bg-green-100 text-green-700 border-0">Confirmed</Badge>;
    if (status === "void")      return <Badge className="bg-red-100 text-red-700 border-0">Void</Badge>;
    return <Badge variant="outline">Draft</Badge>;
  };

  const th = cn(inventoryThClass, "h-14 text-[17px]");

  return (
    <div className="space-y-6">
      <ManagementPageHeader
        title="Income"
        action={
          <Button
            className={cn(inventoryCreateButtonClass, "h-12 px-5 text-[15px]")}
            style={inventoryCreateButtonStyle}
            onClick={() => setLocation("/accounting/income/new")}
          >
            <Plus className="mr-2 h-5 w-5" /> New Income Entry
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <InventoryKpiCard
          label="Total Income"
          value={`SGD ${totalAmount.toLocaleString("en-SG", { minimumFractionDigits: 2 })}`}
          icon={TrendingUp}
          tone="green"
          hint={`${filtered.length} records`}
        />
        <InventoryKpiCard
          label="GST Output (Box 6)"
          value={`SGD ${totalGst.toLocaleString("en-SG", { minimumFractionDigits: 2 })}`}
          icon={Percent}
          tone="blue"
          hint="Output tax collected"
        />
        <InventoryKpiCard
          label="Standard-Rated (Box 1)"
          value={`SGD ${totalStdRated.toLocaleString("en-SG", { minimumFractionDigits: 2 })}`}
          icon={Receipt}
          tone="orange"
          hint="Feeds GST F5 Box 1"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-md">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <Input
            placeholder="Search payer or description…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-12 rounded-xl border-[#E2E8F0] bg-white pl-10 text-[15px] placeholder:text-[#94A3B8] focus-visible:border-[#2B7BE8] focus-visible:ring-[#2B7BE8]/25"
          />
        </div>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className={cn(inventorySelectTriggerClass, "h-12 w-[240px] text-[15px]")}>
            <SelectValue placeholder="All Ledgers" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Ledgers</SelectItem>
            {ledgerOptions.map((o) => (
              <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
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
            <SelectItem value="void">Void</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        {isLoading ? (
          <p className="py-16 text-center text-[15px] text-[#6B7280]">Loading…</p>
        ) : error ? (
          <p className="py-16 text-center text-[15px] text-destructive">Failed to load income records.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse text-[15px]">
              <thead>
                <tr className="border-0">
                  <th className={cn(th, "rounded-l-xl")}>Date</th>
                  <th className={th}>Payer</th>
                  <th className={th}>Description</th>
                  <th className={th}>Ledger</th>
                  <th className={th}>GST Treatment</th>
                  <th className={cn(th, "text-right")}>Amount (Net)</th>
                  <th className={cn(th, "text-right")}>GST</th>
                  <th className={th}>Status</th>
                  <th className={cn(th, "rounded-r-xl text-right")}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-16 text-center text-[15px] text-[#6B7280]">
                      No income records found.
                    </td>
                  </tr>
                ) : (
                  paginatedItems.map((r) => (
                    <tr key={r.id} className={cn(inventoryTrClass, "last:border-0")}>
                      <td className="whitespace-nowrap px-4 py-4 text-[#475569]">{fmtDate(r.incomeDate)}</td>
                      <td className="px-4 py-4 font-semibold text-[#111827]">{r.payerName}</td>
                      <td className="max-w-[220px] truncate px-4 py-4 text-[#64748B]">{r.description}</td>
                      <td className="px-4 py-4 text-[#475569]">{CATEGORY_LABELS[r.category] ?? r.category}</td>
                      <td className="px-4 py-4">
                        <span className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${GST_COLORS[r.gstTreatment] ?? ""}`}>
                          {GST_LABELS[r.gstTreatment] ?? r.gstTreatment}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-right font-mono tabular-nums text-[#111827]">{fmtMoney(r.currency, r.amount)}</td>
                      <td className="px-4 py-4 text-right font-mono tabular-nums text-[#64748B]">{fmtMoney(r.currency, r.gstAmount)}</td>
                      <td className="px-4 py-4">{statusBadge(r.status)}</td>
                      <td className="px-4 py-4">
                        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                          <Button type="button" variant="ghost" size="icon" className="h-9 w-9 text-[#2B7BE8]" title="View" onClick={() => setLocation(`/accounting/income/${r.id}`)}>
                            <Eye className="h-4 w-4" />
                          </Button>
                          {(r.status === "draft" || canManage) && r.status !== "void" && (
                            <Button type="button" variant="ghost" size="icon" className="h-9 w-9 text-[#2B7BE8]" title="Edit" onClick={() => setLocation(`/accounting/income/${r.id}/edit`)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </ManagementTableCard>

      <AlertDialog open={deleteId !== null} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete income record?</AlertDialogTitle>
            <AlertDialogDescription>This action cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteId && deleteMutation.mutate(deleteId)}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
