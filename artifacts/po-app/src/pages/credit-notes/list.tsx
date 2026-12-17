import { useEffect, useState, useMemo } from "react";
import { isoInBounds } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/auth-context";
import { Plus, Search, Eye, Pencil, Calendar, ChevronLeft, ChevronRight, MailCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePagination } from "@/hooks/use-pagination";
import { useBulkPartyEmail } from "@/hooks/use-bulk-party-email";
import { BulkEmailBar, BulkSelectHeader, BulkSelectCell, ListBulkEmailDialog, markDocsSent, fetchDocJson } from "@/components/bulk-email-bar";
import { generateCreditNote_PDF } from "@/lib/pdf";
import { formatCurrency as formatCurrencySafe } from "@/lib/currencies";
import { useDocNav } from "@/lib/doc-nav";
import { filterDocsByManpowerScope, isManpowerPath } from "@/lib/doc-manpower";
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

function fmt(amount: number, currency = "SGD") {
  return formatCurrencySafe(amount, currency);
}

const QUARTERS = [
  { label: "Q1", months: [0,1,2] }, { label: "Q2", months: [3,4,5] },
  { label: "Q3", months: [6,7,8] }, { label: "Q4", months: [9,10,11] },
];
type FilterMode = "all"|"q1"|"q2"|"q3"|"q4"|"custom";

interface CreditNote {
  id: number; cnNumber: string; customerName: string; refInvNumber: string | null;
  issueDate: string | null; currency: string; totalAmount: number; status: string;
  createdByUsername: string | null; isPrivate: boolean; reason: string | null;
  contactPerson?: string | null; contactEmail?: string | null; emailSentTo?: string | null;
  items?: any[];
  manpowerDetails?: unknown;
}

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

function statusBadge(status: string) {
  if (status === "confirmed") return <Badge className="bg-emerald-100 text-emerald-800 border-0">Confirmed</Badge>;
  if (status === "void")      return <Badge className="bg-gray-100 text-gray-500 border-0">Void</Badge>;
  return <Badge className="bg-amber-100 text-amber-800 border-0">Draft</Badge>;
}

function fmtDate(d: string | null) {
  if (!d) return "—";
  return new Date(d + "T00:00:00").toLocaleDateString("en-SG", { day: "2-digit", month: "short", year: "numeric" });
}

export default function CreditNoteList() {
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const workingYear = useWorkingYearBounds();
  const [filterYear, setFilterYear] = useState(new Date().getFullYear());
  useEffect(() => {
    if (workingYear.active) setFilterYear(workingYear.year);
  }, [workingYear.active, workingYear.year]);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const qc = useQueryClient();
  const { setLocation, href, location } = useDocNav();
  const manpowerScope = isManpowerPath(location);
  const { selectedCompany } = useAuth();
  const currentYear = Math.max(new Date().getFullYear(), workingYear.year);

  const { data = [], isLoading } = useQuery<CreditNote[]>({
    queryKey: ["credit-notes"],
    queryFn: async () => {
      const r = await fetch("/api/credit-notes", { credentials: "include" });
      if (!r.ok) throw new Error("Failed to load");
      return r.json();
    },
  });

  const scopedDocs = useMemo(
    () => filterDocsByManpowerScope(data, manpowerScope),
    [data, manpowerScope],
  );

  const filteredByDate = useMemo(() => {
    if (filterMode === "all") {
      return workingYear.active ? scopedDocs.filter((d) => isoInBounds(d.issueDate, workingYear.from, workingYear.to)) : scopedDocs;
    }
    if (filterMode === "custom") {
      if (!customFrom && !customTo) return scopedDocs;
      return scopedDocs.filter(d => {
        const s = (d.issueDate || "").slice(0, 10);
        if (!s) return false;
        if (customFrom && s < customFrom) return false;
        if (customTo && s > customTo) return false;
        return true;
      });
    }
    const qIdx = ["q1","q2","q3","q4"].indexOf(filterMode);
    const months = QUARTERS[qIdx].months;
    return scopedDocs.filter(d => {
      if (!d.issueDate) return false;
      const dt = new Date(d.issueDate + "T00:00:00");
      return dt.getFullYear() === filterYear && months.includes(dt.getMonth());
    });
  }, [scopedDocs, filterMode, filterYear, customFrom, customTo, workingYear.active, workingYear.from, workingYear.to]);

  const getPartyName = (d: CreditNote) => d.customerName || "";
  const bulk = useBulkPartyEmail<CreditNote>({ allDocs: scopedDocs, dateFiltered: filteredByDate, getPartyName });

  const filtered = useMemo(() => filteredByDate.filter(note => {
    if (!bulk.matchesParty(note)) return false;
    return !search.trim() ||
      note.cnNumber.toLowerCase().includes(search.toLowerCase()) ||
      note.customerName.toLowerCase().includes(search.toLowerCase()) ||
      (note.refInvNumber ?? "").toLowerCase().includes(search.toLowerCase());
  }), [filteredByDate, search, bulk.partyFilter, bulk.matchesParty]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);
  const { sendable, allSelected, someSelected } = bulk.selectionState(filtered);
  const companyName = (selectedCompany as any)?.name || "RSV Infotech";

  // Multi-currency stats from the currently visible list (search + customer + date)
  const stats = useMemo(() => {
    const byCurrency: Record<string, { total: number; confirmed: number; count: number }> = {};
    for (const note of filtered) {
      if (note.status === "void") continue;
      const c = note.currency || "SGD";
      if (!byCurrency[c]) byCurrency[c] = { total: 0, confirmed: 0, count: 0 };
      const amt = Number(note.totalAmount) || 0;
      byCurrency[c].total += amt;
      if (note.status === "confirmed") {
        byCurrency[c].confirmed += amt;
      }
      byCurrency[c].count += 1;
    }
    return Object.entries(byCurrency).sort((a, b) => b[1].total - a[1].total);
  }, [filtered]);

  const statusCounts = useMemo(() => ({
    confirmed: filtered.filter((n) => n.status === "confirmed").length,
    draft:     filtered.filter((n) => n.status === "draft").length,
    void:      filtered.filter((n) => n.status === "void").length,
  }), [filtered]);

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
        title="Credit Notes"
        action={
          <Link href={href("/credit-notes/new")}>
            <Button
              className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={createButtonStyle}
            >
              <Plus className="mr-2 h-4 w-4" /> Create Credit Note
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
            {filteredByDate.length} note{filteredByDate.length !== 1 ? "s" : ""}
            {filterMode !== "custom" ? ` in ${filterMode.toUpperCase()} ${filterYear}` : ""}
          </span>
        )}
      </div>

      {/* Dashboard cards */}
      <div className="mb-4 grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Credit Note Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-end justify-between">
              <span className="text-3xl font-bold">{filtered.length}</span>
              <span className="mb-1 text-sm text-muted-foreground">total CNs</span>
            </div>
            <div className="grid grid-cols-3 gap-2 border-t pt-1">
              <div className="text-center">
                <div className="text-lg font-semibold text-emerald-600">{statusCounts.confirmed}</div>
                <div className="text-xs text-muted-foreground">Confirmed</div>
              </div>
              <div className="border-x text-center">
                <div className="text-lg font-semibold text-amber-500">{statusCounts.draft}</div>
                <div className="text-xs text-muted-foreground">Draft</div>
              </div>
              <div className="text-center">
                <div className="text-lg font-semibold text-gray-500">{statusCounts.void}</div>
                <div className="text-xs text-muted-foreground">Void</div>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total CN Amount</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-8 w-32" />
            ) : stats.length === 0 ? (
              <p className="text-sm text-muted-foreground">No credit notes</p>
            ) : (
              <div className="space-y-1.5">
                {stats.map(([currency, s]) => (
                  <div key={currency} className="flex items-center justify-between gap-2">
                    <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">{currency}</span>
                    <span className="font-mono text-base font-semibold">{fmt(s.total, currency)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Outstanding Balance</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-8 w-32" />
            ) : stats.length === 0 ? (
              <p className="text-sm text-muted-foreground">No credit notes</p>
            ) : (
              <div className="space-y-1.5">
                {stats.map(([currency, s]) => (
                  <div key={currency} className="flex items-center justify-between gap-2">
                    <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">{currency}</span>
                    <span className={`font-mono text-base font-semibold ${s.confirmed > 0 ? "text-orange-600" : "text-emerald-600"}`}>
                      {fmt(s.confirmed, currency)}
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
          searchTerm={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search CN number, customer…"
          partyLabel="Customer"
          partyFilter={bulk.partyFilter}
          partyNames={bulk.partyNames}
          onPartyChange={bulk.onPartyChange}
          selectedCount={bulk.selectedDocs.length}
          partyCount={bulk.partyGroups.length}
          selectedPartyName={bulk.partyGroups.length === 1 ? bulk.partyGroups[0].partyName : undefined}
          selectedDocs={bulk.selectedDocs}
          itemNoun="credit notes"
          onClear={() => bulk.setSelectedIds(new Set())}
          onSend={() => bulk.setEmailOpen(true)}
        />
      </div>

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        {isLoading ? (
          <div className="py-16 text-center text-sm text-[#6B7280]">Loading…</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr>
                  <BulkSelectHeader allSelected={allSelected} someSelected={someSelected} disabled={sendable.length === 0} onToggle={(checked) => bulk.toggleSelectAll(filtered, checked)} label="Select all credit notes" />
                  {["CN Number", "Customer", "Ref Invoice", "Date", "Amount", "Status", "Sent To", "Actions"].map((label, index, arr) => (
                    <th
                      key={label}
                      className={cn(
                        "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
                        index === arr.length - 1 && "rounded-r-xl",
                        (label === "Amount" || label === "Actions") && "text-right",
                      )}
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-0">
                      <ManagementEmptyState
                        title={search || filterMode !== "all" || bulk.partyFilter !== "all" ? "No credit notes match your filters." : "No credit notes yet."}
                        description={search || filterMode !== "all" || bulk.partyFilter !== "all" ? undefined : "Create your first one."}
                        action={search ? <Button variant="link" onClick={() => setSearch("")}><Search className="mr-1 inline h-4 w-4" />Clear search</Button> : undefined}
                      />
                    </td>
                  </tr>
                ) : (
                  paginatedItems.map(note => (
                    <tr
                      key={note.id}
                      className={cn(
                        "cursor-pointer border-b border-[#E8EDF5] hover:bg-[#F8FAFC]",
                        note.status === "void" ? "opacity-60" : "",
                      )}
                      onClick={() => setLocation(`/credit-notes/${note.id}`)}
                    >
                      <BulkSelectCell checked={bulk.selectedIds.has(note.id)} disabled={!bulk.isSendable(note)} onToggle={(checked) => bulk.toggleRow(note.id, checked)} label={`Select ${note.cnNumber}`} />
                      <td className="px-4 py-3.5 font-mono font-semibold text-[#111827]">{note.cnNumber}</td>
                      <td className="px-4 py-3.5 text-[#475569]">{note.customerName}</td>
                      <td className="px-4 py-3.5 font-mono text-[#64748B]">{note.refInvNumber || "—"}</td>
                      <td className="px-4 py-3.5 font-medium">{fmtDate(note.issueDate)}</td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold text-[#111827]">
                        {note.currency} {new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2 }).format(note.totalAmount)}
                      </td>
                      <td className="px-4 py-3.5">{statusBadge(note.status)}</td>
                      <td className="px-4 py-3.5"><SentToCell emailSentTo={note.emailSentTo} /></td>
                      <td className="px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          <Link href={href(`/credit-notes/${note.id}`)}>
                            <Button size="icon" variant="ghost" className="h-8 w-8" title="View">
                              <Eye className="h-4 w-4" />
                            </Button>
                          </Link>
                          <Link href={href(`/credit-notes/${note.id}/edit`)}>
                            <Button size="icon" variant="ghost" className="h-8 w-8" title="Edit">
                              <Pencil className="h-4 w-4" />
                            </Button>
                          </Link>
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

      <ListBulkEmailDialog
        open={bulk.emailOpen}
        onOpenChange={bulk.setEmailOpen}
        companyName={companyName}
        partyLabel="Customer"
        docLabel="Credit Notes"
        partyGroups={bulk.partyGroups}
        getGroupProps={(group) => ({
          contactName: group.docs.find((d: any) => d.contactPerson)?.contactPerson || "Sir/Madam",
          email: group.docs.find((d: any) => d.contactEmail)?.contactEmail || "",
          numbers: group.docs.map((d: any) => d.cnNumber),
          generateAttachments: async () => {
            const attachments: { filename: string; content: string }[] = [];
            for (const doc of group.docs) {
              const full = await fetchDocJson("credit-notes", doc.id).catch(() => doc);
              const content = await generateCreditNote_PDF({ ...full, items: full.items || [] }, selectedCompany, { returnBase64: true });
              if (typeof content !== "string" || !content) throw new Error(`Could not generate PDF for ${doc.cnNumber}.`);
              attachments.push({ filename: `${doc.cnNumber}.pdf`, content });
            }
            return attachments;
          },
          onSuccess: async (recipients) => {
            await markDocsSent("credit-notes", group.docs.map((d: any) => d.id), recipients);
            await qc.invalidateQueries({ queryKey: ["credit-notes"] });
          },
        })}
        onAllDone={() => bulk.setSelectedIds(new Set())}
      />
    </>
  );
}
