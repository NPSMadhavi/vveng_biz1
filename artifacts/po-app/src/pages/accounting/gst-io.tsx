import { useEffect, useState, useMemo } from "react";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Loader2, Download, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePagination } from "@/hooks/use-pagination";
import { ListPagination } from "@/components/list-pagination";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { ManagementTableCard } from "@/operations-8june/components/layout/ManagementPageUI";
import {
  acctFilterLabelClass,
  acctInputClass,
  acctPageTitleClass,
  acctPillActiveClass,
  acctPillIdleClass,
  acctThClass,
} from "@/pages/accounting/accounting-ui";

const highlightBtnClass =
  "h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]";

// ─── Types ────────────────────────────────────────────────────────────────────

interface OutputLine {
  date: string; docNo: string; party: string;
  taxType: "SR" | "ZR";
  taxableAmt: number; gstAmt: number; totalAmt: number; status: string;
}
interface InputLine {
  date: string; docNo: string; party: string;
  taxType: "TX" | "EP" | "NR";
  taxableAmt: number; gstAmt: number; totalAmt: number; currency: string;
}
interface GstIoData {
  period: { from: string | null; to: string | null };
  company: { name: string; gstRegistrationNo: string; address: string };
  gstRate: number;
  outputLines: OutputLine[];
  inputLines:  InputLine[];
  summary: {
    outputSR: number; outputSRGst: number;
    outputZR: number;
    inputTX: number; inputTXGst: number;
    netGst: number;
  };
}

// ─── Constants ────────────────────────────────────────────────────────────────

const YEAR = new Date().getFullYear();
const CURRENT_Q = Math.floor(new Date().getMonth() / 3);

const QUARTERS = [
  { label: "Q1", from: "-01-01", to: "-03-31" },
  { label: "Q2", from: "-04-01", to: "-06-30" },
  { label: "Q3", from: "-07-01", to: "-09-30" },
  { label: "Q4", from: "-10-01", to: "-12-31" },
];

const TAX_TYPE_META: Record<string, { label: string; color: string; title: string }> = {
  SR:  { label: "SR",  color: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200",  title: "Standard Rated" },
  ZR:  { label: "ZR",  color: "bg-blue-100  text-blue-800  dark:bg-blue-900  dark:text-blue-200",   title: "Zero Rated" },
  TX:  { label: "TX",  color: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200",  title: "Taxable Purchase" },
  EP:  { label: "EP",  color: "bg-gray-100  text-gray-700  dark:bg-gray-800  dark:text-gray-300",   title: "Exempt Purchase" },
  NR:  { label: "NR",  color: "bg-red-100   text-red-700   dark:bg-red-900   dark:text-red-300",    title: "Non-Recoverable (Overseas)" },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt(n: number) {
  return new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

function downloadCsv(data: GstIoData, from: string, to: string) {
  const rows: string[] = [];
  rows.push(`GST Input/Output Tax Listing`);
  rows.push(`Company,${data.company.name}`);
  rows.push(`GST Reg No,${data.company.gstRegistrationNo}`);
  rows.push(`Period,${from} to ${to}`);
  rows.push(``);

  rows.push(`OUTPUT TAX (Sales)`);
  rows.push(`Date,Doc No.,Customer,Tax Type,Taxable Amount (SGD),GST Amount (SGD),Total (SGD),Status`);
  for (const l of data.outputLines) {
    rows.push(`${l.date},${l.docNo},"${l.party}",${l.taxType},${l.taxableAmt.toFixed(2)},${l.gstAmt.toFixed(2)},${l.totalAmt.toFixed(2)},${l.status}`);
  }
  rows.push(`,,,,${data.summary.outputSR.toFixed(2)},${data.summary.outputSRGst.toFixed(2)},,`);
  rows.push(``);

  rows.push(`INPUT TAX (Purchases)`);
  rows.push(`Date,Doc No.,Vendor,Tax Type,Taxable Amount,GST Amount,Total,Currency`);
  for (const l of data.inputLines) {
    rows.push(`${l.date},${l.docNo},"${l.party}",${l.taxType},${l.taxableAmt.toFixed(2)},${l.gstAmt.toFixed(2)},${l.totalAmt.toFixed(2)},${l.currency}`);
  }
  rows.push(`,,,,${data.summary.inputTX.toFixed(2)},${data.summary.inputTXGst.toFixed(2)},,`);
  rows.push(``);

  rows.push(`SUMMARY`);
  rows.push(`Output GST (Box 6),${data.summary.outputSRGst.toFixed(2)}`);
  rows.push(`Input GST (Box 7),${data.summary.inputTXGst.toFixed(2)}`);
  rows.push(`Net GST (Box 8),${data.summary.netGst.toFixed(2)}`);

  const blob = new Blob([rows.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href     = url;
  a.download = `GST_IO_Listing_${from}_${to}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── Period Selector ─────────────────────────────────────────────────────────

interface PeriodSelectorProps {
  fromDate: string; toDate: string;
  focusYear: number;
  setFromDate: (v: string) => void; setToDate: (v: string) => void;
}
function PeriodSelector({ fromDate, toDate, focusYear, setFromDate, setToDate, exportBtn }: PeriodSelectorProps & { exportBtn?: React.ReactNode }) {
  const isActive = (f: string, t: string) => fromDate === f && toDate === t;

  return (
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
          {Array.from(new Set([focusYear, YEAR, YEAR - 1])).sort((a, b) => b - a).map(y => (
            <button
              key={y}
              type="button"
              className={isActive(`${y}-01-01`, `${y}-12-31`) ? acctPillActiveClass : acctPillIdleClass}
              onClick={() => { setFromDate(`${y}-01-01`); setToDate(`${y}-12-31`); }}
            >
              FY {y}
            </button>
          ))}
          {QUARTERS.map((q) => (
            <button
              key={q.label}
              type="button"
              className={isActive(`${focusYear}${q.from}`, `${focusYear}${q.to}`) ? acctPillActiveClass : acctPillIdleClass}
              onClick={() => { setFromDate(`${focusYear}${q.from}`); setToDate(`${focusYear}${q.to}`); }}
            >
              {q.label} {focusYear}
            </button>
          ))}
        </div>
        {exportBtn && <div className="ml-auto flex items-end pb-0.5">{exportBtn}</div>}
      </div>
    </ManagementTableCard>
  );
}

// ─── Tax Type Badge ───────────────────────────────────────────────────────────

function TaxBadge({ type }: { type: string }) {
  const meta = TAX_TYPE_META[type] ?? { label: type, color: "bg-gray-100 text-gray-700", title: type };
  return (
    <span title={meta.title} className={`inline-block text-xs font-semibold px-1.5 py-0.5 rounded ${meta.color}`}>
      {meta.label}
    </span>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function GstIoListing() {
  const workingYear = useWorkingYearBounds();
  const [fromDate, setFromDate] = useState(`${YEAR}-01-01`);
  const [toDate,   setToDate]   = useState(`${YEAR}-12-31`);
  useEffect(() => {
    if (!workingYear.active) return;
    setFromDate(workingYear.from);
    setToDate(workingYear.to);
  }, [workingYear.active, workingYear.from, workingYear.to]);
  const [activeTab, setActiveTab] = useState<"output" | "input">("output");

  const { data, isLoading, error } = useQuery<GstIoData>({
    queryKey: ["gst-io-listing", fromDate, toDate],
    queryFn: () =>
      fetch(`/api/gst-io-listing?from=${fromDate}&to=${toDate}`, { credentials: "include" })
        .then(async r => { if (!r.ok) { const e = await r.json(); throw new Error(e.error || "Failed"); } return r.json(); }),
    enabled: !!fromDate && !!toDate,
  });

  const summary = data?.summary;

  const { page: outputPage, setPage: setOutputPage, totalPages: outputTotalPages, paginatedItems: paginatedOutputLines } = usePagination(data?.outputLines ?? []);
  const { page: inputPage, setPage: setInputPage, totalPages: inputTotalPages, paginatedItems: paginatedInputLines } = usePagination(data?.inputLines ?? []);

  return (
    <div className="space-y-5 pb-20 animate-in fade-in duration-300">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={acctPageTitleClass}>GST Input/Output Tax Listing</h1>
      </div>

      <div className="flex gap-2 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-3 text-sm text-[#1E3A8A]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" />
        <div>
          <strong>Tax codes:</strong> SR = Standard Rated (output) · ZR = Zero Rated (output) ·
          TX = Taxable Purchase (input, GST-registered local vendor) ·
          EP = Exempt Purchase · NR = Non-Recoverable (overseas/non-registered vendor)
        </div>
      </div>

      <PeriodSelector
        fromDate={fromDate}
        toDate={toDate}
        focusYear={workingYear.active ? workingYear.year : YEAR}
        setFromDate={setFromDate}
        setToDate={setToDate}
        exportBtn={(
          <Button
            variant="outline"
            disabled={!data}
            onClick={() => data && downloadCsv(data, fromDate, toDate)}
            className={highlightBtnClass}
          >
            <Download className="h-4 w-4 text-[#2563EB]" />
            Export CSV
          </Button>
        )}
      />

      {summary && (
        <div className="overflow-hidden rounded-xl border border-[#E4E4E4] bg-white shadow-sm">
          <div className="grid grid-cols-2 divide-x divide-[#E8EDF5] md:grid-cols-4">
            {([
              { label: "SR Taxable Sales", val: `SGD ${fmt(summary.outputSR)}`, sub: `${data?.outputLines.filter(l => l.taxType === "SR").length ?? 0} invoices`, cls: "text-[#111827]" },
              { label: "Output GST (Box 6)", val: `SGD ${fmt(summary.outputSRGst)}`, sub: "GST collected from customers", cls: "text-[#15803D]" },
              { label: "Input GST (Box 7)", val: `SGD ${fmt(summary.inputTXGst)}`, sub: "GST paid to vendors", cls: "text-[#B45309]" },
              { label: "Net GST (Box 8)", val: `SGD ${fmt(Math.abs(summary.netGst))}`, sub: summary.netGst >= 0 ? "Payable to IRAS" : "Claimable from IRAS", cls: summary.netGst >= 0 ? "text-[#B91C1C]" : "text-[#15803D]" },
            ] as const).map(s => (
              <div key={s.label} className="px-5 py-4">
                <p className="mb-1 text-[14px] font-semibold text-[#64748B]">{s.label}</p>
                <p className={cn("text-[18px] font-semibold tabular-nums", s.cls)}>{s.val}</p>
                <p className="mt-0.5 text-xs text-[#94A3B8]">{s.sub}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Loading / Error */}
      {isLoading && (
        <div className="flex items-center justify-center py-16 text-muted-foreground gap-2">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading...
        </div>
      )}
      {error && (
        <div className="py-8 text-center text-destructive text-sm">
          {(error as Error).message}
        </div>
      )}

      {/* Tabs + Tables */}
      {data && !isLoading && (
        <ManagementTableCard>
          <div className="flex gap-1 border-b border-[#E8EDF5] px-4 pt-3">
            {(["output", "input"] as const).map(tab => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={cn(
                  "rounded-t-xl px-4 py-2 text-sm font-semibold border-b-2 -mb-px transition-colors",
                  activeTab === tab
                    ? "border-[#2563EB] text-[#1E3A8A] bg-[#EFF6FF]"
                    : "border-transparent text-[#64748B] hover:text-[#1E3A8A]"
                )}
              >
                {tab === "output"
                  ? `Output Tax (${data.outputLines.length})`
                  : `Input Tax (${data.inputLines.length})`}
              </button>
            ))}
          </div>

          {activeTab === "output" && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[15px]">
                <thead>
                  <tr className="border-0">
                    {["Date", "Invoice No.", "Customer", "Type", "Taxable Amt", "GST Amt", "Total", "Status"].map((label, i, arr) => (
                      <th
                        key={label}
                        className={acctThClass({
                          align: ["Taxable Amt", "GST Amt", "Total"].includes(label) ? "right" : label === "Type" ? "left" : "left",
                          first: i === 0,
                          last: i === arr.length - 1,
                          className: label === "Type" ? "text-center" : undefined,
                        })}
                      >
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.outputLines.length === 0 ? (
                    <tr><td colSpan={8} className="text-center py-8 text-muted-foreground">No output tax transactions in this period</td></tr>
                  ) : paginatedOutputLines.map((l, i) => (
                    <tr key={i} className="hover:bg-muted/30">
                      <td className="px-4 py-2.5 text-muted-foreground">{l.date}</td>
                      <td className="px-4 py-2.5 font-medium">{l.docNo}</td>
                      <td className="px-4 py-2.5">{l.party}</td>
                      <td className="px-3 py-2.5 text-center"><TaxBadge type={l.taxType} /></td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{fmt(l.taxableAmt)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-green-700 dark:text-green-400">{fmt(l.gstAmt)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium">{fmt(l.totalAmt)}</td>
                      <td className="px-3 py-2.5 capitalize text-muted-foreground text-xs">{l.status}</td>
                    </tr>
                  ))}
                </tbody>
                {data.outputLines.length > 0 && (
                  <tfoot className="bg-muted/30 border-t-2 font-semibold">
                    <tr>
                      <td colSpan={4} className="px-4 py-2.5 text-right text-muted-foreground text-xs uppercase tracking-wider">Totals</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{fmt(summary?.outputSR ?? 0)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-green-700 dark:text-green-400">{fmt(summary?.outputSRGst ?? 0)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {fmt((summary?.outputSR ?? 0) + (summary?.outputSRGst ?? 0) + (summary?.outputZR ?? 0))}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
              <ListPagination page={outputPage} totalPages={outputTotalPages} onPageChange={setOutputPage} />
            </div>
          )}

          {activeTab === "input" && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[15px]">
                <thead>
                  <tr className="border-0">
                    {["Date", "PI No.", "Vendor", "Type", "Taxable Amt", "GST Amt", "Total", "Curr."].map((label, i, arr) => (
                      <th
                        key={label}
                        className={acctThClass({
                          align: ["Taxable Amt", "GST Amt", "Total"].includes(label) ? "right" : "left",
                          first: i === 0,
                          last: i === arr.length - 1,
                          className: label === "Type" ? "text-center" : undefined,
                        })}
                      >
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.inputLines.length === 0 ? (
                    <tr><td colSpan={8} className="text-center py-8 text-muted-foreground">No input tax transactions in this period</td></tr>
                  ) : paginatedInputLines.map((l, i) => (
                    <tr key={i} className="hover:bg-muted/30">
                      <td className="px-4 py-2.5 text-muted-foreground">{l.date}</td>
                      <td className="px-4 py-2.5 font-medium">{l.docNo}</td>
                      <td className="px-4 py-2.5">{l.party}</td>
                      <td className="px-3 py-2.5 text-center"><TaxBadge type={l.taxType} /></td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{fmt(l.taxableAmt)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-amber-700 dark:text-amber-400">{l.gstAmt > 0 ? fmt(l.gstAmt) : "–"}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium">{fmt(l.totalAmt)}</td>
                      <td className="px-3 py-2.5 text-xs text-muted-foreground">{l.currency}</td>
                    </tr>
                  ))}
                </tbody>
                {data.inputLines.length > 0 && (
                  <tfoot className="bg-muted/30 border-t-2 font-semibold">
                    <tr>
                      <td colSpan={4} className="px-4 py-2.5 text-right text-muted-foreground text-xs uppercase tracking-wider">Totals</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{fmt(summary?.inputTX ?? 0)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-amber-700 dark:text-amber-400">{fmt(summary?.inputTXGst ?? 0)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {fmt(data.inputLines.reduce((s, l) => s + l.totalAmt, 0))}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
              <ListPagination page={inputPage} totalPages={inputTotalPages} onPageChange={setInputPage} />
            </div>
          )}
        </ManagementTableCard>
      )}
    </div>
  );
}
