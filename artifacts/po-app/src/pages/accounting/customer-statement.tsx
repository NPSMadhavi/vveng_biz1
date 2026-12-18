import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import { Download, Loader2, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";
import { generateCustomerStatement_PDF } from "@/lib/pdf";
import { EmailSendDialog } from "@/components/email-send-dialog";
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


interface StmtEntry {
  creditAmount: number;
  totalAmount: number;
  id: number;
  invNumber: string;
  issueDate: string | null;
  amount: number;
  paidAmount: number;
  balance: number;
  status: string;
  paymentTerms: string | null;
}
interface CustomerSummaryRow {
  name: string;
  billed: number;
  paid: number;
  balance: number;
  invoices: number;
}
interface StmtLine {
  date: string | null;
  invoiceNumber: string;
  description: string;
  charges: number;
  credits: number;
  lineTotal: number;
}
interface StmtMeta {
  statementNumber: string;
  statementDate: string;
  customerId: string;
  billTo: { contact?: string; name: string; addressLines: string[] };
  summary: {
    previousBalance: number;
    credits: number;
    newCharges: number;
    totalBalanceDue: number;
    paymentDueDate: string;
  };
  accountCurrentBalance: number;
  isCredit?: boolean;
}
interface StmtData {
  customer: string;
  customerNames: string[];
  customerSummary: CustomerSummaryRow[];
  entries: StmtEntry[];
  unallocatedCredit: number;
  totalBilled: number;
  totalPaid: number;
  balance: number;
  lines?: StmtLine[];
  statement?: StmtMeta;
}

function fmtAmt(n: number) {
  return new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}
function fmtDate(d: string | null) {
  if (!d) return "—";
  return new Date(d + "T00:00:00").toLocaleDateString("en-SG", { day: "2-digit", month: "short", year: "numeric" });
}

function readStmtQuery() {
  if (typeof window === "undefined") return { customer: "", from: "", to: "" };
  const q = new URLSearchParams(window.location.search);
  return {
    customer: q.get("customer") || "",
    from: q.get("from") || "",
    to: q.get("to") || "",
  };
}

function buildStmtReturnPath(customer: string, from: string, to: string) {
  const p = new URLSearchParams();
  if (customer) p.set("customer", customer);
  if (from) p.set("from", from);
  if (to) p.set("to", to);
  const qs = p.toString();
  return qs ? `/accounting/customer-statement?${qs}` : "/accounting/customer-statement";
}

export default function CustomerStatementPage() {
  const { selectedCompany } = useAuth();
  const [, navigate] = useLocation();

  const today       = new Date().toISOString().split("T")[0];
  const currentYear = new Date().getFullYear();
  const defaultFrom = `${currentYear}-01-01`;
  const initialQ = readStmtQuery();

  const [customer, setCustomer] = useState(initialQ.customer);
  const [search, setSearch]     = useState(initialQ.customer);
  const [from, setFrom]         = useState(initialQ.from || defaultFrom);
  const [to, setTo]             = useState(initialQ.to || today);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);

  const { data, isLoading, isError, error } = useQuery<StmtData>({
    queryKey: ["customer-statement", selectedCompany?.id, customer, from, to],
    queryFn: async () => {
      const p = new URLSearchParams();
      if (customer) p.set("customer", customer);
      if (from) p.set("from", from);
      if (to)   p.set("to", to);
      const r = await fetch(`/api/customer-statement?${p}`, { credentials: "include" });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || "Failed to load"); }
      return r.json();
    },
    staleTime: 30_000,
  });

  const suggestions = (data?.customerNames ?? []).filter(n =>
    n.toLowerCase().includes(search.toLowerCase()) && n !== customer
  );

  function syncUrl(nextCustomer: string, nextFrom = from, nextTo = to) {
    navigate(buildStmtReturnPath(nextCustomer, nextFrom, nextTo), { replace: true });
  }

  function selectCustomer(name: string) {
    setCustomer(name);
    setSearch(name);
    setShowSuggestions(false);
    syncUrl(name);
  }
  function clearCustomer() {
    setCustomer("");
    setSearch("");
    syncUrl("");
  }

  async function handleDownloadPDF() {
    if (!data || !customer) return;
    setPdfLoading(true);
    try {
      await generateCustomerStatement_PDF(
        selectedCompany as any, customer, from || null, to || null,
        data.entries, { totalBilled: data.totalBilled, totalPaid: data.totalPaid, balance: data.balance },
        { lines: data.lines, statement: data.statement },
      );
    } finally {
      setPdfLoading(false);
    }
  }

  const summary = data?.customerSummary ?? [];
  const grandBilled  = summary.reduce((s, r) => s + r.billed,  0);
  const grandPaid    = summary.reduce((s, r) => s + r.paid,    0);
  const grandBalance = summary.reduce((s, r) => s + r.balance, 0);
  const canDownloadPdf = !!customer && !!data && ((data.lines?.length ?? 0) > 0 || data.entries.length > 0 || data.unallocatedCredit > 0);

  return (
    <div className="space-y-5 pb-20 animate-in fade-in duration-300">

      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={acctPageTitleClass}>Customer Statement</h1>
        {canDownloadPdf && (
          <div className="flex items-center gap-2">
            <Button variant="outline" className="h-10 rounded-xl border-[#E5E7EB] text-[#334155]" onClick={handleDownloadPDF} disabled={pdfLoading}>
              {pdfLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              Download PDF Statement
            </Button>
            <EmailSendDialog
              triggerSize="sm"
              triggerLabel="Email"
              defaultSubject={`Customer Statement — ${customer} | ${(selectedCompany as any)?.name || "Company"}`}
              defaultBody={`Dear ${customer},\n\nPlease find attached your Statement of Account${from || to ? ` for the period ${from || "…"} to ${to || "…"}` : ""}.\n\nThank you.`}
              pdfFilename={`Customer_Statement_${customer.replace(/[^\w.-]+/g, "_")}.pdf`}
              generatePdf={async () => {
                const content = await generateCustomerStatement_PDF(
                  selectedCompany as any, customer, from || null, to || null,
                  data!.entries, { totalBilled: data!.totalBilled, totalPaid: data!.totalPaid, balance: data!.balance },
                  { returnBase64: true, lines: data!.lines, statement: data!.statement },
                );
                if (typeof content !== "string" || !content) throw new Error("Could not generate Customer Statement PDF.");
                return content;
              }}
            />
          </div>
        )}
      </div>

      <ManagementTableCard>
        <div className={cn(acctToolbarClass, "lg:items-end")}>
          <div className="relative min-w-[220px] flex-1 max-w-md space-y-1">
            <Label className={acctFilterLabelClass}>Customer Name</Label>
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                value={search}
                onChange={e => { setSearch(e.target.value); setShowSuggestions(true); if (!e.target.value) { setCustomer(""); syncUrl(""); } }}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                placeholder="Search customers… or leave blank to see all"
                className={cn(acctInputClass, "pl-10 pr-10")}
              />
              {customer && (
                <button
                  onClick={clearCustomer}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  title="Clear customer filter"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full z-10 mt-1 max-h-48 overflow-y-auto rounded-xl border border-[#E5E7EB] bg-white shadow-lg">
                {suggestions.map(n => (
                  <button key={n} className="w-full px-3 py-2.5 text-left text-sm text-[#334155] hover:bg-[#F8FAFC]" onMouseDown={() => selectCustomer(n)}>{n}</button>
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
                  syncUrl(customer, v, to);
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
                  syncUrl(customer, from, v);
                }}
                className={cn(acctInputClass, "w-40")}
              />
            </div>
          </div>
        </div>
      </ManagementTableCard>

      {isLoading && <div className="text-center py-16 text-sm text-gray-400">Loading…</div>}
      {isError   && <div className="text-center py-16 text-sm text-red-500">{(error as Error).message}</div>}

      {/* ── All-customers summary (when no customer selected) ── */}
      {!customer && !isLoading && data && (
        summary.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center mb-4">
              <Search className="h-5 w-5 text-gray-400" />
            </div>
            <p className="text-sm font-medium text-gray-600 mb-1">No invoices found</p>
            <p className="text-xs text-gray-400">Try widening the date range above.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <ManagementTableCard>
              <ManagementTableContainer>
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-0">
                      <th className={acctThClass({ first: true })}>Customer</th>
                      <th className={acctThClass({ align: "right" })}>Invoices</th>
                      <th className={acctThClass({ align: "right" })}>Net Billed</th>
                      <th className={acctThClass({ align: "right" })}>Total Paid</th>
                      <th className={acctThClass({ align: "right", last: true })}>Balance Due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.map((c) => (
                      <tr
                        key={c.name}
                        className={cn(acctTrClass, "cursor-pointer")}
                        onClick={() => selectCustomer(c.name)}
                      >
                        <td className={acctTdStrongClass}>{c.name}</td>
                        <td className={acctTdRightClass}>{c.invoices}</td>
                        <td className={acctTdRightClass}>S$ {fmtAmt(c.billed)}</td>
                        <td className={acctTdRightClass}>S$ {fmtAmt(c.paid)}</td>
                        <td className={cn(acctTdRightClass, "font-semibold")}>
                          S$ {fmtAmt(c.balance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-[#E8EDF5] bg-[#F8FAFC]">
                      <td className={acctTdStrongClass}>Total — {summary.length} customer{summary.length !== 1 ? "s" : ""}</td>
                      <td className={acctTdRightClass}>{summary.reduce((s, c) => s + c.invoices, 0)}</td>
                      <td className={cn(acctTdRightClass, "font-semibold")}>S$ {fmtAmt(grandBilled)}</td>
                      <td className={cn(acctTdRightClass, "font-semibold")}>S$ {fmtAmt(grandPaid)}</td>
                      <td className={cn(acctTdRightClass, "font-bold")}>S$ {fmtAmt(grandBalance)}</td>
                    </tr>
                  </tfoot>
                </table>
              </ManagementTableContainer>
            </ManagementTableCard>
          </div>
        )
      )}

      {/* ── Single customer detail ── */}
      {data && customer && (
        <div className="space-y-4">
          <button onClick={clearCustomer} className="flex items-center gap-1.5 text-xs text-[#64748B] hover:text-[#0F172A] transition-colors">
            <X className="h-3.5 w-3.5" />
            Back to all customers
          </button>

          <div className="overflow-hidden rounded-xl border border-[#E4E4E4] bg-white shadow-sm">
            <div className="grid grid-cols-3 divide-x divide-[#E8EDF5]">
              <div className="px-5 py-4">
                <p className="mb-1 text-[14px] font-semibold text-[#64748B]">Net Billed</p>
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
                    <th className={acctThClass()}>Invoice No.</th>
                    <th className={acctThClass()}>Terms</th>
                    <th className={acctThClass()}>Status</th>
                    <th className={acctThClass({ align: "right" })}>Invoice Value</th>
                    <th className={acctThClass({ align: "right" })}>Credit Note</th>
                    <th className={acctThClass({ align: "right" })}>Total Amount</th>
                    <th className={acctThClass({ align: "right" })}>Paid</th>
                    <th className={acctThClass({ align: "right", last: true })}>Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {data.entries.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-5 py-16 text-center text-sm text-[#6B7280]">
                        No invoices found for <span className="font-medium">{customer}</span> in this period.
                      </td>
                    </tr>
                  )}
                  {data.entries.map(e => (
                    <tr
                      key={e.id}
                      className={cn(acctTrClass, "cursor-pointer")}
                      onClick={() => {
                        const returnTo = encodeURIComponent(buildStmtReturnPath(customer, from, to));
                        navigate(`/invoices/${e.id}?returnTo=${returnTo}`);
                      }}
                    >
                      <td className={acctTdClass}>{fmtDate(e.issueDate)}</td>
                      <td className={acctTdStrongClass}>{e.invNumber}</td>
                      <td className={acctTdClass}>{e.paymentTerms || "—"}</td>
                      <td className={acctTdClass}>
                        <span className={cn(
                          "inline-block rounded px-2 py-0.5 text-xs font-semibold",
                          e.status === "paid"    ? "bg-[#F1F5F9] text-[#64748B]" :
                          e.status === "partial" ? "bg-blue-50 text-blue-700 border border-blue-100" :
                          e.status === "active"  ? "bg-amber-50 text-amber-700 border border-amber-100" :
                                                   "bg-[#F1F5F9] text-[#64748B]"
                        )}>
                          {e.status === "paid" ? "Paid" : e.status === "partial" ? "Partial" : e.status === "active" ? "Outstanding" : e.status}
                        </span>
                      </td>
                      <td className={acctTdRightClass}>S$ {fmtAmt(e.amount)}</td>
                      <td className={acctTdRightClass}>S$ {fmtAmt(e.creditAmount)}</td>
                      <td className={acctTdRightClass}>S$ {fmtAmt(e.totalAmount)}</td>
                      <td className={acctTdRightClass}>S$ {fmtAmt(e.paidAmount)}</td>
                      <td className={cn(acctTdRightClass, "font-semibold")}>
                        S$ {fmtAmt(e.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                {(data.entries.length > 0 || data.unallocatedCredit > 0) && (
                  <tfoot>
                    {data.unallocatedCredit > 0 && <tr><td colSpan={8} className={acctTdClass}>Credits without a matching invoice in this period</td><td className={acctTdRightClass}>-S$ {fmtAmt(data.unallocatedCredit)}</td></tr>}
                    <tr className="border-t border-[#E8EDF5] bg-[#F8FAFC]">
                      <td colSpan={8} className={acctTdStrongClass}>Outstanding Balance</td>
                      <td className={cn(acctTdRightClass, "font-bold")}>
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
