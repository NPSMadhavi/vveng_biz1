import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/auth-context";
import { useFollowWorkingYear } from "@/components/financial-year-controls";
import { cn } from "@/lib/utils";
import {
  ChevronDown, Download, Loader2, TrendingUp, TrendingDown, Wallet, Landmark,
  ArrowDownLeft, ArrowUpRight, FileSpreadsheet, FileText, LayoutDashboard,
  List, Coins,
} from "lucide-react";
import { generateIncomeExpenses_PDF, generateIeNamedReport_PDF } from "@/lib/pdf";
import { SyncBridgeDatePicker } from "@/components/ui/sync-bridge-date-picker";
import {
  ManagementTableCard,
  ManagementTableContainer,
} from "@/operations-8june/components/layout/ManagementPageUI";

type Tab = "dashboard" | "transactions" | "income" | "expenses" | "monthly";
type ReportKind = "income" | "expenses" | "transactions" | "overview";

interface DashboardData {
  currency: string;
  period: { from: string | null; to: string | null };
  totalIncome: number;
  totalExpenses: number;
  netProfit: number;
  cashReceived: number;
  bankReceived: number;
  cashPayments: number;
  bankPayments: number;
  openingBalance: number;
  closingBalance: number;
  monthlySeries: { month: string; income: number; expense: number; net: number }[];
  incomeByCategory: { category: string; amount: number }[];
  expenseByCategory: { category: string; amount: number }[];
  incomeAccounts: { code: string; name: string; category: string; amount: number }[];
  expenseAccounts: { code: string; name: string; category: string; amount: number }[];
  paymentBreakdown: {
    cashIncome?: number;
    bankIncome?: number;
    accrualIncome?: number;
    cashExpense?: number;
    bankExpense?: number;
    accrualExpense?: number;
  };
  previous: { totalIncome: number; totalExpenses: number; netProfit: number; period?: { from: string; to: string } } | null;
  transactionCount: number;
}

interface Txn {
  id: string;
  entryDate: string;
  reference: string;
  description: string;
  sourceModule: string;
  party: string;
  category: string;
  transactionType: "income" | "expense";
  paymentMethod: string;
  accountCode: string;
  accountName: string;
  incomeAmount: number;
  expenseAmount: number;
  netAmount: number;
  status: string;
}

function fmt(n: number) {
  return new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD", minimumFractionDigits: 2 }).format(n || 0);
}

function fmtNum(n: number) {
  return new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0);
}

function monthLabel(ym: string) {
  const [y, m] = ym.split("-");
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleDateString("en-SG", { month: "short", year: "numeric" });
}

function cleanParty(party: string) {
  return String(party || "")
    .replace(/\s*[—–-]\s*\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}\s*$/i, "")
    .replace(/\s+\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}\s*$/i, "")
    .trim() || "—";
}

function currentMonthRange() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const last = new Date(y, now.getMonth() + 1, 0).getDate();
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${String(last).padStart(2, "0")}` };
}

function exportCsv(filename: string, rows: string[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function StatCard({
  label, value, hint, icon, iconWrap = "bg-[#E8F1FF]",
}: {
  label: string; value: string; hint?: string; icon: ReactNode; iconWrap?: string;
}) {
  return (
    <div className="rounded-2xl border border-[#E8EEF5] bg-white px-5 py-4 text-left shadow-[0_2px_10px_rgba(15,23,42,0.04)]">
      <div className="flex items-center gap-3.5">
        <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-full", iconWrap)}>
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-[#64748B]">{label}</p>
          <p className="mt-0.5 text-[22px] font-bold leading-none tracking-tight tabular-nums text-[#0F172A]">{value}</p>
          {hint && <p className="mt-1.5 text-[13px] font-medium text-[#64748B]">{hint}</p>}
        </div>
      </div>
    </div>
  );
}

function FlowCard({
  label, value, iconWrap, icon,
}: {
  label: string; value: string; iconWrap: string; icon: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-[#E8EEF5] bg-white px-5 py-4 text-left shadow-[0_2px_10px_rgba(15,23,42,0.04)]">
      <div className="flex items-center gap-3.5">
        <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-full", iconWrap)}>
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-[#64748B]">{label}</p>
          <p className="mt-0.5 text-[22px] font-bold leading-none tracking-tight tabular-nums text-[#0F172A]">{value}</p>
        </div>
      </div>
    </div>
  );
}

function CategoryList({
  rows, tone, total, showHeader = true,
}: {
  rows: { category: string; amount: number }[];
  tone: "income" | "expense";
  total?: number;
  showHeader?: boolean;
}) {
  const sum = total ?? rows.reduce((s, r) => s + Math.abs(r.amount), 0);
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.amount)), sum);
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-[#94A3B8]">No categories.</p>;
  return (
    <div className="space-y-3">
      {showHeader && (
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-[14px] font-bold uppercase tracking-wide text-[#334155]">
            {tone === "income" ? "Income" : "Expenses"}
          </p>
          <p className="text-[16px] font-bold tabular-nums text-[#0F172A]">{fmt(sum)}</p>
        </div>
      )}
      <div className="space-y-3">
        {rows.map((r) => (
          <div key={r.category}>
            <div className="mb-1.5 flex justify-between gap-2 text-[13px]">
              <span className="font-medium text-[#334155]">{r.category}</span>
              <span className="shrink-0 font-semibold tabular-nums text-[#0F172A]">{fmt(r.amount)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[#F1F5F9]">
              <div
                className="h-full rounded-full bg-[#2563EB]"
                style={{ width: `${(Math.abs(r.amount) / max) * 100}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function IncomeExpensesPage() {
  const { selectedCompany } = useAuth();
  const boot = useMemo(() => currentMonthRange(), []);
  const [from, setFrom] = useState(boot.from);
  const [to, setTo] = useState(boot.to);
  const urlLocked = useRef(false);
  useFollowWorkingYear(urlLocked.current, (nf, nt) => { setFrom(nf); setTo(nt); });

  const [tab, setTab] = useState<Tab>("dashboard");
  const query = useSearch();
  useEffect(() => {
    const requested = new URLSearchParams(query).get("tab");
    if (requested === "dashboard" || requested === "transactions" || requested === "income" || requested === "expenses" || requested === "monthly") {
      setTab(requested);
    }
  }, [query]);
  const [typeFilter, setTypeFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [pdfLoading, setPdfLoading] = useState(false);

  const qPeriod = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

  const { data: dash, isLoading: dashLoading, isError: dashError, error: dashErr } = useQuery<DashboardData>({
    queryKey: ["income-expenses-dashboard", from, to],
    queryFn: async () => {
      const r = await fetch(`/api/income-expenses/dashboard?${qPeriod}`, { credentials: "include" });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || "Failed to load dashboard"); }
      return r.json();
    },
    staleTime: 30_000,
  });

  const txnParams = new URLSearchParams({
    from, to,
    type: typeFilter,
    category: categoryFilter,
    paymentMethod: methodFilter,
    sourceModule: sourceFilter,
    search,
  });

  const { data: txnData, isLoading: txnLoading } = useQuery<{
    transactions: Txn[];
    totals: { totalIncome: number; totalExpenses: number; netProfit: number };
    filters: { sources: string[]; categories: string[] };
  }>({
    queryKey: ["income-expenses-txns", from, to, typeFilter, categoryFilter, methodFilter, sourceFilter, search],
    queryFn: async () => {
      const r = await fetch(`/api/income-expenses/transactions?${txnParams}`, { credentials: "include" });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || "Failed to load transactions"); }
      return r.json();
    },
    staleTime: 30_000,
  });

  // Cash & Bank only — drop accrual / AR / AP / depreciation if API ever returns them
  const cashBankTxns = useMemo(
    () => (txnData?.transactions || []).filter((t) =>
      t.paymentMethod === "cash" || t.paymentMethod === "bank" || t.paymentMethod === "mixed"
    ),
    [txnData?.transactions],
  );

  const tabs: { id: Tab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "transactions", label: "Transactions", icon: List },
    { id: "income", label: "Income", icon: TrendingUp },
    { id: "expenses", label: "Expenses", icon: TrendingDown },
    { id: "monthly", label: "Monthly Summary", icon: FileSpreadsheet },
  ];

  function presetRange(kind: "month" | "quarter" | "year") {
    const now = new Date();
    const y = now.getFullYear();
    if (kind === "month") return currentMonthRange();
    if (kind === "quarter") {
      const q = Math.floor(now.getMonth() / 3);
      const startM = q * 3;
      const endM = startM + 2;
      const last = new Date(y, endM + 1, 0).getDate();
      return {
        from: `${y}-${String(startM + 1).padStart(2, "0")}-01`,
        to: `${y}-${String(endM + 1).padStart(2, "0")}-${String(last).padStart(2, "0")}`,
      };
    }
    return { from: `${y}-01-01`, to: `${y}-12-31` };
  }

  function setPreset(kind: "month" | "quarter" | "year") {
    const r = presetRange(kind);
    setFrom(r.from);
    setTo(r.to);
  }

  const activePreset = useMemo(() => {
    for (const kind of ["month", "quarter", "year"] as const) {
      const r = presetRange(kind);
      if (r.from === from && r.to === to) return kind;
    }
    return null;
  }, [from, to]);

  const netChangePct = useMemo(() => {
    if (!dash?.previous || !Number.isFinite(dash.previous.netProfit)) return null;
    const prev = dash.previous.netProfit;
    if (prev === 0) return dash.netProfit === 0 ? 0 : null;
    return ((dash.netProfit - prev) / Math.abs(prev)) * 100;
  }, [dash]);

  function exportTransactions(rows: Txn[], name: string) {
    exportCsv(name, [
      ["Date", "Reference", "Description", "Source", "Party", "Category", "Type", "Payment Method", "Account", "Income", "Expense", "Net", "Status"],
      ...rows.map((t) => [
        t.entryDate, t.reference, t.description, t.sourceModule, cleanParty(t.party), t.category, t.transactionType,
        t.paymentMethod, `${t.accountCode} ${t.accountName}`, String(t.incomeAmount), String(t.expenseAmount),
        String(t.netAmount), t.status,
      ]),
    ]);
  }

  async function downloadReport(kind: ReportKind, format: "pdf" | "excel") {
    if (!dash) return;
    setPdfLoading(true);
    try {
      const period = { from, to };
      const txns = cashBankTxns;
      const incomeTx = txns.filter((t) => t.transactionType === "income");
      const expenseTx = txns.filter((t) => t.transactionType === "expense");

      if (kind === "overview") {
        if (format === "pdf") {
          await generateIncomeExpenses_PDF(selectedCompany as any, {
            period,
            totalIncome: dash.totalIncome,
            totalExpenses: dash.totalExpenses,
            netProfit: dash.netProfit,
            cashReceived: dash.cashReceived,
            bankReceived: dash.bankReceived,
            cashPayments: dash.cashPayments,
            bankPayments: dash.bankPayments,
            openingBalance: dash.openingBalance,
            closingBalance: dash.closingBalance,
            incomeByCategory: dash.incomeByCategory,
            expenseByCategory: dash.expenseByCategory,
            incomeAccounts: dash.incomeAccounts,
            expenseAccounts: dash.expenseAccounts,
            monthlySeries: dash.monthlySeries,
          });
        } else {
          exportCsv(`Income_Expenses_Full_${from}_${to}.csv`, [
            ["Income & Expenses Full Report"],
            ["Period", `${from} to ${to}`],
            [],
            ["Metric", "Amount (SGD)"],
            ["Total Income", String(dash.totalIncome)],
            ["Total Expenses", String(dash.totalExpenses)],
            ["Net Profit/Loss", String(dash.netProfit)],
            [],
            ["CHART OF ACCOUNTS"],
            ["Code", "Account", "Category", "Type", "Amount"],
            ...dash.incomeAccounts.map((a) => [a.code, a.name, a.category, "Income", String(a.amount)]),
            ...dash.expenseAccounts.map((a) => [a.code, a.name, a.category, "Expense", String(a.amount)]),
            [],
            ["Month", "Income", "Expenses", "Net"],
            ...dash.monthlySeries.map((m) => [m.month, String(m.income), String(m.expense), String(m.net)]),
          ]);
        }
        return;
      }

      if (kind === "income") {
        if (format === "excel") {
          exportCsv(`Income_Report_${from}_${to}.csv`, [
            ["Income Report", `${from} to ${to}`],
            ["Total Income", String(dash.totalIncome)],
            [],
            ["CHART OF ACCOUNTS — INCOME"],
            ["Code", "Account", "Category", "Amount"],
            ...dash.incomeAccounts.map((a) => [a.code, a.name, a.category, String(a.amount)]),
            [],
            ["INCOME BY CATEGORY"],
            ["Category", "Amount"],
            ...dash.incomeByCategory.map((r) => [r.category, String(r.amount)]),
            [],
            ["INCOME TRANSACTIONS"],
            ["Date", "Reference", "Description", "Source", "Party", "Category", "Method", "Account", "Amount", "Status"],
            ...incomeTx.map((t) => [
              t.entryDate, t.reference, t.description, t.sourceModule, cleanParty(t.party), t.category,
              t.paymentMethod, `${t.accountCode} ${t.accountName}`, String(t.incomeAmount), t.status,
            ]),
          ]);
        } else {
          await generateIeNamedReport_PDF(selectedCompany as any, {
            title: "Income Report",
            period,
            filename: `Income_Report_${from}_${to}.pdf`,
            landscape: true,
            summaryLines: [{ label: "Total Income", value: fmtNum(dash.totalIncome) }],
            columns: ["Code / Date", "Account / Reference", "Category / Description", "Source / Party", "Amount (SGD)"],
            rows: [
              ["— CHART OF ACCOUNTS —", "", "", "", ""],
              ...dash.incomeAccounts.map((a) => [a.code, a.name, a.category, "Income", fmtNum(a.amount)]),
              ["— TRANSACTIONS —", "", "", "", ""],
              ...incomeTx.map((t) => [
                t.entryDate, t.reference, t.description, `${t.sourceModule} / ${cleanParty(t.party)}`, fmtNum(t.incomeAmount),
              ]),
            ],
          });
        }
        return;
      }

      if (kind === "expenses") {
        if (format === "excel") {
          exportCsv(`Expenses_Report_${from}_${to}.csv`, [
            ["Expenses Report", `${from} to ${to}`],
            ["Total Expenses", String(dash.totalExpenses)],
            [],
            ["CHART OF ACCOUNTS — EXPENSES"],
            ["Code", "Account", "Category", "Amount"],
            ...dash.expenseAccounts.map((a) => [a.code, a.name, a.category, String(a.amount)]),
            [],
            ["EXPENSE BY CATEGORY"],
            ["Category", "Amount"],
            ...dash.expenseByCategory.map((r) => [r.category, String(r.amount)]),
            [],
            ["EXPENSE TRANSACTIONS"],
            ["Date", "Reference", "Description", "Source", "Party", "Category", "Method", "Account", "Amount", "Status"],
            ...expenseTx.map((t) => [
              t.entryDate, t.reference, t.description, t.sourceModule, cleanParty(t.party), t.category,
              t.paymentMethod, `${t.accountCode} ${t.accountName}`, String(t.expenseAmount), t.status,
            ]),
          ]);
        } else {
          await generateIeNamedReport_PDF(selectedCompany as any, {
            title: "Expenses Report",
            period,
            filename: `Expenses_Report_${from}_${to}.pdf`,
            landscape: true,
            summaryLines: [{ label: "Total Expenses", value: fmtNum(dash.totalExpenses) }],
            columns: ["Code / Date", "Account / Reference", "Category / Description", "Source / Party", "Amount (SGD)"],
            rows: [
              ["— CHART OF ACCOUNTS —", "", "", "", ""],
              ...dash.expenseAccounts.map((a) => [a.code, a.name, a.category, "Expense", fmtNum(a.amount)]),
              ["— TRANSACTIONS —", "", "", "", ""],
              ...expenseTx.map((t) => [
                t.entryDate, t.reference, t.description, `${t.sourceModule} / ${cleanParty(t.party)}`, fmtNum(t.expenseAmount),
              ]),
            ],
          });
        }
        return;
      }

      if (kind === "transactions") {
        if (format === "excel") {
          exportCsv(`Full_Transaction_Report_${from}_${to}.csv`, [
            ["Full Transaction Report", `${from} to ${to}`],
            [],
            ["CHART OF ACCOUNTS"],
            ["Code", "Account", "Category", "Type", "Amount"],
            ...dash.incomeAccounts.map((a) => [a.code, a.name, a.category, "Income", String(a.amount)]),
            ...dash.expenseAccounts.map((a) => [a.code, a.name, a.category, "Expense", String(a.amount)]),
            [],
            ["TRANSACTIONS"],
            ["Date", "Reference", "Description", "Source", "Party", "Category", "Type", "Payment Method", "Account", "Income", "Expense", "Net", "Status"],
            ...txns.map((t) => [
              t.entryDate, t.reference, t.description, t.sourceModule, cleanParty(t.party), t.category, t.transactionType,
              t.paymentMethod, `${t.accountCode} ${t.accountName}`, String(t.incomeAmount), String(t.expenseAmount),
              String(t.netAmount), t.status,
            ]),
          ]);
        } else {
          await generateIeNamedReport_PDF(selectedCompany as any, {
            title: "Full Transaction Report",
            period,
            filename: `Full_Transaction_Report_${from}_${to}.pdf`,
            landscape: true,
            summaryLines: [
              { label: "Total Income", value: fmtNum(dash.totalIncome) },
              { label: "Total Expenses", value: fmtNum(dash.totalExpenses) },
              { label: "Net Profit/Loss", value: fmtNum(dash.netProfit) },
              { label: "Transactions", value: String(txns.length) },
            ],
            columns: ["Code/Date", "Account/Reference", "Category/Description", "Type/Source", "Party", "Income", "Expense", "Net"],
            rows: [
              ["— CHART OF ACCOUNTS —", "", "", "", "", "", "", ""],
              ...dash.incomeAccounts.map((a) => [a.code, a.name, a.category, "Income", "", fmtNum(a.amount), "", ""]),
              ...dash.expenseAccounts.map((a) => [a.code, a.name, a.category, "Expense", "", "", fmtNum(a.amount), ""]),
              ["— TRANSACTIONS —", "", "", "", "", "", "", ""],
              ...txns.map((t) => [
                t.entryDate, t.reference, t.description, `${t.transactionType} / ${t.sourceModule}`, cleanParty(t.party),
                t.incomeAmount ? fmtNum(t.incomeAmount) : "",
                t.expenseAmount ? fmtNum(t.expenseAmount) : "",
                fmtNum(t.netAmount),
              ]),
            ],
          });
        }
      }
    } finally {
      setPdfLoading(false);
    }
  }

  function FormatSubItems({ kind }: { kind: ReportKind }) {
    return (
      <DropdownMenuSubContent className="w-36">
        <DropdownMenuItem className="gap-2 cursor-pointer" onClick={() => downloadReport(kind, "pdf")}>
          <FileText className="h-4 w-4 text-[#2563EB]" /> PDF
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2 cursor-pointer" onClick={() => downloadReport(kind, "excel")}>
          <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> Excel
        </DropdownMenuItem>
      </DropdownMenuSubContent>
    );
  }

  function ReportsMenu() {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="sm"
            className="h-9 gap-1.5 min-w-[140px] justify-between bg-[#2563EB] text-white hover:bg-[#1d4ed8]"
            disabled={pdfLoading || !dash}
          >
            <span className="inline-flex items-center gap-1.5">
              {pdfLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
              Reports
            </span>
            <ChevronDown className="h-3.5 w-3.5 opacity-80" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="cursor-pointer">Income Report</DropdownMenuSubTrigger>
            <FormatSubItems kind="income" />
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="cursor-pointer">Expenses Report</DropdownMenuSubTrigger>
            <FormatSubItems kind="expenses" />
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="cursor-pointer">Full Transaction Report</DropdownMenuSubTrigger>
            <FormatSubItems kind="transactions" />
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <div className="space-y-5 pb-20 animate-in fade-in duration-300">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-[#1E3A8A]">Income & Expenses Report</h1>
        </div>
        <div className="flex flex-wrap items-end gap-2.5">
          <div className="inline-flex h-11 items-stretch rounded-xl border border-[#E2E8F0] bg-white p-0.5 shadow-sm">
            {([
              { key: "month", label: "This Month" },
              { key: "quarter", label: "This Quarter" },
              { key: "year", label: "This Year" },
            ] as const).map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPreset(p.key)}
                className={cn(
                  "h-full rounded-[10px] px-3.5 text-[14px] font-semibold transition-colors",
                  activePreset === p.key
                    ? "bg-[#2563EB] text-white shadow-sm"
                    : "text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A]",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="space-y-1">
            <Label className="text-[14px] font-semibold text-[#64748B]">From</Label>
            <div className="w-[148px] overflow-hidden rounded-xl">
              <SyncBridgeDatePicker value={from} onChange={setFrom} max={to || undefined} className="h-11 border-[#E2E8F0] text-[14px] shadow-sm" />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-[14px] font-semibold text-[#64748B]">To</Label>
            <div className="w-[148px] overflow-hidden rounded-xl">
              <SyncBridgeDatePicker value={to} onChange={setTo} min={from || undefined} className="h-11 border-[#E2E8F0] text-[14px] shadow-sm" />
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="h-11 gap-1.5 rounded-xl border-[#E2E8F0] bg-white px-3.5 text-[17px] font-semibold text-[#334155] shadow-sm" disabled={!dash || pdfLoading}>
                {pdfLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Download
                <ChevronDown className="h-4 w-4 opacity-70" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem className="gap-2 cursor-pointer" onClick={() => downloadReport("overview", "pdf")}>
                <FileText className="h-4 w-4 text-[#2563EB]" /> PDF
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2 cursor-pointer" onClick={() => downloadReport("overview", "excel")}>
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> Excel
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-[#E8EEF5]">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                "inline-flex items-center gap-2.5 whitespace-nowrap border-b-2 px-4 py-3 text-[16px] font-semibold transition-colors",
                tab === t.id
                  ? "border-[#2563EB] text-[#2563EB]"
                  : "border-transparent text-[#64748B] hover:text-[#0F172A]",
              )}
            >
              <Icon className="h-5 w-5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {dashLoading && tab === "dashboard" && (
        <div className="text-center py-16 text-sm text-gray-400"><Loader2 className="h-5 w-5 animate-spin inline mr-2" />Loading…</div>
      )}
      {dashError && (
        <div className="text-center py-10 text-sm text-red-600">{(dashErr as Error).message}</div>
      )}

      {tab === "dashboard" && dash && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5 xl:gap-4">
            <StatCard
              label="Total Income"
              value={fmt(dash.totalIncome)}
              iconWrap="bg-[#E7F8EF]"
              icon={<TrendingUp className="h-5 w-5 text-[#16A34A]" strokeWidth={2} />}
            />
            <StatCard
              label="Total Expenses"
              value={fmt(dash.totalExpenses)}
              iconWrap="bg-[#FEE2E2]"
              icon={<TrendingDown className="h-5 w-5 text-[#DC2626]" strokeWidth={2} />}
            />
            <StatCard
              label="Net Profit / Loss"
              value={fmt(dash.netProfit)}
              iconWrap="bg-[#E8F1FF]"
              icon={<Coins className="h-5 w-5 text-[#2563EB]" strokeWidth={2} />}
              hint={
                netChangePct == null
                  ? undefined
                  : `${netChangePct >= 0 ? "+" : ""}${netChangePct.toFixed(1)}% vs previous period`
              }
            />
            <StatCard
              label="Opening Cash & Bank"
              value={fmt(dash.openingBalance)}
              iconWrap="bg-[#E8F1FF]"
              icon={<Wallet className="h-5 w-5 text-[#2563EB]" strokeWidth={2} />}
            />
            <StatCard
              label="Closing Cash & Bank"
              value={fmt(dash.closingBalance)}
              iconWrap="bg-[#E8F1FF]"
              icon={<Landmark className="h-5 w-5 text-[#2563EB]" strokeWidth={2} />}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
            <FlowCard
              label="Cash Received"
              value={fmt(dash.cashReceived)}
              iconWrap="bg-[#E7F8EF]"
              icon={<ArrowUpRight className="h-5 w-5 text-[#16A34A]" strokeWidth={2} />}
            />
            <FlowCard
              label="Bank Received"
              value={fmt(dash.bankReceived)}
              iconWrap="bg-[#E7F8EF]"
              icon={<ArrowUpRight className="h-5 w-5 text-[#16A34A]" strokeWidth={2} />}
            />
            <FlowCard
              label="Cash Payments"
              value={fmt(dash.cashPayments)}
              iconWrap="bg-[#FEE2E2]"
              icon={<ArrowDownLeft className="h-5 w-5 text-[#DC2626]" strokeWidth={2} />}
            />
            <FlowCard
              label="Bank Payments"
              value={fmt(dash.bankPayments)}
              iconWrap="bg-[#FFF4E5]"
              icon={<ArrowUpRight className="h-5 w-5 text-[#EA580C]" strokeWidth={2} />}
            />
          </div>

          <div className="space-y-4">
            <ManagementTableCard>
              <div className="border-b border-[#E8EDF5] px-4 py-3">
                <h3 className="text-[16px] font-bold text-[#0F172A]">Income Vouchers</h3>
              </div>
              {txnLoading ? (
                <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
              ) : (
                <TxnTable
                  rows={cashBankTxns.filter((t) => t.transactionType === "income")}
                  showIncome
                  showExpense={false}
                />
              )}
            </ManagementTableCard>

            <ManagementTableCard>
              <div className="border-b border-[#E8EDF5] px-4 py-3">
                <h3 className="text-[16px] font-bold text-[#0F172A]">Expense Vouchers</h3>
              </div>
              {txnLoading ? (
                <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
              ) : (
                <TxnTable
                  rows={cashBankTxns.filter((t) => t.transactionType === "expense")}
                  showIncome={false}
                  showExpense
                />
              )}
            </ManagementTableCard>
          </div>

          <p className="text-[13px] text-[#94A3B8]">
            {dash.transactionCount} cash & bank ledger line{dash.transactionCount === 1 ? "" : "s"} • Accrual / receivables / payables excluded • GST excluded • Cash↔Bank transfers excluded
          </p>
        </div>
      )}

      {(tab === "transactions" || tab === "income" || tab === "expenses") && (
        <div className="space-y-4">
          <ManagementTableCard>
            {tab === "transactions" && (
              <div className="flex flex-col gap-3 border-b border-[#E8EDF5] px-4 py-3 lg:flex-row lg:items-end lg:justify-between">
                <div className="flex min-w-0 flex-1 flex-wrap items-end gap-2.5">
                  <div className="space-y-1">
                    <Label className="text-[12px] font-semibold text-[#64748B]">Type</Label>
                    <Select value={typeFilter} onValueChange={setTypeFilter}>
                      <SelectTrigger className="h-10 w-32 rounded-xl border-[#E5E7EB] bg-white text-[14px] shadow-none"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All</SelectItem>
                        <SelectItem value="income">Income</SelectItem>
                        <SelectItem value="expense">Expenses</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[12px] font-semibold text-[#64748B]">Category</Label>
                    <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                      <SelectTrigger className="h-10 w-44 rounded-xl border-[#E5E7EB] bg-white text-[14px] shadow-none"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All</SelectItem>
                        {(txnData?.filters.categories || []).map((c) => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[12px] font-semibold text-[#64748B]">Payment Method</Label>
                    <Select value={methodFilter} onValueChange={setMethodFilter}>
                      <SelectTrigger className="h-10 w-40 rounded-xl border-[#E5E7EB] bg-white text-[14px] shadow-none"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Cash & Bank</SelectItem>
                        <SelectItem value="cash">Cash</SelectItem>
                        <SelectItem value="bank">Bank</SelectItem>
                        <SelectItem value="mixed">Mixed</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[12px] font-semibold text-[#64748B]">Source</Label>
                    <Select value={sourceFilter} onValueChange={setSourceFilter}>
                      <SelectTrigger className="h-10 w-40 rounded-xl border-[#E5E7EB] bg-white text-[14px] shadow-none"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All</SelectItem>
                        {(txnData?.filters.sources || []).map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="relative min-w-[220px] flex-1 max-w-md space-y-1">
                    <Label className="text-[12px] font-semibold text-[#64748B]">Search</Label>
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Ref, party, description…"
                      className="h-10 rounded-xl border border-[#E5E7EB] bg-white text-[14px] text-gray-700 shadow-none outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
                    />
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 shrink-0 gap-1.5 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[14px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]"
                  disabled={!cashBankTxns.length}
                  onClick={() => exportTransactions(cashBankTxns, `Income_Expenses_${from}_${to}.csv`)}
                >
                  <FileSpreadsheet className="h-4 w-4" /> Excel
                </Button>
              </div>
            )}

            {txnLoading ? (
              <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
            ) : (
              <TxnTable
                rows={
                  tab === "income"
                    ? cashBankTxns.filter((t) => t.transactionType === "income")
                    : tab === "expenses"
                      ? cashBankTxns.filter((t) => t.transactionType === "expense")
                      : cashBankTxns
                }
                showIncome={tab !== "expenses"}
                showExpense={tab !== "income"}
              />
            )}
          </ManagementTableCard>

          {(tab === "income" || tab === "expenses") && dash && (
            <ManagementTableCard>
              <div className="border-b border-[#E8EDF5] px-4 py-3">
                <h3 className="text-[16px] font-bold text-[#0F172A]">
                  {tab === "income" ? "Total income summary" : "Total expenses summary"}
                </h3>
              </div>
              <ManagementTableContainer>
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-0">
                      {["Code", "Account", "Category", "Amount"].map((label, index, arr) => (
                        <th
                          key={label}
                          className={cn(
                            "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
                            index === 0 && "rounded-l-xl",
                            index === arr.length - 1 && "rounded-r-xl text-right",
                          )}
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(tab === "income" ? dash.incomeAccounts : dash.expenseAccounts).map((a) => (
                      <tr key={a.code} className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3.5 text-left text-base font-semibold text-[#111827]">{a.code}</td>
                        <td className="px-4 py-3.5 text-left text-base text-[#475569]">{a.name}</td>
                        <td className="px-4 py-3.5 text-left text-base text-[#475569]">{a.category}</td>
                        <td className="px-4 py-3.5 text-right text-base font-semibold tabular-nums text-[#111827]">{fmt(a.amount)}</td>
                      </tr>
                    ))}
                    {(tab === "income" ? dash.incomeAccounts : dash.expenseAccounts).length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-5 py-16 text-center text-sm text-[#6B7280]">No accounts in this period.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </ManagementTableContainer>
            </ManagementTableCard>
          )}
        </div>
      )}

      {tab === "monthly" && dash && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <Label className="text-[12px] font-semibold text-[#64748B]">Reports</Label>
              <p className="mt-0.5 text-[12px] text-[#94A3B8]">Uses selected date range · {from} → {to}</p>
            </div>
            <ReportsMenu />
          </div>

          <ManagementTableCard>
            <div className="border-b border-[#E8EDF5] px-4 py-3">
              <h3 className="text-[16px] font-bold text-[#0F172A]">Monthly Financial Summary</h3>
            </div>
            <ManagementTableContainer>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-0">
                    {["Month", "Income", "Expenses", "Net"].map((label, index, arr) => (
                      <th
                        key={label}
                        className={cn(
                          "h-12 border-0 bg-[#E8F0FE] px-4 text-base font-semibold text-[#1E3A8A]",
                          index === 0 ? "rounded-l-xl text-left" : "text-right",
                          index === arr.length - 1 && "rounded-r-xl",
                        )}
                      >
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {dash.monthlySeries.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-5 py-16 text-center text-sm text-[#6B7280]">No monthly data.</td>
                    </tr>
                  )}
                  {dash.monthlySeries.map((m) => (
                    <tr key={m.month} className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3.5 text-left text-base font-semibold text-[#111827]">{monthLabel(m.month)}</td>
                      <td className="px-4 py-3.5 text-right text-base tabular-nums text-[#111827]">{fmt(m.income)}</td>
                      <td className="px-4 py-3.5 text-right text-base tabular-nums text-[#111827]">{fmt(m.expense)}</td>
                      <td className="px-4 py-3.5 text-right text-base font-semibold tabular-nums text-[#111827]">{fmt(m.net)}</td>
                    </tr>
                  ))}
                </tbody>
                {dash.monthlySeries.length > 0 && (
                  <tfoot>
                    <tr className="border-t border-[#E8EDF5] bg-[#F8FAFC]">
                      <td className="px-4 py-3.5 text-left text-base font-semibold text-[#111827]">Period Total</td>
                      <td className="px-4 py-3.5 text-right text-base font-semibold tabular-nums text-[#111827]">{fmt(dash.totalIncome)}</td>
                      <td className="px-4 py-3.5 text-right text-base font-semibold tabular-nums text-[#111827]">{fmt(dash.totalExpenses)}</td>
                      <td className="px-4 py-3.5 text-right text-base font-semibold tabular-nums text-[#111827]">{fmt(dash.netProfit)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </ManagementTableContainer>
          </ManagementTableCard>

          {dash.previous && (
            <ManagementTableCard>
              <div className="border-b border-[#E8EDF5] px-4 py-3">
                <h3 className="text-[16px] font-bold text-[#0F172A]">Previous Period Comparison</h3>
              </div>
              <ManagementTableContainer>
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-0">
                      {["Prev Income", "Prev Expenses", "Prev Net"].map((label, index, arr) => (
                        <th
                          key={label}
                          className={cn(
                            "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
                            index === 0 && "rounded-l-xl",
                            index === arr.length - 1 && "rounded-r-xl",
                          )}
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-[#E8EDF5] bg-white">
                      <td className="px-4 py-3.5 text-left text-base font-semibold tabular-nums text-[#111827]">{fmt(dash.previous.totalIncome)}</td>
                      <td className="px-4 py-3.5 text-left text-base font-semibold tabular-nums text-[#111827]">{fmt(dash.previous.totalExpenses)}</td>
                      <td className="px-4 py-3.5 text-left text-base font-semibold tabular-nums text-[#111827]">{fmt(dash.previous.netProfit)}</td>
                    </tr>
                  </tbody>
                </table>
              </ManagementTableContainer>
            </ManagementTableCard>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <ManagementTableCard>
              <div className="border-b border-[#E8EDF5] px-4 py-3">
                <h3 className="text-[16px] font-bold text-[#0F172A]">Income Categories</h3>
              </div>
              <div className="px-4 py-3">
                <CategoryList rows={dash.incomeByCategory} tone="income" showHeader={false} />
              </div>
            </ManagementTableCard>
            <ManagementTableCard>
              <div className="border-b border-[#E8EDF5] px-4 py-3">
                <h3 className="text-[16px] font-bold text-[#0F172A]">Expense Categories</h3>
              </div>
              <div className="px-4 py-3">
                <CategoryList rows={dash.expenseByCategory} tone="expense" showHeader={false} />
              </div>
            </ManagementTableCard>
          </div>

          <ManagementTableCard>
            <div className="border-b border-[#E8EDF5] px-4 py-3">
              <h3 className="text-[16px] font-bold text-[#0F172A]">Cash vs Bank (ledger payment method)</h3>
            </div>
            <ManagementTableContainer>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-0">
                    {["Section", "Cash", "Bank", "Mixed / Other"].map((label, index, arr) => (
                      <th
                        key={label}
                        className={cn(
                          "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
                          index === 0 && "rounded-l-xl",
                          index === arr.length - 1 && "rounded-r-xl",
                        )}
                      >
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3.5 text-left text-base font-semibold text-[#111827]">Income</td>
                    <td className="px-4 py-3.5 text-left text-base tabular-nums text-[#475569]">{fmt(dash.paymentBreakdown?.cashIncome || 0)}</td>
                    <td className="px-4 py-3.5 text-left text-base tabular-nums text-[#475569]">{fmt(dash.paymentBreakdown?.bankIncome || 0)}</td>
                    <td className="px-4 py-3.5 text-left text-base tabular-nums text-[#475569]">{fmt(dash.paymentBreakdown?.accrualIncome || 0)}</td>
                  </tr>
                  <tr className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3.5 text-left text-base font-semibold text-[#111827]">Expenses</td>
                    <td className="px-4 py-3.5 text-left text-base tabular-nums text-[#475569]">{fmt(dash.paymentBreakdown?.cashExpense || 0)}</td>
                    <td className="px-4 py-3.5 text-left text-base tabular-nums text-[#475569]">{fmt(dash.paymentBreakdown?.bankExpense || 0)}</td>
                    <td className="px-4 py-3.5 text-left text-base tabular-nums text-[#475569]">{fmt(dash.paymentBreakdown?.accrualExpense || 0)}</td>
                  </tr>
                  <tr className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3.5 text-left text-base font-semibold text-[#111827]">Cash & Bank movements</td>
                    <td className="px-4 py-3.5 text-left text-base tabular-nums text-[#475569]" colSpan={3}>
                      Received {fmt(dash.cashReceived + dash.bankReceived)} · Paid {fmt(dash.cashPayments + dash.bankPayments)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </ManagementTableContainer>
          </ManagementTableCard>
        </div>
      )}

    </div>
  );
}

function TxnTable({
  rows, showIncome, showExpense,
}: {
  rows: Txn[];
  showIncome: boolean;
  showExpense: boolean;
}) {
  if (rows.length === 0) {
    return (
      <p className="py-16 text-center text-sm text-[#6B7280]">
        No cash or bank transactions in this period.
      </p>
    );
  }

  const headers = [
    "Date",
    "Reference",
    "Description",
    "Source",
    "Party",
    "Category",
    "Type",
    "Method",
    "Account",
    ...(showIncome ? ["Income"] : []),
    ...(showExpense ? ["Expense"] : []),
    "Net",
    "Status",
  ];

  return (
    <ManagementTableContainer>
      <table className="w-full min-w-[1100px] border-collapse">
        <thead>
          <tr className="border-0">
            {headers.map((label, index, arr) => (
              <th
                key={label}
                className={cn(
                  "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
                  index === 0 && "rounded-l-xl",
                  index === arr.length - 1 && "rounded-r-xl",
                  (label === "Income" || label === "Expense" || label === "Net") && "text-right",
                )}
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id} className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]">
              <td className="whitespace-nowrap px-4 py-3.5 text-left font-sans text-[16px] text-[#334155]">{t.entryDate}</td>
              <td className="px-4 py-3.5 text-left font-sans text-[16px] font-semibold text-[#334155]">{t.reference}</td>
              <td className="max-w-[220px] truncate px-4 py-3.5 text-left font-sans text-[16px] text-[#334155]" title={t.description}>{t.description || "—"}</td>
              <td className="px-4 py-3.5 text-left font-sans text-[16px] text-[#334155]">{t.sourceModule}</td>
              <td className="px-4 py-3.5 text-left font-sans text-[16px] text-[#334155]">{cleanParty(t.party)}</td>
              <td className="px-4 py-3.5 text-left font-sans text-[16px] text-[#334155]">{t.category}</td>
              <td className="px-4 py-3.5 text-left font-sans text-[16px] capitalize text-[#334155]">{t.transactionType}</td>
              <td className="px-4 py-3.5 text-left font-sans text-[16px] capitalize text-[#334155]">{t.paymentMethod}</td>
              <td className="px-4 py-3.5 text-left font-sans text-[16px] text-[#334155]">{t.accountCode}</td>
              {showIncome && (
                <td className="px-4 py-3.5 text-right font-sans text-[16px] tabular-nums text-[#334155]">
                  {t.incomeAmount ? fmtNum(Math.abs(t.incomeAmount)) : "—"}
                </td>
              )}
              {showExpense && (
                <td className="px-4 py-3.5 text-right font-sans text-[16px] tabular-nums text-[#334155]">
                  {t.expenseAmount ? fmtNum(Math.abs(t.expenseAmount)) : "—"}
                </td>
              )}
              <td className="px-4 py-3.5 text-right font-sans text-[16px] font-semibold tabular-nums text-[#334155]">
                {fmtNum(Math.abs(t.netAmount))}
              </td>
              <td className="px-4 py-3.5 text-left font-sans text-[16px] capitalize text-[#334155]">{t.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ManagementTableContainer>
  );
}
