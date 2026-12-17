import { Fragment, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import { ChevronDown, Download, Landmark, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { generateTrialBalance_PDF } from "@/lib/pdf";
import { AccountActivityPanel } from "@/pages/accounting/account-activity";
import { useFollowWorkingYear } from "@/components/financial-year-controls";
import { CashBankOpeningDialog } from "@/components/cash-bank-opening-dialog";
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

interface TBRow {
  id: number; code: string; name: string; type: string; subType: string | null;
  totalDebit: number; totalCredit: number;
  openingDebit?: number; openingCredit?: number;
  openingBalance: number; closingBalance: number; balance: number;
}
interface TBData {
  fromDate: string | null; toDate: string | null; rows: TBRow[];
  grandDebit: number; grandCredit: number;
  grandOpeningDebit?: number; grandOpeningCredit?: number;
  grandOpening: number; grandClosing: number; balanced: boolean;
}

const TYPE_ORDER = ["asset", "liability", "equity", "revenue", "expense"];
const TYPE_LABEL: Record<string, string> = {
  asset: "Assets", liability: "Liabilities", equity: "Equity", revenue: "Revenue", expense: "Expenses",
};

function fmtAmt(n: number) {
  if (Math.abs(n) < 0.005) return null;
  return new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}
function fmtBig(n: number) {
  return new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}
function rowHasActivity(r: TBRow) {
  return r.totalDebit > 0.005 || r.totalCredit > 0.005
    || Math.abs(r.openingBalance || 0) > 0.005
    || Math.abs(r.closingBalance ?? r.balance) > 0.005;
}
function initialTbFilters() {
  const today = new Date().toISOString().split("T")[0];
  const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const expand = Number(params.get("expand") || "");
  return {
    from: params.get("from") || today.slice(0, 7) + "-01",
    to: params.get("to") || today,
    expand: Number.isFinite(expand) && expand > 0 ? expand : null,
  };
}

function tbReturnPath(from: string, to: string, accountId: number) {
  const q = new URLSearchParams();
  if (from) q.set("from", from);
  if (to) q.set("to", to);
  q.set("expand", String(accountId));
  return `/accounting/trial-balance?${q.toString()}`;
}

function SignedAmount({ value, strong = false }: { value: number; accountType?: string; strong?: boolean }) {
  const shown = strong ? fmtBig(Math.abs(value)) : fmtAmt(Math.abs(value));
  if (!shown) return <span className={strong ? "text-gray-400" : "text-gray-300"}>—</span>;
  const side = value > 0 ? "Dr" : "Cr";
  return (
    <span className={strong ? "text-white" : "text-gray-800"}>
      {`${shown} ${side}`}
    </span>
  );
}

export default function TrialBalancePage() {
  const { selectedCompany, canManage } = useAuth();
  const today = new Date().toISOString().split("T")[0];
  const [boot] = useState(initialTbFilters);
  const [from, setFrom] = useState(boot.from);
  const [to, setTo] = useState(boot.to);
  const urlLocked = useRef(new URLSearchParams(window.location.search).has("from") || new URLSearchParams(window.location.search).has("to"));
  useFollowWorkingYear(urlLocked.current, (nextFrom, nextTo) => {
    setFrom(nextFrom);
    setTo(nextTo);
  });
  const [pdfLoading, setPdfLoading] = useState(false);
  const [obDialogOpen, setObDialogOpen] = useState(false);
  const [expanded, setExpanded] = useState<Record<number, boolean>>(
    boot.expand ? { [boot.expand]: true } : {},
  );

  function toggleRow(id: number) {
    setExpanded(prev => ({ ...prev, [id]: !prev[id] }));
  }

  const { data, isLoading, isError, error } = useQuery<TBData>({
    queryKey: ["trial-balance", from, to],
    queryFn: async () => {
      const p = new URLSearchParams();
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      const r = await fetch(`/api/trial-balance?${p}`, { credentials: "include" });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || "Failed to load"); }
      return r.json();
    },
    staleTime: 30_000,
  });

  const grouped = TYPE_ORDER.reduce<Record<string, TBRow[]>>((acc, t) => {
    acc[t] = data?.rows.filter(r => r.type === t && rowHasActivity(r)) ?? [];
    return acc;
  }, {});

  const hasData = data?.rows.some(rowHasActivity);

  async function handleDownloadPDF() {
    if (!data) return;
    setPdfLoading(true);
    try {
      await generateTrialBalance_PDF(
        selectedCompany as any,
        from || null, to || null,
        data.rows,
        data.grandDebit, data.grandCredit, data.balanced
      );
    } finally {
      setPdfLoading(false);
    }
  }

  return (
    <div className="space-y-5 pb-20 animate-in fade-in duration-300">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={acctPageTitleClass}>Trial Balance</h1>
      </div>

      <CashBankOpeningDialog open={obDialogOpen} onOpenChange={setObDialogOpen} defaultFromDate={from} />

      <ManagementTableCard>
        <div className={cn(acctToolbarClass, "lg:items-end")}>
          <div className="flex flex-wrap items-end gap-2.5">
            <div className="space-y-1">
              <Label className={acctFilterLabelClass}>From</Label>
              <Input type="date" value={from} max={to || today} onChange={e => setFrom(e.target.value)} className={cn(acctInputClass, "w-40")} />
            </div>
            <div className="space-y-1">
              <Label className={acctFilterLabelClass}>To</Label>
              <Input type="date" value={to} min={from} max={today} onChange={e => setTo(e.target.value)} className={cn(acctInputClass, "w-40")} />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            {data && (
              <span className={cn(
                "rounded-xl border px-3 py-2 text-sm font-semibold",
                data.balanced ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]" : "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]"
              )}>
                {data.balanced ? "Balanced ✓" : "Out of balance"}
              </span>
            )}
            {canManage && (
              <Button
                variant="outline"
                className="h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]"
                onClick={() => setObDialogOpen(true)}
              >
                <Landmark className="h-4 w-4 text-[#2563EB]" />
                Opening Balances
              </Button>
            )}
            {hasData && (
              <Button
                variant="outline"
                className="h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]"
                onClick={handleDownloadPDF}
                disabled={pdfLoading}
              >
                {pdfLoading ? <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" /> : <Download className="h-4 w-4 text-[#2563EB]" />}
                Download PDF
              </Button>
            )}
          </div>
        </div>

        {isLoading && <p className="py-16 text-center text-sm text-[#6B7280]">Loading…</p>}
        {isError && <p className="py-16 text-center text-sm text-red-600">{(error as Error).message}</p>}

        {data && (
          <ManagementTableContainer>
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-0">
                  {[
                    { label: "Code", align: "left" as const },
                    { label: "Account Name", align: "left" as const },
                    { label: "Opening Balance", align: "right" as const },
                    { label: "Debit", align: "right" as const },
                    { label: "Credit", align: "right" as const },
                    { label: "Closing Balance", align: "right" as const },
                  ].map((col, index, arr) => (
                    <th key={col.label} className={acctThClass({ align: col.align, first: index === 0, last: index === arr.length - 1 })}>
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {!hasData && (
                  <tr><td colSpan={6} className="px-5 py-16 text-center text-sm text-[#6B7280]">No journal entries for this period.</td></tr>
                )}
                {TYPE_ORDER.map(type =>
                  grouped[type].length > 0 ? (
                    <Fragment key={type}>
                      <tr>
                        <td colSpan={6} className="border-b border-[#E8EDF5] bg-[#F8FAFC] px-4 py-2.5">
                          <span className="text-sm font-bold uppercase tracking-wider text-[#64748B]">{TYPE_LABEL[type]}</span>
                        </td>
                      </tr>
                      {grouped[type].map(row => {
                        const open = Boolean(expanded[row.id]);
                        const openingBal = row.openingBalance ?? ((row.openingDebit || 0) - (row.openingCredit || 0));
                        return (
                          <Fragment key={row.id}>
                            <tr
                              className={cn(acctTrClass, "cursor-pointer", open && "bg-[#EFF6FF]")}
                              onClick={() => toggleRow(row.id)}
                            >
                              <td className={acctTdStrongClass}>{row.code}</td>
                              <td className={acctTdClass}>
                                <span className="inline-flex items-center gap-2">
                                  <span className={cn(open && "font-semibold text-[#2563EB]")}>{row.name}</span>
                                  <ChevronDown className={cn("h-4 w-4 text-[#94A3B8] transition-transform", open && "rotate-180 text-[#2563EB]")} />
                                </span>
                              </td>
                              <td className={acctTdRightClass}>
                                <SignedAmount value={openingBal} accountType={row.type} />
                              </td>
                              <td className={acctTdRightClass}>
                                {fmtAmt(row.totalDebit) ?? <span className="text-[#CBD5E1]">—</span>}
                              </td>
                              <td className={acctTdRightClass}>
                                {fmtAmt(row.totalCredit) ?? <span className="text-[#CBD5E1]">—</span>}
                              </td>
                              <td className={acctTdRightClass}>
                                <SignedAmount value={row.closingBalance ?? row.balance} accountType={row.type} />
                              </td>
                            </tr>
                            {open && (
                              <tr className="border-b border-[#E8EDF5]">
                                <td colSpan={6} className="bg-[#F8FAFC] p-0">
                                  <AccountActivityPanel accountId={row.id} from={from} to={to} returnTo={tbReturnPath(from, to, row.id)} />
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </Fragment>
                  ) : null
                )}
              </tbody>
              <tfoot>
                <tr className="border-t border-[#E8EDF5] bg-[#F8FAFC]">
                  <td colSpan={2} className={acctTdStrongClass}>Grand Total</td>
                  <td className={cn(acctTdRightClass, "font-bold")}>
                    <SignedAmount value={data.grandOpening ?? data.rows.reduce((s, r) => s + (r.openingBalance ?? ((r.openingDebit || 0) - (r.openingCredit || 0))), 0)} strong />
                  </td>
                  <td className={cn(acctTdRightClass, "font-bold")}>{fmtBig(data.grandDebit)}</td>
                  <td className={cn(acctTdRightClass, "font-bold")}>{fmtBig(data.grandCredit)}</td>
                  <td className={cn(acctTdRightClass, "font-bold")}>
                    <SignedAmount value={data.grandClosing ?? (data.grandDebit - data.grandCredit)} strong />
                  </td>
                </tr>
              </tfoot>
            </table>
          </ManagementTableContainer>
        )}
      </ManagementTableCard>
    </div>
  );
}
