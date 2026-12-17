import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import { Plus, Search, Eye, Trash2, BookOpen } from "lucide-react";
import { cn, fmtDate } from "@/lib/utils";
import { usePagination } from "@/hooks/use-pagination";
import { ClosedYearBanner, usePeriodReadOnly, useWorkingYearBounds } from "@/components/financial-year-controls";
import { isoInBounds } from "@/lib/date-range";
import {
  ManagementTableCard,
  ManagementTableContainer,
} from "@/operations-8june/components/layout/ManagementPageUI";
import {
  acctFilterLabelClass,
  acctInputClass,
  acctPageTitleClass,
  acctThClass,
  acctToolbarClass,
  acctTrClass,
} from "@/pages/accounting/accounting-ui";

interface JournalEntry {
  id: number;
  companyId: number;
  entryDate: string;
  description: string;
  refType: string;
  refId: number | null;
  sourcePath?: string | null;
  status: string;
  createdBy: number;
  createdAt: string;
}

const MONTH_MAP: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

function normalizeEntryDate(val: unknown, fallbackYear = 2026): string {
  if (!val) return "";
  if (val instanceof Date && !isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, "0");
    const d = String(val.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof val === "string") {
    const s = val.trim();
    const mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (mIso) return `${mIso[1]}-${mIso[2]}-${mIso[3]}`;
    const mDmy = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
    if (mDmy) return `${mDmy[3]}-${mDmy[2]}-${mDmy[1]}`;
    const mNamed = s.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:[^\d]+(\d{4}))?/i);
    if (mNamed) {
      const mon = MONTH_MAP[mNamed[1].toLowerCase().slice(0, 3)] || "01";
      const day = mNamed[2].padStart(2, "0");
      const yr = mNamed[3] || fallbackYear;
      return `${yr}-${mon}-${day}`;
    }
  }
  return String(val);
}

async function fetchJournalEntries(): Promise<JournalEntry[]> {
  const res = await fetch("/api/journal-entries", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch journal entries");
  return res.json();
}

async function deleteEntry(id: number): Promise<void> {
  const res = await fetch(`/api/journal-entries/${id}`, { method: "DELETE", credentials: "include" });
  if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Failed to delete"); }
}

export default function JournalEntriesList() {
  const [, setLocation] = useLocation();
  const { canManage } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { readOnly } = usePeriodReadOnly();
  const workingYear = useWorkingYearBounds();

  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const { data: entries = [], isLoading, error } = useQuery({
    queryKey: ["journal-entries"],
    queryFn: fetchJournalEntries,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });

  const deleteMutation = useMutation({
    mutationFn: deleteEntry,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["journal-entries"] });
      toast({ title: "Journal entry deleted." });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const filtered = useMemo(() => {
    const list = entries.filter(e => {
      const normalizedDate = normalizeEntryDate(e.entryDate);
      const fromBound = fromDate || (workingYear.active ? workingYear.from : "");
      const toBound = toDate || (workingYear.active ? workingYear.to : "");
      if (fromBound && normalizedDate && normalizedDate < fromBound) return false;
      if (toBound && normalizedDate && normalizedDate > toBound) return false;
      if (workingYear.active && !fromDate && !toDate && !isoInBounds(normalizedDate, workingYear.from, workingYear.to)) return false;
      if (search) {
        const q = search.toLowerCase();
        return e.description.toLowerCase().includes(q) || String(e.id).includes(q);
      }
      return true;
    });

    // Strictly sort newest / most recent at the starting:
    // First by date descending (newest date first), then by ID descending (newest ID first)
    return list.slice().sort((a, b) => {
      const dA = normalizeEntryDate(a.entryDate);
      const dB = normalizeEntryDate(b.entryDate);
      if (dA !== dB) return dB.localeCompare(dA);
      return (b.id ?? 0) - (a.id ?? 0);
    });
  }, [entries, fromDate, toDate, search, workingYear.active, workingYear.from, workingYear.to]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);

  if (error) return (
    <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3 text-center">
      <BookOpen className="h-12 w-12 text-muted-foreground/40" />
      <p className="text-muted-foreground text-sm">Failed to load journal entries.</p>
    </div>
  );

  return (
    <div className="space-y-5 animate-in fade-in duration-300 pb-20">
      <ClosedYearBanner />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={acctPageTitleClass}>Journal Entries</h1>
        {!readOnly && (
          <Button
            className="h-10 gap-2 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
            style={{
              backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
              backgroundColor: "#2B7BE8",
              borderColor: "transparent",
            }}
            onClick={() => setLocation("/accounting/journal-entries/new")}
          >
            <Plus className="h-4 w-4" /> New Journal Entry
          </Button>
        )}
      </div>

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        <div className={acctToolbarClass}>
          <div className="flex min-w-0 flex-1 flex-wrap items-end gap-2.5">
            <div className="relative min-w-[220px] flex-1 max-w-md space-y-1">
              <label className={acctFilterLabelClass}>Search</label>
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  placeholder="Search description…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className={cn(acctInputClass, "pl-10")}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className={acctFilterLabelClass}>From</label>
              <Input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className={cn(acctInputClass, "w-40")} />
            </div>
            <div className="space-y-1">
              <label className={acctFilterLabelClass}>To</label>
              <Input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className={cn(acctInputClass, "w-40")} />
            </div>
            {(fromDate || toDate || search) && (
              <Button variant="ghost" className="h-10 text-[14px]" onClick={() => { setSearch(""); setFromDate(""); setToDate(""); }}>
                Clear
              </Button>
            )}
          </div>
        </div>

        {isLoading ? (
          <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
        ) : filtered.length === 0 ? (
          <p className="py-16 text-center text-sm text-[#6B7280]">
            {entries.length === 0
              ? "No journal entries yet. Create your first manual entry."
              : "No entries match your filter."}
          </p>
        ) : (
          <ManagementTableContainer>
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-0">
                  {["ID", "Date", "Description", "Type", "Status", "Actions"].map((label, index, arr) => (
                    <th
                      key={label}
                      className={acctThClass({
                        first: index === 0,
                        last: index === arr.length - 1,
                        align: label === "Actions" ? "right" : "left",
                        className: label === "ID" ? "w-24" : label === "Actions" ? "w-28" : undefined,
                      })}
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map(entry => (
                  <tr key={entry.id} className={acctTrClass}>
                    <td className="px-4 py-2.5 text-left text-sm text-[#475569]">
                      JE-{String(entry.id).padStart(4, "0")}
                    </td>
                    <td className="px-4 py-2.5 text-left text-sm text-[#475569]">{fmtDate(normalizeEntryDate(entry.entryDate))}</td>
                    <td className="max-w-xs truncate px-4 py-2.5 text-left text-sm text-[#475569]">{entry.description}</td>
                    <td className="px-4 py-2.5 text-left text-sm text-[#475569]">
                      {entry.refType === "manual" || !entry.refType
                        ? <Badge variant="secondary" className="text-[11px] font-medium">Manual</Badge>
                        : (
                          <button
                            type="button"
                            className={entry.sourcePath ? "underline-offset-2 hover:underline" : undefined}
                            onClick={() => entry.sourcePath && setLocation(entry.sourcePath)}
                            disabled={!entry.sourcePath}
                          >
                            <Badge className="bg-violet-100 text-[11px] font-medium text-violet-700 hover:bg-violet-100">
                              {entry.refType === "vendor_invoice" ? "Vendor Invoice"
                                : entry.refType === "vendor_payment" ? "Vendor Payment"
                                : entry.refType === "invoice" ? "Invoice"
                                : entry.refType.replace(/_/g, " ")}
                            </Badge>
                          </button>
                        )
                      }
                    </td>
                    <td className="px-4 py-2.5 text-left text-sm text-[#475569]">
                      <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-[11px] font-medium text-emerald-700">
                        {entry.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost" size="sm"
                          className="h-7 w-7 p-0 text-[#64748B] hover:text-[#0F172A]"
                          title="View entry"
                          onClick={() => setLocation(`/accounting/journal-entries/${entry.id}`)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        {canManage && !readOnly && entry.refType === "manual" && (
                          <Button
                            variant="ghost" size="sm"
                            className="h-7 w-7 p-0 text-[#64748B] hover:text-destructive"
                            title="Delete entry"
                            onClick={() => setDeleteId(entry.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ManagementTableContainer>
        )}
      </ManagementTableCard>

      <AlertDialog open={deleteId !== null} onOpenChange={open => { if (!open) setDeleteId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete journal entry?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete JE-{String(deleteId ?? 0).padStart(4, "0")} and all its lines. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (deleteId !== null) { deleteMutation.mutate(deleteId); setDeleteId(null); } }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
