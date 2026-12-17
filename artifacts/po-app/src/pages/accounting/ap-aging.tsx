import { Fragment, useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import { ChevronDown, ChevronRight, Download, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePagination } from "@/hooks/use-pagination";
import { generateAPAgingReport_PDF } from "@/lib/pdf";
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


interface PiLine { id: number; piNumber: string; piDate: string | null; balance: number; daysPastDue: number; status: string }
interface AgingRow { vendorName: string; salesPerson?: string; current: number; b1_30: number; b31_60: number; b61_90: number; b91plus: number; total: number; invoices: PiLine[] }
interface AgingData { asOf: string; vendors: AgingRow[]; totals: { current: number; b1_30: number; b31_60: number; b61_90: number; b91plus: number; total: number } }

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

export default function ApAgingPage() {
  const { selectedCompany } = useAuth();
  const today = new Date().toISOString().split("T")[0];
  const [asOf, setAsOf] = useState(today);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [pdfLoading, setPdfLoading] = useState(false);

  const { data, isLoading, isError, error } = useQuery<AgingData>({
    queryKey: ["ap-aging", asOf],
    queryFn: async () => {
      const r = await fetch(`/api/ap-aging?asOf=${asOf}`, { credentials: "include" });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || "Failed to load"); }
      return r.json();
    },
    staleTime: 30_000,
  });

  const vendors = data?.vendors ?? [];

  const t = useMemo(() => {
    if (!vendors.length) return null;
    return vendors.reduce(
      (acc, v) => ({
        current: acc.current + v.current,
        b1_30: acc.b1_30 + v.b1_30,
        b31_60: acc.b31_60 + v.b31_60,
        b61_90: acc.b61_90 + v.b61_90,
        b91plus: acc.b91plus + v.b91plus,
        total: acc.total + v.total,
      }),
      { current: 0, b1_30: 0, b31_60: 0, b61_90: 0, b91plus: 0, total: 0 }
    );
  }, [vendors]);

  function toggle(name: string) {
    setExpanded(prev => { const s = new Set(prev); s.has(name) ? s.delete(name) : s.add(name); return s; });
  }

  async function handleDownloadPDF() {
    if (!data) return;
    setPdfLoading(true);
    try {
      await generateAPAgingReport_PDF(
        selectedCompany as any,
        asOf,
        vendors.map(v => ({ name: v.vendorName, current: v.current, b1_30: v.b1_30, b31_60: v.b31_60, b61_90: v.b61_90, b91plus: v.b91plus, total: v.total })),
        t || data.totals
      );
    } finally {
      setPdfLoading(false);
    }
  }

  const { page, setPage, totalPages, paginatedItems } = usePagination(vendors);

  return (
    <div className="space-y-5 pb-20 animate-in fade-in duration-300">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={acctPageTitleClass}>AP Aging</h1>
      </div>

      {t && (
        <div className="overflow-hidden rounded-xl border border-[#E4E4E4] bg-white shadow-sm">
          <div className="grid grid-cols-2 divide-x divide-[#E8EDF5] sm:grid-cols-3 lg:grid-cols-6">
            {([
              { label: "Total Payable", val: t.total },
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
                disabled={pdfLoading || vendors.length === 0}
              >
                {pdfLoading ? <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" /> : <Download className="h-4 w-4 text-[#2563EB]" />}
                Download PDF
              </Button>
              <EmailSendDialog
                triggerSize="sm"
                triggerLabel="Email"
                triggerClassName={cn(highlightBtnClass, "[&_svg]:text-[#2563EB]")}
                triggerDisabled={vendors.length === 0}
                defaultSubject={`AP Aging Report as of ${asOf} | ${(selectedCompany as any)?.name || "Company"}`}
                defaultBody={`Dear Sir/Madam,\n\nPlease find attached the AP Aging Report as of ${asOf}.\n\nThank you.`}
                pdfFilename={`AP_Aging_${asOf}.pdf`}
                generatePdf={async () => {
                  const content = await generateAPAgingReport_PDF(
                    selectedCompany as any,
                    asOf,
                    vendors.map(v => ({ name: v.vendorName, current: v.current, b1_30: v.b1_30, b31_60: v.b31_60, b61_90: v.b61_90, b91plus: v.b91plus, total: v.total })),
                    t || data.totals,
                    { returnBase64: true },
                  );
                  if (typeof content !== "string" || !content) throw new Error("Could not generate AP Aging PDF.");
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
                  <th className={acctThClass()}>Vendor</th>
                  {COLS.map(c => (
                    <th key={c.key} className={acctThClass({ align: "right" })}>{c.label}</th>
                  ))}
                  <th className={acctThClass({ align: "right", last: true })}>Total</th>
                </tr>
              </thead>
              <tbody>
                {vendors.length === 0 && (
                  <tr><td colSpan={8} className="px-5 py-16 text-center text-sm text-[#6B7280]">No outstanding payables as of {fmtDate(asOf)}.</td></tr>
                )}
                {paginatedItems.map(v => (
                  <Fragment key={v.vendorName}>
                    <tr
                      className={cn(acctTrClass, "cursor-pointer")}
                      onClick={() => toggle(v.vendorName)}
                    >
                      <td className="px-4 py-3 text-[#94A3B8]">
                        {expanded.has(v.vendorName) ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </td>
                      <td className="px-4 py-3 text-left text-[15px] text-[#475569]">{v.vendorName}</td>
                      {COLS.map(col => (
                        <td key={col.key} className={amountCls((v as any)[col.key])}>
                          {fmt((v as any)[col.key]) ?? "—"}
                        </td>
                      ))}
                      <td className="px-4 py-3 text-right text-[15px] tabular-nums text-[#475569]">S$ {fmt(v.total) ?? "0.00"}</td>
                    </tr>
                    {expanded.has(v.vendorName) && v.invoices.map(pi => (
                      <tr key={pi.id} className={cn(acctTrClass, "bg-[#F8FAFC]")}>
                        <td></td>
                        <td className="space-x-2 px-4 py-2.5 pl-10 text-left text-[15px] text-[#475569]">
                          <span>{pi.piNumber}</span>
                          <span>{fmtDate(pi.piDate)}</span>
                          {pi.daysPastDue > 0 ? <span className="text-[#EF4444]">{pi.daysPastDue}d overdue</span> : <span className="text-[#94A3B8]">not yet due</span>}
                          {pi.status === "partial" && <span className="text-[#94A3B8]">(partial)</span>}
                        </td>
                        <td colSpan={5} />
                        <td className="px-4 py-2.5 text-right text-[15px] tabular-nums text-[#475569]">S$ {fmt(pi.balance) ?? "0.00"}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
              {vendors.length > 0 && t && (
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

      <p className="text-sm text-[#94A3B8]">Balance = total − paid. Due date = PI date + 30 days. Only pending and partial vendor invoices are included.</p>
    </div>
  );
}
