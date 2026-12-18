import { useEffect, useState, useMemo } from "react";
import { isoInBounds } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useListDeliveryOrders, getListDeliveryOrdersQueryKey } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link, useLocation, useSearch } from "wouter";
import { Plus, Eye, Pencil, MailCheck, Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { fmtDate, cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { usePagination } from "@/hooks/use-pagination";
import { useAuth } from "@/contexts/auth-context";
import { useQueryClient } from "@tanstack/react-query";
import { useBulkPartyEmail } from "@/hooks/use-bulk-party-email";
import { BulkEmailBar, BulkSelectHeader, BulkSelectCell, ListBulkEmailDialog, markDocsSent, fetchDocJson } from "@/components/bulk-email-bar";
import { generateDO_PDF } from "@/lib/pdf";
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

export default function DeliveryOrderList() {
  const [, setLocation] = useLocation();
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
  const currentYear = Math.max(new Date().getFullYear(), workingYear.year);
  const { selectedCompany } = useAuth();
  const queryClient = useQueryClient();

  // Veda only: /delivery-orders?status=confirmed — no status chips in UI
  const statusFilter = useMemo(() => {
    const params = new URLSearchParams(searchString.startsWith("?") ? searchString.slice(1) : searchString);
    return (params.get("status") || "").toLowerCase();
  }, [searchString]);

  const { data: docs, isLoading } = useListDeliveryOrders({
    query: { queryKey: getListDeliveryOrdersQueryKey() },
  });

  const filteredByDate = useMemo(() => {
    const all = docs ?? [];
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
  }, [docs, filterMode, filterYear, customFrom, customTo, workingYear.active, workingYear.from, workingYear.to]);

  const getPartyName = (d: (typeof filteredByDate)[number]) => d.customerName || "";
  const bulk = useBulkPartyEmail<(typeof filteredByDate)[number]>({ allDocs: docs ?? [], dateFiltered: filteredByDate, getPartyName });

  const filtered = useMemo(() => filteredByDate.filter((d) => {
    if (statusFilter && d.status !== statusFilter) return false;
    if (!bulk.matchesParty(d)) return false;
    const t = searchTerm.toLowerCase();
    return d.doNumber.toLowerCase().includes(t) || d.customerName.toLowerCase().includes(t);
  }), [filteredByDate, searchTerm, bulk.partyFilter, bulk.matchesParty, statusFilter]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);
  const { sendable, allSelected, someSelected } = bulk.selectionState(filtered);
  const companyName = (selectedCompany as any)?.name || "RSV Infotech";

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
      "rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
      active
        ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
        : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
    );

  return (
    <>
      <ManagementPageHeader
        title="Delivery Orders"
        action={
          <Link href="/delivery-orders/new">
            <Button
              className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={createButtonStyle}
            >
              <Plus className="mr-2 h-4 w-4" /> Create Delivery Order
            </Button>
          </Link>
        }
      />

      {/* Quarter filter */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {(["all","q1","q2","q3","q4"] as FilterMode[]).map(m => (
            <button key={m} type="button" onClick={() => setFilterMode(m)} className={filterPill(filterMode === m)}>
              {m === "all" ? (workingYear.active ? workingYear.label : "All Time") : m.toUpperCase()}
            </button>
          ))}
          <button type="button" onClick={() => setFilterMode("custom")} className={cn(filterPill(filterMode === "custom"), "inline-flex items-center gap-1")}>
            <Calendar className="h-3.5 w-3.5" /> Custom
          </button>
        </div>
        {filterMode !== "all" && filterMode !== "custom" && (
          <div className="flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white px-2 py-1.5 text-sm">
            <button type="button" onClick={() => setFilterYear(y => y - 1)} className="p-0.5 text-[#64748B] hover:text-[#1E3A8A]"><ChevronLeft className="h-4 w-4" /></button>
            <span className="w-12 text-center font-semibold text-[#1E3A8A]">{filterYear}</span>
            <button type="button" onClick={() => setFilterYear(y => y + 1)} disabled={filterYear >= currentYear} className="p-0.5 text-[#64748B] hover:text-[#1E3A8A] disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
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
            {filteredByDate.length} order{filteredByDate.length !== 1 ? "s" : ""}
            {filterMode !== "custom" ? ` in ${filterMode.toUpperCase()} ${filterYear}` : ""}
          </span>
        )}
      </div>

      <div className="mb-3">
        <BulkEmailBar
          searchTerm={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Search by DO Number or Customer..."
          partyLabel="Customer"
          partyFilter={bulk.partyFilter}
          partyNames={bulk.partyNames}
          onPartyChange={bulk.onPartyChange}
          selectedCount={bulk.selectedDocs.length}
          partyCount={bulk.partyGroups.length}
          selectedPartyName={bulk.partyGroups.length === 1 ? bulk.partyGroups[0].partyName : undefined}
          selectedDocs={bulk.selectedDocs}
          itemNoun="delivery orders"
          onClear={() => bulk.setSelectedIds(new Set())}
          onSend={() => bulk.setEmailOpen(true)}
        />
      </div>

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr>
                <BulkSelectHeader allSelected={allSelected} someSelected={someSelected} disabled={sendable.length === 0} onToggle={(checked) => bulk.toggleSelectAll(filtered, checked)} label="Select all delivery orders" />
                {["DO Number", "Sales Order Ref No", "Date", "Customer", "Delivery Date", "Status", "Sent To", "Actions"].map((label, index, arr) => (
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
                  <tr key={i} className="border-b border-[#E8EDF5]">{[...Array(9)].map((_, j) => <td key={j} className="px-4 py-3.5"><Skeleton className="h-4 w-full" /></td>)}</tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-0">
                    <ManagementEmptyState
                      title="No delivery orders found."
                      action={searchTerm ? <Button variant="link" onClick={() => setSearchTerm("")}>Clear search</Button> : undefined}
                    />
                  </td>
                </tr>
              ) : (
                paginatedItems.map((doc) => (
                  <tr key={doc.id} className="border-b border-[#E8EDF5] hover:bg-[#F8FAFC]">
                    <BulkSelectCell checked={bulk.selectedIds.has(doc.id)} disabled={!bulk.isSendable(doc)} onToggle={(checked) => bulk.toggleRow(doc.id, checked)} label={`Select ${doc.doNumber}`} />
                    <td className="cursor-pointer px-4 py-3.5 font-medium" onClick={() => setLocation(`/delivery-orders/${doc.id}`)}>{doc.doNumber}</td>
                    <td className="px-4 py-3.5 font-mono">
                      {(doc as any).soNumber ? (
                        <button
                          type="button"
                          className="text-primary hover:underline"
                          onClick={(e) => {
                            e.stopPropagation();
                            if ((doc as any).soId) setLocation(`/sales-orders/${(doc as any).soId}`);
                          }}
                        >
                          {(doc as any).soNumber}
                        </button>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="cursor-pointer px-4 py-3.5 font-medium" onClick={() => setLocation(`/delivery-orders/${doc.id}`)}>{fmtDate(doc.createdAt)}</td>
                    <td className="cursor-pointer px-4 py-3.5 font-medium" onClick={() => setLocation(`/delivery-orders/${doc.id}`)}>{doc.customerName}</td>
                    <td className="cursor-pointer px-4 py-3.5 font-medium" onClick={() => setLocation(`/delivery-orders/${doc.id}`)}>{doc.deliveryDate ? fmtDate(doc.deliveryDate) : "—"}</td>
                    <td className="cursor-pointer px-4 py-3.5" onClick={() => setLocation(`/delivery-orders/${doc.id}`)}>{getStatusBadge(doc.status)}</td>
                    <td className="cursor-pointer px-4 py-3.5" onClick={() => setLocation(`/delivery-orders/${doc.id}`)}><SentToCell emailSentTo={(doc as any).emailSentTo} /></td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-start gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          title="View"
                          onClick={(e) => {
                            e.stopPropagation();
                            setLocation(`/delivery-orders/${doc.id}`);
                          }}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          title="Edit"
                          onClick={(e) => {
                            e.stopPropagation();
                            setLocation(`/delivery-orders/${doc.id}/edit`);
                          }}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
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
        docLabel="Delivery Orders"
        partyGroups={bulk.partyGroups}
        getGroupProps={(group) => ({
          contactName: group.docs.find((d: any) => d.customerContact)?.customerContact || "Sir/Madam",
          email: group.docs.map(d => "customerContactEmail" in d && typeof d.customerContactEmail === "string"
            ? d.customerContactEmail.trim() : "").find(Boolean) || "",
          numbers: group.docs.map((d: any) => d.doNumber),
          generateAttachments: async () => {
            const attachments: { filename: string; content: string }[] = [];
            for (const doc of group.docs) {
              const full = await fetchDocJson("delivery-orders", doc.id).catch(() => doc);
              const content = await generateDO_PDF(full, selectedCompany, { returnBase64: true });
              if (typeof content !== "string" || !content) throw new Error(`Could not generate PDF for ${doc.doNumber}.`);
              attachments.push({ filename: `${doc.doNumber}.pdf`, content });
            }
            return attachments;
          },
          onSuccess: async (recipients) => {
            await markDocsSent("delivery-orders", group.docs.map((d: any) => d.id), recipients);
            await queryClient.invalidateQueries({ queryKey: getListDeliveryOrdersQueryKey() });
          },
        })}
        onAllDone={() => bulk.setSelectedIds(new Set())}
      />
    </>
  );
}
