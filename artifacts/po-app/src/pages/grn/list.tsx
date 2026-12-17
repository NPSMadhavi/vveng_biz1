import { useEffect, useState, useMemo } from "react";
import { isoInBounds } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useLocation } from "wouter";
import { ArrowRight, Calendar, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { cn, fmtDate } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { usePagination } from "@/hooks/use-pagination";
import { useAuth } from "@/contexts/auth-context";
import { useBulkPartyEmail } from "@/hooks/use-bulk-party-email";
import { BulkEmailBar, BulkSelectHeader, BulkSelectCell, ListBulkEmailDialog, fetchDocJson } from "@/components/bulk-email-bar";
import { generateGRN_PDF } from "@/lib/pdf";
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

interface GrnItem {
  partNumber?: string; description: string; qty: number;
  unitPrice: number; amount: number; received: boolean; serialNumbers: string;
}
interface Grn {
  id: number; grnNumber: string; poId: number; poNumber: string;
  vendorName: string; companyId: number; status: string;
  items: GrnItem[]; createdBy: number; createdAt: string; updatedAt: string;
}

function getStatusBadge(status: string) {
  switch (status) {
    case "complete": return <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white">Confirmed</Badge>;
    case "partial":  return <Badge className="bg-amber-500 hover:bg-amber-600 text-white">Partial</Badge>;
    case "draft":    return <Badge variant="secondary">Draft</Badge>;
    default:         return <Badge variant="outline">{status}</Badge>;
  }
}

async function fetchGrns(): Promise<Grn[]> {
  const res = await fetch("/api/grn", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch GRNs");
  return res.json();
}

export default function GrnList() {
  const [, setLocation] = useLocation();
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

  const { data: grns, isLoading } = useQuery({ queryKey: ["grns"], queryFn: fetchGrns });

  const filteredByDate = useMemo(() => {
    const all = grns ?? [];
    if (filterMode === "all") {
      return workingYear.active ? all.filter((d) => isoInBounds(d.createdAt, workingYear.from, workingYear.to)) : all;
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
  }, [grns, filterMode, filterYear, customFrom, customTo, workingYear.active, workingYear.from, workingYear.to]);

  const getPartyName = (d: Grn) => d.vendorName || "";
  const bulk = useBulkPartyEmail<Grn>({ allDocs: grns ?? [], dateFiltered: filteredByDate, getPartyName });

  const filtered = useMemo(() => filteredByDate.filter((g) => {
    if (!bulk.matchesParty(g)) return false;
    const term = searchTerm.toLowerCase();
    return g.grnNumber.toLowerCase().includes(term) || String(g.poNumber || "").toLowerCase().includes(term) || g.vendorName.toLowerCase().includes(term);
  }), [filteredByDate, searchTerm, bulk.partyFilter, bulk.matchesParty]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);
  const { sendable, allSelected, someSelected } = bulk.selectionState(filtered);
  const companyName = (selectedCompany as any)?.name || "RSV Infotech";

  const filterPill = (active: boolean) =>
    cn(
      "inline-flex items-center gap-1 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
      active
        ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
        : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
    );

  const thClass = (isLast = false, extra = "") =>
    cn(
      "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
      isLast && "rounded-r-xl",
      extra,
    );

  return (
    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <ManagementPageHeader
        title="Goods Receipt Notes"
        action={
          <Button
            onClick={() => setLocation("/grn/new")}
            className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
            style={createButtonStyle}
          >
            <Plus className="mr-2 h-4 w-4" /> Create Goods Receipt Note
          </Button>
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
            {filteredByDate.length} GRN{filteredByDate.length !== 1 ? "s" : ""}
            {filterMode !== "custom" ? ` in ${filterMode.toUpperCase()} ${filterYear}` : ""}
          </span>
        )}
      </div>

      <BulkEmailBar
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Search by GRN No, PO No, or Vendor..."
        partyLabel="Vendor"
        partyFilter={bulk.partyFilter}
        partyNames={bulk.partyNames}
        onPartyChange={bulk.onPartyChange}
        selectedCount={bulk.selectedDocs.length}
        partyCount={bulk.partyGroups.length}
        selectedPartyName={bulk.partyGroups.length === 1 ? bulk.partyGroups[0].partyName : undefined}
        selectedDocs={bulk.selectedDocs}
        itemNoun="GRNs"
        onClear={() => bulk.setSelectedIds(new Set())}
        onSend={() => bulk.setEmailOpen(true)}
      />

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        {isLoading ? (
          <div className="space-y-3 p-6">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : filtered.length === 0 ? (
          <ManagementEmptyState
            title="No GRNs found."
            description="Create a GRN from a confirmed Purchase Order to start receiving goods."
            action={
              <div className="flex flex-col items-center gap-2">
                <Button
                  className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
                  style={createButtonStyle}
                  onClick={() => setLocation("/grn/new")}
                >
                  <Plus className="mr-2 h-4 w-4" /> Create Goods Receipt Note
                </Button>
                {searchTerm ? <Button variant="link" onClick={() => setSearchTerm("")}>Clear search</Button> : null}
              </div>
            }
          />
        ) : (
          <ManagementTableContainer>
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-0 hover:bg-transparent">
                  <BulkSelectHeader allSelected={allSelected} someSelected={someSelected} disabled={sendable.length === 0} onToggle={(checked) => bulk.toggleSelectAll(filtered, checked)} label="Select all GRNs" />
                  <th className={thClass()}>GRN Number</th>
                  <th className={thClass()}>PO Reference</th>
                  <th className={thClass()}>Vendor</th>
                  <th className={thClass()}>Date</th>
                  <th className={thClass(false, "text-center")}>Items</th>
                  <th className={thClass(false, "text-center")}>Status</th>
                  <th className={thClass(true, "text-right")}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map((grn) => {
                  const receivedCount = grn.items.filter((i) => i.received).length;
                  return (
                    <tr
                      key={grn.id}
                      className="cursor-pointer border-b border-[#E8EDF5] hover:bg-[#F8FAFC]"
                      onClick={() => setLocation(`/grn/${grn.id}`)}
                    >
                      <BulkSelectCell checked={bulk.selectedIds.has(grn.id)} disabled={!bulk.isSendable(grn)} onToggle={(checked) => bulk.toggleRow(grn.id, checked)} label={`Select ${grn.grnNumber}`} />
                      <td className="px-4 py-3.5 font-medium">{grn.grnNumber}</td>
                      <td className="px-4 py-3.5 font-medium">{grn.poNumber || "—"}</td>
                      <td className="px-4 py-3.5">{grn.vendorName}</td>
                      <td className="px-4 py-3.5 font-medium">{fmtDate(grn.createdAt)}</td>
                      <td className="px-4 py-3.5 text-center text-muted-foreground">{receivedCount}/{grn.items.length} received</td>
                      <td className="px-4 py-3.5 text-center">{getStatusBadge(grn.status)}</td>
                      <td className="px-4 py-3.5 text-right">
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

      <ListBulkEmailDialog
        open={bulk.emailOpen}
        onOpenChange={bulk.setEmailOpen}
        companyName={companyName}
        partyLabel="Vendor"
        docLabel="Goods Receipt Notes"
        partyGroups={bulk.partyGroups}
        getGroupProps={(group) => ({
          contactName: "Sir/Madam",
          email: "",
          numbers: group.docs.map((d: any) => d.grnNumber),
          generateAttachments: async () => {
            const attachments: { filename: string; content: string }[] = [];
            for (const doc of group.docs) {
              const full = await fetchDocJson("grn", doc.id).catch(() => doc);
              const content = await generateGRN_PDF(full, selectedCompany, { returnBase64: true });
              if (typeof content !== "string" || !content) throw new Error(`Could not generate PDF for ${doc.grnNumber}.`);
              attachments.push({ filename: `${doc.grnNumber}.pdf`, content });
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
