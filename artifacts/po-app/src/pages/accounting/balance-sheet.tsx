import { useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import { Download, Loader2, Package, Users, ChevronDown, FileText, Building2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { generateBalanceSheet_PDF } from "@/lib/pdf";
import type { Asset } from "@shared/schema";
import { AccountActivityPanel } from "@/pages/accounting/account-activity";
import { payrollAmount, payrollEmployeeId, payrollEmployeeName, payrollEmployeeSubtitle, payrollPeriodLabel } from "@/pages/accounting/payroll-record-fields";
import { useFollowWorkingYear } from "@/components/financial-year-controls";
import { ManagementTableCard } from "@/operations-8june/components/layout/ManagementPageUI";
import {
  acctFilterLabelClass,
  acctInputClass,
  acctPageTitleClass,
  acctPillActiveClass,
  acctPillIdleClass,
} from "@/pages/accounting/accounting-ui";

const highlightBtnClass =
  "h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]";

interface AcctLine { code: string; name: string; subType: string | null; amount: number }
interface BSData {
  asOf: string;
  assets: AcctLine[]; totalAssets: number;
  liabilities: AcctLine[]; totalLiabilities: number;
  equity: AcctLine[]; retainedEarnings: number; totalEquity: number;
  totalLiabilitiesAndEquity: number;
  balanced: boolean;
  difference?: number;
  reconciliationWarning?: string | null;
}

/** Absolute amount + Dr/Cr — no brackets (assets normal Dr, liabilities/equity normal Cr). */
function fmtAmt(n: number, normal: "dr" | "cr" = "dr") {
  const abs = Math.abs(n);
  const s = new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(abs);
  if (Math.abs(n) < 0.005) return "0.00";
  const tag = n >= 0
    ? (normal === "dr" ? "Dr" : "Cr")
    : (normal === "dr" ? "Cr" : "Dr");
  return `${s} ${tag}`;
}
function fmtDate(d: string) {
  return new Date(d + "T00:00:00").toLocaleDateString("en-SG", { day: "2-digit", month: "long", year: "numeric" });
}

function initialBsState() {
  const today = new Date().toISOString().split("T")[0];
  const currentYear = new Date().getFullYear();
  const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const asOf = params.get("asOf") || today;
  const year = Number(params.get("year") || asOf.slice(0, 4)) || currentYear;
  const quarterRaw = params.get("quarter");
  const quarter = quarterRaw === null || quarterRaw === "" ? null : Number(quarterRaw);
  return {
    asOf,
    year: Number.isFinite(year) ? year : currentYear,
    quarter: quarter !== null && quarter >= 0 && quarter <= 3 ? quarter : null,
    expand: params.get("expand") || "",
  };
}

function bsReturnPath(asOf: string, year: number, quarter: number | null, expand: string) {
  const q = new URLSearchParams();
  if (asOf) q.set("asOf", asOf);
  if (year) q.set("year", String(year));
  if (quarter !== null) q.set("quarter", String(quarter));
  if (expand) q.set("expand", expand);
  return `/accounting/balance-sheet?${q.toString()}`;
}

// Quarter end dates (calendar year)
const QUARTER_ENDS = [
  { label: "Q1", month: "03", day: "31" },
  { label: "Q2", month: "06", day: "30" },
  { label: "Q3", month: "09", day: "30" },
  { label: "Q4", month: "12", day: "31" },
];

function GroupLabel({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 border-b border-[#E8EDF5] bg-[#F8FAFC] px-5 py-2.5">
      <div className="h-4 w-0.5 rounded-full bg-[#BFDBFE]" />
      <span className="text-xs font-bold uppercase tracking-widest text-[#64748B]">{label}</span>
    </div>
  );
}

interface SectionProps {
  groupLabel?: string;
  rows: AcctLine[];
  subtotalLabel: string;
  subtotal: number;
  isGrandTotal?: boolean;
  /** Normal balance side for Dr/Cr display (assets = dr, liabilities/equity = cr). */
  normal?: "dr" | "cr";
  expandedRows?: Record<string, boolean>;
  onToggleRow?: (row: AcctLine) => void;
  isRowClickable?: (row: AcctLine) => boolean;
  renderExpandedRow?: (row: AcctLine) => React.ReactNode;
  groupAction?: React.ReactNode;
}

function Section({
  groupLabel,
  rows,
  subtotalLabel,
  subtotal,
  isGrandTotal,
  normal = "dr",
  expandedRows = {},
  onToggleRow,
  isRowClickable,
  renderExpandedRow,
  groupAction,
}: SectionProps) {
  const active = rows.filter(r => Math.abs(r.amount) > 0.005);
  return (
    <>
      {groupLabel && (
        <div className="flex items-center justify-between border-b border-[#E8EDF5] bg-[#F8FAFC] px-5 py-2.5">
          <div className="flex items-center gap-3">
            <div className="h-4 w-0.5 rounded-full bg-[#BFDBFE]" />
            <span className="text-xs font-bold uppercase tracking-widest text-[#64748B]">{groupLabel}</span>
          </div>
          {groupAction}
        </div>
      )}
      {active.map(r => {
        const isClickable = Boolean(isRowClickable && isRowClickable(r));
        const isExpanded = Boolean(expandedRows[r.code]);
        return (
          <div key={r.code} className="border-b border-[#E8EDF5] transition-all">
            <div
              data-veda-account={r.name}
              data-veda-account-code={r.code}
              role={isClickable ? "button" : undefined}
              tabIndex={isClickable ? 0 : undefined}
              aria-label={isClickable ? r.name : undefined}
              aria-expanded={isClickable ? isExpanded : undefined}
              onKeyDown={isClickable ? (event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onToggleRow?.(r);
                }
              } : undefined}
              onClick={() => {
                if (isClickable && onToggleRow) onToggleRow(r);
              }}
              className={cn(
                "flex items-baseline justify-between px-5 py-2.5",
                isClickable ? "cursor-pointer transition-colors hover:bg-[#EFF6FF] group" : "hover:bg-[#F8FAFC]"
              )}
            >
              <span className="flex items-baseline gap-3 text-[15px] text-[#475569]">
                <span className="w-10 shrink-0 font-mono text-xs text-[#94A3B8]">{r.code}</span>
                <span className={cn(isClickable && "font-medium group-hover:text-[#1E3A8A]")}>{r.name}</span>
                {isClickable && (
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 text-[#94A3B8] transition-transform duration-200 group-hover:text-[#2563EB]",
                      isExpanded && "rotate-180 text-[#2563EB]"
                    )}
                  />
                )}
              </span>
              <span data-veda-account-amount className="ml-6 shrink-0 font-mono text-[15px] tabular-nums text-[#111827]">{fmtAmt(r.amount, normal)}</span>
            </div>
            {isExpanded && renderExpandedRow && (
              <div className="animate-in fade-in border-t border-[#E8EDF5] bg-[#F8FAFC] p-3 duration-200">
                {renderExpandedRow(r)}
              </div>
            )}
          </div>
        );
      })}
      {active.length === 0 && <div className="px-5 py-3 pl-[4.5rem] text-sm italic text-[#94A3B8]">No entries</div>}
      <div data-veda-metric={subtotalLabel} className={cn("flex items-baseline justify-between px-5 py-3", isGrandTotal ? "bg-[#1E3A8A] text-white" : "border-t border-[#E8EDF5] bg-[#F8FAFC]")}>
        <span className={cn("text-xs font-bold uppercase tracking-wider", isGrandTotal ? "text-blue-200" : "text-[#64748B]")}>{subtotalLabel}</span>
        <span data-veda-metric-value className={cn("ml-6 shrink-0 font-mono tabular-nums", isGrandTotal ? "text-base font-bold text-white" : "text-[15px] font-semibold text-[#111827]")}>
          {fmtAmt(subtotal, normal)}
        </span>
      </div>
    </>
  );
}

function SubtotalBar({ label, amount, normal = "cr" }: { label: string; amount: number; normal?: "dr" | "cr" }) {
  return (
    <div data-veda-metric={label} className="flex items-baseline justify-between border-t-2 border-[#E8EDF5] bg-[#E8F0FE] px-5 py-2.5">
      <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">{label}</span>
      <span data-veda-metric-value className="ml-6 font-mono text-[15px] font-semibold tabular-nums text-[#111827]">{fmtAmt(amount, normal)}</span>
    </div>
  );
}

export default function BalanceSheetPage() {
  const { selectedCompany } = useAuth();
  const [, setLocation] = useLocation();
  const today = new Date().toISOString().split("T")[0];
  const currentYear = new Date().getFullYear();
  const [boot] = useState(initialBsState);

  const [asOf, setAsOf] = useState(boot.asOf);
  const [selYear, setSelYear] = useState(boot.year);
  const urlLocked = useRef(new URLSearchParams(window.location.search).has("asOf"));
  useFollowWorkingYear(urlLocked.current, (_from, nextTo) => {
    setAsOf(nextTo);
    setSelYear(Number(nextTo.slice(0, 4)) || new Date().getFullYear());
    setSelQuarter(null);
  });
  const [selQuarter, setSelQuarter] = useState<number | null>(boot.quarter);
  const [pdfLoading, setPdfLoading] = useState(false);

  function sheetReturn(expand: string) {
    return bsReturnPath(asOf, selYear, selQuarter, expand);
  }

  function openFromSheet(path: string, expand: string) {
    const join = path.includes("?") ? "&" : "?";
    setLocation(`${path}${join}returnTo=${encodeURIComponent(sheetReturn(expand))}`);
  }

  function selectQuarter(qi: number, year: number) {
    const q = QUARTER_ENDS[qi];
    const d = `${year}-${q.month}-${q.day}`;
    setAsOf(d);
    setSelYear(year);
    setSelQuarter(qi);
  }

  function handleDateChange(val: string) {
    setAsOf(val);
    setSelQuarter(null); // switch to custom
  }

  const { data, isLoading, isError, error } = useQuery<BSData>({
    queryKey: ["balance-sheet", asOf],
    queryFn: async () => {
      const r = await fetch(`/api/balance-sheet?asOf=${asOf}`, { credentials: "include" });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || "Failed to load"); }
      return r.json();
    },
    staleTime: 30_000,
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

  const { data: assets = [] } = useQuery<Asset[]>({
    queryKey: ["/api/assets"],
  });

  const { data: payrollRecords = [] } = useQuery<any[]>({
    queryKey: ["/api/payroll/records"],
  });

  const { data: employees = [] } = useQuery<any[]>({
    queryKey: ["/api/employees"],
  });

  const { data: vendorInvoices = [] } = useQuery<any[]>({
    queryKey: ["/api/vendor-invoices"],
    queryFn: async () => {
      const res = await fetch("/api/vendor-invoices", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const { data: expenses = [] } = useQuery<any[]>({
    queryKey: ["expenses"],
    queryFn: async () => {
      const res = await fetch("/api/expenses", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const assetBreakdown = useMemo(() => {
    return assets.map((a) => {
      const cost = parseFloat(String((a as any).cost || 0)) || 0;
      const marker = `asset-payment:${a.id}`;
      const paid = expenses.reduce((sum, exp) => {
        if (exp.notes?.includes(marker)) {
          return sum + (Number(exp.amount) || 0);
        }
        return sum;
      }, 0);
      return {
        asset: a,
        cost,
        paid,
        balance: Math.max(0, cost - paid),
      };
    });
  }, [assets, expenses]);

  const salariesBreakdown = useMemo(() => {
    return payrollRecords.map((rec: any) => {
      const emp = employees.find((e: any) => Number(e.id) === Number(payrollEmployeeId(rec)));
      const gross = payrollAmount(rec, "grossPay", "gross_pay");
      const net = payrollAmount(rec, "netPay", "net_pay");
      const empId = payrollEmployeeId(rec);
      const paid = expenses.reduce((sum, exp) => {
        const isSalaryMarker = exp.notes?.includes(`payroll-payment:salary:${empId}:`);
        const isLegacySalary =
          exp.notes?.includes(`payroll-payment:${empId}:`) &&
          !exp.notes?.includes("payroll-payment:cpf:") &&
          !exp.notes?.includes("Type: CPF") &&
          !exp.notes?.includes("payment-type:cpf") &&
          !exp.description?.toLowerCase().includes("cpf");
        if (isSalaryMarker || isLegacySalary) {
          return sum + (Number(exp.amount) || 0);
        }
        return sum;
      }, 0);
      return {
        record: rec,
        employee: emp,
        gross,
        net,
        paid,
        balance: Math.max(0, Math.round((net - paid) * 100) / 100),
      };
    });
  }, [payrollRecords, employees, expenses]);

  const cpfBreakdown = useMemo(() => {
    return payrollRecords.map((rec: any) => {
      const emp = employees.find((e: any) => Number(e.id) === Number(payrollEmployeeId(rec)));
      const employeeCpf = payrollAmount(rec, "cpfDeduction", "cpfEmployee", "cpf_employee");
      const employerCpf = payrollAmount(rec, "cpfEmployer", "cpf_employer");
      const totalCpf = Math.round((employeeCpf + employerCpf) * 100) / 100 || employeeCpf;
      const empId = payrollEmployeeId(rec);
      const paid = expenses.reduce((sum, exp) => {
        const isCpfMarker = exp.notes?.includes(`payroll-payment:cpf:${empId}:`);
        const isLegacyCpf =
          exp.notes?.includes(`payroll-payment:${empId}:`) &&
          (exp.notes?.includes("Type: CPF") ||
            exp.notes?.includes("payment-type:cpf") ||
            exp.description?.toLowerCase().includes("cpf"));
        if (isCpfMarker || isLegacyCpf) {
          return sum + (Number(exp.amount) || 0);
        }
        return sum;
      }, 0);
      return {
        record: rec,
        employee: emp,
        employeeCpf,
        employerCpf,
        totalCpf,
        paid,
        balance: Math.max(0, Math.round((totalCpf - paid) * 100) / 100),
      };
    });
  }, [payrollRecords, employees, expenses]);

  const payrollBreakdown = salariesBreakdown;

  const isNonCurrentOrFixed = (a: AcctLine) =>
    a.subType === "non_current_asset" ||
    a.subType === "fixed_asset" ||
    a.code.startsWith("15") ||
    a.code.startsWith("16") ||
    a.code.startsWith("17") ||
    /fixed asset|equipment|furniture|renovation/i.test(a.name);

  const ncAssets  = data?.assets.filter(isNonCurrentOrFixed) ?? [];
  const curAssets = data?.assets.filter(a => !isNonCurrentOrFixed(a)) ?? [];
  const curLiab   = data?.liabilities.filter(a => a.subType !== "non_current_liability") ?? [];
  const ncLiab    = data?.liabilities.filter(a => a.subType === "non_current_liability") ?? [];

  async function handleDownloadPDF() {
    if (!data) return;
    setPdfLoading(true);
    try {
      await generateBalanceSheet_PDF(
        selectedCompany as any, asOf,
        data.assets, data.totalAssets,
        data.liabilities, data.totalLiabilities,
        data.equity, data.retainedEarnings, data.totalEquity,
        data.totalLiabilitiesAndEquity, data.balanced
      );
    } finally {
      setPdfLoading(false);
    }
  }

  const yearOptions = Array.from({ length: 6 }, (_, i) => currentYear - i);

  return (
    <div className="space-y-5 pb-20 animate-in fade-in duration-300">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={acctPageTitleClass}>Balance Sheet</h1>
      </div>

      <ManagementTableCard>
        <div className="flex flex-wrap items-end gap-2.5 px-4 py-3">
          <div className="space-y-1">
            <Label className={acctFilterLabelClass}>Year</Label>
            <select
              value={selYear}
              onChange={e => {
                const y = parseInt(e.target.value);
                setSelYear(y);
                if (selQuarter !== null) selectQuarter(selQuarter, y);
              }}
              className={cn(acctInputClass, "w-28 px-3")}
            >
              {yearOptions.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label className={acctFilterLabelClass}>As of</Label>
            <Input
              type="date"
              value={asOf}
              max={today}
              onChange={e => handleDateChange(e.target.value)}
              className={cn(acctInputClass, "w-40")}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 pb-0.5">
            {QUARTER_ENDS.map((q, i) => (
              <button
                key={q.label}
                type="button"
                onClick={() => selectQuarter(i, selYear)}
                className={selQuarter === i ? acctPillActiveClass : acctPillIdleClass}
              >
                {q.label}
                <span className="font-normal opacity-70">
                  {new Date(`${selYear}-${q.month}-${q.day}T00:00:00`).toLocaleDateString("en-SG", { month: "short", day: "numeric" })}
                </span>
              </button>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap items-end gap-2.5 pb-0.5">
            {data && (
              <span className={cn(
                "rounded-xl border px-3 py-2 text-sm font-semibold",
                data.balanced ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]" : "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]"
              )}>
                {data.balanced ? "Balanced ✓" : "Out of balance"}
              </span>
            )}
            {data && (
              <Button variant="outline" className={highlightBtnClass} onClick={handleDownloadPDF} disabled={pdfLoading}>
                {pdfLoading ? <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" /> : <Download className="h-4 w-4 text-[#2563EB]" />}
                Download PDF
              </Button>
            )}
          </div>
        </div>
      </ManagementTableCard>

      {isLoading && <p className="py-16 text-center text-sm text-[#6B7280]">Loading…</p>}
      {isError   && <p className="py-16 text-center text-sm text-red-600">{(error as Error).message}</p>}

      {data && (
        <>
          <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
            <ManagementTableCard>
              <div className="border-b border-[#E8EDF5] bg-[#E8F0FE] px-5 py-3">
                <h2 className="text-sm font-bold uppercase tracking-wider text-[#1E3A8A]">Assets</h2>
              </div>
              <Section
                groupLabel="Non-Current Assets (Fixed Assets)"
                rows={ncAssets}
                subtotalLabel="Total Non-Current Assets"
                subtotal={ncAssets.reduce((s, a) => s + a.amount, 0)}
                expandedRows={expandedRows}
                onToggleRow={(r) => toggleRow(r.code)}
                isRowClickable={(r) => r.subType === "fixed_asset" || r.code.startsWith("15") || r.code.startsWith("16") || r.code.startsWith("17") || /fixed asset/i.test(r.name)}
                renderExpandedRow={(r) => /accumulated depreciation/i.test(r.name) ? (
                  <AccountActivityPanel accountCode={r.code} to={asOf} returnTo={sheetReturn(r.code)} />
                ) : (
                  <div className="rounded-lg border border-blue-200 bg-white overflow-hidden shadow-sm">
                    <div className="flex items-center justify-between px-3 py-2 bg-blue-50/60 border-b border-blue-100 text-xs">
                      <span className="font-semibold text-blue-900 flex items-center gap-1.5">
                        <Package className="h-3.5 w-3.5 text-blue-600" />
                        Fixed Assets Register &amp; Capitalized Assets — {assetBreakdown.length} asset{assetBreakdown.length !== 1 ? "s" : ""}
                      </span>
                      <span className="font-mono text-muted-foreground">
                        Total Cost: <strong className="text-gray-900">{fmtAmt(assetBreakdown.reduce((s, a) => s + a.cost, 0))}</strong>
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-100 border-b border-slate-200 uppercase font-semibold text-slate-700">
                          <tr>
                            <th className="py-2.5 px-3 text-left whitespace-nowrap">Asset Tag</th>
                            <th className="py-2.5 px-3 text-left whitespace-nowrap">Asset Name</th>
                            <th className="py-2.5 px-3 text-left whitespace-nowrap">Category</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Purchase Cost (S$)</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Amount Paid (S$)</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Balance Due (S$)</th>
                            <th className="py-2.5 px-3 text-center whitespace-nowrap">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 bg-white">
                          {assetBreakdown.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="py-4 text-center text-gray-400 italic">No fixed assets registered.</td>
                            </tr>
                          ) : (
                            assetBreakdown.map(({ asset, cost, paid, balance }) => (
                              <tr
                                key={asset.id}
                                className="hover:bg-blue-50 transition-colors cursor-pointer"
                                onClick={() => openFromSheet(`/assets/${asset.id}/edit`, r.code)}
                              >
                                <td className="py-2 px-3 font-mono font-medium text-blue-700 whitespace-nowrap">{(asset as any).tag || (asset as any).assetTag || `FA-${asset.id}`}</td>
                                <td className="py-2 px-3 font-medium text-gray-900 whitespace-nowrap">{(asset as any).name || (asset as any).type || (asset as any).model || (asset as any).description || "—"}</td>
                                <td className="py-2 px-3 text-gray-600 capitalize whitespace-nowrap">{asset.category || "—"}</td>
                                <td className="py-2 px-3 text-right font-mono whitespace-nowrap">{fmtAmt(cost)}</td>
                                <td className="py-2 px-3 text-right font-mono text-emerald-600 whitespace-nowrap">{fmtAmt(paid)}</td>
                                <td className="py-2 px-3 text-right font-mono font-semibold text-gray-900 whitespace-nowrap">{fmtAmt(balance)}</td>
                                <td className="py-2 px-3 text-center whitespace-nowrap">
                                  <span className={cn(
                                    "text-[10px] px-2 py-0.5 rounded-full font-medium uppercase",
                                    balance <= 0.01 ? "bg-emerald-100 text-emerald-700" : paid > 0 ? "bg-amber-100 text-amber-700" : "bg-blue-100 text-blue-700"
                                  )}>
                                    {balance <= 0.01 ? "Fully Paid" : paid > 0 ? "Partially Paid" : "Unpaid"}
                                  </span>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        {assetBreakdown.length > 0 && (
                          <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-gray-900">
                            <tr>
                              <td colSpan={3} className="py-2.5 px-3 uppercase text-gray-600">Total Fixed Assets ({assetBreakdown.length})</td>
                              <td className="py-2.5 px-3 text-right font-mono">{fmtAmt(assetBreakdown.reduce((s, a) => s + a.cost, 0))}</td>
                              <td className="py-2.5 px-3 text-right font-mono text-emerald-700">{fmtAmt(assetBreakdown.reduce((s, a) => s + a.paid, 0))}</td>
                              <td className="py-2.5 px-3 text-right font-mono text-blue-700">{fmtAmt(assetBreakdown.reduce((s, a) => s + a.balance, 0))}</td>
                              <td></td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  </div>
                )}
                groupAction={
                  assetBreakdown.length > 0 && ncAssets.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        const code = ncAssets[0]?.code;
                        if (code) toggleRow(code);
                      }}
                      className="text-[11px] font-medium text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1"
                    >
                      <Package className="h-3.5 w-3.5" />
                      {ncAssets.some(r => expandedRows[r.code]) ? "Hide Fixed Assets" : `View All Fixed Assets (${assetBreakdown.length})`}
                    </button>
                  ) : undefined
                }
              />
              <Section
                groupLabel="Current Assets"
                rows={curAssets}
                subtotalLabel="Total Current Assets"
                subtotal={curAssets.reduce((s, a) => s + a.amount, 0)}
                expandedRows={expandedRows}
                onToggleRow={(r) => toggleRow(r.code)}
                isRowClickable={() => true}
                renderExpandedRow={(r) => <AccountActivityPanel accountCode={r.code} to={asOf} returnTo={sheetReturn(r.code)} />                }
              />
            </ManagementTableCard>

            <ManagementTableCard>
              <div className="border-b border-[#E8EDF5] bg-[#E8F0FE] px-5 py-3">
                <h2 className="text-sm font-bold uppercase tracking-wider text-[#1E3A8A]">Equity &amp; Liabilities</h2>
              </div>
              <Section
                groupLabel="Current Liabilities"
                rows={curLiab}
                subtotalLabel="Total Current Liabilities"
                subtotal={curLiab.reduce((s, a) => s + a.amount, 0)}
                normal="cr"
                expandedRows={expandedRows}
                onToggleRow={(r) => toggleRow(r.code)}
                isRowClickable={() => true}
                renderExpandedRow={(r) => {
                  const isAp = r.code === "2000" || /accounts payable|trade creditors/i.test(r.name);
                  const isCpf = r.code === "2050" || /cpf contributions payable|cpf payable/i.test(r.name);
                  const isSalaries = r.code === "2040" || /salaries payable|staff salaries/i.test(r.name);
                  if (!isAp && !isCpf && !isSalaries) {
                    return <AccountActivityPanel accountCode={r.code} to={asOf} returnTo={sheetReturn(r.code)} />;
                  }

                  if (isAp) {
                    return (
                      <div className="rounded-lg border border-amber-200 bg-white overflow-hidden shadow-sm">
                        <div className="flex items-center justify-between px-3 py-2 bg-amber-50/60 border-b border-amber-100 text-xs">
                          <span className="font-semibold text-amber-900 flex items-center gap-1.5">
                            <FileText className="h-3.5 w-3.5 text-amber-600" />
                            Accounts Payable (Trade Creditors) — {vendorInvoices.length} invoice{vendorInvoices.length !== 1 ? "s" : ""}
                          </span>
                          <span className="font-mono text-muted-foreground">
                            Total AP: <strong className="text-gray-900">{fmtAmt(vendorInvoices.reduce((s: number, vi: any) => s + (parseFloat(String(vi.totalAmount || 0)) || 0), 0))}</strong>
                          </span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead className="bg-slate-100 border-b border-slate-200 uppercase font-semibold text-slate-700">
                              <tr>
                                <th className="py-2.5 px-3 text-left whitespace-nowrap">Invoice No.</th>
                                <th className="py-2.5 px-3 text-left whitespace-nowrap">Vendor Name</th>
                                <th className="py-2.5 px-3 text-left whitespace-nowrap">Invoice Date</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">Total Amount (S$)</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">Paid Amount (S$)</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">Balance Due (S$)</th>
                                <th className="py-2.5 px-3 text-center whitespace-nowrap">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 bg-white">
                              {vendorInvoices.length === 0 ? (
                                <tr>
                                  <td colSpan={7} className="py-4 text-center text-gray-400 italic">No vendor invoices found.</td>
                                </tr>
                              ) : (
                                vendorInvoices.map((vi: any) => {
                                  const tot = parseFloat(String(vi.totalAmount || 0)) || 0;
                                  const paid = parseFloat(String(vi.paidAmount || vi.amountPaid || 0)) || 0;
                                  const bal = Math.max(0, tot - paid);
                                  return (
                                    <tr
                                      key={vi.id}
                                      className="hover:bg-amber-50 transition-colors cursor-pointer"
                                      onClick={() => openFromSheet(`/vendor-invoices/${vi.id}`, r.code)}
                                    >
                                      <td className="py-2 px-3 font-mono font-medium text-blue-700 whitespace-nowrap">{vi.piNumber || `PI-${vi.id}`}</td>
                                      <td className="py-2 px-3 font-medium text-gray-900 whitespace-nowrap">{vi.vendorName || "—"}</td>
                                      <td className="py-2 px-3 text-gray-600 whitespace-nowrap">{vi.piDate ? fmtDate(vi.piDate) : "—"}</td>
                                      <td className="py-2 px-3 text-right font-mono whitespace-nowrap">{fmtAmt(tot)}</td>
                                      <td className="py-2 px-3 text-right font-mono text-emerald-600 whitespace-nowrap">{fmtAmt(paid)}</td>
                                      <td className="py-2 px-3 text-right font-mono font-semibold text-gray-900 whitespace-nowrap">{fmtAmt(bal)}</td>
                                      <td className="py-2 px-3 text-center whitespace-nowrap">
                                        <span className={cn(
                                          "text-[10px] px-2 py-0.5 rounded-full font-medium uppercase",
                                          bal <= 0.01 ? "bg-emerald-100 text-emerald-700" : paid > 0 ? "bg-amber-100 text-amber-700" : "bg-blue-100 text-blue-700"
                                        )}>
                                          {vi.status || (bal <= 0.01 ? "Paid" : "Pending")}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                            {vendorInvoices.length > 0 && (
                              <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-gray-900">
                                <tr>
                                  <td colSpan={3} className="py-2.5 px-3 uppercase text-gray-600">Total Vendor Invoices ({vendorInvoices.length})</td>
                                  <td className="py-2.5 px-3 text-right font-mono">
                                    {fmtAmt(vendorInvoices.reduce((s: number, vi: any) => s + (parseFloat(String(vi.totalAmount || 0)) || 0), 0))}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                                    {fmtAmt(vendorInvoices.reduce((s: number, vi: any) => s + (parseFloat(String(vi.paidAmount || vi.amountPaid || 0)) || 0), 0))}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono text-blue-700">
                                    {fmtAmt(vendorInvoices.reduce((s: number, vi: any) => {
                                      const t = parseFloat(String(vi.totalAmount || 0)) || 0;
                                      const p = parseFloat(String(vi.paidAmount || vi.amountPaid || 0)) || 0;
                                      return s + Math.max(0, t - p);
                                    }, 0))}
                                  </td>
                                  <td></td>
                                </tr>
                              </tfoot>
                            )}
                          </table>
                        </div>
                      </div>
                    );
                  }

                  if (isCpf) {
                    return (
                      <div className="rounded-lg border border-emerald-200 bg-white overflow-hidden shadow-sm">
                        <div className="flex items-center justify-between px-3 py-2 bg-emerald-50/60 border-b border-emerald-100 text-xs">
                          <span className="font-semibold text-emerald-900 flex items-center gap-1.5">
                            <Building2 className="h-3.5 w-3.5 text-emerald-600" />
                            CPF Contributions Payable — {cpfBreakdown.length} record{cpfBreakdown.length !== 1 ? "s" : ""}
                          </span>
                          <span className="font-mono text-muted-foreground">
                            Balance Due: <strong className="text-gray-900">{fmtAmt(cpfBreakdown.reduce((s, p) => s + p.balance, 0))}</strong>
                          </span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead className="bg-slate-100 border-b border-slate-200 uppercase font-semibold text-slate-700">
                              <tr>
                                <th className="py-2.5 px-3 text-left whitespace-nowrap">Employee</th>
                                <th className="py-2.5 px-3 text-left whitespace-nowrap">Period</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">Employee CPF (S$)</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">Employer CPF (S$)</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">Total CPF (S$)</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">Paid (S$)</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">Balance Due (S$)</th>
                                <th className="py-2.5 px-3 text-center whitespace-nowrap">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 bg-white">
                              {cpfBreakdown.length === 0 ? (
                                <tr>
                                  <td colSpan={8} className="py-4 text-center text-gray-400 italic">No CPF records found.</td>
                                </tr>
                              ) : (
                                cpfBreakdown.map(({ record, employeeCpf, employerCpf, totalCpf, paid, balance }) => (
                                  <tr
                                    key={record.id}
                                    className="hover:bg-emerald-50 transition-colors cursor-pointer"
                                    onClick={() => openFromSheet("/payroll", r.code)}
                                  >
                                    <td className="py-2 px-3 whitespace-nowrap">
                                      <div className="font-medium text-gray-900">{payrollEmployeeName(record, employees)}</div>
                                      <div className="text-[10px] text-gray-500 font-mono">{payrollEmployeeSubtitle(record, employees)}</div>
                                    </td>
                                    <td className="py-2 px-3 text-gray-600 whitespace-nowrap">
                                      {payrollPeriodLabel(record)}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono whitespace-nowrap">{fmtAmt(employeeCpf)}</td>
                                    <td className="py-2 px-3 text-right font-mono whitespace-nowrap">{fmtAmt(employerCpf)}</td>
                                    <td className="py-2 px-3 text-right font-mono font-medium text-gray-900 whitespace-nowrap">{fmtAmt(totalCpf)}</td>
                                    <td className="py-2 px-3 text-right font-mono text-emerald-600 whitespace-nowrap">{fmtAmt(paid)}</td>
                                    <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">{fmtAmt(balance)}</td>
                                    <td className="py-2 px-3 text-center whitespace-nowrap">
                                      <span className={cn(
                                        "text-[10px] px-2 py-0.5 rounded-full font-medium uppercase",
                                        balance <= 0.01 ? "bg-emerald-100 text-emerald-700" : paid > 0 ? "bg-amber-100 text-amber-700" : "bg-blue-100 text-blue-700"
                                      )}>
                                        {balance <= 0.01 ? "Settled" : paid > 0 ? "Partially Paid" : "Payable"}
                                      </span>
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                            {cpfBreakdown.length > 0 && (
                              <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-gray-900">
                                <tr>
                                  <td colSpan={2} className="py-2.5 px-3 uppercase text-gray-600">Total CPF Records ({cpfBreakdown.length})</td>
                                  <td className="py-2.5 px-3 text-right font-mono">{fmtAmt(cpfBreakdown.reduce((s, p) => s + p.employeeCpf, 0))}</td>
                                  <td className="py-2.5 px-3 text-right font-mono">{fmtAmt(cpfBreakdown.reduce((s, p) => s + p.employerCpf, 0))}</td>
                                  <td className="py-2.5 px-3 text-right font-mono">{fmtAmt(cpfBreakdown.reduce((s, p) => s + p.totalCpf, 0))}</td>
                                  <td className="py-2.5 px-3 text-right font-mono text-emerald-700">{fmtAmt(cpfBreakdown.reduce((s, p) => s + p.paid, 0))}</td>
                                  <td className="py-2.5 px-3 text-right font-mono text-emerald-700">{fmtAmt(cpfBreakdown.reduce((s, p) => s + p.balance, 0))}</td>
                                  <td></td>
                                </tr>
                              </tfoot>
                            )}
                          </table>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div className="rounded-lg border border-blue-200 bg-white overflow-hidden shadow-sm">
                      <div className="flex items-center justify-between px-3 py-2 bg-blue-50/60 border-b border-blue-100 text-xs">
                        <span className="font-semibold text-blue-900 flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5 text-blue-600" />
                          Staff Salaries Payable — {salariesBreakdown.length} record{salariesBreakdown.length !== 1 ? "s" : ""}
                        </span>
                        <span className="font-mono text-muted-foreground">
                          Balance Due: <strong className="text-gray-900">{fmtAmt(salariesBreakdown.reduce((s, p) => s + p.balance, 0))}</strong>
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-100 border-b border-slate-200 uppercase font-semibold text-slate-700">
                            <tr>
                              <th className="py-2.5 px-3 text-left whitespace-nowrap">Employee</th>
                              <th className="py-2.5 px-3 text-left whitespace-nowrap">Period</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">Gross Pay (S$)</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">Net Pay (S$)</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">Paid (S$)</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">Balance Due (S$)</th>
                              <th className="py-2.5 px-3 text-center whitespace-nowrap">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100 bg-white">
                            {salariesBreakdown.length === 0 ? (
                              <tr>
                                <td colSpan={7} className="py-4 text-center text-gray-400 italic">No payroll records found.</td>
                              </tr>
                            ) : (
                              salariesBreakdown.map(({ record, gross, net, paid, balance }) => (
                                <tr
                                  key={record.id}
                                  className="hover:bg-blue-50 transition-colors cursor-pointer"
                                  onClick={() => openFromSheet("/payroll", r.code)}
                                >
                                  <td className="py-2 px-3 whitespace-nowrap">
                                    <div className="font-medium text-gray-900">{payrollEmployeeName(record, employees)}</div>
                                    <div className="text-[10px] text-gray-500 font-mono">{payrollEmployeeSubtitle(record, employees)}</div>
                                  </td>
                                  <td className="py-2 px-3 text-gray-600 whitespace-nowrap">
                                    {payrollPeriodLabel(record)}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono whitespace-nowrap">{fmtAmt(gross)}</td>
                                  <td className="py-2 px-3 text-right font-mono font-medium text-gray-900 whitespace-nowrap">{fmtAmt(net)}</td>
                                  <td className="py-2 px-3 text-right font-mono text-emerald-600 whitespace-nowrap">{fmtAmt(paid)}</td>
                                  <td className="py-2 px-3 text-right font-mono font-semibold text-blue-700 whitespace-nowrap">{fmtAmt(balance)}</td>
                                  <td className="py-2 px-3 text-center whitespace-nowrap">
                                    <span className={cn(
                                      "text-[10px] px-2 py-0.5 rounded-full font-medium uppercase",
                                      balance <= 0.01 ? "bg-emerald-100 text-emerald-700" : paid > 0 ? "bg-amber-100 text-amber-700" : "bg-blue-100 text-blue-700"
                                    )}>
                                      {balance <= 0.01 ? "Settled" : paid > 0 ? "Partially Paid" : "Payable"}
                                    </span>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                          {salariesBreakdown.length > 0 && (
                            <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-gray-900">
                              <tr>
                                <td colSpan={2} className="py-2.5 px-3 uppercase text-gray-600">Total Payroll Records ({salariesBreakdown.length})</td>
                                <td className="py-2.5 px-3 text-right font-mono">{fmtAmt(salariesBreakdown.reduce((s, p) => s + p.gross, 0))}</td>
                                <td className="py-2.5 px-3 text-right font-mono">{fmtAmt(salariesBreakdown.reduce((s, p) => s + p.net, 0))}</td>
                                <td className="py-2.5 px-3 text-right font-mono text-emerald-700">{fmtAmt(salariesBreakdown.reduce((s, p) => s + p.paid, 0))}</td>
                                <td className="py-2.5 px-3 text-right font-mono text-blue-700">{fmtAmt(salariesBreakdown.reduce((s, p) => s + p.balance, 0))}</td>
                                <td></td>
                              </tr>
                            </tfoot>
                          )}
                        </table>
                      </div>
                    </div>
                  );
                }}
                groupAction={
                  <div className="flex items-center gap-2">
                    {salariesBreakdown.length > 0 && curLiab.some(r => r.code === "2040" || /salaries payable|staff salaries/i.test(r.name)) && (
                      <button
                        type="button"
                        onClick={() => {
                          const prRow = curLiab.find(r => r.code === "2040" || /salaries payable|staff salaries/i.test(r.name));
                          if (prRow) toggleRow(prRow.code);
                        }}
                        className="text-[11px] font-medium text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1"
                      >
                        <Users className="h-3.5 w-3.5" />
                        {curLiab.some(r => (r.code === "2040" || /salaries payable|staff salaries/i.test(r.name)) && expandedRows[r.code])
                          ? "Hide Salaries"
                          : `View Salaries (${salariesBreakdown.length})`}
                      </button>
                    )}
                    {cpfBreakdown.length > 0 && curLiab.some(r => r.code === "2050" || /cpf contributions payable|cpf payable/i.test(r.name)) && (
                      <button
                        type="button"
                        onClick={() => {
                          const cpfRow = curLiab.find(r => r.code === "2050" || /cpf contributions payable|cpf payable/i.test(r.name));
                          if (cpfRow) toggleRow(cpfRow.code);
                        }}
                        className="text-[11px] font-medium text-emerald-600 hover:text-emerald-800 hover:underline flex items-center gap-1"
                      >
                        <Building2 className="h-3.5 w-3.5" />
                        {curLiab.some(r => (r.code === "2050" || /cpf contributions payable|cpf payable/i.test(r.name)) && expandedRows[r.code])
                          ? "Hide CPF"
                          : `View CPF (${cpfBreakdown.length})`}
                      </button>
                    )}
                  </div>
                }
              />
              <Section
                groupLabel="Non-Current Liabilities"
                rows={ncLiab}
                subtotalLabel="Total Non-Current Liabilities"
                subtotal={ncLiab.reduce((s, a) => s + a.amount, 0)}
                normal="cr"
                expandedRows={expandedRows}
                onToggleRow={(r) => toggleRow(r.code)}
                isRowClickable={() => true}
                renderExpandedRow={(r) => <AccountActivityPanel accountCode={r.code} to={asOf} returnTo={sheetReturn(r.code)} />}
              />
              <SubtotalBar label="Total Liabilities" amount={data.totalLiabilities} normal="cr" />

              <GroupLabel label="Equity" />
              {data.equity.filter(e => {
                // IRAS: never show Opening Balance Offset / Unallocated Opening Balance Equity.
                if (e.code === "1090" || /opening balance (offset|equity)/i.test(e.name || "")) return false;
                return Math.abs(e.amount) > 0.005;
              }).map(e => {
                const open = Boolean(expandedRows[e.code]);
                return (
                  <div key={e.code} className="border-b border-[#E8EDF5]">
                    <div
                      className={cn("flex cursor-pointer items-baseline justify-between px-5 py-2.5 hover:bg-[#EFF6FF]", open && "bg-[#EFF6FF]/40")}
                      onClick={() => toggleRow(e.code)}
                    >
                      <span className="flex items-baseline gap-3 text-[15px] text-[#475569]">
                        <span className="w-10 shrink-0 font-mono text-xs text-[#94A3B8]">{e.code}</span>
                        <span className={cn(open && "font-medium text-[#1E3A8A]")}>{e.name}</span>
                        <ChevronDown className={cn("h-3.5 w-3.5 text-[#94A3B8] transition-transform", open && "rotate-180 text-[#2563EB]")} />
                      </span>
                      <span className="ml-6 shrink-0 font-mono text-[15px] tabular-nums text-[#111827]">{fmtAmt(e.amount, "cr")}</span>
                    </div>
                    {open && (
                      <div className="border-t border-[#E8EDF5] bg-[#F8FAFC]">
                        <AccountActivityPanel accountCode={e.code} to={asOf} returnTo={sheetReturn(e.code)} />
                      </div>
                    )}
                  </div>
                );
              })}
              <div className="flex items-baseline justify-between border-b border-[#E8EDF5] px-5 py-2.5 hover:bg-[#F8FAFC]">
                <span className="flex items-baseline gap-3 text-[15px] italic text-[#64748B]">
                  <span className="w-10 shrink-0" />Profit/(Loss) for the Period (from Profit &amp; Loss)
                </span>
                <span className="ml-6 shrink-0 font-mono text-[15px] tabular-nums text-[#111827]">{fmtAmt(data.retainedEarnings, "cr")}</span>
              </div>
              <SubtotalBar label="Total Equity" amount={data.totalEquity} normal="cr" />
            </ManagementTableCard>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div data-veda-metric="Total Assets" className="flex items-baseline justify-between rounded-xl bg-[#1E3A8A] px-5 py-3 shadow-sm">
              <span className="text-xs font-bold uppercase tracking-widest text-blue-200">Total Assets</span>
              <span data-veda-metric-value className="ml-6 font-mono text-base font-bold tabular-nums text-white">{fmtAmt(data.totalAssets, "dr")}</span>
            </div>
            <div data-veda-metric="Total Equity & Liabilities" className="flex items-baseline justify-between rounded-xl bg-[#1E3A8A] px-5 py-3 shadow-sm">
              <span className="text-xs font-bold uppercase tracking-widest text-blue-200">Total Equity &amp; Liabilities</span>
              <span data-veda-metric-value className="ml-6 font-mono text-base font-bold tabular-nums text-white">{fmtAmt(data.totalLiabilitiesAndEquity, "cr")}</span>
            </div>
          </div>

          {!data.balanced && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
              {data.reconciliationWarning
                || `Difference: ${fmtAmt(Math.abs(data.totalAssets - data.totalLiabilitiesAndEquity))} — check for unposted journal entries or missing account classifications.`}
            </p>
          )}
          {data.balanced && data.reconciliationWarning && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
              {data.reconciliationWarning}
            </p>
          )}
        </>
      )}
    </div>
  );
}
