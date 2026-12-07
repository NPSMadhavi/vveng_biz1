import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/auth-context";
import { Download, Loader2, Info, ChevronDown, ChevronRight, RefreshCw, ArrowUp, ArrowDown, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { generateGstF5_PDF } from "@/lib/pdf";
import { formatExchangeRate } from "@/lib/currencies";
import {
  evaluateBox5Purchase,
  contributesToBox5,
  contributesToBox7,
  isExemptSupplyText,
  shouldShowExpenseInGstF5,
  shouldShowIncomeInGstF5,
  shouldShowSalesInvoiceInGstF5,
  shouldShowVendorInvoiceInGstF5,
  isPayrollOrEmployeeExpense,
} from "@workspace/gst-sg";

// ─── Types ──────────────────────────────────────────────────────────────────

interface F5Data {
  period: { from: string | null; to: string | null };
  company: { name: string; gstRegistrationNo: string | null; address: string | null };
  gstRate: number;
  box1: number; box2: number; box3: number; box4: number; box5: number;
  box6: number; box7: number; box8: number;
  invoices: Array<{
    id: number; invNumber: string; customerName: string;
    issueDate: string | null; netAmount: number; gstAmount: number;
    totalAmount: number; status: string;
    currency?: string;
    exchangeRate?: number;
    netAmountSGD?: number;
    gstAmountSGD?: number;
    totalAmountSGD?: number;
    gstTreatment?: string;
    gstTaxCode?: string;
  }>;
  vendorInvoices: Array<{
    id: number; piNumber: string; vendorName: string;
    piDate: string | null; netAmount: number; gstAmount: number;
    netAmountSGD?: number; gstAmountSGD?: number;
    totalAmount: number; totalAmountSGD?: number;
    gstTreatment: string; currency: string;
    exchangeRate?: number;
  }>;
  expenses: Array<{
    id: number; vendorName: string; description: string; category: string;
    expenseDate: string; amount: number; gstAmount: number; currency: string;
    gstTreatment?: string; gstClaimable?: boolean;
  }>;
  incomeRecords?: Array<{
    id: number; payerName: string; description: string; category: string;
    incomeDate: string; amount: number; gstAmount: number;
    amountSGD?: number; gstAmountSGD?: number;
    gstTreatment: string; currency: string; exchangeRate?: number;
  }>;
}

type VendorPurchaseRow = {
  rowKey: number;
  source: "vendor_invoice" | "expense";
  piNumber: string;
  vendorName: string;
  piDate: string | null;
  currency: string;
  exchangeRate: number;
  gstTreatment: string;
  netAmount: number;
  netAmountSGD: number;
  gstAmount: number;
  gstAmountSGD: number;
  totalAmount: number;
  totalAmountSGD: number;
  description?: string;
};

// ─── Constants ───────────────────────────────────────────────────────────────

const YEAR = new Date().getFullYear();
const CURRENT_Q = Math.floor(new Date().getMonth() / 3);

const QUARTERS = [
  { label: "Q1", sublabel: "Jan – Mar", from: "-01-01", to: "-03-31" },
  { label: "Q2", sublabel: "Apr – Jun", from: "-04-01", to: "-06-30" },
  { label: "Q3", sublabel: "Jul – Sep", from: "-07-01", to: "-09-30" },
  { label: "Q4", sublabel: "Oct – Dec", from: "-10-01", to: "-12-31" },
];

// Exact IRAS F5 box descriptions
const IRAS_BOXES = [
  { num: 1, label: "Total value of standard-rated supplies", desc: "Taxable supplies made at the prevailing GST rate (excludes GST)" },
  { num: 2, label: "Total value of zero-rated supplies",    desc: "Supplies made at 0% GST (e.g. exports, international services)" },
  { num: 3, label: "Total value of exempt supplies",        desc: "Interest from bank deposits/loans, sale of shares/bonds, residential property rental/sale, IPM, qualifying financial services, digital payment tokens" },
  { num: 4, label: "Total value of (1) + (2) + (3)",         desc: "Total value of supplies declared in Part I (Box 1 + Box 2 + Box 3)" },
  { num: 5, label: "Total value of taxable purchases",      desc: "Taxable purchases & expenses (office, IT, professional, manpower, freight, imports). Includes zero-rated purchases at 0%. Excludes salaries, CPF, medical, private, residential rental, non-GST suppliers" },
  { num: 6, label: "Output tax due",                        desc: "GST collected on standard-rated supplies" },
  { num: 7, label: "Less: Input tax and refunds claimed",   desc: "Claimable GST on standard-rated / import purchases (Box 7 = 0 for zero-rated purchases)" },
  { num: 8, label: "Net GST to be paid to / claimed from Comptroller", desc: "Box 6 minus Box 7. Positive = payable to IRAS; Negative = claimable from IRAS." },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmtAmt(n: number) {
  return new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

function fmtDate(d: string | null) {
  if (!d) return "—";
  const dt = new Date(d + "T00:00:00");
  return dt.toLocaleDateString("en-SG", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtDateLong(d: string | null) {
  if (!d) return "—";
  const dt = new Date(d + "T00:00:00");
  return dt.toLocaleDateString("en-SG", { day: "numeric", month: "long", year: "numeric" });
}

// ─── SortTh — standalone so it doesn't remount on every parent re-render ─────

type VISortKey =
  | "piNumber"
  | "vendorName"
  | "piDate"
  | "currency"
  | "exchangeRate"
  | "gstTreatment"
  | "netAmount"
  | "netAmountSGD"
  | "gstAmount"
  | "gstAmountSGD"
  | "totalAmount"
  | "totalAmountSGD";

type InvSortKey =
  | "invNumber"
  | "customerName"
  | "issueDate"
  | "status"
  | "currency"
  | "exchangeRate"
  | "netAmount"
  | "netAmountSGD"
  | "gstAmount"
  | "gstAmountSGD"
  | "totalAmount"
  | "totalAmountSGD";

interface SortThProps<T extends string = string> {
  col: T;
  sortKey: T;
  sortDir: "asc" | "desc";
  onSort: (col: T) => void;
  right?: boolean;
  className?: string;
  children: React.ReactNode;
}

function SortTh<T extends string = string>({ col, sortKey, sortDir, onSort, right, className, children }: SortThProps<T>) {
  const active = sortKey === col;
  return (
    <th
      className={cn(
        "px-4 py-2 text-xs font-semibold cursor-pointer select-none hover:text-foreground group",
        active ? "text-foreground" : "text-muted-foreground",
        right ? "text-right" : "text-left",
        className,
      )}
      onClick={() => onSort(col)}
    >
      <span className={cn("inline-flex items-center gap-1", right ? "justify-end w-full" : "")}>
        {children}
        {active
          ? (sortDir === "asc" ? <ArrowUp className="h-3 w-3 text-primary shrink-0" /> : <ArrowDown className="h-3 w-3 text-primary shrink-0" />)
          : <ArrowUpDown className="h-3 w-3 shrink-0 opacity-0 group-hover:opacity-40 transition-opacity" />}
      </span>
    </th>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function GstF5Page() {
  const { selectedCompany } = useAuth();
  const workingYear = useWorkingYearBounds();
  const yearChoices = Array.from(new Set([workingYear.year, YEAR - 2, YEAR - 1, YEAR, YEAR + 1])).sort((a, b) => a - b);

  const [selYear,    setSelYear]    = useState(YEAR);
  const [selQuarter, setSelQuarter] = useState<number>(CURRENT_Q);
  const [useCustom,  setUseCustom]  = useState(false);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo,   setCustomTo]   = useState("");
  useEffect(() => {
    if (!workingYear.active) return;
    setSelYear(workingYear.year);
    setUseCustom(false);
  }, [workingYear.active, workingYear.year]);

  const [showInvoices,       setShowInvoices]       = useState(false);
  const [showIncome,         setShowIncome]         = useState(false);
  const [showVendorInvoices, setShowVendorInvoices] = useState(false);
  const [pdfLoading,         setPdfLoading]         = useState(false);
  const [backfilling,        setBackfilling]        = useState(false);
  const [backfillResult,     setBackfillResult]     = useState<{ updated: number; failed: number } | null>(null);

  // Sales invoices sort state
  const [invSortKey, setInvSortKey] = useState<InvSortKey>("issueDate");
  const [invSortDir, setInvSortDir] = useState<"asc" | "desc">("desc");

  // Vendor invoices sort state
  const [viSortKey, setViSortKey] = useState<VISortKey>("piDate");
  const [viSortDir, setViSortDir] = useState<"asc" | "desc">("desc");

  // Row selection state (Ctrl+click for multi-select)
  const [selInv, setSelInv]  = useState<Set<number>>(new Set());
  const [selInc, setSelInc]  = useState<Set<number>>(new Set());
  const [selVI,  setSelVI]   = useState<Set<number>>(new Set());

  function toggleRow(e: React.MouseEvent, id: number, set: Set<number>, setter: React.Dispatch<React.SetStateAction<Set<number>>>) {
    setter(prev => {
      const next = new Set(prev);
      if (e.ctrlKey || e.metaKey) {
        next.has(id) ? next.delete(id) : next.add(id);
      } else {
        if (next.size === 1 && next.has(id)) { next.clear(); } else { next.clear(); next.add(id); }
      }
      return next;
    });
    // prevent text selection on multi-click
    if (e.detail > 1) e.preventDefault();
  }

  const handleInvSort = useCallback((col: InvSortKey) => {
    setInvSortKey(prev => {
      if (prev === col) { setInvSortDir(d => d === "asc" ? "desc" : "asc"); return col; }
      setInvSortDir("asc");
      return col;
    });
  }, []);

  const handleViSort = useCallback((col: VISortKey) => {
    setViSortKey(prev => {
      if (prev === col) { setViSortDir(d => d === "asc" ? "desc" : "asc"); return col; }
      setViSortDir("asc");
      return col;
    });
  }, []);

  const queryClient = useQueryClient();
  // Tracks which period key has already been auto-backfilled, so it retries
  // when the user switches quarters but doesn't loop within the same period.
  const autoBackfillDone = useRef<string | null>(null);

  const from = useCustom ? customFrom : (selQuarter >= 0 ? `${selYear}${QUARTERS[selQuarter].from}` : "");
  const to   = useCustom ? customTo   : (selQuarter >= 0 ? `${selYear}${QUARTERS[selQuarter].to}`   : "");
  const enabled = !!(from && to);

  const { data, isLoading, isError, error } = useQuery<F5Data>({
    queryKey: ["gst-f5", from, to],
    queryFn: async () => {
      const res = await fetch(`/api/gst-f5?from=${from}&to=${to}`, { credentials: "include" });
      if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || "Failed to load GST F5 data"); }
      return res.json();
    },
    enabled,
    staleTime: 30_000,
  });

  /**
   * Top F5 boxes = Supporting Details, using IRAS working-paper rules:
   * Box 3 exempt list · Box 5 include SR/ZR/import expenses · Box 5 exclusions.
   */
  const boxes = useMemo(() => {
    if (!data) {
      return { box1: 0, box2: 0, box3: 0, box4: 0, box5: 0, box6: 0, box7: 0, box8: 0, box13: 0 };
    }

    const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

    // Sales invoices → Boxes by GST treatment (same rows as Supporting Details)
    let invBox1 = 0, invBox2 = 0, invBox3 = 0, invBox6 = 0;
    for (const i of data.invoices) {
      if (!shouldShowSalesInvoiceInGstF5({
        gstTreatment: i.gstTreatment,
        gstTaxCode: (i as any).gstTaxCode,
        gstAmount: i.gstAmountSGD ?? i.gstAmount,
      })) continue;
      const net = i.netAmountSGD ?? i.netAmount;
      const gst = i.gstAmountSGD ?? i.gstAmount;
      const treatment = (i.gstTreatment || "standard_rated").toLowerCase();
      if (treatment === "zero_rated") invBox2 += net;
      else if (treatment === "exempt") invBox3 += net;
      else if (treatment === "out_of_scope") continue;
      else {
        invBox1 += net;
        invBox6 += gst;
      }
    }

    const income = (data.incomeRecords ?? []).filter((r) =>
      shouldShowIncomeInGstF5({
        category: r.category,
        description: r.description,
        gstTreatment: r.gstTreatment,
        gstAmount: r.gstAmount,
      }),
    );
    let incomeBox1 = 0, incomeBox2 = 0, incomeBox3 = 0, incomeBox6 = 0, incomeBox13 = 0;
    for (const r of income) {
      const net = r.amountSGD ?? r.amount;
      const gst = r.gstAmountSGD ?? r.gstAmount;
      const treatment = r.gstTreatment || "standard_rated";
      const exempt = treatment === "exempt" || isExemptSupplyText(r.category, r.description);
      if (treatment === "out_of_scope") {
        incomeBox13 += net;
      } else if (exempt) {
        incomeBox3 += net;
      } else if (treatment === "zero_rated") {
        incomeBox2 += net;
      } else {
        incomeBox1 += net;
        incomeBox6 += gst;
      }
    }

    // Vendor invoices → Box 5 / 7 (same filter as Supporting Details)
    let viBox5 = 0, viBox7 = 0;
    for (const v of data.vendorInvoices) {
      if (!shouldShowVendorInvoiceInGstF5({
        vendorName: v.vendorName,
        gstTreatment: v.gstTreatment,
        gstAmount: v.gstAmountSGD ?? v.gstAmount,
      })) continue;
      const rule = evaluateBox5Purchase({
        description: v.vendorName,
        gstTreatment: v.gstTreatment,
        gstAmount: v.gstAmount,
      });
      if (rule.decision === "exclude") continue;
      if (v.gstTreatment === "exempt" || v.gstTreatment === "out_of_scope") continue;

      const net = v.netAmountSGD ?? v.netAmount;
      const gst = v.gstAmountSGD ?? v.gstAmount;
      if (v.gstTreatment === "zero_rated" || rule.decision === "include_zr") {
        viBox5 += net;
      } else if (gst > 0 || rule.decision === "include_sr" || rule.decision === "include_import") {
        viBox5 += net;
        if (contributesToBox7(rule.decision === "exclude" ? "include_sr" : rule.decision, gst)) {
          viBox7 += gst;
        } else if (gst > 0) {
          viBox7 += gst;
        }
      }
    }

    // Expenses → Box 5 / 7 (never payroll / employees; GST-relevant only)
    let expBox5 = 0, expBox7 = 0;
    for (const e of data.expenses) {
      if (isPayrollOrEmployeeExpense({
        category: e.category,
        description: e.description,
        vendorName: e.vendorName,
      })) continue;
      if (!shouldShowExpenseInGstF5({
        category: e.category,
        description: e.description,
        vendorName: e.vendorName,
        gstTreatment: e.gstTreatment,
        gstAmount: e.gstAmount,
      })) continue;
      const rule = evaluateBox5Purchase({
        category: e.category,
        description: e.description,
        vendorName: e.vendorName,
        gstTreatment: e.gstTreatment,
        gstAmount: e.gstAmount,
      });
      if (rule.decision === "exclude") continue;
      if (!contributesToBox5(rule.decision) && !(e.gstAmount > 0 && (!e.gstTreatment || e.gstTreatment === "standard_rated"))) {
        continue;
      }
      expBox5 += e.amount;
      if (contributesToBox7(rule.decision, e.gstAmount) || (rule.decision === "include_sr" && e.gstAmount > 0)) {
        expBox7 += e.gstAmount;
      } else if (e.gstAmount > 0 && rule.decision !== "include_zr") {
        expBox7 += e.gstAmount;
      }
    }

    const box1 = round2(invBox1 + incomeBox1);
    const box2 = round2(invBox2 + incomeBox2);
    const box3 = round2(invBox3 + incomeBox3);
    const box4 = round2(box1 + box2 + box3);
    const box5 = round2(viBox5 + expBox5);
    const box6 = round2(invBox6 + incomeBox6);
    const box7 = round2(viBox7 + expBox7);
    const box8 = round2(box6 - box7);
    const box13 = round2(incomeBox13);

    return { box1, box2, box3, box4, box5, box6, box7, box8, box13 };
  }, [data]);

  const runBackfill = useCallback(async (silent = false) => {
    if (!silent && !confirm("This will auto-fetch historical exchange rates for all non-SGD records that still have the default rate. Continue?")) return;
    setBackfilling(true); if (!silent) setBackfillResult(null);
    try {
      const res = await fetch("/api/exchange-rate/backfill", { method: "POST", credentials: "include" });
      const d = await res.json();
      if (!silent) setBackfillResult(d);
      if (d.updated > 0) {
        // Refetch F5 data so the new rates show immediately
        queryClient.invalidateQueries({ queryKey: ["gst-f5"] });
        if (!silent) setBackfillResult(d);
      }
    } catch { if (!silent) setBackfillResult({ updated: 0, failed: -1 }); }
    finally { setBackfilling(false); }
  }, [queryClient]);

  const handleBackfill = useCallback(() => runBackfill(false), [runBackfill]);

  // Auto-backfill silently when data loads and non-SGD records still have rate = 1.
  // Keyed to the period so switching quarters always re-checks.
  useEffect(() => {
    if (!data) return;
    const periodKey = `${from}_${to}`;
    if (autoBackfillDone.current === periodKey) return;
    const needsFix = data.vendorInvoices.some(
      v => (v.currency ?? "SGD") !== "SGD" && ((v as any).exchangeRate ?? 1) === 1
    ) || data.invoices.some(
      i => (i.currency ?? "SGD") !== "SGD" && ((i as any).exchangeRate ?? 1) === 1
    );
    if (needsFix) {
      autoBackfillDone.current = periodKey;
      runBackfill(true);
    }
  }, [data, runBackfill, from, to]);

  async function handleDownloadPDF() {
    if (!data) return;
    setPdfLoading(true);
    try {
      await generateGstF5_PDF(selectedCompany as any, {
        ...data,
        ...boxes,
        period: { from: from || null, to: to || null },
      });
    } finally {
      setPdfLoading(false);
    }
  }

  const box8Highlight = boxes.box8 > 0.005 ? "payable" : boxes.box8 < -0.005 ? "refund" : undefined;

  return (
    <div className="space-y-6 pb-12">

        {/* Header */}
        <div className="flex items-end justify-between flex-wrap gap-4 pb-4 border-b border-gray-200">
          <div>
            <h1 className="text-2xl font-bold text-[#2563EB]">GST F5 Return</h1>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleBackfill} disabled={backfilling} title="Auto-fill exchange rates for non-SGD records" className="border-amber-200 text-amber-700 hover:text-amber-900 hover:bg-amber-50">
              <RefreshCw className={`h-4 w-4 mr-2 ${backfilling ? "animate-spin" : ""}`} />
              Backfill FX Rates
            </Button>
            {data && (
              <Button variant="outline" size="sm" onClick={handleDownloadPDF} disabled={pdfLoading} className="border-gray-200 text-gray-600 hover:text-gray-900">
                {pdfLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
                Download PDF
              </Button>
            )}
          </div>
        </div>

        {/* Period selector */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Select GST Accounting Period</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <select
                className="border rounded-md px-3 py-1.5 text-sm bg-background"
                value={selYear}
                onChange={e => { setSelYear(Number(e.target.value)); setUseCustom(false); }}
              >
                {yearChoices.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
              <div className="flex gap-2">
                {QUARTERS.map((q, i) => (
                  <button
                    key={i}
                    onClick={() => { setSelQuarter(i); setUseCustom(false); }}
                    className={cn(
                      "flex flex-col items-center px-4 py-2 rounded-lg border text-xs font-medium transition-colors",
                      !useCustom && selQuarter === i
                        ? "bg-primary text-primary-foreground border-primary"
                        : "hover:bg-muted border-border",
                    )}
                  >
                    <span className="text-sm font-bold">{q.label}</span>
                    <span className="text-[10px] opacity-70">{q.sublabel}</span>
                  </button>
                ))}
              </div>
              <button
                onClick={() => setUseCustom(true)}
                className={cn(
                  "px-4 py-2 rounded-lg border text-xs font-medium transition-colors",
                  useCustom ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted border-border",
                )}
              >
                Custom
              </button>
            </div>
            {useCustom && (
              <div className="flex items-center gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">From</Label>
                  <Input type="date" className="w-40 text-sm" value={customFrom} onChange={e => setCustomFrom(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">To</Label>
                  <Input type="date" className="w-40 text-sm" value={customTo} onChange={e => setCustomTo(e.target.value)} />
                </div>
              </div>
            )}
            {enabled && !useCustom && (
              <p className="text-xs text-muted-foreground">
                Period: <span className="font-medium text-foreground">{fmtDateLong(from)} – {fmtDateLong(to)}</span>
              </p>
            )}
          </CardContent>
        </Card>

        {/* States */}
        {isLoading && <div className="text-center py-12 text-muted-foreground text-sm">Loading GST F5 data…</div>}
        {isError   && <div className="text-center py-12 text-red-600 text-sm">{(error as Error).message}</div>}
        {!enabled && !isLoading && <div className="text-center py-8 text-muted-foreground text-sm">Select a period above to generate the F5 return.</div>}

        {/* ── Report ── */}
        {data && (
          <div className="space-y-6">
            {/* Company + Period header */}
            <div className="border rounded-lg overflow-hidden">
              <div className="bg-[#1a365d] text-white px-5 py-3">
                <p className="text-[10px] tracking-widest uppercase opacity-70 mb-0.5">Inland Revenue Authority of Singapore</p>
                <p className="text-base font-bold tracking-wide">GST RETURN (FORM F5) — Working Paper</p>
              </div>
              <div className="grid grid-cols-2 gap-6 p-5 bg-slate-50 border-b">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">GST-Registered Business</p>
                  <p className="font-bold text-sm">{data.company.name}</p>
                  {data.company.gstRegistrationNo && (
                    <p className="text-xs text-muted-foreground mt-0.5">GST Reg. No.: <span className="font-semibold text-foreground">{data.company.gstRegistrationNo}</span></p>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Accounting Period</p>
                  <p className="font-bold text-sm">{fmtDateLong(from)} – {fmtDateLong(to)}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">GST Rate: {data.gstRate}%</p>
                </div>
              </div>
            </div>

            {/* Part I */}
            <Card>
              <div className="bg-[#1a365d] text-white px-4 py-2 rounded-t-lg text-xs font-bold uppercase tracking-wider">
                Part I — Declaration of Total Value of Supplies
              </div>
              <CardContent className="p-0">
                {[1, 2, 3, 4].map(n => {
                  const box = IRAS_BOXES.find(b => b.num === n)!;
                  const val = n === 1 ? boxes.box1 : n === 2 ? boxes.box2 : n === 3 ? boxes.box3 : boxes.box4;
                  const isTotal = n === 4;
                  return (
                    <div key={n} className={cn("grid grid-cols-[2.5rem_1fr_auto] gap-3 items-start px-4 py-3 border-b last:border-b-0", isTotal ? "bg-muted/40 font-semibold" : "even:bg-muted/20")}>
                      <div className="flex items-center justify-center w-8 h-8 rounded bg-[#1a365d]/10 text-[#1a365d] text-xs font-bold shrink-0">{n}</div>
                      <div>
                        <p className={cn("text-sm", isTotal ? "font-bold" : "font-semibold")}>{box.label}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{box.desc}</p>
                        {val === 0 && !isTotal && (
                          <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1">
                            <Info className="h-3 w-3 shrink-0" />
                            {n === 2 && "Sourced from confirmed Income vouchers marked as zero-rated (exports / international services)"}
                            {n === 3 && "Sourced from confirmed Income vouchers: bank/loan interest, shares/bonds, residential property, IPM, financial services, digital payment tokens"}
                            {n === 1 && "No standard-rated sales invoices or income vouchers in this period"}
                          </p>
                        )}
                      </div>
                      <div className={cn("text-right font-mono text-sm tabular-nums", isTotal ? "font-bold" : "font-semibold", val === 0 ? "text-muted-foreground/40" : "")}>
                        S$ {fmtAmt(val)}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            {/* Part II */}
            <Card>
              <div className="bg-[#1a365d] text-white px-4 py-2 rounded-t-lg text-xs font-bold uppercase tracking-wider">
                Part II — Declaration of Total Value of Purchases and Imports
              </div>
              <CardContent className="p-0">
                <div className="grid grid-cols-[2.5rem_1fr_auto] gap-3 items-start px-4 py-3">
                  <div className="flex items-center justify-center w-8 h-8 rounded bg-[#1a365d]/10 text-[#1a365d] text-xs font-bold shrink-0">5</div>
                  <div>
                    <p className="text-sm font-semibold">{IRAS_BOXES[4].label}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{IRAS_BOXES[4].desc}</p>
                    {boxes.box5 === 0 && (
                      <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1">
                        <Info className="h-3 w-3 shrink-0" />
                        Include: office/IT/professional/manpower expenses, vendor PIs, imports, zero-rated freight/air tickets.
                        Exclude: salaries, CPF, medical, private, residential rental, non-GST suppliers.
                      </p>
                    )}
                  </div>
                  <div className={cn("text-right font-mono font-semibold text-sm tabular-nums", boxes.box5 === 0 ? "text-muted-foreground/40" : "")}>
                    S$ {fmtAmt(boxes.box5)}
                  </div>
                </div>
              </CardContent>
            </Card>

            {(boxes as any).box13 > 0 && (
              <div className="rounded-md border border-orange-200 bg-orange-50 px-4 py-3 text-xs text-orange-900 flex items-start gap-2">
                <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Out-of-scope supplies S$ {fmtAmt((boxes as any).box13)}</span>
                  {" — "}not reported in Boxes 1–3. Include in Box 13 (Revenue) where required. Do not treat as zero-rated merely because the customer is overseas.
                </div>
              </div>
            )}

            {/* Part III */}
            <Card>
              <div className="bg-[#1a365d] text-white px-4 py-2 rounded-t-lg text-xs font-bold uppercase tracking-wider">
                Part III — GST Computation
              </div>
              <CardContent className="p-0">
                {[6, 7].map(n => {
                  const box = IRAS_BOXES.find(b => b.num === n)!;
                  const val = n === 6 ? boxes.box6 : boxes.box7;
                  return (
                    <div key={n} className="grid grid-cols-[2.5rem_1fr_auto] gap-3 items-start px-4 py-3 border-b even:bg-muted/20">
                      <div className="flex items-center justify-center w-8 h-8 rounded bg-[#1a365d]/10 text-[#1a365d] text-xs font-bold shrink-0">{n}</div>
                      <div>
                        <p className="text-sm font-semibold">{box.label}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{box.desc}</p>
                      </div>
                      <div className={cn("text-right font-mono font-semibold text-sm tabular-nums", val === 0 ? "text-muted-foreground/40" : "")}>
                        S$ {fmtAmt(val)}
                      </div>
                    </div>
                  );
                })}
                {/* Box 8 */}
                <div className={cn(
                  "grid grid-cols-[2.5rem_1fr_auto] gap-3 items-start px-4 py-4 border-2 rounded-b-lg",
                  box8Highlight === "payable" ? "bg-amber-50 border-amber-300" : box8Highlight === "refund" ? "bg-emerald-50 border-emerald-300" : "bg-muted/30 border-border",
                )}>
                  <div className={cn(
                    "flex items-center justify-center w-8 h-8 rounded text-sm font-bold shrink-0",
                    box8Highlight === "payable" ? "bg-amber-200 text-amber-800" : box8Highlight === "refund" ? "bg-emerald-200 text-emerald-800" : "bg-muted text-muted-foreground",
                  )}>8</div>
                  <div>
                    <p className={cn("text-sm font-bold", box8Highlight === "payable" ? "text-amber-900" : box8Highlight === "refund" ? "text-emerald-900" : "")}>
                      {boxes.box8 > 0.005 ? "Net GST to be paid to Comptroller of GST" : boxes.box8 < -0.005 ? "Net GST to be claimed from Comptroller of GST" : "Net GST (payable / claimable)"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">{IRAS_BOXES[7].desc}</p>
                  </div>
                  <div className={cn(
                    "text-right font-mono font-bold text-lg tabular-nums",
                    box8Highlight === "payable" ? "text-amber-900" : box8Highlight === "refund" ? "text-emerald-900" : "",
                  )}>
                    S$ {fmtAmt(Math.abs(boxes.box8))}
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Input Tax note */}
            {boxes.box7 === 0 && (
              <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800 flex items-start gap-2">
                <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Box 7 is S$0.00.</span> Input tax is auto-calculated from standard-rated
                  Vendor Invoices and confirmed Expenses with GST in Supporting Details below.
                  Ensure purchases are confirmed, GST Treatment is Standard-Rated, and GST amount is entered.
                </div>
              </div>
            )}

            {/* Supporting details */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Supporting Details</h3>

              {/* Sales invoices — by GST treatment (same rows that feed Boxes 1/2/3/6) */}
              {(() => {
                const salesInvoices = data.invoices.filter((i) =>
                  shouldShowSalesInvoiceInGstF5({
                    gstTreatment: i.gstTreatment,
                    gstTaxCode: (i as any).gstTaxCode,
                    gstAmount: i.gstAmountSGD ?? i.gstAmount,
                  }),
                );
                const SALES_GST_BADGE: Record<string, { label: string; cls: string }> = {
                  standard_rated: { label: "SR 9%", cls: "bg-green-100 text-green-800 border-green-300" },
                  zero_rated: { label: "ZR 0%", cls: "bg-blue-100 text-blue-800 border-blue-300" },
                  exempt: { label: "Exempt", cls: "bg-gray-100 text-gray-700 border-gray-300" },
                  out_of_scope: { label: "Out of Scope", cls: "bg-orange-100 text-orange-800 border-orange-300" },
                };
                const sortedInvoices = [...salesInvoices].sort((a, b) => {
                  let av: any, bv: any;
                  switch (invSortKey) {
                    case "invNumber":      av = a.invNumber;                 bv = b.invNumber;                 break;
                    case "customerName":   av = a.customerName;              bv = b.customerName;              break;
                    case "issueDate":      av = a.issueDate ?? "";           bv = b.issueDate ?? "";           break;
                    case "status":         av = a.status;                    bv = b.status;                    break;
                    case "currency":       av = a.currency ?? "SGD";         bv = b.currency ?? "SGD";         break;
                    case "exchangeRate":   av = a.exchangeRate ?? 1;         bv = b.exchangeRate ?? 1;         break;
                    case "netAmount":      av = a.netAmount;                 bv = b.netAmount;                 break;
                    case "netAmountSGD":   av = a.netAmountSGD ?? a.netAmount; bv = b.netAmountSGD ?? b.netAmount; break;
                    case "gstAmount":      av = a.gstAmount;                 bv = b.gstAmount;                 break;
                    case "gstAmountSGD":   av = a.gstAmountSGD ?? a.gstAmount; bv = b.gstAmountSGD ?? b.gstAmount; break;
                    case "totalAmount":    av = a.totalAmount;               bv = b.totalAmount;               break;
                    case "totalAmountSGD": av = a.totalAmountSGD ?? a.totalAmount; bv = b.totalAmountSGD ?? b.totalAmount; break;
                    default:               av = a.issueDate ?? "";           bv = b.issueDate ?? "";
                  }
                  if (typeof av === "string") return invSortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
                  return invSortDir === "asc" ? av - bv : bv - av;
                });

                const invSR = salesInvoices.filter((i) => (i.gstTreatment || "standard_rated") === "standard_rated");
                const totalInvNetOrig = sortedInvoices.reduce((s, i) => s + (i.netAmount || 0), 0);
                const totalInvNetSGD  = sortedInvoices.reduce((s, i) => s + (i.netAmountSGD ?? (i.netAmount * (i.exchangeRate ?? 1))), 0);
                const totalInvGstOrig = invSR.reduce((s, i) => s + (i.gstAmount || 0), 0);
                const totalInvGstSGD  = invSR.reduce((s, i) => s + (i.gstAmountSGD ?? (i.gstAmount * (i.exchangeRate ?? 1))), 0);
                const totalInvTotOrig = sortedInvoices.reduce((s, i) => s + (i.totalAmount || 0), 0);
                const totalInvTotSGD  = sortedInvoices.reduce((s, i) => s + (i.totalAmountSGD ?? (i.netAmountSGD ?? i.netAmount) + (i.gstAmountSGD ?? i.gstAmount)), 0);

                return (
                  <div className="border rounded-lg overflow-hidden">
                    <button
                      className="w-full flex items-center justify-between px-4 py-3 bg-muted/30 hover:bg-muted/50 text-sm font-medium transition-colors"
                      onClick={() => setShowInvoices(v => !v)}
                    >
                      <span>
                        Sales Invoices by GST Treatment — {salesInvoices.length} invoice{salesInvoices.length !== 1 ? "s" : ""}
                        <span className="ml-2 text-xs text-muted-foreground font-normal">
                          ({invSR.length} SR → Box 1 + 6)
                        </span>
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-xs text-muted-foreground">Output GST S$ {fmtAmt(totalInvGstSGD)}</span>
                        {showInvoices ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </div>
                    </button>
                    {showInvoices && (
                      <div className="overflow-x-auto">
                        {salesInvoices.length === 0 ? (
                          <p className="text-sm text-muted-foreground text-center py-6">No GST-relevant sales invoices in this period.</p>
                        ) : (
                          <table className="w-full text-sm">
                            <thead className="bg-muted/20 border-b">
                              <tr>
                                <SortTh col="invNumber"      sortKey={invSortKey} sortDir={invSortDir} onSort={handleInvSort}>Invoice No.</SortTh>
                                <SortTh col="customerName"   sortKey={invSortKey} sortDir={invSortDir} onSort={handleInvSort}>Customer</SortTh>
                                <SortTh col="issueDate"      sortKey={invSortKey} sortDir={invSortDir} onSort={handleInvSort}>Date</SortTh>
                                <th className="px-4 py-2 text-left text-xs font-semibold text-muted-foreground">GST Treatment</th>
                                <SortTh col="status"         sortKey={invSortKey} sortDir={invSortDir} onSort={handleInvSort}>Status</SortTh>
                                <SortTh col="currency"       sortKey={invSortKey} sortDir={invSortDir} onSort={handleInvSort}>Currency</SortTh>
                                <SortTh col="exchangeRate"   sortKey={invSortKey} sortDir={invSortDir} onSort={handleInvSort} right className="text-amber-700">FX Rate</SortTh>
                                <SortTh col="netAmount"      sortKey={invSortKey} sortDir={invSortDir} onSort={handleInvSort} right>Net</SortTh>
                                <SortTh col="netAmountSGD"   sortKey={invSortKey} sortDir={invSortDir} onSort={handleInvSort} right className="text-emerald-700">Net SGD</SortTh>
                                <SortTh col="gstAmount"      sortKey={invSortKey} sortDir={invSortDir} onSort={handleInvSort} right>GST</SortTh>
                                <SortTh col="gstAmountSGD"   sortKey={invSortKey} sortDir={invSortDir} onSort={handleInvSort} right className="text-blue-700">GST SGD (Box 6)</SortTh>
                                <SortTh col="totalAmount"    sortKey={invSortKey} sortDir={invSortDir} onSort={handleInvSort} right>Total</SortTh>
                                <SortTh col="totalAmountSGD" sortKey={invSortKey} sortDir={invSortDir} onSort={handleInvSort} right className="text-foreground">Total SGD</SortTh>
                              </tr>
                            </thead>
                            <tbody>
                              {sortedInvoices.map((inv, i) => {
                                const isFX = (inv.currency ?? "SGD") !== "SGD";
                                const treatment = inv.gstTreatment || "standard_rated";
                                const badge = SALES_GST_BADGE[treatment] ?? SALES_GST_BADGE.standard_rated;
                                const isSR = treatment === "standard_rated";
                                const netSGD = inv.netAmountSGD ?? (inv.netAmount * (inv.exchangeRate ?? 1));
                                const gstSGD = isSR ? (inv.gstAmountSGD ?? (inv.gstAmount * (inv.exchangeRate ?? 1))) : 0;
                                const totSGD = inv.totalAmountSGD ?? (netSGD + (isSR ? (inv.gstAmountSGD ?? inv.gstAmount) : 0));
                                return (
                                  <tr
                                    key={inv.id}
                                    onClick={e => toggleRow(e, inv.id, selInv, setSelInv)}
                                    className={cn(
                                      "border-b last:border-b-0 cursor-pointer select-none transition-colors",
                                      selInv.has(inv.id) ? "bg-blue-100 hover:bg-blue-150" : i % 2 === 0 ? "hover:bg-muted/30" : "bg-muted/10 hover:bg-muted/30"
                                    )}
                                  >
                                    <td className="px-4 py-2 font-mono text-xs font-medium">{inv.invNumber}</td>
                                    <td className="px-4 py-2 text-xs">{inv.customerName}</td>
                                    <td className="px-4 py-2 text-xs text-muted-foreground">{fmtDate(inv.issueDate)}</td>
                                    <td className="px-4 py-2">
                                      <span className={cn("inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold", badge.cls)}>
                                        {badge.label}
                                      </span>
                                    </td>
                                    <td className="px-4 py-2">
                                      <Badge variant={inv.status === "paid" ? "default" : "outline"} className="text-[10px]">{inv.status}</Badge>
                                    </td>
                                    <td className="px-4 py-2 text-xs">
                                      {isFX ? (
                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold bg-amber-50 text-amber-800 border-amber-300">
                                          {inv.currency}
                                        </span>
                                      ) : (
                                        <span className="text-muted-foreground">SGD</span>
                                      )}
                                    </td>
                                    <td className="px-4 py-2 text-right font-mono text-xs">
                                      {isFX ? (
                                        <span className="text-amber-700 font-semibold">{formatExchangeRate(inv.exchangeRate)}</span>
                                      ) : (
                                        <span className="text-muted-foreground/30">1.00</span>
                                      )}
                                    </td>
                                    <td className="px-4 py-2 text-right font-mono text-xs">{fmtAmt(inv.netAmount)}</td>
                                    <td className="px-4 py-2 text-right font-mono text-xs text-emerald-700 font-semibold">{fmtAmt(netSGD)}</td>
                                    <td className="px-4 py-2 text-right font-mono text-xs text-muted-foreground">{fmtAmt(inv.gstAmount)}</td>
                                    <td className="px-4 py-2 text-right font-mono text-xs text-blue-700 font-semibold">{fmtAmt(gstSGD)}</td>
                                    <td className="px-4 py-2 text-right font-mono text-xs">{fmtAmt(inv.totalAmount)}</td>
                                    <td className="px-4 py-2 text-right font-mono text-xs font-semibold">{fmtAmt(totSGD)}</td>
                                  </tr>
                                );
                              })}
                              <tr className="bg-muted/30 font-semibold border-t-2">
                                <td colSpan={7} className="px-4 py-2 text-xs text-right text-muted-foreground">Totals</td>
                                <td className="px-4 py-2 text-right font-mono text-xs">{fmtAmt(totalInvNetOrig)}</td>
                                <td className="px-4 py-2 text-right font-mono text-xs text-emerald-700 font-bold">{fmtAmt(totalInvNetSGD)}</td>
                                <td className="px-4 py-2 text-right font-mono text-xs text-muted-foreground">{fmtAmt(totalInvGstOrig)}</td>
                                <td className="px-4 py-2 text-right font-mono text-xs text-blue-700 font-bold">{fmtAmt(totalInvGstSGD)}</td>
                                <td className="px-4 py-2 text-right font-mono text-xs">{fmtAmt(totalInvTotOrig)}</td>
                                <td className="px-4 py-2 text-right font-mono text-xs font-bold">{fmtAmt(totalInvTotSGD)}</td>
                              </tr>
                            </tbody>
                          </table>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Income vouchers — Box 1/2/3 + Box 6 by GST treatment */}
              {(() => {
                const incomeRecords = (data.incomeRecords ?? []).filter((r) =>
                  shouldShowIncomeInGstF5({
                    category: r.category,
                    description: r.description,
                    gstTreatment: r.gstTreatment,
                    gstAmount: r.gstAmount,
                  }),
                );
                const GST_TREATMENT_BADGE: Record<string, { label: string; cls: string; box: string }> = {
                  standard_rated: { label: "SR 9%",        cls: "bg-green-100 text-green-800 border-green-300",  box: "Box 1 + 6" },
                  zero_rated:     { label: "ZR 0%",        cls: "bg-blue-100 text-blue-800 border-blue-300",    box: "Box 2" },
                  exempt:         { label: "Exempt",       cls: "bg-gray-100 text-gray-700 border-gray-300",    box: "Box 3" },
                  out_of_scope:   { label: "Out of Scope", cls: "bg-orange-100 text-orange-800 border-orange-300", box: "Not in F5" },
                };
                const incomeSR = incomeRecords.filter(r => (r.gstTreatment || "standard_rated") === "standard_rated");
                const incomeOutputGst = incomeSR.reduce((s, r) => s + (Number(r.gstAmountSGD ?? r.gstAmount) || 0), 0);
                const incomeNetTotal = incomeRecords.reduce((s, r) => {
                  const treatment = r.gstTreatment || "standard_rated";
                  if (treatment === "out_of_scope") return s;
                  return s + (Number(r.amountSGD ?? r.amount) || 0);
                }, 0);

                return (
                  <div className="border rounded-lg overflow-hidden">
                    <button
                      className="w-full flex items-center justify-between px-4 py-3 bg-muted/30 hover:bg-muted/50 text-sm font-medium transition-colors"
                      onClick={() => setShowIncome(v => !v)}
                    >
                      <span>
                        Income Vouchers by GST Treatment — {incomeRecords.length} record{incomeRecords.length !== 1 ? "s" : ""}
                        {incomeSR.length > 0 && (
                          <span className="ml-2 text-xs text-muted-foreground font-normal">
                            ({incomeSR.length} SR → Box 1 + 6)
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-xs text-muted-foreground">Output GST S$ {fmtAmt(incomeOutputGst)}</span>
                        {showIncome ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </div>
                    </button>
                    {showIncome && (
                      <div className="overflow-x-auto">
                        {incomeRecords.length === 0 ? (
                          <p className="text-sm text-muted-foreground text-center py-6">No confirmed income vouchers in this period.</p>
                        ) : (
                          <table className="w-full text-sm">
                            <thead className="bg-muted/20 border-b">
                              <tr>
                                <th className="text-left px-4 py-2 text-xs font-semibold text-muted-foreground">Payer</th>
                                <th className="text-left px-4 py-2 text-xs font-semibold text-muted-foreground">Description</th>
                                <th className="text-left px-4 py-2 text-xs font-semibold text-muted-foreground">Date</th>
                                <th className="text-left px-4 py-2 text-xs font-semibold text-muted-foreground">Currency</th>
                                <th className="text-left px-4 py-2 text-xs font-semibold text-muted-foreground">GST Treatment</th>
                                <th className="text-left px-4 py-2 text-xs font-semibold text-muted-foreground">F5 Box</th>
                                <th className="text-right px-4 py-2 text-xs font-semibold text-muted-foreground text-emerald-700">Net SGD</th>
                                <th className="text-right px-4 py-2 text-xs font-semibold text-muted-foreground text-blue-700">GST SGD</th>
                              </tr>
                            </thead>
                            <tbody>
                              {incomeRecords.map((rec, i) => {
                                const treatment = rec.gstTreatment || "standard_rated";
                                const badge = GST_TREATMENT_BADGE[treatment] ?? GST_TREATMENT_BADGE.standard_rated;
                                const isSR = treatment === "standard_rated";
                                const isReported = treatment !== "out_of_scope";
                                const netSGD = rec.amountSGD ?? rec.amount;
                                const gstSGD = isSR ? (rec.gstAmountSGD ?? rec.gstAmount) : 0;
                                return (
                                  <tr
                                    key={rec.id}
                                    onClick={e => toggleRow(e, rec.id, selInc, setSelInc)}
                                    className={cn(
                                      "border-b last:border-b-0 cursor-pointer select-none transition-colors",
                                      selInc.has(rec.id) ? "bg-blue-100 hover:bg-blue-150" : i % 2 === 0 ? "hover:bg-muted/30" : "bg-muted/10 hover:bg-muted/30",
                                      !isReported ? "opacity-70" : ""
                                    )}
                                  >
                                    <td className="px-4 py-2 text-xs font-medium">{rec.payerName}</td>
                                    <td className="px-4 py-2 text-xs text-muted-foreground max-w-[200px] truncate">{rec.description}</td>
                                    <td className="px-4 py-2 text-xs text-muted-foreground">{fmtDate(rec.incomeDate)}</td>
                                    <td className="px-4 py-2 text-xs text-muted-foreground">{rec.currency || "SGD"}</td>
                                    <td className="px-4 py-2">
                                      <span className={cn("inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold", badge.cls)}>
                                        {badge.label}
                                      </span>
                                    </td>
                                    <td className="px-4 py-2 text-xs text-muted-foreground">{badge.box}</td>
                                    <td className="px-4 py-2 text-right font-mono text-xs text-emerald-700 font-semibold">
                                      {isReported ? fmtAmt(netSGD) : <span className="text-muted-foreground/40">—</span>}
                                    </td>
                                    <td className="px-4 py-2 text-right font-mono text-xs text-blue-700 font-semibold">
                                      {isSR ? fmtAmt(gstSGD) : <span className="text-muted-foreground/40">—</span>}
                                    </td>
                                  </tr>
                                );
                              })}
                              <tr className="bg-muted/30 font-semibold border-t-2">
                                <td colSpan={6} className="px-4 py-2 text-xs text-right text-muted-foreground">Totals</td>
                                <td className="px-4 py-2 text-right font-mono text-xs text-emerald-700 font-bold">{fmtAmt(incomeNetTotal)}</td>
                                <td className="px-4 py-2 text-right font-mono text-xs text-blue-700 font-bold">{fmtAmt(incomeOutputGst)}</td>
                              </tr>
                            </tbody>
                          </table>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Vendor invoices + Expense vouchers (purchases → Box 5 + Box 7) */}
              {(() => {
                const combined: VendorPurchaseRow[] = [
                  ...data.vendorInvoices
                    .filter((v) =>
                      shouldShowVendorInvoiceInGstF5({
                        vendorName: v.vendorName,
                        gstTreatment: v.gstTreatment,
                        gstAmount: v.gstAmountSGD ?? v.gstAmount,
                      }),
                    )
                    .map((v) => {
                    const fx = v.exchangeRate ?? 1;
                    const netSGD = v.netAmountSGD ?? v.netAmount * fx;
                    const gstSGD = v.gstAmountSGD ?? v.gstAmount * fx;
                    return {
                      rowKey: v.id,
                      source: "vendor_invoice" as const,
                      piNumber: v.piNumber,
                      vendorName: v.vendorName,
                      piDate: v.piDate,
                      currency: v.currency ?? "SGD",
                      exchangeRate: fx,
                      gstTreatment: v.gstTreatment || "standard_rated",
                      netAmount: v.netAmount,
                      netAmountSGD: netSGD,
                      gstAmount: v.gstAmount,
                      gstAmountSGD: gstSGD,
                      totalAmount: v.totalAmount,
                      totalAmountSGD: v.totalAmountSGD ?? netSGD + gstSGD,
                    };
                  }),
                  ...data.expenses
                    .filter((e) =>
                      shouldShowExpenseInGstF5({
                        category: e.category,
                        description: e.description,
                        vendorName: e.vendorName,
                        gstTreatment: e.gstTreatment,
                        gstAmount: e.gstAmount,
                      }),
                    )
                    .map((e) => {
                    const net = e.amount;
                    const gst = e.gstAmount;
                    const tot = net + gst;
                    return {
                      rowKey: -e.id, // avoid collision with vendor invoice ids
                      source: "expense" as const,
                      piNumber: `EXP-${e.id}`,
                      vendorName: e.vendorName,
                      piDate: e.expenseDate,
                      currency: e.currency || "SGD",
                      exchangeRate: 1,
                      gstTreatment: e.gstTreatment || "standard_rated",
                      netAmount: net,
                      netAmountSGD: net,
                      gstAmount: gst,
                      gstAmountSGD: gst,
                      totalAmount: tot,
                      totalAmountSGD: tot,
                      description: e.description,
                    };
                  }),
                ];

                const sortedVI = [...combined].sort((a, b) => {
                  let av: any, bv: any;
                  switch (viSortKey) {
                    case "piNumber":      av = a.piNumber;                 bv = b.piNumber;                 break;
                    case "vendorName":    av = a.vendorName;               bv = b.vendorName;               break;
                    case "piDate":        av = a.piDate ?? "";             bv = b.piDate ?? "";             break;
                    case "currency":      av = a.currency ?? "SGD";        bv = b.currency ?? "SGD";        break;
                    case "exchangeRate":  av = a.exchangeRate ?? 1;        bv = b.exchangeRate ?? 1;        break;
                    case "gstTreatment":  av = a.gstTreatment ?? "";       bv = b.gstTreatment ?? "";       break;
                    case "netAmount":     av = a.netAmount;                bv = b.netAmount;                break;
                    case "netAmountSGD":  av = a.netAmountSGD;             bv = b.netAmountSGD;             break;
                    case "gstAmount":     av = a.gstAmount;                bv = b.gstAmount;                break;
                    case "gstAmountSGD":  av = a.gstAmountSGD;             bv = b.gstAmountSGD;             break;
                    case "totalAmount":   av = a.totalAmount;              bv = b.totalAmount;              break;
                    case "totalAmountSGD":av = a.totalAmountSGD;           bv = b.totalAmountSGD;           break;
                    default:              av = a.piDate ?? "";             bv = b.piDate ?? "";
                  }
                  if (typeof av === "string") return viSortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
                  return viSortDir === "asc" ? av - bv : bv - av;
                });

                function rowInBox5(v: VendorPurchaseRow) {
                  const rule = evaluateBox5Purchase({
                    description: `${v.vendorName} ${v.description || ""}`,
                    gstTreatment: v.gstTreatment,
                    gstAmount: v.gstAmount,
                  });
                  if (rule.decision === "exclude") return false;
                  if (contributesToBox5(rule.decision)) return true;
                  if (v.gstTreatment === "zero_rated") return true;
                  return (!v.gstTreatment || v.gstTreatment === "standard_rated") && v.gstAmount > 0;
                }
                const viSR = sortedVI.filter(rowInBox5);
                const viOther = sortedVI.filter(v => !viSR.some(s => s.rowKey === v.rowKey));
                const totalSRNetOrig = viSR.reduce((s, v) => s + v.netAmount, 0);
                const totalSRNetSGD  = viSR.reduce((s, v) => s + v.netAmountSGD, 0);
                const totalSRGstOrig = viSR.reduce((s, v) => {
                  const rule = evaluateBox5Purchase({ description: `${v.vendorName} ${v.description || ""}`, gstTreatment: v.gstTreatment, gstAmount: v.gstAmount });
                  return s + (contributesToBox7(rule.decision, v.gstAmount) || (v.gstAmount > 0 && rule.decision !== "include_zr" && v.gstTreatment !== "zero_rated") ? v.gstAmount : 0);
                }, 0);
                const totalSRGstSGD  = viSR.reduce((s, v) => {
                  const rule = evaluateBox5Purchase({ description: `${v.vendorName} ${v.description || ""}`, gstTreatment: v.gstTreatment, gstAmount: v.gstAmount });
                  return s + (contributesToBox7(rule.decision, v.gstAmountSGD) || (v.gstAmountSGD > 0 && rule.decision !== "include_zr" && v.gstTreatment !== "zero_rated") ? v.gstAmountSGD : 0);
                }, 0);
                const totalAllOrig   = sortedVI.reduce((s, v) => s + v.totalAmount, 0);
                const totalAllSGD    = sortedVI.reduce((s, v) => s + v.totalAmountSGD, 0);
                const expenseCount = combined.filter((r) => r.source === "expense").length;
                const viCount = combined.filter((r) => r.source !== "expense").length;

                const GST_TREATMENT_BADGE: Record<string, { label: string; cls: string }> = {
                  standard_rated: { label: "SR 9%",       cls: "bg-green-100 text-green-800 border-green-300" },
                  zero_rated:     { label: "ZR 0%",       cls: "bg-blue-100 text-blue-800 border-blue-300" },
                  exempt:         { label: "Exempt",      cls: "bg-gray-100 text-gray-700 border-gray-300" },
                  out_of_scope:   { label: "Out of Scope",cls: "bg-orange-100 text-orange-800 border-orange-300" },
                };

                return (
                  <div className="border rounded-lg overflow-hidden">
                    <button
                      className="w-full flex items-center justify-between px-4 py-3 bg-muted/30 hover:bg-muted/50 text-sm font-medium transition-colors"
                      onClick={() => setShowVendorInvoices(v => !v)}
                    >
                      <span>
                        Vendor Invoices &amp; Expenses — {combined.length} record{combined.length !== 1 ? "s" : ""}
                        <span className="ml-2 text-xs text-muted-foreground font-normal">
                          ({viCount} PI · {expenseCount} Expense
                          {viOther.length > 0 ? ` · ${viSR.length} GST · ${viOther.length} Non-GST` : ""})
                        </span>
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-xs text-muted-foreground">Input GST S$ {fmtAmt(totalSRGstSGD)}</span>
                        {showVendorInvoices ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </div>
                    </button>
                    {showVendorInvoices && (
                      <div className="overflow-x-auto">
                        {combined.length === 0 ? (
                          <p className="text-sm text-muted-foreground text-center py-6">No vendor invoices or expenses in this period.</p>
                        ) : (
                          <table className="w-full text-sm">
                            <thead className="bg-muted/20 border-b">
                              <tr>
                                <SortTh col="piNumber"       sortKey={viSortKey} sortDir={viSortDir} onSort={handleViSort}>Ref No.</SortTh>
                                <SortTh col="vendorName"     sortKey={viSortKey} sortDir={viSortDir} onSort={handleViSort}>Vendor</SortTh>
                                <SortTh col="piDate"         sortKey={viSortKey} sortDir={viSortDir} onSort={handleViSort}>Date</SortTh>
                                <th className="px-4 py-2 text-left text-xs font-semibold text-muted-foreground">Source</th>
                                <SortTh col="currency"       sortKey={viSortKey} sortDir={viSortDir} onSort={handleViSort}>Currency</SortTh>
                                <SortTh col="exchangeRate"   sortKey={viSortKey} sortDir={viSortDir} onSort={handleViSort} right className="text-amber-700">FX Rate</SortTh>
                                <SortTh col="gstTreatment"   sortKey={viSortKey} sortDir={viSortDir} onSort={handleViSort}>GST Treatment</SortTh>
                                <SortTh col="netAmount"      sortKey={viSortKey} sortDir={viSortDir} onSort={handleViSort} right>Net</SortTh>
                                <SortTh col="netAmountSGD"   sortKey={viSortKey} sortDir={viSortDir} onSort={handleViSort} right className="text-emerald-700">Net SGD (Box 5)</SortTh>
                                <SortTh col="gstAmount"      sortKey={viSortKey} sortDir={viSortDir} onSort={handleViSort} right>GST</SortTh>
                                <SortTh col="gstAmountSGD"   sortKey={viSortKey} sortDir={viSortDir} onSort={handleViSort} right className="text-blue-700">GST SGD (Box 7)</SortTh>
                                <SortTh col="totalAmount"    sortKey={viSortKey} sortDir={viSortDir} onSort={handleViSort} right>Total</SortTh>
                                <SortTh col="totalAmountSGD" sortKey={viSortKey} sortDir={viSortDir} onSort={handleViSort} right className="text-foreground">Total SGD</SortTh>
                              </tr>
                            </thead>
                            <tbody>
                              {sortedVI.map((vi, i) => {
                                const inBox5 = rowInBox5(vi);
                                const rule = evaluateBox5Purchase({
                                  description: `${vi.vendorName} ${vi.description || ""}`,
                                  gstTreatment: vi.gstTreatment,
                                  gstAmount: vi.gstAmount,
                                });
                                const showGst = inBox5 && vi.gstTreatment !== "zero_rated" && rule.decision !== "include_zr" && vi.gstAmount > 0;
                                const isSR = inBox5;
                                const badge = GST_TREATMENT_BADGE[vi.gstTreatment] ?? GST_TREATMENT_BADGE.standard_rated;
                                const isFX = (vi.currency ?? "SGD") !== "SGD";
                                const netSGD = isSR ? vi.netAmountSGD : 0;
                                const gstSGD = showGst ? vi.gstAmountSGD : 0;

                                return (
                                  <tr
                                    key={`${vi.source}-${vi.rowKey}`}
                                    onClick={e => toggleRow(e, vi.rowKey, selVI, setSelVI)}
                                    className={cn(
                                      "border-b last:border-b-0 cursor-pointer select-none transition-colors",
                                      selVI.has(vi.rowKey) ? "bg-blue-100 hover:bg-blue-150" : i % 2 === 0 ? "hover:bg-muted/30" : "bg-muted/10 hover:bg-muted/30",
                                      !isSR ? "opacity-70" : ""
                                    )}
                                  >
                                    <td className="px-4 py-2 font-mono text-xs font-medium">{vi.piNumber}</td>
                                    <td className="px-4 py-2 text-xs">
                                      <div>{vi.vendorName}</div>
                                      {vi.description && (
                                        <div className="text-[10px] text-muted-foreground truncate max-w-[180px]">{vi.description}</div>
                                      )}
                                    </td>
                                    <td className="px-4 py-2 text-xs text-muted-foreground">{fmtDate(vi.piDate)}</td>
                                    <td className="px-4 py-2">
                                      <span className={cn(
                                        "inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold",
                                        vi.source === "expense"
                                          ? "bg-violet-50 text-violet-800 border-violet-300"
                                          : "bg-slate-50 text-slate-700 border-slate-300"
                                      )}>
                                        {vi.source === "expense" ? "Expense" : "PI"}
                                      </span>
                                    </td>
                                    <td className="px-4 py-2 text-xs">
                                      {isFX ? (
                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold bg-amber-50 text-amber-800 border-amber-300">
                                          {vi.currency}
                                        </span>
                                      ) : (
                                        <span className="text-muted-foreground">SGD</span>
                                      )}
                                    </td>
                                    <td className="px-4 py-2 text-right font-mono text-xs">
                                      {isFX ? (
                                        <span className="text-amber-700 font-semibold">{formatExchangeRate(vi.exchangeRate)}</span>
                                      ) : (
                                        <span className="text-muted-foreground/30">1.00</span>
                                      )}
                                    </td>
                                    <td className="px-4 py-2">
                                      <span className={cn("inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold", badge.cls)}>
                                        {badge.label}
                                      </span>
                                    </td>
                                    <td className="px-4 py-2 text-right font-mono text-xs">
                                      {isSR ? fmtAmt(vi.netAmount) : <span className="text-muted-foreground/40">—</span>}
                                    </td>
                                    <td className="px-4 py-2 text-right font-mono text-xs text-emerald-700 font-semibold">
                                      {isSR ? fmtAmt(netSGD) : <span className="text-muted-foreground/40">—</span>}
                                    </td>
                                    <td className="px-4 py-2 text-right font-mono text-xs text-muted-foreground">
                                      {isSR ? fmtAmt(vi.gstAmount) : <span className="text-muted-foreground/40">—</span>}
                                    </td>
                                    <td className="px-4 py-2 text-right font-mono text-xs text-blue-700 font-semibold">
                                      {isSR ? fmtAmt(gstSGD) : <span className="text-muted-foreground/40">—</span>}
                                    </td>
                                    <td className="px-4 py-2 text-right font-mono text-xs">
                                      {fmtAmt(vi.totalAmount)}
                                    </td>
                                    <td className="px-4 py-2 text-right font-mono text-xs font-semibold">
                                      {fmtAmt(vi.totalAmountSGD)}
                                    </td>
                                  </tr>
                                );
                              })}
                              <tr className="bg-muted/30 font-semibold border-t-2">
                                <td colSpan={7} className="px-4 py-2 text-xs text-right text-muted-foreground">Totals</td>
                                <td className="px-4 py-2 text-right font-mono text-xs">{fmtAmt(totalSRNetOrig)}</td>
                                <td className="px-4 py-2 text-right font-mono text-xs text-emerald-700 font-bold">{fmtAmt(totalSRNetSGD)}</td>
                                <td className="px-4 py-2 text-right font-mono text-xs text-muted-foreground">{fmtAmt(totalSRGstOrig)}</td>
                                <td className="px-4 py-2 text-right font-mono text-xs text-blue-700 font-bold">{fmtAmt(totalSRGstSGD)}</td>
                                <td className="px-4 py-2 text-right font-mono text-xs">{fmtAmt(totalAllOrig)}</td>
                                <td className="px-4 py-2 text-right font-mono text-xs font-bold">{fmtAmt(totalAllSGD)}</td>
                              </tr>
                              {viOther.length > 0 && (
                                <tr className="bg-amber-50 border-t">
                                  <td colSpan={13} className="px-4 py-2 text-[10px] text-amber-700">
                                    <span className="inline-flex items-center gap-1">
                                      <Info className="h-3 w-3 shrink-0" />
                                      {viOther.length} non-GST record{viOther.length !== 1 ? "s" : ""} (ZR / Exempt / Out-of-scope / no GST) — excluded from Box 5 &amp; Box 7.
                                    </span>
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* IRAS disclaimer */}
            <div className="rounded-md bg-muted/30 border px-4 py-3 text-xs text-muted-foreground">
              <span className="font-semibold">Note:</span> Box 1 and Box 6 include standard-rated sales invoices and confirmed Income vouchers.
              Boxes 2 and 3 come from confirmed Income vouchers (zero-rated / exempt).
              Box 5 and Box 7 include standard-rated vendor invoices and confirmed Expense vouchers with GST (excluding salaries, CPF, non-GST suppliers, and disallowed expenses).
              File your GST return at{" "}
              <a href="https://mytax.iras.gov.sg" target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">mytax.iras.gov.sg</a>.
            </div>
          </div>
        )}
      </div>
  );
}
