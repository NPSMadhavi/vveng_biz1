import { useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  ArrowDownLeft, ArrowUpRight, FileSpreadsheet, FileText,
} from "lucide-react";
import { generateIncomeExpenses_PDF, generateIeNamedReport_PDF } from "@/lib/pdf";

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
  label, value, hint, tone = "default", icon,
}: {
  label: string; value: string; hint?: string; tone?: "default" | "good" | "bad" | "blue"; icon?: ReactNode;
}) {
  const toneCls =
    tone === "good" ? "border-emerald-200 bg-emerald-50/60" :
    tone === "bad" ? "border-red-200 bg-red-50/60" :
    tone === "blue" ? "border-blue-200 bg-blue-50/50" :
    "border-gray-200 bg-white";
  const valCls =
    tone === "good" ? "text-emerald-700" :
    tone === "bad" ? "text-red-700" :
    tone === "blue" ? "text-[#2563EB]" :
    "text-gray-900";
  return (
    <Card className={cn("border shadow-sm", toneCls)}>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">{label}</p>
          {icon}
        </div>
        <p className={cn("text-xl font-bold font-mono mt-1.5 tabular-nums", valCls)}>{value}</p>
        {hint && <p className="text-[11px] text-gray-400 mt-1">{hint}</p>}
      </CardContent>
    </Card>
  );
}

function BarChart({ series }: { series: { month: string; income: number; expense: number }[] }) {
  const max = Math.max(1, ...series.flatMap((s) => [s.income, s.expense]));
  if (series.length === 0) {
    return <p className="text-sm text-gray-400 py-10 text-center">No data for this period.</p>;
  }
  return (
    <div className="space-y-3">
      {series.map((s) => (
        <div key={s.month} className="grid grid-cols-[72px_1fr] gap-3 items-center">
          <span className="text-xs text-gray-500 font-medium">{monthLabel(s.month)}</span>
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="h-2.5 rounded-full bg-emerald-500/90" style={{ width: `${(s.income / max) * 100}%`, minWidth: s.income > 0 ? 4 : 0 }} />
              <span className="text-[11px] font-mono text-emerald-700 shrink-0">{fmtNum(s.income)}</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-2.5 rounded-full bg-red-400/90" style={{ width: `${(s.expense / max) * 100}%`, minWidth: s.expense > 0 ? 4 : 0 }} />
              <span className="text-[11px] font-mono text-red-600 shrink-0">{fmtNum(s.expense)}</span>
            </div>
          </div>
        </div>
      ))}
      <div className="flex gap-4 text-[11px] text-gray-500 pt-1">
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Income</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-red-400" /> Expenses</span>
      </div>
    </div>
  );
}

function CategoryList({ rows, tone }: { rows: { category: string; amount: number }[]; tone: "income" | "expense" }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.amount)));
  if (rows.length === 0) return <p className="text-sm text-gray-400 py-6 text-center">No categories.</p>;
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.category}>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-gray-700 font-medium">{r.category}</span>
            <span className="font-mono text-gray-900">{fmt(r.amount)}</span>
          </div>
          <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
            <div
              className={cn("h-full rounded-full", tone === "income" ? "bg-emerald-500" : "bg-red-400")}
              style={{ width: `${(Math.abs(r.amount) / max) * 100}%` }}
            />
          </div>
        </div>
      ))}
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

  const tabs: { id: Tab; label: string }[] = [
    { id: "dashboard", label: "Dashboard" },
    { id: "transactions", label: "Transactions" },
    { id: "income", label: "Income" },
    { id: "expenses", label: "Expenses" },
    { id: "monthly", label: "Monthly Summary" },
  ];

  function setPreset(kind: "month" | "quarter" | "year") {
    const now = new Date();
    const y = now.getFullYear();
    if (kind === "month") {
      const r = currentMonthRange();
      setFrom(r.from); setTo(r.to);
      return;
    }
    if (kind === "quarter") {
      const q = Math.floor(now.getMonth() / 3);
      const startM = q * 3;
      const endM = startM + 2;
      const last = new Date(y, endM + 1, 0).getDate();
      setFrom(`${y}-${String(startM + 1).padStart(2, "0")}-01`);
      setTo(`${y}-${String(endM + 1).padStart(2, "0")}-${String(last).padStart(2, "0")}`);
      return;
    }
    setFrom(`${y}-01-01`);
    setTo(`${y}-12-31`);
  }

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
      const txns = txnData?.transactions || [];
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
            variant="outline"
            className="h-9 gap-1.5 min-w-[140px] justify-between border-gray-200"
            disabled={pdfLoading || !dash}
          >
            <span className="inline-flex items-center gap-1.5">
              {pdfLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5 text-[#2563EB]" />}
              Reports
            </span>
            <ChevronDown className="h-3.5 w-3.5 opacity-70" />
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
      <div className="flex items-end justify-between flex-wrap gap-4 pb-4 border-b border-gray-200">
        <div>
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest mb-1">Accounting</p>
          <h1 className="text-2xl font-bold text-[#2563EB]">Income & Expenses</h1>
          <p className="text-xs text-gray-400 mt-0.5">
            Sourced from posted ledger entries · {(selectedCompany as any)?.name || "Company"} · All amounts in SGD
          </p>
        </div>
        <div className="flex items-end gap-2 flex-wrap">
          <div className="flex gap-1 mb-0.5">
            {(["month", "quarter", "year"] as const).map((k) => (
              <Button key={k} type="button" variant="outline" size="sm" className="h-8 text-xs capitalize" onClick={() => setPreset(k)}>
                {k === "month" ? "This Month" : k === "quarter" ? "This Quarter" : "This Year"}
              </Button>
            ))}
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-gray-500">From</Label>
            <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="w-36 h-8 text-sm" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-gray-500">To</Label>
            <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="w-36 h-8 text-sm" />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" disabled={!dash || pdfLoading}>
                {pdfLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                Download
                <ChevronDown className="h-3.5 w-3.5 opacity-70" />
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

      <div className="flex gap-1 overflow-x-auto border-b border-gray-100 pb-px">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              "px-3 py-2 text-sm font-medium whitespace-nowrap border-b-2 transition-colors",
              tab === t.id ? "border-[#2563EB] text-[#2563EB]" : "border-transparent text-gray-500 hover:text-gray-800",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {dashLoading && tab === "dashboard" && (
        <div className="text-center py-16 text-sm text-gray-400"><Loader2 className="h-5 w-5 animate-spin inline mr-2" />Loading…</div>
      )}
      {dashError && (
        <div className="text-center py-10 text-sm text-red-600">{(dashErr as Error).message}</div>
      )}

      {tab === "dashboard" && dash && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
            <StatCard label="Total Income" value={fmt(dash.totalIncome)} tone="good" icon={<TrendingUp className="h-4 w-4 text-emerald-600" />} />
            <StatCard label="Total Expenses" value={fmt(dash.totalExpenses)} tone="bad" icon={<TrendingDown className="h-4 w-4 text-red-500" />} />
            <StatCard
              label="Net Profit / Loss"
              value={fmt(dash.netProfit)}
              tone={dash.netProfit >= 0 ? "good" : "bad"}
              hint={dash.previous ? `Prev: ${fmt(dash.previous.netProfit)}` : undefined}
            />
            <StatCard label="Opening Cash & Bank" value={fmt(dash.openingBalance)} tone="blue" icon={<Wallet className="h-4 w-4 text-blue-500" />} />
            <StatCard label="Closing Cash & Bank" value={fmt(dash.closingBalance)} tone="blue" icon={<Landmark className="h-4 w-4 text-blue-500" />} />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatCard label="Cash Received" value={fmt(dash.cashReceived)} icon={<ArrowDownLeft className="h-4 w-4 text-emerald-600" />} />
            <StatCard label="Bank Received" value={fmt(dash.bankReceived)} icon={<ArrowDownLeft className="h-4 w-4 text-blue-600" />} />
            <StatCard label="Cash Payments" value={fmt(dash.cashPayments)} icon={<ArrowUpRight className="h-4 w-4 text-red-500" />} />
            <StatCard label="Bank Payments" value={fmt(dash.bankPayments)} icon={<ArrowUpRight className="h-4 w-4 text-orange-500" />} />
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <Card className="border-gray-200 shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-base text-gray-800">Income vs Expenses</CardTitle>
              </CardHeader>
              <CardContent>
                <BarChart series={dash.monthlySeries} />
              </CardContent>
            </Card>
            <Card className="border-gray-200 shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-base text-gray-800">Category Breakdown</CardTitle>
              </CardHeader>
              <CardContent className="grid sm:grid-cols-2 gap-6">
                <div>
                  <p className="text-xs font-semibold text-emerald-700 mb-3 uppercase tracking-wide">Income</p>
                  <CategoryList rows={dash.incomeByCategory} tone="income" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-red-600 mb-3 uppercase tracking-wide">Expenses</p>
                  <CategoryList rows={dash.expenseByCategory} tone="expense" />
                </div>
              </CardContent>
            </Card>
          </div>

          <p className="text-xs text-gray-400">
            {dash.transactionCount} ledger line{dash.transactionCount === 1 ? "" : "s"} · GST excluded · Cash↔Bank transfers excluded · CPF employer only as expense
          </p>
        </div>
      )}

      {(tab === "transactions" || tab === "income" || tab === "expenses") && (
        <div className="space-y-4">
          {tab === "transactions" && (
            <div className="flex flex-wrap gap-3 items-end p-3 bg-white border border-gray-200 rounded-lg">
              <div className="space-y-1">
                <Label className="text-xs text-gray-500">Type</Label>
                <Select value={typeFilter} onValueChange={setTypeFilter}>
                  <SelectTrigger className="h-8 w-32 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All</SelectItem>
                    <SelectItem value="income">Income</SelectItem>
                    <SelectItem value="expense">Expenses</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-gray-500">Category</Label>
                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger className="h-8 w-48 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All</SelectItem>
                    {(txnData?.filters.categories || []).map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-gray-500">Payment Method</Label>
                <Select value={methodFilter} onValueChange={setMethodFilter}>
                  <SelectTrigger className="h-8 w-36 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All</SelectItem>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="bank">Bank</SelectItem>
                    <SelectItem value="accrual">Accrual</SelectItem>
                    <SelectItem value="mixed">Mixed</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-gray-500">Source</Label>
                <Select value={sourceFilter} onValueChange={setSourceFilter}>
                  <SelectTrigger className="h-8 w-44 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All</SelectItem>
                    {(txnData?.filters.sources || []).map((s) => (
                      <SelectItem key={s} value={s}>{s}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 flex-1 min-w-[160px]">
                <Label className="text-xs text-gray-500">Search</Label>
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Ref, party, description…" className="h-8 text-sm" />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8"
                disabled={!txnData?.transactions.length}
                onClick={() => exportTransactions(txnData!.transactions, `Income_Expenses_${from}_${to}.csv`)}
              >
                <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" /> Excel
              </Button>
            </div>
          )}

          {txnLoading && <div className="text-center py-12 text-sm text-gray-400"><Loader2 className="h-4 w-4 animate-spin inline mr-2" />Loading…</div>}
          {!txnLoading && (
            <TxnTable
              rows={
                tab === "income"
                  ? (txnData?.transactions || []).filter((t) => t.transactionType === "income")
                  : tab === "expenses"
                    ? (txnData?.transactions || []).filter((t) => t.transactionType === "expense")
                    : (txnData?.transactions || [])
              }
              showIncome={tab !== "expenses"}
              showExpense={tab !== "income"}
            />
          )}

          {(tab === "income" || tab === "expenses") && dash && (
            <Card className="border-gray-200 shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  {tab === "income" ? "Income by Chart of Accounts" : "Expenses by Chart of Accounts"}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-xs text-gray-500 uppercase">
                        <th className="text-left py-2 px-2">Code</th>
                        <th className="text-left py-2 px-2">Account</th>
                        <th className="text-left py-2 px-2">Category</th>
                        <th className="text-right py-2 px-2">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(tab === "income" ? dash.incomeAccounts : dash.expenseAccounts).map((a) => (
                        <tr key={a.code} className="border-b border-gray-50">
                          <td className="py-2 px-2 font-mono text-xs text-gray-500">{a.code}</td>
                          <td className="py-2 px-2">{a.name}</td>
                          <td className="py-2 px-2 text-gray-500">{a.category}</td>
                          <td className="py-2 px-2 text-right font-mono text-gray-900">{fmt(a.amount)}</td>
                        </tr>
                      ))}
                      {(tab === "income" ? dash.incomeAccounts : dash.expenseAccounts).length === 0 && (
                        <tr><td colSpan={4} className="text-center py-8 text-gray-400">No accounts in this period.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {tab === "monthly" && dash && (
        <div className="space-y-4">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <div>
              <Label className="text-xs text-gray-500">Reports</Label>
              <p className="text-[11px] text-gray-400 mt-0.5">Uses selected date range · {from} → {to}</p>
            </div>
            <ReportsMenu />
          </div>

          <Card className="border-gray-200 shadow-sm overflow-hidden">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Monthly Financial Summary</CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
                  <tr>
                    <th className="text-left px-4 py-2.5">Month</th>
                    <th className="text-right px-4 py-2.5">Income</th>
                    <th className="text-right px-4 py-2.5">Expenses</th>
                    <th className="text-right px-4 py-2.5">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {dash.monthlySeries.length === 0 && (
                    <tr><td colSpan={4} className="text-center py-10 text-gray-400">No monthly data.</td></tr>
                  )}
                  {dash.monthlySeries.map((m) => (
                    <tr key={m.month} className="border-t border-gray-100">
                      <td className="px-4 py-2.5 font-medium">{monthLabel(m.month)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-gray-900">{fmt(m.income)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-gray-900">{fmt(m.expense)}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold text-gray-900">{fmt(m.net)}</td>
                    </tr>
                  ))}
                </tbody>
                {dash.monthlySeries.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-gray-200 bg-gray-50 font-semibold">
                      <td className="px-4 py-2.5">Period Total</td>
                      <td className="px-4 py-2.5 text-right font-mono text-gray-900">{fmt(dash.totalIncome)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-gray-900">{fmt(dash.totalExpenses)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-gray-900">{fmt(dash.netProfit)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </CardContent>
          </Card>

          {dash.previous && (
            <Card className="border-gray-200 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Previous Period Comparison</CardTitle></CardHeader>
              <CardContent className="grid sm:grid-cols-3 gap-3 text-sm">
                <div><p className="text-xs text-gray-500">Prev Income</p><p className="font-mono font-semibold">{fmt(dash.previous.totalIncome)}</p></div>
                <div><p className="text-xs text-gray-500">Prev Expenses</p><p className="font-mono font-semibold">{fmt(dash.previous.totalExpenses)}</p></div>
                <div><p className="text-xs text-gray-500">Prev Net</p><p className="font-mono font-semibold">{fmt(dash.previous.netProfit)}</p></div>
              </CardContent>
            </Card>
          )}

          <div className="grid md:grid-cols-2 gap-4">
            <Card className="border-gray-200 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Income Categories</CardTitle></CardHeader>
              <CardContent><CategoryList rows={dash.incomeByCategory} tone="income" /></CardContent>
            </Card>
            <Card className="border-gray-200 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Expense Categories</CardTitle></CardHeader>
              <CardContent><CategoryList rows={dash.expenseByCategory} tone="expense" /></CardContent>
            </Card>
          </div>

          <Card className="border-gray-200 shadow-sm">
            <CardHeader className="pb-2"><CardTitle className="text-base">Cash vs Bank (ledger payment method)</CardTitle></CardHeader>
            <CardContent className="grid sm:grid-cols-3 gap-3 text-sm">
              <div>
                <p className="text-xs text-gray-500 mb-1">Income</p>
                <p className="text-xs text-gray-600">Cash <span className="font-mono font-semibold text-gray-900">{fmt(dash.paymentBreakdown?.cashIncome || 0)}</span></p>
                <p className="text-xs text-gray-600">Bank <span className="font-mono font-semibold text-gray-900">{fmt(dash.paymentBreakdown?.bankIncome || 0)}</span></p>
                <p className="text-xs text-gray-600">Accrual/Mixed <span className="font-mono font-semibold text-gray-900">{fmt(dash.paymentBreakdown?.accrualIncome || 0)}</span></p>
              </div>
              <div>
                <p className="text-xs text-gray-500 mb-1">Expenses</p>
                <p className="text-xs text-gray-600">Cash <span className="font-mono font-semibold text-gray-900">{fmt(dash.paymentBreakdown?.cashExpense || 0)}</span></p>
                <p className="text-xs text-gray-600">Bank <span className="font-mono font-semibold text-gray-900">{fmt(dash.paymentBreakdown?.bankExpense || 0)}</span></p>
                <p className="text-xs text-gray-600">Accrual/Mixed <span className="font-mono font-semibold text-gray-900">{fmt(dash.paymentBreakdown?.accrualExpense || 0)}</span></p>
              </div>
              <div>
                <p className="text-xs text-gray-500 mb-1">Cash & Bank movements</p>
                <p className="text-xs text-gray-600">Received <span className="font-mono font-semibold">{fmt(dash.cashReceived + dash.bankReceived)}</span></p>
                <p className="text-xs text-gray-600">Paid <span className="font-mono font-semibold">{fmt(dash.cashPayments + dash.bankPayments)}</span></p>
              </div>
            </CardContent>
          </Card>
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
    return <div className="text-center py-14 text-sm text-gray-400 border border-dashed rounded-lg">No transactions in this period.</div>;
  }
  return (
    <div className="bg-white border border-gray-200 rounded-lg shadow-sm overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-[11px] text-gray-500 uppercase tracking-wide">
            <tr>
              <th className="text-left px-3 py-2.5">Date</th>
              <th className="text-left px-3 py-2.5">Reference</th>
              <th className="text-left px-3 py-2.5">Description</th>
              <th className="text-left px-3 py-2.5">Source</th>
              <th className="text-left px-3 py-2.5">Party</th>
              <th className="text-left px-3 py-2.5">Category</th>
              <th className="text-left px-3 py-2.5">Type</th>
              <th className="text-left px-3 py-2.5">Method</th>
              <th className="text-left px-3 py-2.5">Account</th>
              {showIncome && <th className="text-right px-3 py-2.5">Income</th>}
              {showExpense && <th className="text-right px-3 py-2.5">Expense</th>}
              <th className="text-right px-3 py-2.5">Net</th>
              <th className="text-left px-3 py-2.5">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} className="border-t border-gray-100 hover:bg-gray-50/60">
                <td className="px-3 py-2 whitespace-nowrap text-gray-600">{t.entryDate}</td>
                <td className="px-3 py-2 font-mono text-xs text-gray-700">{t.reference}</td>
                <td className="px-3 py-2 max-w-[220px] truncate text-gray-700" title={t.description}>{t.description || "—"}</td>
                <td className="px-3 py-2 text-xs text-gray-500">{t.sourceModule}</td>
                <td className="px-3 py-2 text-xs text-gray-600">{cleanParty(t.party)}</td>
                <td className="px-3 py-2 text-xs">{t.category}</td>
                <td className="px-3 py-2">
                  <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-gray-100 text-gray-700">
                    {t.transactionType}
                  </span>
                </td>
                <td className="px-3 py-2 text-xs capitalize text-gray-500">{t.paymentMethod}</td>
                <td className="px-3 py-2 text-xs font-mono text-gray-500">{t.accountCode}</td>
                {showIncome && <td className="px-3 py-2 text-right font-mono text-gray-900">{t.incomeAmount ? fmtNum(Math.abs(t.incomeAmount)) : "—"}</td>}
                {showExpense && <td className="px-3 py-2 text-right font-mono text-gray-900">{t.expenseAmount ? fmtNum(Math.abs(t.expenseAmount)) : "—"}</td>}
                <td className="px-3 py-2 text-right font-mono text-gray-900">{fmtNum(Math.abs(t.netAmount))}</td>
                <td className="px-3 py-2 text-xs capitalize text-gray-500">{t.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
