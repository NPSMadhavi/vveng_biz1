import { useDocNav } from "@/lib/doc-nav";
import { useEffect, useState, useMemo } from "react";
import { isoInBounds } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useListPurchaseQuotations, getListPurchaseQuotationsQueryKey } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link, useLocation } from "wouter";
import { filterDocsByManpowerScope, isManpowerPath } from "@/lib/doc-manpower";
import { Plus, MailCheck, CheckCircle2, MoreHorizontal, Eye, Pencil, ShoppingBag, Receipt, Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { cn, fmtDate } from "@/lib/utils";
import { usePagination } from "@/hooks/use-pagination";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import { useGetSettings, getGetSettingsQueryKey } from "@workspace/api-client-react";
import { useBulkPartyEmail } from "@/hooks/use-bulk-party-email";
import { BulkEmailBar, BulkSelectHeader, BulkSelectCell, ListBulkEmailDialog, markDocsSent } from "@/components/bulk-email-bar";
import { generatePurchaseQuotation_PDF } from "@/lib/pdf";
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

export default function PurchaseQuotationList() {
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
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { selectedCompany } = useAuth();
  const currentYear = Math.max(new Date().getFullYear(), workingYear.year);
  const { data: settings } = useGetSettings({ query: { queryKey: getGetSettingsQueryKey() } });

  const { data: docs, isLoading } = useListPurchaseQuotations({
    query: { queryKey: getListPurchaseQuotationsQueryKey() },
  });

  const confirmMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/purchase-quotations/${id}/mark-confirmed`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Failed to confirm"); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: getListPurchaseQuotationsQueryKey() });
      toast({ title: manpowerScope ? "Vendor quotation confirmed." : "Purchase quotation confirmed." });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const pqDate = (d: { issueDate?: string | null; createdAt?: string | null }) =>
    (d.issueDate || d.createdAt || "").slice(0, 10);

  const scopedDocs = useMemo(
    () => filterDocsByManpowerScope(docs as any[] | undefined, manpowerScope),
    [docs, manpowerScope],
  );

  const filteredByDate = useMemo(() => {
    const all = scopedDocs;
    if (filterMode === "all") {
      return workingYear.active ? all.filter((d) => isoInBounds(pqDate(d), workingYear.from, workingYear.to)) : all;
    }
    if (filterMode === "custom") {
      if (!customFrom && !customTo) return all;
      return all.filter(d => {
        const s = pqDate(d);
        if (!s) return false;
        if (customFrom && s < customFrom) return false;
        if (customTo && s > customTo) return false;
        return true;
      });
    }
    const qIdx = ["q1","q2","q3","q4"].indexOf(filterMode);
    const months = QUARTERS[qIdx].months;
    return all.filter(d => {
      const s = pqDate(d);
      if (!s) return false;
      const [y, m] = s.split("-").map(Number);
      return y === filterYear && months.includes((m || 1) - 1);
    });
  }, [scopedDocs, filterMode, filterYear, customFrom, customTo, workingYear.active, workingYear.from, workingYear.to]);

  const getPartyName = (d: { vendorName?: string }) => d.vendorName || "";
  const bulk = useBulkPartyEmail({
    allDocs: scopedDocs,
    dateFiltered: filteredByDate,
    getPartyName,
  });

  const filtered = useMemo(() => filteredByDate.filter((d) => {
    if (!bulk.matchesParty(d)) return false;
    const t = searchTerm.toLowerCase();
    return d.pqNumber.toLowerCase().includes(t) || d.vendorName.toLowerCase().includes(t);
  }), [filteredByDate, searchTerm, bulk.partyFilter, bulk.matchesParty]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);
  const { sendable, allSelected, someSelected } = bulk.selectionState(filtered);
  const companyName = (selectedCompany as any)?.name || "RSV Infotech";

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "confirmed": return <Badge className="bg-emerald-600 hover:bg-emerald-700">Confirmed</Badge>;
      case "sent":      return <Badge className="bg-violet-600 hover:bg-violet-700">Sent</Badge>;
      case "draft":     return <Badge variant="secondary">Draft</Badge>;
      case "cancelled": return <Badge variant="destructive">Cancelled</Badge>;
      case "converted_to_po": return <Badge className="bg-sky-600 hover:bg-sky-700">Converted to PO</Badge>;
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

  const thClass = (isLast = false) =>
    cn(
      "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
      isLast && "rounded-r-xl",
    );

  return (
    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <ManagementPageHeader
        title={manpowerScope ? "Vendor Quotations" : "Purchase Quotations"}
        action={
          <Link href={href("/purchase-quotations/new")}>
            <Button
              className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={createButtonStyle}
            >
              <Plus className="mr-2 h-4 w-4" /> {manpowerScope ? "Create Vendor Quotation" : "Create Purchase Quotation"}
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
            {filteredByDate.length} {manpowerScope ? "vendor quotation" : "purchase quotation"}{filteredByDate.length !== 1 ? "s" : ""}
            {filterMode !== "custom" ? ` in ${filterMode.toUpperCase()} ${filterYear}` : ""}
          </span>
        )}
      </div>

      <BulkEmailBar
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Search by PQ Number or Vendor..."
        partyLabel="Vendor"
        partyFilter={bulk.partyFilter}
        partyNames={bulk.partyNames}
        onPartyChange={bulk.onPartyChange}
        selectedCount={bulk.selectedDocs.length}
          partyCount={bulk.partyGroups.length}
        selectedPartyName={bulk.partyGroups.length === 1 ? bulk.partyGroups[0].partyName : undefined}
        selectedDocs={bulk.selectedDocs}
        itemNoun="quotations"
        onClear={() => bulk.setSelectedIds(new Set())}
        onSend={() => bulk.setEmailOpen(true)}
      />

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        {isLoading ? (
          <div className="space-y-3 p-6">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : filtered.length === 0 ? (
          <ManagementEmptyState
            title={manpowerScope ? "No vendor quotations found." : "No purchase quotations found."}
            description={searchTerm ? "Try adjusting your search." : (manpowerScope ? "Create your first vendor quotation to get started." : "Create your first purchase quotation to get started.")}
            action={searchTerm ? <Button variant="link" onClick={() => setSearchTerm("")}>Clear search</Button> : undefined}
          />
        ) : (
          <ManagementTableContainer>
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-0 hover:bg-transparent">
                  <BulkSelectHeader
                    allSelected={allSelected}
                    someSelected={someSelected}
                    disabled={sendable.length === 0}
                    onToggle={(checked) => bulk.toggleSelectAll(filtered, checked)}
                    label={manpowerScope ? "Select all vendor quotations" : "Select all purchase quotations"}
                  />
                  <th className={thClass()}>PQ Number</th>
                  <th className={thClass()}>Date</th>
                  <th className={thClass()}>Vendor</th>
                  <th className={thClass()}>Amount</th>
                  <th className={thClass()}>Status</th>
                  <th className={thClass()}>Sent To</th>
                  <th className={thClass(true)}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map((doc) => (
                  <tr
                    key={doc.id}
                    className="cursor-pointer border-b border-[#E8EDF5] hover:bg-[#F8FAFC]"
                    onClick={() => setLocation(`/purchase-quotations/${doc.id}`)}
                  >
                    <BulkSelectCell
                      checked={bulk.selectedIds.has(doc.id)}
                      disabled={!bulk.isSendable(doc)}
                      onToggle={(checked) => bulk.toggleRow(doc.id, checked)}
                      label={`Select ${doc.pqNumber}`}
                    />
                    <td className="px-4 py-3.5 font-medium">{doc.pqNumber}</td>
                    <td className="px-4 py-3.5 font-medium">{fmtDate(doc.issueDate || doc.createdAt)}</td>
                    <td className="px-4 py-3.5 font-medium">{doc.vendorName}</td>
                    <td className="px-4 py-3.5 font-medium">{new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD" }).format(Number(doc.totalAmount))}</td>
                    <td className="px-4 py-3.5">{getStatusBadge(doc.status)}</td>
                    <td className="px-4 py-3.5"><SentToCell emailSentTo={(doc as any).emailSentTo} /></td>
                    <td className="px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          {["draft", "sent"].includes(doc.status) ? (
                            <DropdownMenuItem className="gap-2 text-emerald-700 focus:text-emerald-700" onClick={() => confirmMutation.mutate(Number(doc.id))} disabled={confirmMutation.isPending}>
                              <CheckCircle2 className="h-4 w-4" />Mark as Confirmed
                            </DropdownMenuItem>
                          ) : (doc.status as string) !== "converted_to_po" ? (
                            <DropdownMenuItem className="gap-2" onClick={() => setLocation(`/purchase-quotations/${doc.id}`)}>
                              <ShoppingBag className="h-4 w-4" />Convert to Purchase Order
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem className="gap-2" disabled>
                              <ShoppingBag className="h-4 w-4" />Converted to Purchase Order
                            </DropdownMenuItem>
                          )}
                          {["confirmed", "sent", "converted_to_po"].includes(doc.status) && (
                            <DropdownMenuItem className="gap-2 text-emerald-700 focus:text-emerald-700" onClick={() => setLocation(`/purchase-quotations/${doc.id}`)}>
                              <Receipt className="h-4 w-4" />Convert to Vendor Invoice
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="gap-2" onClick={() => setLocation(`/purchase-quotations/${doc.id}`)}>
                            <Eye className="h-4 w-4" />View
                          </DropdownMenuItem>
                          <DropdownMenuItem className="gap-2" onClick={() => setLocation(`/purchase-quotations/${doc.id}/edit`)}>
                            <Pencil className="h-4 w-4" />Edit
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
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
        docLabel={manpowerScope ? "Vendor Quotations" : "Purchase Quotations"}
        partyGroups={bulk.partyGroups}
        getGroupProps={(group) => ({
          contactName: group.docs.find((d: any) => d.vendorContact)?.vendorContact || "Sir/Madam",
          email: group.docs.find((d: any) => (d as any).vendorContactEmail)?.vendorContactEmail || "",
          numbers: group.docs.map((d: any) => d.pqNumber),
          generateAttachments: async () => {
            const attachments: { filename: string; content: string }[] = [];
            for (const doc of group.docs) {
              const content = await generatePurchaseQuotation_PDF(doc, selectedCompany, settings as any, { returnBase64: true });
              if (typeof content !== "string" || !content) throw new Error(`Could not generate PDF for ${doc.pqNumber}.`);
              attachments.push({ filename: `${doc.pqNumber}.pdf`, content });
            }
            return attachments;
          },
          onSuccess: async (recipients) => {
            await markDocsSent("purchase-quotations", group.docs.map((d: any) => d.id), recipients);
            await queryClient.invalidateQueries({ queryKey: getListPurchaseQuotationsQueryKey() });
          },
        })}
        onAllDone={() => bulk.setSelectedIds(new Set())}
      />
    </div>
  );
}
