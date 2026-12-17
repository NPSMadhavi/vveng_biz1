import { useEffect, useState, useMemo } from "react";
import { isoInBounds } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link, useLocation } from "wouter";
import { Search, Plus, ArrowRight, MailCheck, Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { cn, fmtDate } from "@/lib/utils";
import { usePagination } from "@/hooks/use-pagination";
import { Skeleton } from "@/components/ui/skeleton";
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

export default function VendorProformaInvoiceList() {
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

  const { data: docs, isLoading } = useQuery<any[]>({
    queryKey: ["vendor-proforma-invoices"],
    queryFn: async () => {
      const res = await fetch("/api/vendor-proforma-invoices", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load vendor vendor proforma invoices");
      return res.json();
    },
  });

  const filteredByDate = useMemo(() => {
    const all = docs ?? [];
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
  }, [docs, filterMode, filterYear, customFrom, customTo, workingYear.active, workingYear.from, workingYear.to]);

  const filtered = useMemo(() => filteredByDate.filter((d) => {
    const t = searchTerm.toLowerCase();
    return d.vpiNumber.toLowerCase().includes(t) || d.vendorName.toLowerCase().includes(t);
  }), [filteredByDate, searchTerm]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);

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
        title="Vendor Proforma Invoices"
        action={
          <Link href="/vendor-proforma-invoices/new">
            <Button
              className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={createButtonStyle}
            >
              <Plus className="mr-2 h-4 w-4" /> Create Vendor Proforma Invoice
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
            {filteredByDate.length} invoice{filteredByDate.length !== 1 ? "s" : ""}
            {filterMode !== "custom" ? ` in ${filterMode.toUpperCase()} ${filterYear}` : ""}
          </span>
        )}
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search by VPI Number or Vendor..."
          className="h-10 rounded-xl border border-[#E8EDF5] pl-9 shadow-sm"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
      </div>

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        {isLoading ? (
          <div className="space-y-3 p-6">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : filtered.length === 0 ? (
          <ManagementEmptyState
            title="No vendor proforma invoices found."
            description={searchTerm ? "Try adjusting your search." : "Create your first vendor proforma invoice to get started."}
            action={searchTerm ? <Button variant="link" onClick={() => setSearchTerm("")}>Clear search</Button> : undefined}
          />
        ) : (
          <ManagementTableContainer>
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-0 hover:bg-transparent">
                  <th className={thClass(true)}>VPI Number</th>
                  <th className={thClass()}>Date</th>
                  <th className={thClass()}>Vendor</th>
                  <th className={thClass()}>Amount</th>
                  <th className={thClass()}>Status</th>
                  <th className={thClass()}>Sent To</th>
                  <th className={thClass(false, true)}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map((doc) => (
                  <tr
                    key={doc.id}
                    className="cursor-pointer border-b border-[#E8EDF5] hover:bg-[#F8FAFC]"
                    onClick={() => setLocation(`/vendor-proforma-invoices/${doc.id}`)}
                  >
                    <td className="px-4 py-3.5 font-medium">{doc.vpiNumber}</td>
                    <td className="px-4 py-3.5 font-medium">{fmtDate(doc.createdAt)}</td>
                    <td className="px-4 py-3.5 font-medium">{doc.vendorName}</td>
                    <td className="px-4 py-3.5 font-medium">
                      {new Intl.NumberFormat("en-SG", { style: "currency", currency: doc.currency || "SGD" }).format(Number(doc.totalAmount))}
                    </td>
                    <td className="px-4 py-3.5">{getStatusBadge(doc.status)}</td>
                    <td className="px-4 py-3.5"><SentToCell emailSentTo={doc.emailSentTo} /></td>
                    <td className="px-4 py-3.5">
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground"><ArrowRight className="h-4 w-4" /></Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ManagementTableContainer>
        )}
      </ManagementTableCard>
    </div>
  );
}
