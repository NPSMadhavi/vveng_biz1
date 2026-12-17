import { useDocNav } from "@/lib/doc-nav";
import { useEffect, useState, useMemo } from "react";
import { isoInBounds } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useListPurchaseOrders, getListPurchaseOrdersQueryKey, type PurchaseOrder } from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Link, useSearch, useLocation } from "wouter";
import { filterDocsByManpowerScope, isManpowerPath } from "@/lib/doc-manpower";
import { Search, Plus, ArrowRight, MailCheck, Calendar, ChevronLeft, ChevronRight, Mail } from "lucide-react";
import { cn, fmtDate } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/auth-context";
import { usePagination } from "@/hooks/use-pagination";
import { EmailSendDialog } from "@/components/email-send-dialog";
import { generatePO_PDF } from "@/lib/pdf";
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

const QUARTERS = [
  { label: "Q1", months: [0,1,2] }, { label: "Q2", months: [3,4,5] },
  { label: "Q3", months: [6,7,8] }, { label: "Q4", months: [9,10,11] },
];
type FilterMode = "all"|"q1"|"q2"|"q3"|"q4"|"custom";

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
      {emails.length > 1 && <Badge variant="secondary" className="text-xs py-0 px-1 shrink-0">+{emails.length - 1}</Badge>}
    </div>
  );
}

function piStatusBadge(status: string) {
  switch (status) {
    case "paid":    return <Badge className="bg-emerald-600 hover:bg-emerald-700 text-xs py-0 px-1.5">Paid</Badge>;
    case "partial": return <Badge className="bg-amber-500 hover:bg-amber-600 text-white text-xs py-0 px-1.5">Partial</Badge>;
    default:        return <Badge variant="outline" className="text-orange-600 border-orange-300 text-xs py-0 px-1.5">Pending</Badge>;
  }
}

function isSendable(po: PurchaseOrder) {
  return po.status !== "cancelled";
}

export default function PurchaseOrderList() {
  const { setLocation, href } = useDocNav();
  const [location] = useLocation();
  const manpowerScope = isManpowerPath(location);
  const searchString = useSearch();
  const [searchTerm, setSearchTerm] = useState("");
  const [vendorFilter, setVendorFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [emailOpen, setEmailOpen] = useState(false);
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
  const currentYear = Math.max(new Date().getFullYear(), workingYear.year);

  // Veda only: /purchase-orders?status=confirmed (no status chips in UI)
  const statusFilter = useMemo(() => {
    const params = new URLSearchParams(searchString.startsWith("?") ? searchString.slice(1) : searchString);
    return (params.get("status") || "").toLowerCase();
  }, [searchString]);

  const clearListFilters = () => {
    setSearchTerm("");
    setVendorFilter("all");
    setLocation("/purchase-orders");
  };

  const { data: pos, isLoading } = useListPurchaseOrders({
    query: {
      queryKey: getListPurchaseOrdersQueryKey(),
      refetchOnMount: "always",
    },
  });

  const { data: vendorInvoices = [] } = useQuery<any[]>({
    queryKey: ["vendor-invoices", selectedCompany?.id],
    queryFn: async () => {
      const res = await fetch("/api/vendor-invoices", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const pisByPoId = vendorInvoices.reduce((acc: Record<number, any[]>, pi: any) => {
    for (const poId of (pi.poIds || [])) {
      if (!acc[poId]) acc[poId] = [];
      acc[poId].push(pi);
    }
    return acc;
  }, {});

  const scopedPos = useMemo(
    () => filterDocsByManpowerScope(pos as any[] | undefined, manpowerScope),
    [pos, manpowerScope],
  );

  const vendorNames = useMemo(() => {
    const names = new Set(scopedPos.map(p => (p.vendorName || "").trim()).filter(Boolean));
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [scopedPos]);

  const filteredByDate = useMemo(() => {
    const all = scopedPos;
    if (filterMode === "all") {
      return workingYear.active ? all.filter((d) => isoInBounds((d as any).issueDate || d.createdAt, workingYear.from, workingYear.to)) : all;
    }
    if (filterMode === "custom") {
      if (!customFrom && !customTo) return all;
      return all.filter(d => {
        const s = (d.createdAt || "").slice(0, 10);
        if (customFrom && s < customFrom) return false;
        if (customTo && s > customTo) return false;
        return true;
      });
    }
    const qIdx = ["q1","q2","q3","q4"].indexOf(filterMode);
    const months = QUARTERS[qIdx].months;
    return all.filter(d => {
      if (!d.createdAt) return false;
      const dt = new Date(d.createdAt);
      return dt.getFullYear() === filterYear && months.includes(dt.getMonth());
    });
  }, [scopedPos, filterMode, filterYear, customFrom, customTo, workingYear.active, workingYear.from, workingYear.to]);

  const filteredPOs = useMemo(() => filteredByDate.filter(po => {
    if (statusFilter && po.status !== statusFilter) return false;
    if (vendorFilter !== "all" && po.vendorName !== vendorFilter) return false;
    const term = searchTerm.toLowerCase();
    if (!term) return true;
    return po.poNumber.toLowerCase().includes(term) || po.vendorName.toLowerCase().includes(term);
  }), [filteredByDate, searchTerm, vendorFilter, statusFilter]);

  const sendableFiltered = useMemo(
    () => filteredPOs.filter(isSendable),
    [filteredPOs],
  );

  const onVendorChange = (value: string) => {
    setVendorFilter(value);
    if (value === "all") {
      setSelectedIds(new Set());
      return;
    }
    setSelectedIds(new Set(
      filteredByDate.filter(p => p.vendorName === value && isSendable(p)).map(p => p.id)
    ));
  };

  const { page, setPage, totalPages, paginatedItems } = usePagination(filteredPOs);

  const selectedPOs = useMemo(
    () => (pos ?? []).filter(p => selectedIds.has(p.id) && isSendable(p)),
    [pos, selectedIds],
  );

  const allFilteredSelected = sendableFiltered.length > 0 && sendableFiltered.every(p => selectedIds.has(p.id));
  const someFilteredSelected = sendableFiltered.some(p => selectedIds.has(p.id));

  const toggleSelectAll = (checked: boolean | "indeterminate") => {
    if (checked) {
      setSelectedIds(new Set(sendableFiltered.map(p => p.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const toggleRow = (id: number, checked: boolean | "indeterminate") => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const companyName = (selectedCompany as any)?.name || "RSV Infotech";
  const vendorLabel = vendorFilter !== "all" ? vendorFilter : (selectedPOs[0]?.vendorName || "vendor");
  const vendorEmail = selectedPOs.find(p => (p as any).vendorContactEmail)?.vendorContactEmail || "";
  const vendorContact = selectedPOs.find(p => p.vendorContact)?.vendorContact || "Sir/Madam";
  const poNumbers = selectedPOs.map(p => p.poNumber);
  const emailSubject = `Purchase Orders for ${vendorLabel} (${selectedPOs.length}) | ${companyName}`;
  const emailBody = `Dear ${vendorContact},\n\nPlease find attached ${selectedPOs.length} Purchase Order${selectedPOs.length === 1 ? "" : "s"} for ${vendorLabel}:\n${poNumbers.map(n => `• ${n}`).join("\n")}\n\nKindly acknowledge receipt and confirm acceptance.\n\nThank you.`;

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "confirmed": return <Badge variant="default" className="bg-emerald-600 hover:bg-emerald-700">Confirmed</Badge>;
      case "sent":      return <Badge className="bg-violet-600 hover:bg-violet-700">Sent</Badge>;
      case "draft":     return <Badge variant="secondary">Draft</Badge>;
      case "cancelled": return <Badge variant="destructive">Cancelled</Badge>;
      default:          return <Badge variant="outline">{status}</Badge>;
    }
  };

  const filterPill = (active: boolean) =>
    cn(
      "inline-flex items-center gap-1 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
      active
        ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
        : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
    );

  const thClass = (isFirst = false, isLast = false) =>
    cn(
      "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
      isFirst && "rounded-l-xl",
      isLast && "rounded-r-xl",
    );

  return (
    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <ManagementPageHeader
        title="Purchase Orders"
        action={
          <Link href={href("/purchase-orders/new")}>
            <Button
              className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={createButtonStyle}
            >
              <Plus className="mr-2 h-4 w-4" /> Create Purchase Order
            </Button>
          </Link>
        }
      />

      {/* Quarter filter */}
      <div className="flex flex-wrap items-center gap-2">
        {(["all", "q1", "q2", "q3", "q4"] as FilterMode[]).map((m) => (
          <button key={m} type="button" onClick={() => setFilterMode(m)} className={filterPill(filterMode === m)}>
            {m === "all" ? (workingYear.active ? workingYear.label : "All Time") : m.toUpperCase()}
          </button>
        ))}
        <button type="button" onClick={() => setFilterMode("custom")} className={filterPill(filterMode === "custom")}>
          <Calendar className="h-3.5 w-3.5" /> Custom
        </button>
        {filterMode !== "all" && filterMode !== "custom" && (
          <div className="flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white px-2 py-1.5 text-sm">
            <button type="button" onClick={() => setFilterYear((y) => y - 1)} className="p-0.5 text-[#64748B] hover:text-[#1E3A8A]"><ChevronLeft className="h-4 w-4" /></button>
            <span className="w-12 text-center font-semibold text-[#1E3A8A]">{filterYear}</span>
            <button type="button" onClick={() => setFilterYear((y) => y + 1)} disabled={filterYear >= currentYear} className="p-0.5 text-[#64748B] hover:text-[#1E3A8A] disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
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
            {filteredByDate.length} order{filteredByDate.length !== 1 ? "s" : ""}
            {filterMode !== "custom" ? ` in ${filterMode.toUpperCase()} ${filterYear}` : ""}
          </span>
        )}
      </div>

      <Card className="flex flex-col flex-wrap gap-3 rounded-xl border border-[#E8EDF5] p-4 shadow-sm sm:flex-row sm:items-center">
        <div className="relative max-w-md flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by PO Number or Vendor..."
            className="h-10 rounded-xl pl-9"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <Select value={vendorFilter} onValueChange={onVendorChange}>
          <SelectTrigger className="h-10 w-full rounded-xl sm:w-[220px]">
            <SelectValue placeholder="Vendor filter" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All vendors</SelectItem>
            {vendorNames.map((name) => (
              <SelectItem key={name} value={name}>{name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          className="h-10 gap-2 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95 disabled:opacity-50"
          style={createButtonStyle}
          disabled={selectedPOs.length === 0}
          onClick={() => setEmailOpen(true)}
        >
          <Mail className="h-4 w-4" />
          {selectedPOs.length > 0 ? `Send Email (${selectedPOs.length})` : "Send Email"}
        </Button>
      </Card>

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        {isLoading ? (
          <div className="space-y-3 p-6">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : filteredPOs.length === 0 ? (
          <ManagementEmptyState
            title={`No purchase orders found${statusFilter ? ` with status "${statusFilter}"` : ""}.`}
            description={(searchTerm || vendorFilter !== "all" || statusFilter) ? "Try adjusting your filters." : "Create your first purchase order to get started."}
            action={
              (searchTerm || vendorFilter !== "all" || statusFilter)
                ? <Button variant="link" onClick={clearListFilters}>Clear filters</Button>
                : undefined
            }
          />
        ) : (
          <ManagementTableContainer>
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-0 hover:bg-transparent">
                  <th className={thClass(true, false) + " w-10"}>
                    <Checkbox
                      checked={allFilteredSelected ? true : someFilteredSelected ? "indeterminate" : false}
                      onCheckedChange={toggleSelectAll}
                      aria-label="Select all purchase orders"
                      disabled={sendableFiltered.length === 0}
                    />
                  </th>
                  <th className={thClass()}>PO Number</th>
                  <th className={thClass()}>Date</th>
                  <th className={thClass()}>Vendor</th>
                  <th className={thClass()}>Customer</th>
                  <th className={thClass()}>Amount</th>
                  <th className={thClass()}>Status</th>
                  <th className={thClass()}>Sent To</th>
                  <th className={thClass()}>Vendor PI</th>
                  <th className={thClass(false, true)}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map((po) => {
                  const pis: any[] = pisByPoId[po.id] || [];
                  const overallStatus = pis.length === 0 ? null
                    : pis.every((p) => p.status === "paid") ? "paid"
                    : pis.some((p) => p.status === "paid" || p.status === "partial") ? "partial"
                    : "pending";
                  return (
                    <tr
                      key={po.id}
                      className="group cursor-pointer border-b border-[#E8EDF5] hover:bg-[#F8FAFC]"
                      onClick={() => setLocation(`/purchase-orders/${po.id}`)}
                    >
                      <td className="px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={selectedIds.has(po.id)}
                          disabled={!isSendable(po)}
                          onCheckedChange={(checked) => toggleRow(po.id, checked)}
                          aria-label={`Select ${po.poNumber}`}
                        />
                      </td>
                      <td className="px-4 py-3.5 font-medium">{po.poNumber}</td>
                      <td className="px-4 py-3.5 font-medium">{fmtDate(po.createdAt)}</td>
                      <td className="px-4 py-3.5 font-medium">{po.vendorName}</td>
                      <td className="px-4 py-3.5 text-muted-foreground">
                        {(po as any).customerName ? <span className="font-medium text-foreground">{(po as any).customerName}</span> : <span>—</span>}
                      </td>
                      <td className="px-4 py-3.5 font-medium">{new Intl.NumberFormat("en-SG", { style: "currency", currency: (po as any).currency || "SGD" }).format(po.totalAmount)}</td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {getStatusBadge(po.status)}
                          {pis.length > 0 && (
                            <Badge variant="outline" className="border-blue-300 bg-blue-50 text-blue-700">Converted VI</Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5"><SentToCell emailSentTo={(po as any).emailSentTo} /></td>
                      <td className="px-4 py-3.5">
                        {pis.length === 0 ? <span className="text-muted-foreground">—</span>
                          : pis.length === 1 ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="cursor-pointer font-medium" onClick={(e) => { e.stopPropagation(); setLocation(`/vendor-invoices/${pis[0].id}`); }}>{pis[0].piNumber}</span>
                              {piStatusBadge(pis[0].status)}
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="cursor-pointer font-medium" onClick={(e) => { e.stopPropagation(); setLocation(`/vendor-invoices`); }}>{pis.length} PIs</span>
                              {overallStatus && piStatusBadge(overallStatus)}
                            </div>
                          )}
                      </td>
                      <td className="px-4 py-3.5">
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground"><ArrowRight className="h-4 w-4" /></Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ManagementTableContainer>
        )}
      </ManagementTableCard>

      {emailOpen && (
        <EmailSendDialog
          hideTrigger
          open={emailOpen}
          onOpenChange={setEmailOpen}
          defaultTo={vendorEmail}
          defaultSubject={emailSubject}
          defaultBody={emailBody}
          pdfFilenames={poNumbers.map((n) => `${n}.pdf`)}
          docInfo={{
            docType: "Purchase Order",
            docNumber: poNumbers.join(", "),
            customerName: vendorLabel,
            companyName,
            items: poNumbers.map((n) => ({ description: n })),
            currency: (selectedPOs[0] as any)?.currency || "SGD",
            totalAmount: selectedPOs.reduce((s, p) => s + Number(p.totalAmount || 0), 0),
          }}
          generateAttachments={async () => {
            const attachments: { filename: string; content: string }[] = [];
            for (const po of selectedPOs) {
              const content = await generatePO_PDF(po, selectedCompany, { returnBase64: true });
              if (typeof content !== "string" || !content) {
                throw new Error(`Could not generate PDF for ${po.poNumber}.`);
              }
              attachments.push({ filename: `${po.poNumber}.pdf`, content });
            }
            return attachments;
          }}
          onSuccess={async (recipients) => {
            await Promise.all(selectedPOs.map((po) =>
              fetch(`/api/purchase-orders/${po.id}/mark-sent`, {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ sentTo: recipients }),
              })
            ));
            await queryClient.invalidateQueries({ queryKey: getListPurchaseOrdersQueryKey() });
            setSelectedIds(new Set());
          }}
        />
      )}
    </div>
  );
}
