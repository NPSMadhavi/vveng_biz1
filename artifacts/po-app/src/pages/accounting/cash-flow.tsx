import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/auth-context";
import { Download, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { generateCashFlow_PDF } from "@/lib/pdf";
import { ManagementTableCard } from "@/operations-8june/components/layout/ManagementPageUI";
import {
  acctFilterLabelClass,
  acctInputClass,
  acctPageTitleClass,
  acctPillActiveClass,
  acctPillIdleClass,
} from "@/pages/accounting/accounting-ui";

interface WC {
  changeAR: number; changeOtherReceivables: number; changeGstInput: number;
  changeInventory: number; changePrepayments: number; changeDeposits: number;
  changeAP: number; changeGstOutput: number; changeAccruals: number;
  changeStaffPayable: number; changeCPF: number;
}
interface CashFlowData {
  period: { from: string; to: string };
  netProfit: number; addBackDepreciation: number;
  workingCapital: WC; totalWorkingCapitalChange: number; netOperating: number;
  investing: { equipment: number; furniture: number; renovation: number };
  netInvesting: number;
  financing: { directorsLoan: number; bankLoan: number; shareCapital: number };
  netFinancing: number;
  netChange: number; openingCash: number; closingCash: number;
}

const highlightBtnClass =
  "h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]";

function fmtAmt(n: number) {
  const abs = Math.abs(n);
  const s = new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(abs);
  if (abs < 0.005) return "0.00";
  return n < 0 ? `${s} Cr` : `${s} Dr`;
}

function fmtDate(d: string) {
  return new Date(d + "T00:00:00").toLocaleDateString("en-SG", { day: "2-digit", month: "long", year: "numeric" });
}

function CfRow({ label, amount, indent = false }: { label: string; amount: number; indent?: boolean }) {
  if (Math.abs(amount) < 0.005) return null;
  return (
    <div className={cn("flex items-baseline justify-between border-b border-[#E8EDF5] py-2.5 hover:bg-[#F8FAFC]", indent ? "px-10" : "px-5")}>
      <span className="text-[15px] text-[#475569]">{label}</span>
      <span className="ml-6 shrink-0 font-mono text-[15px] tabular-nums text-[#111827]">{fmtAmt(amount)}</span>
    </div>
  );
}

function GroupLabel({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 border-b border-[#E8EDF5] bg-[#F8FAFC] px-5 py-2.5">
      <div className="h-4 w-0.5 rounded-full bg-[#BFDBFE]" />
      <span className="text-xs font-bold uppercase tracking-widest text-[#64748B]">{label}</span>
    </div>
  );
}

function SectionTotal({ label, amount, dark = false }: { label: string; amount: number; dark?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between px-5 py-3", dark ? "bg-[#1E3A8A]" : "border-t border-[#E8EDF5] bg-[#F8FAFC]")}>
      <span className={cn("text-xs font-bold uppercase tracking-wider", dark ? "text-blue-200" : "text-[#64748B]")}>{label}</span>
      <span className={cn("ml-6 shrink-0 font-mono tabular-nums", dark ? "text-base font-bold text-white" : "text-[15px] font-semibold text-[#111827]")}>
        {fmtAmt(amount)}
      </span>
    </div>
  );
}

function EmptyNote({ text }: { text: string }) {
  return <div className="px-5 py-3 text-sm italic text-[#94A3B8]">{text}</div>;
}

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <ManagementTableCard>
      <div className="border-b border-[#E8EDF5] bg-[#E8F0FE] px-5 py-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-[#1E3A8A]">{title}</h2>
      </div>
      {children}
    </ManagementTableCard>
  );
}

const QUARTERS = [
  { label: "Q1", from: (y: number) => `${y}-01-01`, to: (y: number) => `${y}-03-31` },
  { label: "Q2", from: (y: number) => `${y}-04-01`, to: (y: number) => `${y}-06-30` },
  { label: "Q3", from: (y: number) => `${y}-07-01`, to: (y: number) => `${y}-09-30` },
  { label: "Q4", from: (y: number) => `${y}-10-01`, to: (y: number) => `${y}-12-31` },
];

export default function CashFlowStatement() {
  const { selectedCompany } = useAuth();
  const yr = new Date().getFullYear();
  const [fromDate, setFromDate] = useState(`${yr}-01-01`);
  const [toDate,   setToDate]   = useState(`${yr}-12-31`);
  const [downloading, setDownloading] = useState(false);

  const { data, isLoading } = useQuery<CashFlowData>({
    queryKey: ["cash-flow", fromDate, toDate],
    queryFn: () =>
      fetch(`/api/cash-flow?from=${fromDate}&to=${toDate}`, { credentials: "include" })
        .then(async r => { if (!r.ok) { const e = await r.json(); throw new Error(e.error || "Failed"); } return r.json(); }),
    enabled: !!fromDate && !!toDate,
  });

  async function handleDownload() {
    if (!data) return;
    setDownloading(true);
    try { await generateCashFlow_PDF(selectedCompany, data); }
    finally { setDownloading(false); }
  }

  const isActive = (f: string, t: string) => fromDate === f && toDate === t;

  return (
    <div className="space-y-5 pb-20 animate-in fade-in duration-300">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={acctPageTitleClass}>Cash Flow</h1>
      </div>

      <ManagementTableCard>
        <div className="flex flex-wrap items-end gap-2.5 px-4 py-3">
          <div className="space-y-1">
            <Label className={acctFilterLabelClass}>From</Label>
            <Input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className={cn(acctInputClass, "w-40")} />
          </div>
          <div className="space-y-1">
            <Label className={acctFilterLabelClass}>To</Label>
            <Input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className={cn(acctInputClass, "w-40")} />
          </div>
          <div className="flex flex-wrap items-center gap-2 pb-0.5">
            {[yr, yr - 1].map(y => (
              <button
                key={y}
                type="button"
                onClick={() => { setFromDate(`${y}-01-01`); setToDate(`${y}-12-31`); }}
                className={isActive(`${y}-01-01`, `${y}-12-31`) ? acctPillActiveClass : acctPillIdleClass}
              >
                FY {y}
              </button>
            ))}
            {QUARTERS.map(q => (
              <button
                key={q.label}
                type="button"
                onClick={() => { setFromDate(q.from(yr)); setToDate(q.to(yr)); }}
                className={isActive(q.from(yr), q.to(yr)) ? acctPillActiveClass : acctPillIdleClass}
              >
                {q.label} {yr}
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-end pb-0.5">
            <Button
              variant="outline"
              className={highlightBtnClass}
              onClick={handleDownload}
              disabled={!data || downloading}
            >
              {downloading ? <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" /> : <Download className="h-4 w-4 text-[#2563EB]" />}
              Download PDF
            </Button>
          </div>
        </div>
      </ManagementTableCard>

      {isLoading ? (
        <p className="py-16 text-center text-sm text-[#6B7280]">Loading…</p>
      ) : data ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#E4E4E4] bg-[#1E3A8A] px-5 py-4 text-white shadow-sm">
            <p className="mb-0.5 text-xs uppercase tracking-wider text-blue-200">Period</p>
            <p className="text-[15px] font-semibold">{fmtDate(data.period.from)} – {fmtDate(data.period.to)}</p>
          </div>

          <SectionCard title="A · Operating Activities">
            <CfRow label="Net Profit for the period" amount={data.netProfit} />
            {data.addBackDepreciation > 0 && (
              <CfRow label="Add back: Depreciation (non-cash expense)" amount={data.addBackDepreciation} />
            )}
            <GroupLabel label="Changes in Working Capital" />
            <CfRow label="Trade Receivables (AR)" amount={data.workingCapital.changeAR} indent />
            <CfRow label="Other Receivables" amount={data.workingCapital.changeOtherReceivables} indent />
            <CfRow label="GST Input Tax Recoverable" amount={data.workingCapital.changeGstInput} indent />
            <CfRow label="Inventory / Stock" amount={data.workingCapital.changeInventory} indent />
            <CfRow label="Prepayments" amount={data.workingCapital.changePrepayments} indent />
            <CfRow label="Deposits Paid" amount={data.workingCapital.changeDeposits} indent />
            <CfRow label="Trade Payables (AP)" amount={data.workingCapital.changeAP} indent />
            <CfRow label="GST Output Tax Payable" amount={data.workingCapital.changeGstOutput} indent />
            <CfRow label="Accrued Liabilities" amount={data.workingCapital.changeAccruals} indent />
            <CfRow label="Staff Salaries Payable" amount={data.workingCapital.changeStaffPayable} indent />
            <CfRow label="CPF Contributions Payable" amount={data.workingCapital.changeCPF} indent />
            <SectionTotal label="Net Cash from Operating Activities" amount={data.netOperating} />
          </SectionCard>

          <SectionCard title="B · Investing Activities">
            <CfRow label="Fixed Assets — Equipment (purchases / disposals)" amount={data.investing.equipment} />
            <CfRow label="Fixed Assets — Furniture & Fittings (purchases / disposals)" amount={data.investing.furniture} />
            <CfRow label="Fixed Assets — Office Renovation (additions / write-offs)" amount={data.investing.renovation} />
            {data.investing.equipment === 0 && data.investing.furniture === 0 && data.investing.renovation === 0 && (
              <EmptyNote text="No fixed asset movements in this period" />
            )}
            <SectionTotal label="Net Cash from Investing Activities" amount={data.netInvesting} />
          </SectionCard>

          <SectionCard title="C · Financing Activities">
            <CfRow label="Director's Loan — drawdown / repayment" amount={data.financing.directorsLoan} />
            <CfRow label="Bank Loan — proceeds / repayment" amount={data.financing.bankLoan} />
            <CfRow label="Share Capital — new injection" amount={data.financing.shareCapital} />
            {data.financing.directorsLoan === 0 && data.financing.bankLoan === 0 && data.financing.shareCapital === 0 && (
              <EmptyNote text="No financing activity in this period" />
            )}
            <SectionTotal label="Net Cash from Financing Activities" amount={data.netFinancing} />
          </SectionCard>

          <ManagementTableCard>
            <SectionTotal label="Net Change in Cash & Equivalents (A + B + C)" amount={data.netChange} dark />
            <div className="flex items-baseline justify-between border-b border-[#E8EDF5] px-5 py-2.5">
              <span className="text-[15px] text-[#475569]">Opening Cash Balance (start of period)</span>
              <span className="ml-6 font-mono text-[15px] tabular-nums text-[#111827]">{fmtAmt(data.openingCash)}</span>
            </div>
            <div className="flex items-baseline justify-between bg-[#1E3A8A] px-5 py-3">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-100">Closing Cash Balance (end of period)</span>
              <span className="ml-6 font-mono text-base font-bold tabular-nums text-white">
                SGD {fmtAmt(data.closingCash)}
              </span>
            </div>
          </ManagementTableCard>
        </div>
      ) : (
        <p className="py-16 text-center text-sm text-[#6B7280]">Select a period above to generate the statement.</p>
      )}
    </div>
  );
}
