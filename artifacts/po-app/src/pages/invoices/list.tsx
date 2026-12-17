import { useDocNav } from "@/lib/doc-nav";
import { useEffect, useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useListInvoices, getListInvoicesQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link, useSearch, useLocation } from "wouter";
import { filterDocsByManpowerScope, isManpowerPath } from "@/lib/doc-manpower";
import { Plus, ArrowRight, MailCheck, Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { fmtDate, cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { usePagination } from "@/hooks/use-pagination";
import { useAuth } from "@/contexts/auth-context";
import { useQueryClient } from "@tanstack/react-query";
import { useGetSettings, getGetSettingsQueryKey } from "@workspace/api-client-react";
import { useBulkPartyEmail } from "@/hooks/use-bulk-party-email";
import { BulkEmailBar, BulkSelectHeader, BulkSelectCell, ListBulkEmailDialog, markDocsSent, fetchDocJson } from "@/components/bulk-email-bar";
import { generateInvoice_PDF } from "@/lib/pdf";
import { deliveryOrderAttachmentNames, deliveryOrderPdfAttachments, deliveryOrdersForInvoice, markDeliveryOrdersSent } from "@/lib/invoice-delivery-order-email";
import { formatCurrency as formatCurrencySafe } from "@/lib/currencies";
import { isoInBounds } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementEmptyState,
} from "@/operations-8june/components/layout/ManagementPageUI";

const createButtonStyle = {
  backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
  backgroundColor: "#2B7BE8",
  borderColor: "transparent",
} as const;

function SentToCell({ emailSentTo }: { emailSentTo?: string | null }) {
  if (!emailSentTo) return <span className="text-muted-foreground">—</span>;
  const emails = emailSentTo.split(",").map(e => e.trim()).filter(Boolean);
  if (emails.length === 0) return <span className="text-muted-foreground">—</span>;
  const isExternal = emails.some((e) => /^sent to external$/i.test(e));
  if (isExternal) {
    return (
      <div className="flex items-center gap-1.5" title="Sent to External">
        <MailCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        <span className="truncate max-w-[160px] text-xs font-medium text-emerald-700">Sent to External</span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1.5" title={emails.join(", ")}>
      <MailCheck className="h-3.5 w-3.5 text-violet-500 shrink-0" />
      <span className="truncate max-w-[140px] text-xs text-muted-foreground">{emails[0]}</span>
      {emails.length > 1 && (
        <Badge variant="secondary" className="text-xs py-0 px-1 shrink-0">+{emails.length - 1}</Badge>
      )}
    </div>
  );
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

const ACTIVE_STATUSES = new Set(["confirmed", "sent", "draft", "partial"]);

export default function InvoiceList() {
  const { setLocation, href } = useDocNav();
  const [location] = useLocation();
  const manpowerScope = isManpowerPath(location);
  const searchString = useSearch();
  const [searchTerm, setSearchTerm] = useState("");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const workingYear = useWorkingYearBounds();
  const [filterYear, setFilterYear] = useState(new Date().getFullYear());
  useEffect(() => {
    if (workingYear.active) setFilterYear(workingYear.year);
  }, [workingYear.active, workingYear.year]);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const { selectedCompany } = useAuth();
  const queryClient = useQueryClient();
  const { data: settings } = useGetSettings({ query: { queryKey: getGetSettingsQueryKey() } });

  // Veda only: /invoices?status=paid — no status chips in UI
  const statusFilter = useMemo(() => {
    const params = new URLSearchParams(searchString.startsWith("?") ? searchString.slice(1) : searchString);
    return (params.get("status") || "").toLowerCase();
  }, [searchString]);

  const { data: docs = [], isLoading } = useListInvoices({
    query: { queryKey: getListInvoicesQueryKey() },
  });

  const scopedDocs = useMemo(
    () => filterDocsByManpowerScope(docs as any[], manpowerScope),
    [docs, manpowerScope],
  );

  const currentYear = Math.max(new Date().getFullYear(), workingYear.year);

  // Apply date filter using issueDate (falls back to createdAt)
  const filteredByDate = useMemo(() => {
    if (filterMode === "all") {
      return workingYear.active
        ? scopedDocs.filter((d) => isoInBounds((d as any).issueDate || d.createdAt, workingYear.from, workingYear.to))
        : scopedDocs;
    }
    if (filterMode === "custom") {
      if (!customFrom && !customTo) return scopedDocs;
      return scopedDocs.filter(d => {
        const dateStr = ((d as any).issueDate || d.createdAt || "").slice(0, 10);
        if (!dateStr) return false;
        if (customFrom && dateStr < customFrom) return false;
        if (customTo && dateStr > customTo) return false;
        return true;
      });
    }
    const qIdx = ["q1", "q2", "q3", "q4"].indexOf(filterMode);
    const months = QUARTERS[qIdx].months;
    return scopedDocs.filter(d => {
      const dateStr = (d as any).issueDate || d.createdAt;
      if (!dateStr) return false;
      const date = new Date(dateStr);
      return date.getFullYear() === filterYear && months.includes(date.getMonth());
    });
  }, [scopedDocs, filterMode, filterYear, customFrom, customTo, workingYear.active, workingYear.from, workingYear.to]);

  // Search on top of date filter
  const getPartyName = (d: (typeof scopedDocs)[number]) => d.customerName || "";
  const bulk = useBulkPartyEmail<(typeof scopedDocs)[number]>({ allDocs: scopedDocs, dateFiltered: filteredByDate, getPartyName });

  const filtered = useMemo(() =>
    filteredByDate.filter(d => {
      if (statusFilter && d.status !== statusFilter) return false;
      if (!bulk.matchesParty(d)) return false;
      const t = searchTerm.toLowerCase();
      return d.invNumber.toLowerCase().includes(t) || d.customerName.toLowerCase().includes(t);
    }), [filteredByDate, searchTerm, bulk.partyFilter, bulk.matchesParty, statusFilter]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);
  const { sendable, allSelected, someSelected } = bulk.selectionState(filtered);
  const companyName = (selectedCompany as any)?.name || "RSV Infotech";
  const selectedInvoiceKey = bulk.selectedDocs.map((doc) => doc.id).join(",");
  const { data: emailDeliveryOrders = [] } = useQuery({
    queryKey: ["invoice-email-delivery-orders", selectedCompany?.id, selectedInvoiceKey],
    enabled: bulk.emailOpen && bulk.selectedDocs.length > 0,
    queryFn: async () => {
      const found: any[] = [];
      for (const doc of bulk.selectedDocs) {
        const rows = await deliveryOrdersForInvoice({
          id: doc.id,
          invNumber: doc.invNumber,
          soId: (doc as any).soId,
        });
        for (const row of rows) {
          if (!found.some((existing) => existing.id === row.id)) found.push(row);
        }
      }
      return found;
    },
  });
  const deliveryOrderFilenames = deliveryOrderAttachmentNames(emailDeliveryOrders, bulk.selectedDocs);

  // Multi-currency stats from the currently visible list (search + customer + status + date)
  const stats = useMemo(() => {
    const byCurrency: Record<string, { total: number; outstanding: number }> = {};
    for (const d of filtered) {
      if (["cancelled", "void"].includes(d.status)) continue;
      const c = (d as any).currency || "SGD";
      if (!byCurrency[c]) byCurrency[c] = { total: 0, outstanding: 0 };
      byCurrency[c].total += Number((d as any).netTotalAmount ?? d.totalAmount);
      byCurrency[c].outstanding += Number((d as any).balance ?? 0);
    }
    return Object.entries(byCurrency).sort((a, b) => b[1].total - a[1].total);
  }, [filtered]);

  const statusCounts = useMemo(() => ({
    confirmed: filtered.filter(d => ["confirmed", "sent"].includes(d.status)).length,
    partial:   filtered.filter(d => d.status === "partial").length,
    paid:      filtered.filter(d => d.status === "paid").length,
  }), [filtered]);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "confirmed": return <Badge className="bg-emerald-600 hover:bg-emerald-700">Confirmed</Badge>;
      case "sent":      return <Badge className="bg-violet-600 hover:bg-violet-700">Sent</Badge>;
      case "draft":     return <Badge variant="secondary">Draft</Badge>;
      case "cancelled": return <Badge variant="destructive">Cancelled</Badge>;
      case "void":      return <Badge className="bg-gray-500 hover:bg-gray-600">Void</Badge>;
      case "partial":   return <Badge className="bg-amber-500 hover:bg-amber-600">Partial</Badge>;
      case "paid":      return <Badge className="bg-blue-600 hover:bg-blue-700">Paid</Badge>;
      default:          return <Badge variant="outline">{status}</Badge>;
    }
  };

  const filterPill = (active: boolean) =>
    cn(
      "rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
      active
        ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
        : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
    );

  return (
    <>
      <ManagementPageHeader
        title="Tax Invoice"
        action={
          <Link href={href("/invoices/new")}>
            <Button
              className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={createButtonStyle}
            >
              <Plus className="mr-2 h-4 w-4" />
              Create Tax Invoice
            </Button>
          </Link>
        }
      />

      {/* Filter bar */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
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
          <button type="button" onClick={() => setFilterMode("custom")} className={cn(filterPill(filterMode === "custom"), "inline-flex items-center gap-1")}>
            <Calendar className="h-3.5 w-3.5" />
            Custom
          </button>
        </div>

        {filterMode !== "all" && filterMode !== "custom" && (
          <div className="flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white px-2 py-1.5 text-sm">
            <button type="button" onClick={() => setFilterYear(y => y - 1)} className="p-0.5 text-[#64748B] hover:text-[#1E3A8A]">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="w-12 text-center font-semibold text-[#1E3A8A]">{filterYear}</span>
            <button type="button" onClick={() => setFilterYear(y => y + 1)} disabled={filterYear >= currentYear} className="p-0.5 text-[#64748B] hover:text-[#1E3A8A] disabled:opacity-30">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {filterMode === "custom" && (
          <div className="flex items-center gap-2">
            <Input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)} className="h-9 w-36 rounded-xl text-sm" />
            <span className="text-sm text-[#64748B]">to</span>
            <Input type="date" value={customTo} onChange={e => setCustomTo(e.target.value)} className="h-9 w-36 rounded-xl text-sm" />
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
      <div className="mb-4 grid gap-4 md:grid-cols-3">
        {/* Invoice Summary */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Invoice Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-end justify-between">
              <span className="text-3xl font-bold">{filtered.length}</span>
              <span className="text-sm text-muted-foreground mb-1">total invoices</span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 border-t">
              <div className="text-center">
                <div className="text-lg font-semibold text-emerald-600">{statusCounts.confirmed}</div>
                <div className="text-xs text-muted-foreground">Confirmed</div>
              </div>
              <div className="text-center border-x">
                <div className="text-lg font-semibold text-amber-500">{statusCounts.partial}</div>
                <div className="text-xs text-muted-foreground">Partial</div>
              </div>
              <div className="text-center">
                <div className="text-lg font-semibold text-blue-600">{statusCounts.paid}</div>
                <div className="text-xs text-muted-foreground">Paid</div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Total INV Amount */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total INV Amount</CardTitle>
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

        {/* Outstanding Balance */}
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

      <div className="mb-3">
        <BulkEmailBar
          searchTerm={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Search by INV Number or Customer..."
          partyLabel="Customer"
          partyFilter={bulk.partyFilter}
          partyNames={bulk.partyNames}
          onPartyChange={bulk.onPartyChange}
          selectedCount={bulk.selectedDocs.length}
          partyCount={bulk.partyGroups.length}
          selectedPartyName={bulk.partyGroups.length === 1 ? bulk.partyGroups[0].partyName : undefined}
          selectedDocs={bulk.selectedDocs}
          itemNoun="invoices"
          onClear={() => bulk.setSelectedIds(new Set())}
          onSend={() => bulk.setEmailOpen(true)}
        />
      </div>

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr>
                <BulkSelectHeader allSelected={allSelected} someSelected={someSelected} disabled={sendable.length === 0} onToggle={(checked) => bulk.toggleSelectAll(filtered, checked)} label="Select all invoices" />
                {["INV Number", "Sales Order", "Date", "Customer", "Amount", "Outstanding", "Status", "Sent To", "Actions"].map((label, index, arr) => (
                  <th
                    key={label}
                    className={cn(
                      "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
                      index === arr.length - 1 && "rounded-r-xl",
                    )}
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="border-b border-[#E8EDF5]">
                    {[...Array(10)].map((_, j) => (
                      <td key={j} className="px-4 py-3.5"><Skeleton className="h-4 w-full" /></td>
                    ))}
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-0">
                    <ManagementEmptyState
                      title={docs.length === 0 ? "No invoices yet." : "No invoices match your filters."}
                      action={searchTerm ? <Button variant="link" onClick={() => setSearchTerm("")}>Clear search</Button> : undefined}
                    />
                  </td>
                </tr>
              ) : (
                paginatedItems.map((doc) => {
                  const balance = Number((doc as any).balance ?? 0);
                  const isSettled = ["cancelled", "void", "paid"].includes(doc.status);
                  return (
                    <tr
                      key={doc.id}
                      className="cursor-pointer border-b border-[#E8EDF5] hover:bg-[#F8FAFC]"
                      onClick={() => setLocation(`/invoices/${doc.id}`)}
                    >
                      <BulkSelectCell checked={bulk.selectedIds.has(doc.id)} disabled={!bulk.isSendable(doc)} onToggle={(checked) => bulk.toggleRow(doc.id, checked)} label={`Select ${doc.invNumber}`} />
                      <td className="px-4 py-3.5 font-medium">{doc.invNumber}</td>
                      <td className="px-4 py-3.5 font-mono" onClick={(e) => e.stopPropagation()}>
                        {(doc as any).soNumber ? (
                          <button
                            type="button"
                            className="text-primary hover:underline"
                            onClick={() => {
                              if ((doc as any).soId) setLocation(`/sales-orders/${(doc as any).soId}`);
                            }}
                          >
                            {(doc as any).soNumber}
                          </button>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-medium">{fmtDate((doc as any).issueDate || doc.createdAt)}</td>
                      <td className="px-4 py-3.5 font-medium">{doc.customerName}</td>
                      <td className="px-4 py-3.5 font-medium">
                        {(() => {
                          const cur = (doc as any).currency || "SGD";
                          const cnAmt = Number((doc as any).creditNoteAmount ?? 0);
                          const netAmt = Number((doc as any).netTotalAmount ?? doc.totalAmount);
                          return cnAmt > 0 ? (
                            <div>
                              <div>{fmt(netAmt, cur)}</div>
                              <div className="text-[11px] text-muted-foreground">
                                Orig: {fmt(Number(doc.totalAmount), cur)} − CN: {fmt(cnAmt, cur)}
                              </div>
                            </div>
                          ) : (
                            fmt(Number(doc.totalAmount), cur)
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3.5 font-medium">
                        {isSettled
                          ? <span className="text-muted-foreground">—</span>
                          : <span className={balance > 0 ? "text-orange-600" : "text-emerald-600"}>{fmt(balance, (doc as any).currency || "SGD")}</span>
                        }
                      </td>
                      <td className="px-4 py-3.5">
                        {getStatusBadge(doc.status)}
                      </td>
                      <td className="px-4 py-3.5"><SentToCell emailSentTo={(doc as any).emailSentTo} /></td>
                      <td className="px-4 py-3.5">
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground">
                          <ArrowRight className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </ManagementTableCard>

      <ListBulkEmailDialog
        open={bulk.emailOpen}
        onOpenChange={bulk.setEmailOpen}
        companyName={companyName}
        partyLabel="Customer"
        docLabel="Tax Invoices"
        partyGroups={bulk.partyGroups}
        getGroupProps={(group) => ({
          contactName: group.docs.find((d: any) => d.customerContact)?.customerContact || "Sir/Madam",
          email: group.docs.find((d: any) => (d as any).customerContactEmail)?.customerContactEmail || "",
          numbers: group.docs.map((d: any) => d.invNumber),
          extraFilenames: deliveryOrderFilenames,
          generateAttachments: async () => {
            const attachments: { filename: string; content: string }[] = [];
            for (const doc of group.docs) {
              const full = await fetchDocJson("invoices", doc.id).catch(() => doc);
              const content = await generateInvoice_PDF(full, selectedCompany, settings as any, {
                returnBase64: true,
                numberLabel: "Invoice Number",
              });
              if (typeof content !== "string" || !content) throw new Error(`Could not generate PDF for ${doc.invNumber}.`);
              attachments.push({ filename: `${doc.invNumber}.pdf`, content });
              const deliveryOrders = await deliveryOrderPdfAttachments(full, selectedCompany);
              attachments.push(...deliveryOrders);
            }
            return attachments;
          },
          onSuccess: async (recipients) => {
            await markDocsSent("invoices", group.docs.map((d: any) => d.id), recipients);
            await Promise.all(group.docs.map((doc: any) =>
              markDeliveryOrdersSent({ id: doc.id, invNumber: doc.invNumber, soId: (doc as any).soId }, recipients),
            ));
            await queryClient.invalidateQueries({ queryKey: getListInvoicesQueryKey() });
          },
        })}
        onAllDone={() => bulk.setSelectedIds(new Set())}
      />
    </>
  );
}
