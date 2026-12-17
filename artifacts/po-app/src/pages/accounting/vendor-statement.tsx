import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import { Download, Loader2, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";
import { generateVendorStatement_PDF } from "@/lib/pdf";
import { EmailSendDialog } from "@/components/email-send-dialog";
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

const vsTdClass = "px-4 py-3.5 text-left font-sans text-[16px] text-[#334155]";
const vsTdStrongClass = "px-4 py-3.5 text-left font-sans text-[16px] font-semibold text-[#334155]";
const vsTdRightClass = "px-4 py-3.5 text-right font-sans text-[16px] tabular-nums text-[#334155]";


interface VendorEntry {
  id: number;
  piNumber: string;
  piDate: string | null;
  amount: number;
  paidAmount: number;
  balance: number;
  status: string;
  currency: string;
}
interface VendorSummaryRow {
  name: string;
  billed: number;
  paid: number;
  balance: number;
  invoices: number;
}
interface VendorStmtData {
  vendor: string;
  vendorNames: string[];
  vendorSummary: VendorSummaryRow[];
  entries: VendorEntry[];
  totalBilled: number;
  totalPaid: number;
  balance: number;
}

function fmtAmt(n: number) {
  return new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}
function fmtDate(d: string | null) {
  if (!d) return "—";
  return new Date(d + "T00:00:00").toLocaleDateString("en-SG", { day: "2-digit", month: "short", year: "numeric" });
}

function readStmtQuery() {
  if (typeof window === "undefined") return { vendor: "", from: "", to: "" };
  const q = new URLSearchParams(window.location.search);
  return {
    vendor: q.get("vendor") || "",
    from: q.get("from") || "",
    to: q.get("to") || "",
  };
}

function buildStmtReturnPath(vendor: string, from: string, to: string) {
  const p = new URLSearchParams();
  if (vendor) p.set("vendor", vendor);
  if (from) p.set("from", from);
  if (to) p.set("to", to);
  const qs = p.toString();
  return qs ? `/accounting/vendor-statement?${qs}` : "/accounting/vendor-statement";
}

export default function VendorStatementPage() {
  const { selectedCompany } = useAuth();
  const [, navigate] = useLocation();

  const today       = new Date().toISOString().split("T")[0];
  const currentYear = new Date().getFullYear();
  const defaultFrom = `${currentYear}-01-01`;
  const initialQ = readStmtQuery();

  const [vendor, setVendor] = useState(initialQ.vendor);
  const [search, setSearch] = useState(initialQ.vendor);
  const [from, setFrom]     = useState(initialQ.from || defaultFrom);
  const [to, setTo]         = useState(initialQ.to || today);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);

  const { data, isLoading, isError, error } = useQuery<VendorStmtData>({
    queryKey: ["vendor-statement", vendor, from, to],
    queryFn: async () => {
      const p = new URLSearchParams();
      if (vendor) p.set("vendor", vendor);
      if (from)   p.set("from", from);
      if (to)     p.set("to", to);
      const r = await fetch(`/api/vendor-statement?${p}`, { credentials: "include" });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || "Failed to load"); }
      return r.json();
    },
    staleTime: 30_000,
  });

  const suggestions = (data?.vendorNames ?? []).filter(
    n => n.toLowerCase().includes(search.toLowerCase()) && n !== vendor
  );

  function syncUrl(nextVendor: string, nextFrom = from, nextTo = to) {
    navigate(buildStmtReturnPath(nextVendor, nextFrom, nextTo), { replace: true });
  }

  function selectVendor(name: string) {
    setVendor(name);
    setSearch(name);
    setShowSuggestions(false);
    syncUrl(name);
  }
  function clearVendor() {
    setVendor("");
    setSearch("");
    syncUrl("");
  }

  async function handleDownloadPDF() {
    if (!data || !vendor) return;
    setPdfLoading(true);
    try {
      await generateVendorStatement_PDF(
        selectedCompany as any, vendor, from || null, to || null,
        data.entries, { totalBilled: data.totalBilled, totalPaid: data.totalPaid, balance: data.balance }
      );
    } finally {
      setPdfLoading(false);
    }
  }

  const summary = data?.vendorSummary ?? [];
  const grandBilled  = summary.reduce((s, r) => s + r.billed,  0);
  const grandPaid    = summary.reduce((s, r) => s + r.paid,    0);
  const grandBalance = summary.reduce((s, r) => s + r.balance, 0);
  const canDownloadPdf = !!vendor && !!data && data.entries.length > 0;

  return (
    <div className="space-y-5 pb-20 animate-in fade-in duration-300">

      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={acctPageTitleClass}>Vendor Statement</h1>
        {canDownloadPdf && (
          <div className="flex items-center gap-2">
            <Button variant="outline" className="h-10 rounded-xl border-[#E5E7EB] text-[#334155]" onClick={handleDownloadPDF} disabled={pdfLoading}>
              {pdfLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              Download PDF Statement
            </Button>
            <EmailSendDialog
              triggerSize="sm"
              triggerLabel="Email"
              defaultSubject={`Vendor Statement — ${vendor} | ${(selectedCompany as any)?.name || "Company"}`}
              defaultBody={`Dear ${vendor},\n\nPlease find attached your Vendor Statement${from || to ? ` for the period ${from || "…"} to ${to || "…"}` : ""}.\n\nThank you.`}
              pdfFilename={`Vendor_Statement_${vendor.replace(/[^\w.-]+/g, "_")}.pdf`}
              generatePdf={async () => {
                const content = await generateVendorStatement_PDF(
                  selectedCompany as any, vendor, from || null, to || null,
                  data!.entries, { totalBilled: data!.totalBilled, totalPaid: data!.totalPaid, balance: data!.balance },
                  { returnBase64: true },
                );
                if (typeof content !== "string" || !content) throw new Error("Could not generate Vendor Statement PDF.");
                return content;
              }}
            />
          </div>
        )}
      </div>

      <ManagementTableCard>
        <div className={cn(acctToolbarClass, "lg:items-end")}>
          <div className="relative min-w-[220px] flex-1 max-w-md space-y-1">
            <Label className={acctFilterLabelClass}>Vendor Name</Label>
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                value={search}
                onChange={e => { setSearch(e.target.value); setShowSuggestions(true); if (!e.target.value) { setVendor(""); syncUrl(""); } }}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                placeholder="Search vendors… or leave blank to see all"
                className={cn(acctInputClass, "pl-10 pr-10")}
              />
              {vendor && (
                <button
                  onClick={clearVendor}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  title="Clear vendor filter"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full z-10 mt-1 max-h-48 overflow-y-auto rounded-xl border border-[#E5E7EB] bg-white shadow-lg">
                {suggestions.map(n => (
                  <button key={n} className="w-full px-3 py-2.5 text-left text-sm text-[#334155] hover:bg-[#F8FAFC]" onMouseDown={() => selectVendor(n)}>{n}</button>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-2.5">
            <div className="space-y-1">
              <Label className={acctFilterLabelClass}>From</Label>
              <Input
                type="date"
                value={from}
                max={to}
                onChange={e => {
                  const v = e.target.value;
                  setFrom(v);
                  syncUrl(vendor, v, to);
                }}
                className={cn(acctInputClass, "w-40")}
              />
            </div>
            <div className="space-y-1">
              <Label className={acctFilterLabelClass}>To</Label>
              <Input
                type="date"
                value={to}
                min={from}
                max={today}
                onChange={e => {
                  const v = e.target.value;
                  setTo(v);
                  syncUrl(vendor, from, v);
                }}
                className={cn(acctInputClass, "w-40")}
              />
            </div>
          </div>
        </div>
      </ManagementTableCard>

      {isLoading && <div className="text-center py-16 text-sm text-gray-400">Loading…</div>}
      {isError   && <div className="text-center py-16 text-sm text-red-500">{(error as Error).message}</div>}

      {/* ── All-vendors summary (when no vendor selected) ── */}
      {!vendor && !isLoading && data && (
        summary.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center mb-4">
              <Search className="h-5 w-5 text-gray-400" />
            </div>
            <p className="text-sm font-medium text-gray-600 mb-1">No vendor invoices found</p>
            <p className="text-xs text-gray-400">Try widening the date range above.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <ManagementTableCard>
              <ManagementTableContainer>
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-0">
                      <th className={acctThClass({ first: true })}>Vendor</th>
                      <th className={acctThClass({ align: "right" })}>Invoices</th>
                      <th className={acctThClass({ align: "right" })}>Total Billed</th>
                      <th className={acctThClass({ align: "right" })}>Total Paid</th>
                      <th className={acctThClass({ align: "right", last: true })}>Balance Due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.map((v) => (
                      <tr
                        key={v.name}
                        className={cn(acctTrClass, "cursor-pointer")}
                        onClick={() => selectVendor(v.name)}
                      >
                        <td className={vsTdStrongClass}>{v.name}</td>
                        <td className={vsTdRightClass}>{v.invoices}</td>
                        <td className={vsTdRightClass}>S$ {fmtAmt(v.billed)}</td>
                        <td className={vsTdRightClass}>S$ {fmtAmt(v.paid)}</td>
                        <td className={cn(vsTdRightClass, "font-semibold")}>
                          S$ {fmtAmt(v.balance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-[#E8EDF5] bg-[#F8FAFC]">
                      <td className={vsTdStrongClass}>Total — {summary.length} vendor{summary.length !== 1 ? "s" : ""}</td>
                      <td className={vsTdRightClass}>{summary.reduce((s, v) => s + v.invoices, 0)}</td>
                      <td className={cn(vsTdRightClass, "font-semibold")}>S$ {fmtAmt(grandBilled)}</td>
                      <td className={cn(vsTdRightClass, "font-semibold")}>S$ {fmtAmt(grandPaid)}</td>
                      <td className={cn(vsTdRightClass, "font-bold")}>S$ {fmtAmt(grandBalance)}</td>
                    </tr>
                  </tfoot>
                </table>
              </ManagementTableContainer>
            </ManagementTableCard>
          </div>
        )
      )}

      {/* ── Single vendor detail ── */}
      {data && vendor && (
        <div className="space-y-4">
          <button onClick={clearVendor} className="flex items-center gap-1.5 text-xs text-[#64748B] hover:text-[#0F172A] transition-colors">
            <X className="h-3.5 w-3.5" />
            Back to all vendors
          </button>

          <div className="overflow-hidden rounded-xl border border-[#E4E4E4] bg-white shadow-sm">
            <div className="grid grid-cols-3 divide-x divide-[#E8EDF5]">
              <div className="px-5 py-4">
                <p className="mb-1 text-[14px] font-semibold text-[#64748B]">Total Billed</p>
                <p className="text-[18px] font-semibold tabular-nums text-[#475569]">S$&nbsp;{fmtAmt(data.totalBilled)}</p>
              </div>
              <div className="px-5 py-4">
                <p className="mb-1 text-[14px] font-semibold text-[#64748B]">Total Paid</p>
                <p className="text-[18px] font-semibold tabular-nums text-[#475569]">S$&nbsp;{fmtAmt(data.totalPaid)}</p>
              </div>
              <div className="px-5 py-4">
                <p className="mb-1 text-[14px] font-semibold text-[#64748B]">Balance Due</p>
                <p className={cn("text-[18px] font-semibold tabular-nums", data.balance > 0 ? "text-[#111827]" : "text-[#CBD5E1]")}>
                  S$&nbsp;{fmtAmt(data.balance)}
                </p>
              </div>
            </div>
          </div>

          <ManagementTableCard>
            <ManagementTableContainer>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-0">
                    <th className={acctThClass({ first: true })}>Date</th>
                    <th className={acctThClass()}>PI Number</th>
                    <th className={acctThClass()}>Currency</th>
                    <th className={acctThClass()}>Status</th>
                    <th className={acctThClass({ align: "right" })}>Total</th>
                    <th className={acctThClass({ align: "right" })}>Paid</th>
                    <th className={acctThClass({ align: "right", last: true })}>Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {data.entries.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-5 py-16 text-center text-sm text-[#6B7280]">
                        No vendor invoices found for <span className="font-medium">{vendor}</span> in this period.
                      </td>
                    </tr>
                  )}
                  {data.entries.map(e => (
                    <tr
                      key={e.id}
                      className={cn(acctTrClass, "cursor-pointer")}
                      onClick={() => {
                        const returnTo = encodeURIComponent(buildStmtReturnPath(vendor, from, to));
                        navigate(`/vendor-invoices/${e.id}?returnTo=${returnTo}`);
                      }}
                    >
                      <td className={vsTdClass}>{fmtDate(e.piDate)}</td>
                      <td className={vsTdStrongClass}>{e.piNumber}</td>
                      <td className={vsTdClass}>{e.currency || "SGD"}</td>
                      <td className={vsTdClass}>
                        <span className={cn(
                          "inline-block rounded px-2 py-0.5 text-xs font-semibold",
                          e.status === "paid"    ? "bg-[#F1F5F9] text-[#64748B]" :
                          e.status === "partial" ? "bg-blue-50 text-blue-700 border border-blue-100" :
                                                   "bg-amber-50 text-amber-700 border border-amber-100"
                        )}>
                          {e.status === "paid" ? "Paid" : e.status === "partial" ? "Partial" : "Pending"}
                        </span>
                      </td>
                      <td className={vsTdRightClass}>S$ {fmtAmt(e.amount)}</td>
                      <td className={vsTdRightClass}>S$ {fmtAmt(e.paidAmount)}</td>
                      <td className={cn(vsTdRightClass, "font-semibold")}>
                        S$ {fmtAmt(e.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                {data.entries.length > 0 && (
                  <tfoot>
                    <tr className="border-t border-[#E8EDF5] bg-[#F8FAFC]">
                      <td colSpan={6} className={vsTdStrongClass}>Outstanding Balance</td>
                      <td className={cn(vsTdRightClass, "font-bold")}>
                        S$ {fmtAmt(data.balance)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </ManagementTableContainer>
          </ManagementTableCard>
        </div>
      )}
    </div>
  );
}
