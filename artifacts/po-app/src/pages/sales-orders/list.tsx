import { useDocNav } from "@/lib/doc-nav";
import { useEffect, useState, useMemo } from "react";
import { isoInBounds } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useListSalesOrders, getListSalesOrdersQueryKey } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link, useLocation } from "wouter";
import { filterDocsByManpowerScope, isManpowerPath } from "@/lib/doc-manpower";
import { Plus, Eye, Pencil, Calendar, ChevronLeft, ChevronRight, MailCheck } from "lucide-react";
import { fmtDate, cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { usePagination } from "@/hooks/use-pagination";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import { useGetSettings, getGetSettingsQueryKey } from "@workspace/api-client-react";
import { useBulkPartyEmail } from "@/hooks/use-bulk-party-email";
import { BulkEmailBar, BulkSelectHeader, BulkSelectCell, ListBulkEmailDialog, markDocsSent } from "@/components/bulk-email-bar";
import { generateSalesOrder_PDF } from "@/lib/pdf";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useDeleteSalesOrder } from "@workspace/api-client-react";
import { formatCurrency as formatCurrencySafe } from "@/lib/currencies";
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

export default function SalesOrderList() {
  const { setLocation, href } = useDocNav();
  const [location] = useLocation();
  const manpowerScope = isManpowerPath(location);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const workingYear = useWorkingYearBounds();
  const [filterYear, setFilterYear] = useState(new Date().getFullYear());
  useEffect(() => {
    if (workingYear.active) setFilterYear(workingYear.year);
  }, [workingYear.active, workingYear.year]);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; soNumber: string } | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { selectedCompany } = useAuth();
  const currentYear = Math.max(new Date().getFullYear(), workingYear.year);
  const { data: settings } = useGetSettings({ query: { queryKey: getGetSettingsQueryKey() } });

  const { data: salesOrders, isLoading: soLoading } = useListSalesOrders({
    query: { queryKey: getListSalesOrdersQueryKey() },
  });

  const deleteMutation = useDeleteSalesOrder();

  const scopedOrders = useMemo(
    () => filterDocsByManpowerScope(salesOrders as any[] | undefined, manpowerScope),
    [salesOrders, manpowerScope],
  );

  const filteredByDate = useMemo(() => {
    const all = scopedOrders;
    if (filterMode === "all") {
      return workingYear.active ? all.filter((d) => isoInBounds((d as any).issueDate || d.createdAt, workingYear.from, workingYear.to)) : all;
    }
    if (filterMode === "custom") {
      if (!customFrom && !customTo) return all;
      return all.filter(d => {
        const s = String((d as any).issueDate || d.createdAt || "").slice(0, 10);
        if (customFrom && s < customFrom) return false;
        if (customTo && s > customTo) return false;
        return true;
      });
    }
    const qIdx = ["q1","q2","q3","q4"].indexOf(filterMode);
    const months = QUARTERS[qIdx].months;
    return all.filter(d => {
      const raw = (d as any).issueDate || d.createdAt;
      if (!raw) return false;
      const dt = new Date(raw);
      return dt.getFullYear() === filterYear && months.includes(dt.getMonth());
    });
  }, [scopedOrders, filterMode, filterYear, customFrom, customTo, workingYear.active, workingYear.from, workingYear.to]);

  const getPartyName = (d: { customerName?: string }) => d.customerName || "";
  const bulk = useBulkPartyEmail({ allDocs: scopedOrders, dateFiltered: filteredByDate, getPartyName });

  const filteredOrders = useMemo(() => {
    const t = searchTerm.toLowerCase().trim();
    const all = filteredByDate.filter(d => bulk.matchesParty(d));
    if (!t) return all;
    return all.filter(
      (d) =>
        d.soNumber.toLowerCase().includes(t) ||
        d.customerName.toLowerCase().includes(t) ||
        ((d as any).qtNumber || "").toLowerCase().includes(t),
    );
  }, [filteredByDate, searchTerm, bulk.partyFilter, bulk.matchesParty]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filteredOrders);
  const { sendable, allSelected, someSelected } = bulk.selectionState(filteredOrders);
  const companyName = (selectedCompany as any)?.name || "RSV Infotech";

  const filterPill = (active: boolean) =>
    cn(
      "rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
      active
        ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
        : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
    );

  const resolveSoStatus = (doc: any) => {
    const hasInv = !!doc?.invId;
    const hasDo = !!doc?.doId;
    if (hasInv && hasDo) return "converted";
    if (hasInv) return "converted_to_invoice";
    if (hasDo) return "converted_to_do";
    return doc?.status || "draft";
  };

  const getSoStatusBadge = (status: string) => {
    switch (status) {
      case "confirmed": return <Badge className="bg-emerald-600 hover:bg-emerald-700">Confirmed</Badge>;
      case "sent": return <Badge className="bg-violet-600 hover:bg-violet-700">Sent</Badge>;
      case "draft": return <Badge variant="secondary">Draft</Badge>;
      case "cancelled": return <Badge variant="destructive">Cancelled</Badge>;
      case "converted_to_invoice": return <Badge className="bg-emerald-600 hover:bg-emerald-700">Convert to Invoice</Badge>;
      case "converted_to_do": return <Badge className="bg-sky-600 hover:bg-sky-700">Converted to DO</Badge>;
      case "converted": return <Badge className="bg-indigo-600 hover:bg-indigo-700">Converted</Badge>;
      default: return <Badge variant="outline">{status}</Badge>;
    }
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    deleteMutation.mutate(
      { id: deleteTarget.id },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListSalesOrdersQueryKey() });
          toast({ title: "Sales order deleted." });
          setDeleteTarget(null);
        },
        onError: (err: any) => toast({ title: "Error", description: err?.message || "Failed to delete.", variant: "destructive" }),
      },
    );
  };

  const fmt = (v: number | string, currency = "SGD") =>
    formatCurrencySafe(Number(v) || 0, currency);

  return (
    <>
      <ManagementPageHeader
        title="Sales Orders"
        action={
          <Link href={href("/sales-orders/new")}>
            <Button
              className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={createButtonStyle}
            >
              <Plus className="mr-2 h-4 w-4" /> Create Sales Order
            </Button>
          </Link>
        }
      />

      {/* Quarter filter — same as Sales Quotation */}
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
            {filteredByDate.length} sales order{filteredByDate.length !== 1 ? "s" : ""}
            {filterMode !== "custom" ? ` in ${filterMode.toUpperCase()} ${filterYear}` : ""}
          </span>
        )}
      </div>

      <div className="mb-3">
        <BulkEmailBar
          searchTerm={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Search sales orders..."
          partyLabel="Customer"
          partyFilter={bulk.partyFilter}
          partyNames={bulk.partyNames}
          onPartyChange={bulk.onPartyChange}
          selectedCount={bulk.selectedDocs.length}
          partyCount={bulk.partyGroups.length}
          selectedPartyName={bulk.partyGroups.length === 1 ? bulk.partyGroups[0].partyName : undefined}
          selectedDocs={bulk.selectedDocs}
          itemNoun="sales orders"
          onClear={() => bulk.setSelectedIds(new Set())}
          onSend={() => bulk.setEmailOpen(true)}
        />
      </div>

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr>
                <BulkSelectHeader allSelected={allSelected} someSelected={someSelected} disabled={sendable.length === 0} onToggle={(checked) => bulk.toggleSelectAll(filteredOrders, checked)} label="Select all sales orders" />
                {["Sales Order No.", "Date", "Quotation", "Customer", "Amount", "Status", "Sent To", "Actions"].map((label, index, arr) => (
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
              {soLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="border-b border-[#E8EDF5]">{Array.from({ length: 9 }).map((_, j) => <td key={j} className="px-4 py-3.5"><Skeleton className="h-4 w-full" /></td>)}</tr>
                ))
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-0">
                    <ManagementEmptyState
                      title={searchTerm ? "No sales orders match your search." : "No sales orders found."}
                      description={searchTerm ? undefined : 'Click "Create Sales Order" to create one.'}
                    />
                  </td>
                </tr>
              ) : (
                paginatedItems.map((doc) => (
                  <tr key={doc.id} className="cursor-pointer border-b border-[#E8EDF5] hover:bg-[#F8FAFC]" onClick={() => setLocation(`/sales-orders/${doc.id}`)}>
                    <BulkSelectCell checked={bulk.selectedIds.has(doc.id)} disabled={!bulk.isSendable(doc)} onToggle={(checked) => bulk.toggleRow(doc.id, checked)} label={`Select ${doc.soNumber}`} />
                    <td className="px-4 py-3.5 font-mono font-medium">{doc.soNumber}</td>
                    <td className="px-4 py-3.5">{fmtDate((doc as any).issueDate || doc.createdAt)}</td>
                    <td className="px-4 py-3.5 font-mono text-muted-foreground">{(doc as any).qtNumber || "—"}</td>
                    <td className="px-4 py-3.5">{doc.customerName}</td>
                    <td className="px-4 py-3.5 font-medium">{fmt(doc.totalAmount, (doc as any).currency || "SGD")}</td>
                    <td className="px-4 py-3.5">{getSoStatusBadge(resolveSoStatus(doc))}</td>
                    <td className="px-4 py-3.5"><SentToCell emailSentTo={(doc as any).emailSentTo} /></td>
                    <td className="px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-start gap-1">
                        <Button variant="ghost" size="icon" className="h-8 w-8" title="View" onClick={() => setLocation(`/sales-orders/${doc.id}`)}>
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8" title="Edit" onClick={() => setLocation(`/sales-orders/${doc.id}/edit`)}>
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
        docLabel="Sales Orders"
        partyGroups={bulk.partyGroups}
        getGroupProps={(group) => ({
          contactName: group.docs.find((d: any) => d.customerContact)?.customerContact || "Sir/Madam",
          email: group.docs.find((d: any) => (d as any).customerContactEmail)?.customerContactEmail || "",
          numbers: group.docs.map((d: any) => d.soNumber),
          generateAttachments: async () => {
            const attachments: { filename: string; content: string }[] = [];
            for (const doc of group.docs) {
              const content = await generateSalesOrder_PDF(doc as any, selectedCompany, settings as any, { returnBase64: true });
              if (typeof content !== "string" || !content) throw new Error(`Could not generate PDF for ${doc.soNumber}.`);
              attachments.push({ filename: `${doc.soNumber}.pdf`, content });
            }
            return attachments;
          },
          onSuccess: async (recipients) => {
            await markDocsSent("sales-orders", group.docs.map((d: any) => d.id), recipients);
            await queryClient.invalidateQueries({ queryKey: getListSalesOrdersQueryKey() });
          },
        })}
        onAllDone={() => bulk.setSelectedIds(new Set())}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Sales Order?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete sales order &quot;{deleteTarget?.soNumber}&quot;.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={deleteMutation.isPending} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
