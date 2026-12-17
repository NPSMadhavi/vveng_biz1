import { WalletCards } from "lucide-react";
import { paymentPrimaryButtonClass, paymentPrimaryButtonStyle } from "@/components/payment-dialog";
import { OptionalMark } from "@/components/optional-mark";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Banknote, Search, Loader2, CheckCircle2, ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { BankAccountField } from "@/components/bank-account-field";
import { useAuth } from "@/contexts/auth-context";
import { EmailSendDialog } from "@/components/email-send-dialog";
import { generateAPAgingReport_PDF } from "@/lib/pdf";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  ManagementTableCard,
  ManagementTableContainer,
} from "@/operations-8june/components/layout/ManagementPageUI";
import {
  acctFilterLabelClass,
  acctInputClass,
  acctPageTitleClass,
  acctTdClass,
  acctTdRightClass,
  acctTdStrongClass,
  acctThClass,
  acctToolbarClass,
  acctTrClass,
} from "@/pages/accounting/accounting-ui";


interface OpenPi {
  id: number; piNumber: string; piDate: string | null;
  totalAmount: number; paidAmount: number; outstanding: number;
  currency: string; status: string;
}
interface AgingVendor {
  vendorName: string;
  total: number;
  current?: number;
  b1_30?: number;
  b31_60?: number;
  b61_90?: number;
  b91plus?: number;
}
interface AgingData {
  vendors: AgingVendor[];
  totals: { total: number; current?: number; b1_30?: number; b31_60?: number; b61_90?: number; b91plus?: number };
}

function fmtAmt(n: number) {
  return new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}
function fmtDate(d: string | null) {
  if (!d) return "—";
  return new Date(d + "T00:00:00").toLocaleDateString("en-SG", { day: "2-digit", month: "short", year: "numeric" });
}
function computeFifo(pis: OpenPi[], total: number): Record<number, number> {
  let rem = total;
  const out: Record<number, number> = {};
  for (const pi of pis) {
    if (rem <= 0.004) break;
    const alloc = Math.min(pi.outstanding, rem);
    if (alloc > 0.004) { out[pi.id] = alloc; rem -= alloc; }
  }
  return out;
}

// ── Inline PI list shown when vendor row is expanded ────────────────────────
function VendorPiDetail({ vendorName }: { vendorName: string }) {
  const { data, isLoading } = useQuery<{ invoices: OpenPi[] }>({
    queryKey: ["ap-vendor-invoices", vendorName],
    queryFn: async () => {
      const r = await fetch(`/api/ap/vendor-invoices?vendorName=${encodeURIComponent(vendorName)}`, { credentials: "include" });
      if (!r.ok) throw new Error("Failed to load");
      return r.json();
    },
    staleTime: 30_000,
  });

  if (isLoading) return <div className="py-3 text-center text-xs text-gray-400"><Loader2 className="h-3.5 w-3.5 animate-spin inline mr-1.5" />Loading…</div>;
  const pis = data?.invoices ?? [];
  if (pis.length === 0) return <div className="py-3 text-center text-xs text-gray-400">No open vendor invoices.</div>;

  const totalOutstanding = pis.reduce((s, p) => s + p.outstanding, 0);
  const totalInvoice     = pis.reduce((s, p) => s + p.totalAmount, 0);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-gray-200 bg-gray-50/80">
            <th className="text-left px-4 py-2 font-semibold text-gray-500 uppercase tracking-wider pl-12">PI Number</th>
            <th className="text-left px-4 py-2 font-semibold text-gray-500 uppercase tracking-wider">Date</th>
            <th className="text-right px-4 py-2 font-semibold text-gray-500 uppercase tracking-wider">Total</th>
            <th className="text-right px-4 py-2 font-semibold text-gray-500 uppercase tracking-wider">Paid</th>
            <th className="text-right px-4 py-2 font-semibold text-gray-500 uppercase tracking-wider">Outstanding</th>
          </tr>
        </thead>
        <tbody>
          {pis.map(pi => (
            <tr key={pi.id} className="border-b border-gray-100 hover:bg-gray-50/40">
              <td className="px-4 py-2.5 pl-12 font-mono font-semibold text-gray-700">{pi.piNumber}</td>
              <td className="px-4 py-2.5 text-gray-500">{fmtDate(pi.piDate)}</td>
              <td className="px-4 py-2.5 text-right font-mono text-gray-600">{fmtAmt(pi.totalAmount)}</td>
              <td className="px-4 py-2.5 text-right font-mono text-gray-400">{fmtAmt(pi.paidAmount)}</td>
              <td className="px-4 py-2.5 text-right font-mono font-semibold text-orange-600">{fmtAmt(pi.outstanding)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-gray-50 border-t-2 border-gray-200">
            <td className="px-4 py-2.5 pl-12 text-xs font-bold text-gray-600 uppercase tracking-wider" colSpan={2}>
              Total ({pis.length} PI{pis.length !== 1 ? "s" : ""})
            </td>
            <td className="px-4 py-2.5 text-right font-mono font-bold text-gray-700">{fmtAmt(totalInvoice)}</td>
            <td className="px-4 py-2.5 text-right font-mono font-bold text-gray-400">{fmtAmt(totalInvoice - totalOutstanding)}</td>
            <td className="px-4 py-2.5 text-right font-mono font-bold text-orange-700">{fmtAmt(totalOutstanding)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

// ── Bulk Vendor Payment Dialog ───────────────────────────────────────────────
interface BulkVendorPaymentDialogProps {
  open: boolean; onClose: () => void; vendorName: string; onSuccess: () => void;
}

function BulkVendorPaymentDialog({ open, onClose, vendorName, onSuccess }: BulkVendorPaymentDialogProps) {
  const today = new Date().toISOString().split("T")[0];
  const { toast } = useToast();
  const [payDate, setPayDate] = useState(today);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("bank_transfer");
  const [payBank, setPayBank] = useState("");
  const [bankRef, setBankRef] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [mode, setMode] = useState<"auto" | "manual">("auto");
  const [manualAmounts, setManualAmounts] = useState<Record<number, string>>({});
  const [manualChecked, setManualChecked] = useState<Set<number>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  const { data: piData, isLoading: piLoading } = useQuery<{ invoices: OpenPi[] }>({
    queryKey: ["ap-vendor-invoices", vendorName],
    queryFn: async () => {
      const r = await fetch(`/api/ap/vendor-invoices?vendorName=${encodeURIComponent(vendorName)}`, { credentials: "include" });
      if (!r.ok) throw new Error("Failed to load vendor invoices");
      return r.json();
    },
    enabled: open && !!vendorName,
    staleTime: 10_000,
  });

  const pis = piData?.invoices ?? [];
  const totalAmountNum = parseFloat(payAmount) || 0;
  const isCash = payMethod === "cash";

  const fifoAllocations = computeFifo(pis, totalAmountNum);
  const effectiveAllocations: Record<number, number> = mode === "auto"
    ? fifoAllocations
    : Object.fromEntries([...manualChecked].map(id => [id, parseFloat(manualAmounts[id] || "0") || 0]).filter(([, v]) => (v as number) > 0));

  const totalAllocated = Object.values(effectiveAllocations).reduce((s, v) => s + v, 0);
  const shortfall = Math.max(0, totalAllocated - totalAmountNum);

  function toggleManual(piId: number, outstanding: number) {
    setManualChecked(prev => {
      const s = new Set(prev);
      if (s.has(piId)) { s.delete(piId); }
      else { s.add(piId); if (!manualAmounts[piId]) setManualAmounts(a => ({ ...a, [piId]: outstanding.toFixed(2) })); }
      return s;
    });
  }

  function reset() {
    setPayDate(today); setPayAmount(""); setPayMethod("bank_transfer");
    setBankRef(""); setPayNotes(""); setMode("auto");
    setManualAmounts({}); setManualChecked(new Set());
  }

  async function handleSubmit() {
    if (!totalAmountNum || totalAmountNum <= 0) { toast({ title: "Enter payment amount", variant: "destructive" }); return; }
    if (totalAllocated < 0.004) { toast({ title: "Select at least one PI to pay", variant: "destructive" }); return; }
    if (shortfall > 0.004) { toast({ title: "Allocation exceeds payment amount", variant: "destructive" }); return; }
    if (!isCash && !bankRef.trim()) { toast({ title: "Bank reference required for non-cash payments", variant: "destructive" }); return; }

    const allocations = Object.entries(effectiveAllocations)
      .filter(([, amt]) => amt > 0.004)
      .map(([vendorInvoiceId, amount]) => ({ vendorInvoiceId: parseInt(vendorInvoiceId), amount }));

    setSubmitting(true);
    try {
      const r = await fetch("/api/ap/bulk-payment", {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ vendorName, paymentDate: payDate, paymentMethod: payMethod, paymentAccount: payBank || null, bankRef: bankRef.trim() || null, totalAmount: totalAmountNum, allocations, notes: payNotes.trim() || null }),
      });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || "Failed"); }
      const result = await r.json();
      toast({ title: "Payment recorded", description: `${result.processed} vendor invoice(s) paid — S$${fmtAmt(result.totalPaid)} total` });
      reset(); onSuccess(); onClose();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) { reset(); onClose(); } }}>
      <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col overflow-hidden rounded-[22px] border border-[#E2E8F0] bg-white p-0 shadow-[0_24px_60px_rgba(15,23,42,0.18)] sm:max-w-3xl [&>button]:right-5 [&>button]:top-5 [&>button]:flex [&>button]:h-9 [&>button]:w-9 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:text-[#334155] [&>button]:opacity-100 [&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC]">
        <div className="relative shrink-0 overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-4 pt-5">
          <div
            className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
            aria-hidden
          />
          <DialogHeader className="relative space-y-0 text-left">
            <div className="flex items-start gap-3 pr-10">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                <Banknote className="h-5 w-5" strokeWidth={2.1} />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[21px] font-bold tracking-tight text-[#0F172A]">
                  Pay Vendor — {vendorName}
                </DialogTitle>
                <p className="mt-1 text-[13px] text-[#64748B]">
                  Record vendor payment and allocate to outstanding purchase invoices
                </p>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Payment Date <span className="text-destructive">*</span></Label>
              <Input type="date" value={payDate} max={today} onChange={e => setPayDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Amount Paid (SGD) <span className="text-destructive">*</span></Label>
              <Input type="text" inputMode="decimal" placeholder="0.00" value={payAmount} onChange={e => setPayAmount(e.target.value)} />
            </div>
          </div>
          <BankAccountField
            paymentMethod={payMethod}
            onPaymentMethodChange={setPayMethod}
            selectedBankAccount={payBank}
            onBankAccountChange={setPayBank}
            paymentMethods={[
              { value: "bank_transfer", label: "Bank Transfer" },
              { value: "cheque", label: "Cheque" },
              { value: "online", label: "Online Payment" },
              { value: "cash", label: "Cash" },
              { value: "other", label: "Other" },
            ]}
          />
          {!isCash && (
            <div className="space-y-1.5">
              <Label>Bank Reference / UTR <span className="text-destructive">*</span></Label>
              <Input placeholder="e.g. OCBC-2026-001234, UTR12345678" value={bankRef} onChange={e => setBankRef(e.target.value)} />
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Notes <OptionalMark /></Label>
            <Input placeholder="Internal notes" value={payNotes} onChange={e => setPayNotes(e.target.value)} />
          </div>

          <div className="border-t pt-4">
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-semibold text-gray-700">Allocate to Vendor Invoices (PIs)</p>
              <div className="flex rounded-md border border-gray-200 overflow-hidden text-xs">
                <button className={cn("px-3 py-1.5 font-medium transition-colors", mode === "auto" ? "bg-blue-600 text-white" : "bg-white text-gray-600 hover:bg-gray-50")} onClick={() => setMode("auto")}>Auto (FIFO)</button>
                <button className={cn("px-3 py-1.5 font-medium transition-colors border-l border-gray-200", mode === "manual" ? "bg-blue-600 text-white" : "bg-white text-gray-600 hover:bg-gray-50")} onClick={() => setMode("manual")}>Manual</button>
              </div>
            </div>

            {piLoading && <div className="text-center py-4 text-sm text-gray-400"><Loader2 className="h-4 w-4 animate-spin inline mr-2" />Loading…</div>}
            {!piLoading && pis.length === 0 && <div className="text-center py-6 text-sm text-gray-400">No open vendor invoices for this vendor.</div>}

            {!piLoading && pis.length > 0 && (
              <div className="border border-gray-200 rounded-lg overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      {mode === "manual" && <th className="w-8 px-3 py-2"></th>}
                      <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase">PI Number</th>
                      <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Date</th>
                      <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Total</th>
                      <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Outstanding</th>
                      <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Paying</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pis.map(pi => {
                      const alloc = effectiveAllocations[pi.id] ?? 0;
                      const isChecked = manualChecked.has(pi.id);
                      return (
                        <tr key={pi.id} className={cn("border-b border-gray-100", mode === "manual" && isChecked ? "bg-blue-50" : "")}>
                          {mode === "manual" && (
                            <td className="px-3 py-2">
                              <input type="checkbox" checked={isChecked} onChange={() => toggleManual(pi.id, pi.outstanding)} className="rounded border-gray-300 accent-blue-600" />
                            </td>
                          )}
                          <td className="px-3 py-2 font-mono font-semibold text-gray-800">{pi.piNumber}</td>
                          <td className="px-3 py-2 text-gray-500">{fmtDate(pi.piDate)}</td>
                          <td className="px-3 py-2 text-right font-mono text-gray-700">{fmtAmt(pi.totalAmount)}</td>
                          <td className="px-3 py-2 text-right font-mono text-orange-600 font-medium">{fmtAmt(pi.outstanding)}</td>
                          <td className="px-3 py-2 text-right">
                            {mode === "auto" ? (
                              <span className={cn("font-mono font-semibold", alloc > 0 ? "text-blue-700" : "text-gray-300")}>{alloc > 0 ? fmtAmt(alloc) : "—"}</span>
                            ) : isChecked ? (
                              <Input type="text" inputMode="decimal" className="w-28 h-7 text-xs text-right font-mono ml-auto" value={manualAmounts[pi.id] ?? ""} onChange={e => setManualAmounts(a => ({ ...a, [pi.id]: e.target.value }))} />
                            ) : (
                              <span className="text-gray-300 font-mono">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {totalAmountNum > 0 && (
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-600">Total Payment Amount</span>
                <span className="font-mono font-semibold text-gray-900">S$ {fmtAmt(totalAmountNum)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Allocated to Vendor Invoices</span>
                <span className={cn("font-mono font-semibold", totalAllocated > 0 ? "text-blue-700" : "text-gray-400")}>
                  S$ {fmtAmt(totalAllocated)}{Object.keys(effectiveAllocations).length > 0 ? ` (${Object.keys(effectiveAllocations).length} PI)` : ""}
                </span>
              </div>
              {shortfall > 0.004 && (
                <div className="flex justify-between border-t pt-2 mt-1">
                  <span className="text-red-600 font-medium">Allocation exceeds payment!</span>
                  <span className="font-mono font-semibold text-red-600">-S$ {fmtAmt(shortfall)}</span>
                </div>
              )}
              <p className="text-xs text-gray-400 border-t pt-2 mt-1">
                {isCash ? "Cash: separate JEs posted per PI." : "Bank: single combined JE posted (DR AP / CR Bank)."}
              </p>
            </div>
          )}
        </div>

        <DialogFooter className="flex shrink-0 flex-row items-center justify-end gap-3 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-3 sm:justify-end sm:space-x-0">
          <Button
            variant="outline"
            onClick={() => { reset(); onClose(); }}
            className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 text-[15px] font-semibold text-[#334155] hover:bg-[#F8FAFC]"
          >
            Cancel
          </Button>
          <Button
            className={paymentPrimaryButtonClass}
            style={paymentPrimaryButtonStyle}
            onClick={handleSubmit}
            disabled={submitting || piLoading}
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <WalletCards className="h-4 w-4" />}
            Payment Record
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Main Page ────────────────────────────────────────────────────────────────
export default function ApPaymentsPage() {
  const { selectedCompany } = useAuth();
  const today = new Date().toISOString().split("T")[0];
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [payingVendor, setPayingVendor] = useState<string | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, error, refetch } = useQuery<AgingData>({
    queryKey: ["ap-aging", today],
    queryFn: async () => {
      const r = await fetch(`/api/ap-aging?asOf=${today}`, { credentials: "include" });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || "Failed to load"); }
      return r.json();
    },
    staleTime: 30_000,
  });

  const vendors = (data?.vendors ?? []).filter(v =>
    !search.trim() || v.vendorName.toLowerCase().includes(search.trim().toLowerCase())
  );
  const grandTotal = data?.totals?.total ?? 0;

  function toggleExpanded(name: string) {
    setExpanded(prev => { const s = new Set(prev); s.has(name) ? s.delete(name) : s.add(name); return s; });
  }

  function handleSuccess() {
    qc.invalidateQueries({ queryKey: ["ap-aging"] });
    qc.invalidateQueries({ queryKey: ["ap-vendor-invoices"] });
    refetch();
  }

  return (
    <div className="space-y-5 pb-20 animate-in fade-in duration-300">

      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={acctPageTitleClass}>Accounts Payable</h1>
      </div>

      <ManagementTableCard>
        <div className={cn(acctToolbarClass, "lg:items-center")}>
          <div className="relative w-full min-w-[220px] max-w-md flex-1">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              placeholder="Search vendor…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className={cn(acctInputClass, "pl-10")}
            />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            {vendors.length > 0 && (
              <EmailSendDialog
                triggerSize="sm"
                triggerLabel="Email"
                triggerClassName="h-10 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF] [&_svg]:text-[#2563EB]"
                defaultSubject={`AP Payments Outstanding as of ${today} | ${(selectedCompany as any)?.name || "Company"}`}
                defaultBody={`Dear Sir/Madam,\n\nPlease find attached the AP Payments outstanding report as of ${today}.\n\nThank you.`}
                pdfFilename={`AP_Payments_${today}.pdf`}
                generatePdf={async () => {
                  const rows = vendors.map(v => ({
                    name: v.vendorName,
                    current: v.current ?? v.total,
                    b1_30: v.b1_30 ?? 0,
                    b31_60: v.b31_60 ?? 0,
                    b61_90: v.b61_90 ?? 0,
                    b91plus: v.b91plus ?? 0,
                    total: v.total,
                  }));
                  const totals = {
                    current: data?.totals?.current ?? grandTotal,
                    b1_30: data?.totals?.b1_30 ?? 0,
                    b31_60: data?.totals?.b31_60 ?? 0,
                    b61_90: data?.totals?.b61_90 ?? 0,
                    b91plus: data?.totals?.b91plus ?? 0,
                    total: grandTotal,
                  };
                  const content = await generateAPAgingReport_PDF(selectedCompany as any, today, rows, totals, { returnBase64: true });
                  if (typeof content !== "string" || !content) throw new Error("Could not generate AP Payments PDF.");
                  return content;
                }}
              />
            )}
            {grandTotal > 0 && (
              <div className="rounded-xl border border-[#BFDBFE] bg-[#0F172A] px-4 py-2 text-white shadow-[0_2px_8px_rgba(43,123,232,0.18)]">
                <p className="text-[11px] font-medium text-[#93C5FD]">Total Payable</p>
                <p className="text-[15px] font-bold tabular-nums">S$ {fmtAmt(grandTotal)}</p>
              </div>
            )}
          </div>
        </div>

      {isLoading && <p className="py-16 text-center text-sm text-[#6B7280]"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Loading…</p>}
      {isError   && <p className="py-16 text-center text-sm text-red-600">{(error as Error).message}</p>}

      {data && (
          <ManagementTableContainer>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-0">
                <th className={acctThClass({ first: true })}>Vendor</th>
                <th className={acctThClass({ align: "right" })}>Outstanding (SGD)</th>
                <th className={acctThClass({ align: "right", last: true })}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {vendors.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-5 py-16 text-center text-sm text-[#6B7280]">
                    {search ? "No vendors match your search." : "No outstanding payables."}
                  </td>
                </tr>
              )}
              {vendors.map(v => {
                const isOpen = expanded.has(v.vendorName);
                return (
                  <>
                    <tr key={v.vendorName} className={cn(acctTrClass, isOpen && "bg-[#EFF6FF]")}>
                      <td className="px-4 py-3.5">
                        <button
                          className="group flex items-center gap-2 text-left text-base font-semibold text-[#111827] transition-colors hover:text-[#2563EB]"
                          onClick={() => toggleExpanded(v.vendorName)}
                        >
                          {isOpen
                            ? <ChevronDown className="h-4 w-4 shrink-0 text-[#2563EB]" />
                            : <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8] group-hover:text-[#2563EB]" />
                          }
                          {v.vendorName}
                        </button>
                      </td>
                      <td className={cn(acctTdRightClass, "font-semibold")}>
                        S$ {fmtAmt(v.total)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <Button
                          size="sm"
                          className="h-9 gap-1.5 rounded-xl bg-[#2563EB] text-sm hover:bg-[#1D4ED8]"
                          onClick={() => setPayingVendor(v.vendorName)}
                        >
                          <Banknote className="h-4 w-4" />Pay Vendor
                        </Button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr key={`${v.vendorName}-detail`} className={acctTrClass}>
                        <td colSpan={3} className="p-0">
                          <div className="my-1 ml-5 rounded border-l-4 border-[#93C5FD]">
                            <VendorPiDetail vendorName={v.vendorName} />
                          </div>
                        </td>
                      </tr>
                    )}
                  </>
                );
              })}
            </tbody>
          </table>
          </ManagementTableContainer>
      )}
      </ManagementTableCard>

      <p className="text-sm text-[#94A3B8]">Click a vendor name to view their open invoices. Use the aging report for historical snapshots.</p>

      {payingVendor && (
        <BulkVendorPaymentDialog
          open={!!payingVendor}
          onClose={() => setPayingVendor(null)}
          vendorName={payingVendor}
          onSuccess={handleSuccess}
        />
      )}
    </div>
  );
}
