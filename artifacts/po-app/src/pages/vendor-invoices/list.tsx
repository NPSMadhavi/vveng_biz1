import { useDocNav } from "@/lib/doc-nav";
import { useEffect, useState, useMemo } from "react";
import { isoInBounds } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useLocation } from "wouter";
import { filterDocsByManpowerScope, isManpowerPath } from "@/lib/doc-manpower";

import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, ArrowUpRight, Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { cn, fmtDate } from "@/lib/utils";
import { useAuth } from "@/contexts/auth-context";
import { usePagination } from "@/hooks/use-pagination";
import { useBulkPartyEmail } from "@/hooks/use-bulk-party-email";
import { BulkEmailBar, BulkSelectHeader, BulkSelectCell, ListBulkEmailDialog, fetchDocJson } from "@/components/bulk-email-bar";
import { generateVendorInvoice_PDF } from "@/lib/pdf";
import { formatCurrency as formatCurrencySafe } from "@/lib/currencies";
import {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
  ManagementEmptyState,
} from "@/operations-8june/components/layout/ManagementPageUI";

const createButtonStyle = {
  backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
  backgroundColor: "#2B7BE8",
  borderColor: "transparent",
} as const;

function statusBadge(status: string) {
  switch (status) {
    case "paid": return <Badge className="bg-emerald-600 hover:bg-emerald-700">Paid</Badge>;
    case "partial": return <Badge className="bg-amber-500 hover:bg-amber-600 text-white">Partial</Badge>;
    case "draft": return <Badge variant="secondary">Draft</Badge>;
    default: return <Badge variant="outline" className="text-orange-600 border-orange-300">Pending</Badge>;
  }
}

function fmt(amount: number, currency = "SGD") {
  return formatCurrencySafe(amount, currency);
}

const QUARTERS = [
  { label: "Q1", months: [0, 1, 2] },
  { label: "Q2", months: [3, 4, 5] },
  { label: "Q3", months: [6, 7, 8] },
  { label: "Q4", months: [9, 10, 11] },
];

type FilterMode = "all" | "q1" | "q2" | "q3" | "q4" | "custom";

export default function VendorInvoiceList() {
  const { setLocation } = useDocNav();
  const [location] = useLocation();
  const manpowerScope = isManpowerPath(location);
  const { selectedCompany } = useAuth();
  const [search, setSearch] = useState("");

  // Filter state
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const workingYear = useWorkingYearBounds();
  const [filterYear, setFilterYear] = useState(new Date().getFullYear());
  useEffect(() => {
    if (workingYear.active) setFilterYear(workingYear.year);
  }, [workingYear.active, workingYear.year]);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");

  const { data: pis = [], isLoading } = useQuery<any[]>({
    queryKey: ["vendor-invoices", selectedCompany?.id],
    queryFn: async () => {
      const res = await fetch("/api/vendor-invoices", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load vendor invoices");
      return res.json();
    },
  });

  const scopedPis = useMemo(
    () => filterDocsByManpowerScope(pis, manpowerScope),
    [pis, manpowerScope],
  );

  // Apply date filter
  const filteredByDate = useMemo(() => {
    if (filterMode === "all") {
      return workingYear.active ? scopedPis.filter((pi) => isoInBounds(pi.piDate, workingYear.from, workingYear.to)) : scopedPis;
    }
    if (filterMode === "custom") {
      if (!customFrom && !customTo) return scopedPis;
      return scopedPis.filter(pi => {
        if (!pi.piDate) return false;
        const d = pi.piDate.slice(0, 10);
        if (customFrom && d < customFrom) return false;
        if (customTo && d > customTo) return false;
        return true;
      });
    }
    const qIdx = ["q1", "q2", "q3", "q4"].indexOf(filterMode);
    const months = QUARTERS[qIdx].months;
    return scopedPis.filter(pi => {
      if (!pi.piDate) return false;
      const d = new Date(pi.piDate);
      return d.getFullYear() === filterYear && months.includes(d.getMonth());
    });
  }, [scopedPis, filterMode, filterYear, customFrom, customTo, workingYear.active, workingYear.from, workingYear.to]);

  const getPartyName = (d: any) => d.vendorName || "";
  const bulk = useBulkPartyEmail<any>({ allDocs: scopedPis, dateFiltered: filteredByDate, getPartyName });

  const filtered = useMemo(() =>
    filteredByDate.filter(pi => {
      if (!bulk.matchesParty(pi)) return false;
      const t = search.toLowerCase();
      return pi.piNumber.toLowerCase().includes(t) ||
        pi.vendorName.toLowerCase().includes(t) ||
        (pi.poNumbers || "").toLowerCase().includes(t);
    }), [filteredByDate, search, bulk.partyFilter, bulk.matchesParty]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);
  const { sendable, allSelected, someSelected } = bulk.selectionState(filtered);
  const companyName = (selectedCompany as any)?.name || "RSV Infotech";

  // Multi-currency stats from the currently visible list (search + vendor + date)
  const stats = useMemo(() => {
    const byCurrency: Record<string, { total: number; outstanding: number; count: number }> = {};
    for (const pi of filtered) {
      const c = pi.currency || "SGD";
      if (!byCurrency[c]) byCurrency[c] = { total: 0, outstanding: 0, count: 0 };
      byCurrency[c].total += pi.totalAmount;
      byCurrency[c].outstanding += pi.balance;
      byCurrency[c].count += 1;
    }
    return Object.entries(byCurrency).sort((a, b) => b[1].total - a[1].total);
  }, [filtered]);

  const statusCounts = useMemo(() => ({
    pending: filtered.filter(p => p.status === "pending").length,
    partial: filtered.filter(p => p.status === "partial").length,
    paid: filtered.filter(p => p.status === "paid").length,
  }), [filtered]);

  const currentYear = Math.max(new Date().getFullYear(), workingYear.year);

  const filterPill = (active: boolean) =>
    cn(
      "inline-flex items-center gap-1 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
      active
        ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
        : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
    );

  const thClass = (isLast = false) =>
    cn(
      "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
      isLast && "rounded-r-xl",
    );

  return (
    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <ManagementPageHeader
        title="Vendor Invoices"
        action={
          <Button
            onClick={() => setLocation("/vendor-invoices/new")}
            className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
            style={createButtonStyle}
          >
            <Plus className="mr-2 h-4 w-4" /> Create Vendor Invoice
          </Button>
        }
      />

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setFilterMode("all")} className={filterPill(filterMode === "all")}>
          {workingYear.active ? workingYear.label : "All Time"}
        </button>
        {QUARTERS.map((q) => {
          const key = q.label.toLowerCase() as FilterMode;
          return (
            <button key={key} type="button" onClick={() => setFilterMode(key)} className={filterPill(filterMode === key)}>
              {q.label}
            </button>
          );
        })}
        <button type="button" onClick={() => setFilterMode("custom")} className={filterPill(filterMode === "custom")}>
          <Calendar className="h-3.5 w-3.5" /> Custom
        </button>

        {filterMode !== "all" && filterMode !== "custom" && (
          <div className="flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white px-2 py-1.5 text-sm">
            <button type="button" onClick={() => setFilterYear((y) => y - 1)} className="p-0.5 text-[#64748B] hover:text-[#1E3A8A]">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="w-12 text-center font-semibold text-[#1E3A8A]">{filterYear}</span>
            <button type="button" onClick={() => setFilterYear((y) => y + 1)} disabled={filterYear >= currentYear} className="p-0.5 text-[#64748B] hover:text-[#1E3A8A] disabled:opacity-30">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {filterMode === "custom" && (
          <div className="flex items-center gap-2">
            <Input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="h-10 w-36 rounded-xl text-sm" />
            <span className="text-sm text-[#64748B]">to</span>
            <Input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="h-10 w-36 rounded-xl text-sm" />
          </div>
        )}

        {filterMode !== "all" && (
          <span className="ml-1 text-xs text-[#64748B]">
            {filteredByDate.length} invoice{filteredByDate.length !== 1 ? "s" : ""}
            {filterMode !== "custom" ? ` in ${filterMode.toUpperCase()} ${filterYear}` : ""}
          </span>
        )}
      </div>

      {/* Dashboard cards */}
      <div className="grid gap-4 md:grid-cols-3">
        {/* Status summary */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Invoice Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-end justify-between">
              <span className="text-3xl font-bold">{filtered.length}</span>
              <span className="text-sm text-muted-foreground mb-1">total PIs</span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 border-t">
              <div className="text-center">
                <div className="text-lg font-semibold text-orange-600">{statusCounts.pending}</div>
                <div className="text-xs text-muted-foreground">Pending</div>
              </div>
              <div className="text-center border-x">
                <div className="text-lg font-semibold text-amber-500">{statusCounts.partial}</div>
                <div className="text-xs text-muted-foreground">Partial</div>
              </div>
              <div className="text-center">
                <div className="text-lg font-semibold text-emerald-600">{statusCounts.paid}</div>
                <div className="text-xs text-muted-foreground">Paid</div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Total PI Amount by currency */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total PI Amount</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-8 w-32" />
            ) : stats.length === 0 ? (
              <p className="text-muted-foreground text-sm">No invoices</p>
            ) : (
              <div className="space-y-1.5">
                {stats.map(([currency, s]) => (
                  <div key={currency} className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground bg-muted px-1.5 py-0.5 rounded">{currency}</span>
                    <span className="font-semibold text-base font-mono">{fmt(s.total, currency)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Outstanding Balance by currency */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Outstanding Balance</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-8 w-32" />
            ) : stats.length === 0 ? (
              <p className="text-muted-foreground text-sm">No invoices</p>
            ) : (
              <div className="space-y-1.5">
                {stats.map(([currency, s]) => (
                  <div key={currency} className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground bg-muted px-1.5 py-0.5 rounded">{currency}</span>
                    <span className={`font-semibold text-base font-mono ${s.outstanding > 0 ? "text-orange-600" : "text-emerald-600"}`}>
                      {fmt(s.outstanding, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <BulkEmailBar
        searchTerm={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by PI number, vendor or PO..."
        partyLabel="Vendor"
        partyFilter={bulk.partyFilter}
        partyNames={bulk.partyNames}
        onPartyChange={bulk.onPartyChange}
        selectedCount={bulk.selectedDocs.length}
          partyCount={bulk.partyGroups.length}
        selectedPartyName={bulk.partyGroups.length === 1 ? bulk.partyGroups[0].partyName : undefined}
        selectedDocs={bulk.selectedDocs}
        itemNoun="vendor invoices"
        onClear={() => bulk.setSelectedIds(new Set())}
        onSend={() => bulk.setEmailOpen(true)}
      />

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        {isLoading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : filtered.length === 0 ? (
          <ManagementEmptyState
            title={pis.length === 0 ? "No vendor invoices yet" : "No invoices match your filters"}
            description={pis.length === 0 ? "Record a vendor PI to start tracking payments" : "Try adjusting the date range or search"}
          />
        ) : (
          <ManagementTableContainer>
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-0 hover:bg-transparent">
                  <BulkSelectHeader allSelected={allSelected} someSelected={someSelected} disabled={sendable.length === 0} onToggle={(checked) => bulk.toggleSelectAll(filtered, checked)} label="Select all vendor invoices" />
                  <th className={thClass()}>Vendor PI #</th>
                  <th className={thClass()}>Vendor</th>
                  <th className={thClass()}>Linked PO(s)</th>
                  <th className={thClass()}>PI Date</th>
                  <th className={cn(thClass(), "text-right")}>PI Amount</th>
                  <th className={cn(thClass(), "text-right")}>Paid</th>
                  <th className={cn(thClass(), "text-right")}>Balance</th>
                  <th className={thClass()}>Payment Plan</th>
                  <th className={thClass()}>Status</th>
                  <th className={thClass(true)}></th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map((pi: any) => (
                  <tr
                    key={pi.id}
                    className="cursor-pointer border-b border-[#E8EDF5] hover:bg-[#F8FAFC]"
                    onClick={() => setLocation(`/vendor-invoices/${pi.id}`)}
                  >
                    <BulkSelectCell checked={bulk.selectedIds.has(pi.id)} disabled={!bulk.isSendable(pi)} onToggle={(checked) => bulk.toggleRow(pi.id, checked)} label={`Select ${pi.piNumber}`} />
                    <td className="px-4 py-3.5 font-mono font-medium">{pi.piNumber}</td>
                    <td className="px-4 py-3.5">{pi.vendorName}</td>
                    <td className="px-4 py-3.5 text-muted-foreground">{pi.poNumbers || "—"}</td>
                    <td className="px-4 py-3.5 font-medium">{pi.piDate ? fmtDate(pi.piDate) : "—"}</td>
                    <td className="px-4 py-3.5 text-right font-medium">{fmt(pi.totalAmount, pi.currency)}</td>
                    <td className="px-4 py-3.5 text-right text-emerald-600">{fmt(pi.paidAmount, pi.currency)}</td>
                    <td className="px-4 py-3.5 text-right font-medium text-orange-600">{fmt(pi.balance, pi.currency)}</td>
                    <td className="px-4 py-3.5 text-xs">
                      <div>{pi.plannedPaymentDate ? `Planned: ${fmtDate(pi.plannedPaymentDate)}` : "Not planned"}</div>
                      <div className="text-muted-foreground">Due: {pi.dueDate ? fmtDate(pi.dueDate) : "—"}</div>
                    </td>
                    <td className="px-4 py-3.5">{statusBadge(pi.status)}</td>
                    <td className="px-4 py-3.5">
                      <Button
                        variant="ghost" size="icon" className="h-7 w-7"
                        onClick={(e) => { e.stopPropagation(); setLocation(`/vendor-invoices/${pi.id}`); }}
                      >
                        <ArrowUpRight className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ManagementTableContainer>
        )}
      </ManagementTableCard>

      <ListBulkEmailDialog
        open={bulk.emailOpen}
        onOpenChange={bulk.setEmailOpen}
        companyName={companyName}
        partyLabel="Vendor"
        docLabel="Vendor Invoices"
        partyGroups={bulk.partyGroups}
        getGroupProps={(group) => ({
          contactName: group.docs.find((d: any) => d.vendorContact)?.vendorContact || "Sir/Madam",
          email: group.docs.map((d: any) => d.vendorEmail || d.vendorContactEmail).find(Boolean) || "",
          numbers: group.docs.map((d: any) => d.piNumber),
          generateAttachments: async () => {
            const attachments: { filename: string; content: string }[] = [];
            for (const doc of group.docs) {
              const full = await fetchDocJson("vendor-invoices", doc.id).catch(() => doc);
              const content = await generateVendorInvoice_PDF(full, selectedCompany, { returnBase64: true });
              if (typeof content !== "string" || !content) throw new Error(`Could not generate PDF for ${doc.piNumber}.`);
              attachments.push({ filename: `${doc.piNumber}.pdf`, content });
            }
            return attachments;
          },
          onSuccess: async () => {},
        })}
        onAllDone={() => bulk.setSelectedIds(new Set())}
      />
    </div>
  );
}
