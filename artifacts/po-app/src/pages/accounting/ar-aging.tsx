import { Fragment, useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import { ChevronDown, ChevronRight, Download, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePagination } from "@/hooks/use-pagination";
import { generateARAgingReport_PDF } from "@/lib/pdf";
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


interface InvLine { id: number; invNumber: string; issueDate: string | null; amount: number; daysPastDue: number }
interface AgingRow { customerName: string; salesPerson?: string; current: number; b1_30: number; b31_60: number; b61_90: number; b91plus: number; total: number; invoices: InvLine[] }
interface AgingData { asOf: string; customers: AgingRow[]; totals: { current: number; b1_30: number; b31_60: number; b61_90: number; b91plus: number; total: number } }

function fmt(n: number) {
  if (Math.abs(n) < 0.005) return null;
  return new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}
function fmtDate(d: string | null) {
  if (!d) return "—";
  return new Date(d + "T00:00:00").toLocaleDateString("en-SG", { day: "2-digit", month: "short", year: "numeric" });
}

const COLS = [
  { key: "current",  label: "Current"    },
  { key: "b1_30",    label: "1–30 days"  },
  { key: "b31_60",   label: "31–60 days" },
  { key: "b61_90",   label: "61–90 days", warn: true   },
  { key: "b91plus",  label: "91+ days",   danger: true },
] as const;

function amountCls(val: number) {
  if (!val || val <= 0) return "px-4 py-3 text-right text-[15px] tabular-nums text-[#CBD5E1]";
  return "px-4 py-3 text-right text-[15px] tabular-nums text-[#475569]";
}

const highlightBtnClass =
  "h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]";

export default function ArAgingPage() {
  const { selectedCompany } = useAuth();
  const today = new Date().toISOString().split("T")[0];
  const [asOf, setAsOf] = useState(today);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [pdfLoading, setPdfLoading] = useState(false);

  const { data, isLoading, isError, error } = useQuery<AgingData>({
    queryKey: ["ar-aging", asOf],
    queryFn: async () => {
      const r = await fetch(`/api/ar-aging?asOf=${asOf}`, { credentials: "include" });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || "Failed to load"); }
      return r.json();
    },
    staleTime: 30_000,
  });

  const customers = data?.customers ?? [];

  const t = useMemo(() => {
    if (!customers.length) return null;
    return customers.reduce(
      (acc, c) => ({
        current: acc.current + c.current,
        b1_30: acc.b1_30 + c.b1_30,
        b31_60: acc.b31_60 + c.b31_60,
        b61_90: acc.b61_90 + c.b61_90,
        b91plus: acc.b91plus + c.b91plus,
        total: acc.total + c.total,
      }),
      { current: 0, b1_30: 0, b31_60: 0, b61_90: 0, b91plus: 0, total: 0 }
    );
  }, [customers]);

  function toggle(name: string) {
    setExpanded(prev => { const s = new Set(prev); s.has(name) ? s.delete(name) : s.add(name); return s; });
  }

  async function handleDownloadPDF() {
    if (!data) return;
    setPdfLoading(true);
    try {
      await generateARAgingReport_PDF(
        selectedCompany as any,
        asOf,
        customers.map(c => ({ name: c.customerName, current: c.current, b1_30: c.b1_30, b31_60: c.b31_60, b61_90: c.b61_90, b91plus: c.b91plus, total: c.total })),
        t || data.totals
      );
    } finally {
      setPdfLoading(false);
    }
  }

  const { page, setPage, totalPages, paginatedItems } = usePagination(customers);

  return (
    <div className="space-y-5 pb-20 animate-in fade-in duration-300">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={acctPageTitleClass}>AR Aging</h1>
      </div>

      {t && (
        <div className="overflow-hidden rounded-xl border border-[#E4E4E4] bg-white shadow-sm">
          <div className="grid grid-cols-2 divide-x divide-[#E8EDF5] sm:grid-cols-3 lg:grid-cols-6">
            {([
              { label: "Total Outstanding", val: t.total },
              { label: "Current", val: t.current },
              { label: "1–30 days", val: t.b1_30 },
              { label: "31–60 days", val: t.b31_60 },
              { label: "61–90 days", val: t.b61_90 },
              { label: "91+ days", val: t.b91plus },
            ] as const).map(s => (
              <div key={s.label} className="px-5 py-4">
                <p className="mb-1 text-[14px] font-semibold text-[#64748B]">{s.label}</p>
                <p className="text-[18px] font-semibold tabular-nums text-[#475569]">
                  {fmt(s.val) ? `S$ ${fmt(s.val)}` : <span className="font-normal text-[#CBD5E1]">—</span>}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      <ManagementTableCard pagination={data ? { page, totalPages, onPageChange: setPage } : undefined}>
        <div className={cn(acctToolbarClass, "lg:items-end")}>
          <div className="space-y-1">
            <Label className={acctFilterLabelClass}>As of Date</Label>
            <Input type="date" value={asOf} max={today} onChange={e => setAsOf(e.target.value)} className={cn(acctInputClass, "w-40")} />
          </div>
          {data && (
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <Button
                variant="outline"
                className={highlightBtnClass}
                onClick={handleDownloadPDF}
                disabled={pdfLoading || customers.length === 0}
              >
                {pdfLoading ? <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" /> : <Download className="h-4 w-4 text-[#2563EB]" />}
                Download PDF
              </Button>
              <EmailSendDialog
                triggerSize="sm"
                triggerLabel="Email"
                triggerClassName={cn(highlightBtnClass, "[&_svg]:text-[#2563EB]")}
                triggerDisabled={customers.length === 0}
                defaultSubject={`AR Aging Report as of ${asOf} | ${(selectedCompany as any)?.name || "Company"}`}
                defaultBody={`Dear Sir/Madam,\n\nPlease find attached the AR Aging Report as of ${asOf}.\n\nThank you.`}
                pdfFilename={`AR_Aging_${asOf}.pdf`}
                generatePdf={async () => {
                  const content = await generateARAgingReport_PDF(
                    selectedCompany as any,
                    asOf,
                    customers.map(c => ({ name: c.customerName, current: c.current, b1_30: c.b1_30, b31_60: c.b31_60, b61_90: c.b61_90, b91plus: c.b91plus, total: c.total })),
                    t || data.totals,
                    { returnBase64: true },
                  );
                  if (typeof content !== "string" || !content) throw new Error("Could not generate AR Aging PDF.");
                  return content;
                }}
              />
            </div>
          )}
        </div>

        {isLoading && <p className="py-16 text-center text-sm text-[#6B7280]">Loading…</p>}
        {isError && <p className="py-16 text-center text-sm text-red-600">{(error as Error).message}</p>}

        {data && (
          <ManagementTableContainer>
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-0">
                  <th className={acctThClass({ first: true, className: "w-10" })} />
                  <th className={acctThClass()}>Customer</th>
                  {COLS.map(c => (
                    <th key={c.key} className={acctThClass({ align: "right" })}>{c.label}</th>
                  ))}
                  <th className={acctThClass({ align: "right", last: true })}>Total</th>
                </tr>
              </thead>
              <tbody>
                {customers.length === 0 && (
                  <tr><td colSpan={8} className="px-5 py-16 text-center text-sm text-[#6B7280]">No outstanding receivables as of {fmtDate(asOf)}.</td></tr>
                )}
                {paginatedItems.map(c => (
                  <Fragment key={c.customerName}>
                    <tr
                      className={cn(acctTrClass, "cursor-pointer")}
                      onClick={() => toggle(c.customerName)}
                    >
                      <td className="px-4 py-3 text-[#94A3B8]">
                        {expanded.has(c.customerName) ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </td>
                      <td className="px-4 py-3 text-left text-[15px] text-[#475569]">{c.customerName}</td>
                      {COLS.map(col => (
                        <td key={col.key} className={amountCls((c as any)[col.key])}>
                          {fmt((c as any)[col.key]) ?? "—"}
                        </td>
                      ))}
                      <td className="px-4 py-3 text-right text-[15px] tabular-nums text-[#475569]">
                        S$ {fmt(c.total) ?? "0.00"}
                      </td>
                    </tr>
                    {expanded.has(c.customerName) && c.invoices.map(inv => (
                      <tr key={inv.id} className={cn(acctTrClass, "bg-[#F8FAFC]")}>
                        <td></td>
                        <td className="space-x-2 px-4 py-2.5 pl-10 text-left text-[15px] text-[#475569]">
                          <span>{inv.invNumber}</span>
                          <span>{fmtDate(inv.issueDate)}</span>
                          {inv.daysPastDue > 0 ? <span className="text-[#EF4444]">{inv.daysPastDue}d overdue</span> : <span className="text-[#94A3B8]">not yet due</span>}
                        </td>
                        <td colSpan={5} />
                        <td className="px-4 py-2.5 text-right text-[15px] tabular-nums text-[#475569]">S$ {fmt(inv.amount) ?? "0.00"}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
              {customers.length > 0 && t && (
                <tfoot>
                  <tr className="border-t border-[#E8EDF5] bg-[#F8FAFC]">
                    <td></td>
                    <td className="px-4 py-3 text-left text-[15px] font-semibold text-[#475569]">Grand Total</td>
                    {COLS.map(col => (
                      <td key={col.key} className="px-4 py-3 text-right text-[15px] tabular-nums text-[#475569]">
                        {fmt((t as any)[col.key]) ?? "—"}
                      </td>
                    ))}
                    <td className="px-4 py-3 text-right text-[15px] font-semibold tabular-nums text-[#475569]">S$ {fmt(t.total) ?? "0.00"}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </ManagementTableContainer>
        )}
      </ManagementTableCard>

      <p className="text-sm text-[#94A3B8]">Due date = invoice date + payment terms (default 30 days). Only active (non-void, non-paid) invoices included. To record a payment, use <strong>AR Collections</strong>.</p>
    </div>
  );
}
