import { useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/auth-context";
import { Download, Loader2, RefreshCw, ChevronDown, Users, FileText, Receipt, ShoppingCart } from "lucide-react";
import { cn } from "@/lib/utils";
import { generateProfitLoss_PDF } from "@/lib/pdf";
import { payrollAmount, payrollEmployeeName, payrollEmployeeSubtitle, payrollPaymentStatus, payrollPeriodLabel } from "@/pages/accounting/payroll-record-fields";
import { useFollowWorkingYear, useWorkingYearBounds } from "@/components/financial-year-controls";
import { ManagementTableCard } from "@/operations-8june/components/layout/ManagementPageUI";
import { AccountActivityPanel } from "@/pages/accounting/account-activity";
import {
  acctFilterLabelClass,
  acctInputClass,
  acctPageTitleClass,
  acctPillActiveClass,
  acctPillIdleClass,
} from "@/pages/accounting/accounting-ui";

const highlightBtnClass =
  "h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]";

interface PnlAccount { code: string; name: string; amount: number; }
interface PnlData {
  period: { from: string | null; to: string | null };
  revenue: PnlAccount[]; otherIncome: PnlAccount[]; totalRevenue: number;
  costOfSales: PnlAccount[]; totalCostOfSales: number; grossProfit: number;
  operatingExpenses: PnlAccount[]; totalOperatingExpenses: number;
  operatingProfit: number; incomeTax: number; netProfit: number;
}

function currentYear() {
  const y = new Date().getFullYear();
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}

function initialPlState() {
  const year = currentYear();
  const p = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const from = p.get("from") || year.from;
  const to = p.get("to") || year.to;
  return { from, to, expand: p.get("expand") || "" };
}

function money(v: unknown): number {
  const n = parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
}

/** Sales invoices store GST dollars in `tax`. Vendor invoices store them in `gstAmount`. */
function docGst(doc: any): number {
  if (doc?.gstAmount != null && String(doc.gstAmount) !== "") return money(doc.gstAmount);
  return money(doc?.tax);
}

function docAmounts(doc: any) {
  const tot = money(doc?.totalAmount);
  const gst = docGst(doc);
  return { tot, gst, taxable: tot - gst };
}

function inPeriod(dateValue: unknown, from: string, to: string) {
  if (!dateValue) return true;
  const d = String(dateValue).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return true;
  if (from && d < from) return false;
  if (to && d > to) return false;
  return true;
}

function plReturnPath(from: string, to: string, expand: string) {
  const q = new URLSearchParams();
  if (from) q.set("from", from);
  if (to) q.set("to", to);
  if (expand) q.set("expand", expand);
  return `/accounting/profit-loss?${q.toString()}`;
}

function fmtSGD(n: number) {
  return new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD", minimumFractionDigits: 2 }).format(n);
}

/** Absolute amount + Dr/Cr — no brackets. Income normal Cr, expenses normal Dr. */
function fmtPlDrCr(n: number, normal: "dr" | "cr" = "cr") {
  const abs = Math.abs(n);
  const s = new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD", minimumFractionDigits: 2 }).format(abs);
  if (Math.abs(n) < 0.005) return `${s} ${normal === "dr" ? "Dr" : "Cr"}`;
  const tag = n >= 0
    ? (normal === "dr" ? "Dr" : "Cr")
    : (normal === "dr" ? "Cr" : "Dr");
  return `${s} ${tag}`;
}

function fmtDate(d: string | null) {
  if (!d) return "—";
  return new Date(d + "T00:00:00").toLocaleDateString("en-SG", { day: "2-digit", month: "short", year: "numeric" });
}

interface RowProps {
  label: string;
  code?: string;
  amount: number;
  bold?: boolean;
  indent?: boolean;
  highlight?: "green" | "red" | "blue" | "muted";
  /** Income/profit = cr, expenses/COS = dr */
  normal?: "dr" | "cr";
  clickable?: boolean;
  isExpanded?: boolean;
  onClick?: () => void;
}

function PnlRow({ label, code, amount, bold, indent, highlight, normal = "cr", clickable, isExpanded, onClick }: RowProps) {
  const isZero = Math.abs(amount) < 0.005;
  return (
    <div
      onClick={clickable ? onClick : undefined}
      data-veda-account={label}
      data-veda-account-code={code}
      data-veda-figure={label}
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? label : undefined}
      aria-expanded={clickable ? Boolean(isExpanded) : undefined}
      onKeyDown={clickable ? (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onClick?.();
        }
      } : undefined}
      className={cn(
        "flex items-center justify-between rounded-lg px-3 py-2 text-[15px] transition-colors",
        indent && "pl-8",
        highlight === "green" && "bg-emerald-50",
        highlight === "red" && "bg-red-50",
        highlight === "blue" && "bg-[#EFF6FF]",
        highlight === "muted" && "bg-[#F8FAFC]",
        clickable ? "group cursor-pointer hover:bg-[#EFF6FF]" : "",
      )}
    >
      <div className="flex items-center gap-2">
        {code && <span className="w-12 shrink-0 font-mono text-xs text-[#94A3B8]">{code}</span>}
        <span className={cn(
          bold ? "font-semibold text-[#111827]" : "text-[#475569]",
          isZero && !bold && "opacity-50",
          clickable && "font-medium group-hover:text-[#1E3A8A]",
        )}>{label}</span>
        {clickable && (
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 text-[#94A3B8] transition-transform duration-200 group-hover:text-[#2563EB]",
              isExpanded && "rotate-180 text-[#2563EB]",
            )}
          />
        )}
      </div>
      <span data-veda-account-amount data-veda-figure-value className={cn(
        "font-mono text-[15px] tabular-nums",
        bold && "font-semibold",
        isZero && !bold ? "text-[#CBD5E1]" : "text-[#111827]",
        highlight === "green" && "font-bold text-emerald-700",
        highlight === "red" && "font-bold text-red-700",
        highlight === "blue" && "font-bold text-[#1E3A8A]",
      )}>
        {fmtPlDrCr(amount, normal)}
      </span>
    </div>
  );
}

function SectionHeader({ title }: { title: string }) {
  return (
    <div className="pb-1 pt-4">
      <p className="px-3 text-xs font-bold uppercase tracking-widest text-[#64748B]">{title}</p>
    </div>
  );
}

function SubtotalRow({ label, amount, highlight, normal = "cr" }: { label: string; amount: number; highlight?: RowProps["highlight"]; normal?: "dr" | "cr" }) {
  return (
    <div className="mt-1 border-t border-[#E8EDF5] pt-1">
      <PnlRow label={label} amount={amount} bold highlight={highlight} normal={normal} />
    </div>
  );
}

export default function ProfitLoss() {
  const { selectedCompany } = useAuth();
  const [, setLocation] = useLocation();
  const workingYear = useWorkingYearBounds();
  const [boot] = useState(initialPlState);
  const [from, setFrom] = useState(boot.from);
  const [to, setTo]     = useState(boot.to);
  const [applied, setApplied] = useState({ from: boot.from, to: boot.to });
  const urlLocked = useRef(new URLSearchParams(window.location.search).has("from") || new URLSearchParams(window.location.search).has("to"));
  const userPickedRef = useRef(urlLocked.current);
  useFollowWorkingYear(userPickedRef.current || urlLocked.current, (nextFrom, nextTo) => {
    if (userPickedRef.current) return;
    setFrom(nextFrom);
    setTo(nextTo);
    setApplied({ from: nextFrom, to: nextTo });
  });
  const [pdfLoading, setPdfLoading] = useState(false);

  function applyPeriod(nextFrom: string, nextTo: string) {
    userPickedRef.current = true;
    setFrom(nextFrom);
    setTo(nextTo);
    setApplied({ from: nextFrom, to: nextTo });
  }

  const { data, isLoading, isFetching, error } = useQuery<PnlData>({
    queryKey: ["profit-loss", applied.from, applied.to],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (applied.from) params.set("from", applied.from);
      if (applied.to)   params.set("to",   applied.to);
      const res = await fetch(`/api/profit-loss?${params}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load P&L");
      return res.json();
    },
    placeholderData: (prev) => prev,
  });

  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>(
    boot.expand ? { [boot.expand]: true } : {},
  );
  const toggleRow = (code: string) => {
    setExpandedRows(prev => ({
      ...prev,
      [code]: !prev[code],
    }));
  };

  const { data: payrollRecords = [] } = useQuery<any[]>({
    queryKey: ["/api/payroll/records"],
  });

  const { data: employees = [] } = useQuery<any[]>({
    queryKey: ["/api/employees"],
  });

  const { data: expenses = [] } = useQuery<any[]>({
    queryKey: ["expenses"],
    queryFn: async () => {
      const res = await fetch("/api/expenses", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    placeholderData: (prev) => prev,
  });

  const { data: invoices = [] } = useQuery<any[]>({
    queryKey: ["/api/invoices"],
    queryFn: async () => {
      const res = await fetch("/api/invoices", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    placeholderData: (prev) => prev,
  });

  const { data: vendorInvoices = [] } = useQuery<any[]>({
    queryKey: ["/api/vendor-invoices"],
    queryFn: async () => {
      const res = await fetch("/api/vendor-invoices", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    placeholderData: (prev) => prev,
  });

  function handleApply() { applyPeriod(from, to); }

  async function handleDownloadPDF() {
    if (!data) return;
    setPdfLoading(true);
    try {
      await generateProfitLoss_PDF(selectedCompany as any, data);
    } finally {
      setPdfLoading(false);
    }
  }

  const salesInvoices = invoices.filter((inv: any) => {
    const status = String(inv.status || "").toLowerCase();
    if (status === "draft" || status === "void") return false;
    return inPeriod(inv.issueDate || inv.createdAt, applied.from, applied.to);
  });
  const purchaseInvoices = vendorInvoices.filter((vi: any) => {
    const status = String(vi.status || "").toLowerCase();
    if (status === "draft" || status === "void") return false;
    return inPeriod(vi.piDate || vi.createdAt, applied.from, applied.to);
  });

  function isVendorServicesInvoice(vi: any): boolean {
    const md = vi?.manpowerDetails;
    if (!md || typeof md !== "object") return false;
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    if (str(md.timesheetReferenceNo)) return true;
    if (md.timesheetReferenceId != null && String(md.timesheetReferenceId).trim() !== "") return true;
    if (str(md.workLocation)) return true;
    if (str(md.workerNames) || str(md.designation)) return true;
    if (str(md.source) === "supplier" || str(md.source) === "own") return true;
    if (str(md.workers) && str(md.workers) !== "0") return true;
    if (typeof md.workers === "number" && md.workers > 0) return true;
    if (Array.isArray(md.employeeIds) && md.employeeIds.length > 0) return true;
    if (md.timesheetSnapshot && typeof md.timesheetSnapshot === "object") return true;
    return false;
  }

  function purchaseInvoicesForCosAccount(code: string) {
    if (code === "5010") return purchaseInvoices.filter(isVendorServicesInvoice);
    if (code === "5000") return purchaseInvoices.filter((vi) => !isVendorServicesInvoice(vi));
    return [];
  }

  function isSalesRevenueAccount(a: { code: string; name: string }) {
    return a.code === "4000" || /^sales revenue$/i.test(a.name);
  }

  function openDoc(path: string, expandCode: string) {
    const returnTo = encodeURIComponent(plReturnPath(applied.from, applied.to, expandCode));
    setLocation(`${path}?returnTo=${returnTo}`);
  }

  function activityReturnTo(expandCode: string) {
    return plReturnPath(applied.from, applied.to, expandCode);
  }

  const loading = isLoading || isFetching;

  const cal = currentYear();
  const thisYearFrom = workingYear.active && workingYear.from ? workingYear.from : cal.from;
  const thisYearTo = workingYear.active && workingYear.to ? workingYear.to : cal.to;
  const thisYearStartY = Number(thisYearFrom.slice(0, 4)) || new Date().getFullYear();
  const lastYearFrom = workingYear.active && workingYear.from
    ? `${thisYearStartY - 1}-${thisYearFrom.slice(5)}`
    : `${new Date().getFullYear() - 1}-01-01`;
  const lastYearTo = workingYear.active && workingYear.to
    ? `${Number(thisYearTo.slice(0, 4)) - 1}-${thisYearTo.slice(5)}`
    : `${new Date().getFullYear() - 1}-12-31`;
  const now = new Date();
  const pad = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const thisMonthFrom = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const lastMonthFrom = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonthTo = new Date(now.getFullYear(), now.getMonth(), 0);

  const quickRanges = [
    { label: "This Year",  from: thisYearFrom, to: thisYearTo },
    { label: "Last Year",  from: lastYearFrom, to: lastYearTo },
    { label: "This Month", from: thisMonthFrom, to: pad(new Date(now.getFullYear(), now.getMonth() + 1, 0)) },
    { label: "Last Month", from: pad(lastMonthFrom), to: pad(lastMonthTo) },
  ];

  const periodFrom = data?.period?.from || applied.from;
  const periodTo = data?.period?.to || applied.to;

  return (
    <div className="space-y-5 pb-20 animate-in fade-in duration-300">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={acctPageTitleClass}>Profit &amp; Loss</h1>
      </div>

      <ManagementTableCard>
        <div className="flex flex-wrap items-end gap-2.5 px-4 py-3">
          <div className="space-y-1">
            <Label className={acctFilterLabelClass}>From</Label>
            <Input
              type="date"
              className={cn(acctInputClass, "w-40")}
              value={from}
              onChange={e => { userPickedRef.current = true; setFrom(e.target.value); }}
            />
          </div>
          <div className="space-y-1">
            <Label className={acctFilterLabelClass}>To</Label>
            <Input
              type="date"
              className={cn(acctInputClass, "w-40")}
              value={to}
              onChange={e => { userPickedRef.current = true; setTo(e.target.value); }}
            />
          </div>
          <Button
            onClick={handleApply}
            disabled={loading}
            className="h-10 min-w-[84px] justify-center rounded-xl bg-gradient-to-r from-[#1E3A8A] to-[#2B7BE8] px-4 text-[15px] font-semibold text-white shadow-[0_2px_8px_rgba(43,123,232,0.25)] hover:opacity-95"
          >
            {loading ? <RefreshCw className="h-4 w-4 animate-spin" /> : "Apply"}
          </Button>
          <div className="relative z-10 flex flex-wrap items-center gap-2 pb-0.5">
            {quickRanges.map(q => (
              <button
                key={q.label}
                type="button"
                onClick={() => applyPeriod(q.from, q.to)}
                className={cn(
                  applied.from === q.from && applied.to === q.to ? acctPillActiveClass : acctPillIdleClass,
                  "cursor-pointer select-none",
                )}
              >
                {q.label}
              </button>
            ))}
          </div>
          {data && (
            <div className="ml-auto flex items-end pb-0.5">
              <Button variant="outline" className={highlightBtnClass} onClick={handleDownloadPDF} disabled={pdfLoading}>
                {pdfLoading ? <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" /> : <Download className="h-4 w-4 text-[#2563EB]" />}
                Download PDF
              </Button>
            </div>
          )}
        </div>
      </ManagementTableCard>

      {error && <p className="px-1 text-sm text-red-600">Failed to load P&amp;L statement.</p>}

      {data && (
        <>
        <ManagementTableCard>
          <div className="border-b border-[#1E3A8A] bg-[#1E3A8A] px-5 py-4 text-center text-white">
            <p className="mb-1 text-xs font-bold uppercase tracking-widest text-blue-200">Income Statement</p>
            <p className="text-lg font-bold text-white">{selectedCompany?.name}</p>
            <p className="mt-0.5 text-sm text-blue-100">{fmtDate(periodFrom)} — {fmtDate(periodTo)}</p>
          </div>
          <div className="space-y-0 px-3 py-4">
            <SectionHeader title="Revenue" />
            {data.revenue.map(a => {
              const isExpanded = Boolean(expandedRows[a.code]);
              const showSalesInvoices = isSalesRevenueAccount(a);
              return (
                <div key={a.code} className="transition-all">
                  <PnlRow
                    code={a.code}
                    label={a.name}
                    amount={a.amount}
                    indent
                    normal="cr"
                    clickable
                    isExpanded={isExpanded}
                    onClick={() => toggleRow(a.code)}
                  />
                  {isExpanded && showSalesInvoices && (
                    <div className="ml-8 mr-2 my-2 border border-blue-200 rounded-lg bg-blue-50/20 overflow-hidden shadow-sm animate-in fade-in duration-200">
                      <div className="flex items-center justify-between px-3 py-2 bg-blue-50/60 border-b border-blue-100 text-xs">
                        <span className="font-semibold text-blue-900 flex items-center gap-1.5">
                          <FileText className="h-3.5 w-3.5 text-blue-600" />
                          Sales Invoices (Revenue Breakdown) — {salesInvoices.length} invoice{salesInvoices.length !== 1 ? "s" : ""}
                        </span>
                        <span className="font-mono text-muted-foreground">
                          Total Sales: <strong className="text-gray-900">{fmtSGD(salesInvoices.reduce((s, i) => s + docAmounts(i).tot, 0))}</strong>
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-100 border-b border-slate-200 uppercase font-semibold text-slate-700">
                            <tr>
                              <th className="py-2.5 px-3 text-left whitespace-nowrap">Invoice No.</th>
                              <th className="py-2.5 px-3 text-left whitespace-nowrap">Customer</th>
                              <th className="py-2.5 px-3 text-left whitespace-nowrap">Issue Date</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">Taxable Amount (S$)</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">GST (S$)</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">Total Amount (S$)</th>
                              <th className="py-2.5 px-3 text-center whitespace-nowrap">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100 bg-white">
                            {salesInvoices.length === 0 ? (
                              <tr>
                                <td colSpan={7} className="py-4 text-center text-gray-400 italic">No sales invoices recorded.</td>
                              </tr>
                            ) : (
                              salesInvoices.map((inv: any) => {
                                const { tot, gst, taxable } = docAmounts(inv);
                                return (
                                  <tr
                                    key={inv.id}
                                    className="hover:bg-blue-50 transition-colors cursor-pointer"
                                    onClick={() => openDoc(`/invoices/${inv.id}`, a.code)}
                                  >
                                    <td className="py-2 px-3 font-mono font-medium text-blue-700 whitespace-nowrap">{inv.invNumber || inv.invoiceNumber || `INV-${inv.id}`}</td>
                                    <td className="py-2 px-3 font-medium text-gray-900 whitespace-nowrap">{inv.customerName || "—"}</td>
                                    <td className="py-2 px-3 text-gray-600 whitespace-nowrap">{inv.issueDate ? fmtDate(inv.issueDate) : "—"}</td>
                                    <td className="py-2 px-3 text-right font-mono whitespace-nowrap">{fmtSGD(taxable)}</td>
                                    <td className="py-2 px-3 text-right font-mono text-gray-600 whitespace-nowrap">{fmtSGD(gst)}</td>
                                    <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">{fmtSGD(tot)}</td>
                                    <td className="py-2 px-3 text-center whitespace-nowrap">
                                      <span className="text-[10px] px-2 py-0.5 rounded-full font-medium uppercase bg-blue-100 text-blue-700">
                                        {inv.status || "Confirmed"}
                                      </span>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                          {salesInvoices.length > 0 && (
                            <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-gray-900">
                              <tr>
                                <td colSpan={3} className="py-2.5 px-3 uppercase text-gray-600">Total Sales Invoices ({salesInvoices.length})</td>
                                <td className="py-2.5 px-3 text-right font-mono">
                                  {fmtSGD(salesInvoices.reduce((s, i) => s + docAmounts(i).taxable, 0))}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-gray-600">
                                  {fmtSGD(salesInvoices.reduce((s, i) => s + docAmounts(i).gst, 0))}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                                  {fmtSGD(salesInvoices.reduce((s, i) => s + docAmounts(i).tot, 0))}
                                </td>
                                <td></td>
                              </tr>
                            </tfoot>
                          )}
                        </table>
                      </div>
                    </div>
                  )}
                  {isExpanded && !showSalesInvoices && (
                    <div className="ml-6 animate-in fade-in duration-200">
                      <AccountActivityPanel
                        accountCode={a.code}
                        from={applied.from}
                        to={applied.to}
                        returnTo={activityReturnTo(a.code)}
                      />
                    </div>
                  )}
                </div>
              );
            })}
            {data.otherIncome.map(a => {
              const isExpanded = Boolean(expandedRows[a.code]);
              return (
                <div key={a.code} className="transition-all">
                  <PnlRow
                    code={a.code}
                    label={a.name}
                    amount={a.amount}
                    indent
                    normal="cr"
                    clickable
                    isExpanded={isExpanded}
                    onClick={() => toggleRow(a.code)}
                  />
                  {isExpanded && (
                    <div className="ml-6 animate-in fade-in duration-200">
                      <AccountActivityPanel
                        accountCode={a.code}
                        from={applied.from}
                        to={applied.to}
                        returnTo={activityReturnTo(a.code)}
                      />
                    </div>
                  )}
                </div>
              );
            })}
            <SubtotalRow label="Total Revenue" amount={data.totalRevenue} highlight="muted" normal="cr" />

            {(data.costOfSales.length > 0 || true) && (
              <>
                <SectionHeader title="Less: Cost of Sales" />
                {data.costOfSales.length > 0
                  ? data.costOfSales.map(a => {
                      const isExpanded = Boolean(expandedRows[a.code]);
                      const rowInvoices = purchaseInvoicesForCosAccount(a.code);
                      const useVendorPanel = a.code === "5000" || a.code === "5010";
                      return (
                        <div key={a.code} className="transition-all">
                          <PnlRow
                            code={a.code}
                            label={a.name}
                            amount={a.amount}
                            indent
                            normal="dr"
                            clickable
                            isExpanded={isExpanded}
                            onClick={() => toggleRow(a.code)}
                          />
                          {isExpanded && useVendorPanel && (
                            <div className="ml-8 mr-2 my-2 border border-amber-200 rounded-lg bg-amber-50/20 overflow-hidden shadow-sm animate-in fade-in duration-200">
                              <div className="flex items-center justify-between px-3 py-2 bg-amber-50/60 border-b border-amber-100 text-xs">
                                <span className="font-semibold text-amber-900 flex items-center gap-1.5">
                                  <ShoppingCart className="h-3.5 w-3.5 text-amber-600" />
                                  {a.code === "5010" ? "Cost of Services" : "Cost of Goods Sold"}
                                  {" "}&amp; Vendor Invoices — {rowInvoices.length} invoice{rowInvoices.length !== 1 ? "s" : ""}
                                </span>
                                <span className="font-mono text-muted-foreground">
                                  Total: <strong className="text-gray-900">{fmtSGD(rowInvoices.reduce((s, vi) => s + docAmounts(vi).tot, 0))}</strong>
                                </span>
                              </div>
                              <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                  <thead className="bg-slate-100 border-b border-slate-200 uppercase font-semibold text-slate-700">
                                    <tr>
                                      <th className="py-2.5 px-3 text-left whitespace-nowrap">Invoice No.</th>
                                      <th className="py-2.5 px-3 text-left whitespace-nowrap">Vendor</th>
                                      <th className="py-2.5 px-3 text-left whitespace-nowrap">Date</th>
                                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Taxable Amount (S$)</th>
                                      <th className="py-2.5 px-3 text-right whitespace-nowrap">GST (S$)</th>
                                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Total Amount (S$)</th>
                                      <th className="py-2.5 px-3 text-center whitespace-nowrap">Status</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-gray-100 bg-white">
                                    {rowInvoices.length === 0 ? (
                                      <tr>
                                        <td colSpan={7} className="py-4 text-center text-gray-400 italic">No vendor invoices recorded.</td>
                                      </tr>
                                    ) : (
                                      rowInvoices.map((vi: any) => {
                                        const { tot, gst, taxable } = docAmounts(vi);
                                        return (
                                          <tr
                                            key={vi.id}
                                            className="hover:bg-amber-50 transition-colors cursor-pointer"
                                            onClick={() => openDoc(a.code === "5010" ? `/manpower/suppliers/vendor-invoices/${vi.id}` : `/vendor-invoices/${vi.id}`, a.code)}
                                          >
                                            <td className="py-2 px-3 font-mono font-medium text-blue-700 whitespace-nowrap">{vi.piNumber || `PI-${vi.id}`}</td>
                                            <td className="py-2 px-3 font-medium text-gray-900 whitespace-nowrap">{vi.vendorName || "—"}</td>
                                            <td className="py-2 px-3 text-gray-600 whitespace-nowrap">{vi.piDate ? fmtDate(vi.piDate) : "—"}</td>
                                            <td className="py-2 px-3 text-right font-mono whitespace-nowrap">{fmtSGD(taxable)}</td>
                                            <td className="py-2 px-3 text-right font-mono text-gray-600 whitespace-nowrap">{fmtSGD(gst)}</td>
                                            <td className="py-2 px-3 text-right font-mono font-semibold text-gray-900 whitespace-nowrap">{fmtSGD(tot)}</td>
                                            <td className="py-2 px-3 text-center whitespace-nowrap">
                                              <span className="text-[10px] px-2 py-0.5 rounded-full font-medium uppercase bg-blue-100 text-blue-700">
                                                {vi.status || "Posted"}
                                              </span>
                                            </td>
                                          </tr>
                                        );
                                      })
                                    )}
                                  </tbody>
                                  {rowInvoices.length > 0 && (
                                    <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-gray-900">
                                      <tr>
                                        <td colSpan={3} className="py-2.5 px-3 uppercase text-gray-600">Total Purchases ({rowInvoices.length})</td>
                                        <td className="py-2.5 px-3 text-right font-mono">
                                          {fmtSGD(rowInvoices.reduce((s, vi) => s + docAmounts(vi).taxable, 0))}
                                        </td>
                                        <td className="py-2.5 px-3 text-right font-mono text-gray-600">
                                          {fmtSGD(rowInvoices.reduce((s, vi) => s + docAmounts(vi).gst, 0))}
                                        </td>
                                        <td className="py-2.5 px-3 text-right font-mono text-gray-900">
                                          {fmtSGD(rowInvoices.reduce((s, vi) => s + docAmounts(vi).tot, 0))}
                                        </td>
                                        <td></td>
                                      </tr>
                                    </tfoot>
                                  )}
                                </table>
                              </div>
                            </div>
                          )}
                          {isExpanded && !useVendorPanel && (
                            <div className="ml-6 animate-in fade-in duration-200">
                              <AccountActivityPanel
                                accountCode={a.code}
                                from={applied.from}
                                to={applied.to}
                                returnTo={activityReturnTo(a.code)}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })
                  : <p className="text-xs text-muted-foreground px-8 py-1 italic">No cost of sales recorded</p>
                }
                <SubtotalRow label="Total Cost of Sales" amount={data.totalCostOfSales} normal="dr" />
              </>
            )}

            <div className="mt-2 border-t border-[#E8EDF5] pt-2">
              <PnlRow
                label={data.grossProfit >= 0 ? "Gross Profit" : "Gross Loss"}
                amount={data.grossProfit}
                bold
                highlight="muted"
                normal="cr"
              />
            </div>

            <SectionHeader title="Less: Operating Expenses" />
            {data.operatingExpenses.length > 0
              ? data.operatingExpenses.map(a => {
                  const isPayroll = a.code === "6000" || a.code === "6010" || /salaries|wages|cpf|staff/i.test(a.name);
                  const payrollKind: "salary" | "cpf" = a.code === "6010" || /cpf/i.test(a.name) ? "cpf" : "salary";
                  const isExpanded = Boolean(expandedRows[a.code]);
                  const rowExpenses = expenses.filter((e: any) => {
                    if (String(e.category) === String(a.code)) return true;
                    if (e.category && a.name.toLowerCase().includes(String(e.category).replace(/_/g, " ").toLowerCase())) return true;
                    return false;
                  });
                  const displayExpenses = rowExpenses.length > 0 ? rowExpenses : expenses;

                  return (
                    <div key={a.code} className="transition-all">
                      <PnlRow
                        code={a.code}
                        label={a.name}
                        amount={a.amount}
                        indent
                        normal="dr"
                        clickable
                        isExpanded={isExpanded}
                        onClick={() => toggleRow(a.code)}
                      />
                      {isExpanded && isPayroll && (
                        <div className="ml-8 mr-2 my-2 border border-blue-200 rounded-lg bg-blue-50/20 overflow-hidden shadow-sm animate-in fade-in duration-200">
                          <div className="flex items-center justify-between px-3 py-2 bg-blue-50/60 border-b border-blue-100 text-xs">
                            <span className="font-semibold text-blue-900 flex items-center gap-1.5">
                              <Users className="h-3.5 w-3.5 text-blue-600" />
                              Staff Costs &amp; Payroll Breakdown (Salaries &amp; Employer CPF) — {payrollRecords.length} record{payrollRecords.length !== 1 ? "s" : ""}
                            </span>
                            <span className="font-mono text-muted-foreground">
                              Total Gross: <strong className="text-gray-900">{fmtSGD(payrollRecords.reduce((s, r) => s + payrollAmount(r, "grossPay", "gross_pay"), 0))}</strong>
                            </span>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                              <thead className="bg-slate-100 border-b border-slate-200 uppercase font-semibold text-slate-700">
                                <tr>
                                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Employee</th>
                                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Period</th>
                                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Gross Salary (S$)</th>
                                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Employer CPF (S$)</th>
                                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Net Pay (S$)</th>
                                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Total Staff Cost (S$)</th>
                                  <th className="py-2.5 px-3 text-center whitespace-nowrap">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-gray-100 bg-white">
                                {payrollRecords.length === 0 ? (
                                  <tr>
                                    <td colSpan={7} className="py-4 text-center text-gray-400 italic">No payroll records found for this period.</td>
                                  </tr>
                                ) : (
                                  payrollRecords.map((r: any) => {
                                    const gross = payrollAmount(r, "grossPay", "gross_pay");
                                    const net = payrollAmount(r, "netPay", "net_pay");
                                    const emprCpf = payrollAmount(r, "cpfEmployer", "cpf_employer");
                                    const totalCost = gross + emprCpf;
                                    const payStatus = payrollPaymentStatus(r, expenses, payrollKind);
                                    return (
                                      <tr key={r.id} className="hover:bg-slate-50 transition-colors">
                                        <td className="py-2 px-3 whitespace-nowrap">
                                          <div className="font-medium text-gray-900">{payrollEmployeeName(r, employees)}</div>
                                          <div className="text-[10px] text-gray-500 font-mono">{payrollEmployeeSubtitle(r, employees)}</div>
                                        </td>
                                        <td className="py-2 px-3 text-gray-600 whitespace-nowrap">
                                          {payrollPeriodLabel(r)}
                                        </td>
                                        <td className="py-2 px-3 text-right font-mono whitespace-nowrap">{fmtSGD(gross)}</td>
                                        <td className="py-2 px-3 text-right font-mono text-amber-700 whitespace-nowrap">{fmtSGD(emprCpf)}</td>
                                        <td className="py-2 px-3 text-right font-mono text-gray-800 whitespace-nowrap">{fmtSGD(net)}</td>
                                        <td className="py-2 px-3 text-right font-mono font-semibold text-blue-700 whitespace-nowrap">{fmtSGD(totalCost)}</td>
                                        <td className="py-2 px-3 text-center whitespace-nowrap">
                                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium uppercase ${payStatus === "Paid" ? "bg-emerald-100 text-emerald-700" : payStatus === "Partial" ? "bg-amber-100 text-amber-700" : "bg-orange-100 text-orange-700"}`}>
                                            {payStatus}
                                          </span>
                                        </td>
                                      </tr>
                                    );
                                  })
                                )}
                              </tbody>
                              {payrollRecords.length > 0 && (
                                <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-gray-900">
                                  <tr>
                                    <td colSpan={2} className="py-2.5 px-3 uppercase text-gray-600">Total Staff Costs ({payrollRecords.length})</td>
                                    <td className="py-2.5 px-3 text-right font-mono">
                                      {fmtSGD(payrollRecords.reduce((s, r) => s + payrollAmount(r, "grossPay", "gross_pay"), 0))}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono text-amber-700">
                                      {fmtSGD(payrollRecords.reduce((s, r) => s + payrollAmount(r, "cpfEmployer", "cpf_employer"), 0))}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono">
                                      {fmtSGD(payrollRecords.reduce((s, r) => s + payrollAmount(r, "netPay", "net_pay"), 0))}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono text-blue-700">
                                      {fmtSGD(payrollRecords.reduce((s, r) => s + payrollAmount(r, "grossPay", "gross_pay") + payrollAmount(r, "cpfEmployer", "cpf_employer"), 0))}
                                    </td>
                                    <td></td>
                                  </tr>
                                </tfoot>
                              )}
                            </table>
                          </div>
                        </div>
                      )}
                      {isExpanded && !isPayroll && (
                        <div className="ml-8 mr-2 my-2 border border-gray-200 rounded-lg bg-gray-50/50 overflow-hidden shadow-sm animate-in fade-in duration-200">
                          <div className="flex items-center justify-between px-3 py-2 bg-gray-100/70 border-b border-gray-200 text-xs">
                            <span className="font-semibold text-gray-900 flex items-center gap-1.5">
                              <Receipt className="h-3.5 w-3.5 text-blue-600" />
                              {a.name} Breakdown — {displayExpenses.length} record{displayExpenses.length !== 1 ? "s" : ""}
                            </span>
                            <span className="font-mono text-muted-foreground">
                              Total: <strong className="text-gray-900">{fmtSGD(displayExpenses.reduce((s: number, e: any) => s + (parseFloat(String(e.amount || 0)) || 0), 0))}</strong>
                            </span>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                              <thead className="bg-slate-100 border-b border-slate-200 uppercase font-semibold text-slate-700">
                                <tr>
                                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Date</th>
                                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Category</th>
                                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Vendor / Payee</th>
                                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Description</th>
                                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Payment Method</th>
                                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Amount (S$)</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-gray-100 bg-white">
                                {displayExpenses.length === 0 ? (
                                  <tr>
                                    <td colSpan={6} className="py-4 text-center text-gray-400 italic">No expenses recorded for this account.</td>
                                  </tr>
                                ) : (
                                  displayExpenses.map((e: any) => (
                                    <tr key={e.id} className="hover:bg-slate-50 transition-colors">
                                      <td className="py-2 px-3 text-gray-600 whitespace-nowrap">{e.expenseDate ? fmtDate(e.expenseDate) : "—"}</td>
                                      <td className="py-2 px-3 capitalize text-gray-700 whitespace-nowrap">{String(e.category || "").replace(/_/g, " ")}</td>
                                      <td className="py-2 px-3 font-medium text-gray-900 whitespace-nowrap">{e.vendorName || "—"}</td>
                                      <td className="py-2 px-3 text-gray-600 truncate max-w-xs">{e.description || "—"}</td>
                                      <td className="py-2 px-3 capitalize text-gray-500 whitespace-nowrap">{String(e.paymentMethod || "").replace(/_/g, " ")}</td>
                                      <td className="py-2 px-3 text-right font-mono font-medium text-gray-900 whitespace-nowrap">{fmtSGD(parseFloat(String(e.amount || 0)) || 0)}</td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                              {displayExpenses.length > 0 && (
                                <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-gray-900">
                                  <tr>
                                    <td colSpan={5} className="py-2.5 px-3 uppercase text-gray-600">Total ({displayExpenses.length})</td>
                                    <td className="py-2.5 px-3 text-right font-mono text-red-700">
                                      {fmtSGD(displayExpenses.reduce((s: number, e: any) => s + (parseFloat(String(e.amount || 0)) || 0), 0))}
                                    </td>
                                  </tr>
                                </tfoot>
                              )}
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              : <p className="text-xs text-muted-foreground px-8 py-1 italic">No operating expenses recorded</p>
            }
            <SubtotalRow label="Total Operating Expenses" amount={data.totalOperatingExpenses} normal="dr" />

            <div className="mt-2 border-t border-[#E8EDF5] pt-2">
              <PnlRow
                label={data.operatingProfit >= 0 ? "Operating Profit (EBIT)" : "Operating Loss (EBIT)"}
                amount={data.operatingProfit}
                bold
                highlight="muted"
                normal="cr"
              />
            </div>

            <SectionHeader title="Less: Income Tax" />
            <div className="transition-all">
              <PnlRow
                code="7300"
                label="Income Tax Expense"
                amount={data.incomeTax}
                indent
                normal="dr"
                clickable
                isExpanded={Boolean(expandedRows["7300"])}
                onClick={() => toggleRow("7300")}
              />
              {Boolean(expandedRows["7300"]) && (
                <div className="ml-6 animate-in fade-in duration-200">
                  <AccountActivityPanel
                    accountCode="7300"
                    from={applied.from}
                    to={applied.to}
                    returnTo={activityReturnTo("7300")}
                  />
                </div>
              )}
            </div>

            <div className="mt-3 border-t-2 border-[#E8EDF5] pb-2 pt-3">
              <PnlRow
                label={data.netProfit >= 0 ? "Net Profit After Tax" : "Net Loss After Tax"}
                amount={data.netProfit}
                bold
                highlight="muted"
                normal="cr"
              />
            </div>

            <div className="mt-4 grid grid-cols-1 divide-y divide-[#E8EDF5] overflow-hidden rounded-xl border border-[#E8EDF5] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <div className="px-5 py-4">
                <p className="mb-1 text-[14px] font-semibold text-[#64748B]">Revenue</p>
                <p className="text-[18px] font-semibold tabular-nums text-[#15803D]">{fmtSGD(data.totalRevenue)}</p>
              </div>
              <div className="px-5 py-4">
                <p className="mb-1 text-[14px] font-semibold text-[#64748B]">Expenses</p>
                <p className="text-[18px] font-semibold tabular-nums text-[#B91C1C]">
                  {fmtSGD(data.totalCostOfSales + data.totalOperatingExpenses + data.incomeTax)}
                </p>
              </div>
              <div className="px-5 py-4">
                <p className="mb-1 text-[14px] font-semibold text-[#64748B]">Net {data.netProfit >= 0 ? "Profit" : "Loss"}</p>
                <p className="text-[18px] font-semibold tabular-nums text-[#111827]">
                  {fmtSGD(Math.abs(data.netProfit))}
                </p>
              </div>
            </div>
          </div>
        </ManagementTableCard>
        </>
      )}

      {loading && !data && (
        <p className="py-16 text-center text-sm text-[#6B7280]">Loading…</p>
      )}
    </div>
  );
}
