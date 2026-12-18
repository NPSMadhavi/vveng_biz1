import { useEffect, useMemo, useState, type CSSProperties, type MouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  useListInvoices, getListInvoicesQueryKey,
  useListPurchaseOrders, getListPurchaseOrdersQueryKey,
  useListQuotations, getListQuotationsQueryKey,
  useListDeliveryOrders, getListDeliveryOrdersQueryKey,
} from "@workspace/api-client-react";
import { Link } from "wouter";
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  ArrowUpRight,
  ArrowDownRight,
  FileText,
  Receipt,
  ShoppingCart,
  CreditCard,
  Package,
  RotateCcw,
  AlertCircle,
  Clock,
  ArrowRight,
  ChevronDown,
  FileSpreadsheet,
  Truck,
  Check,
  Wallet,
  HandCoins,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { fmtDate } from "@/lib/utils";
import { DateRangeFilter } from "@/components/date-range-filter";
import { CloseFyStartNextWizard, usePeriodReadOnly } from "@/components/financial-year-controls";
import {
  useDateRangeOptional,
  type FinancialYearSummary,
} from "@/contexts/date-range-context";
import { fmtRangeLabel, inRange, rangeForPreset, type PeriodPreset } from "@/lib/date-range";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const DASHBOARD_REFRESH = {
  staleTime: 0,
  refetchOnMount: "always" as const,
  refetchOnWindowFocus: true,
  refetchInterval: 15_000,
  refetchIntervalInBackground: false,
};

async function fetchJsonList(path: string): Promise<any[]> {
  const res = await fetch(path, { credentials: "include" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({} as { error?: string }));
    const msg =
      typeof body?.error === "string" && body.error.trim()
        ? body.error
        : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return res.json() as Promise<any[]>;
}

const money = (v: number) =>
  new Intl.NumberFormat("en-SG", {
    style: "currency",
    currency: "SGD",
    maximumFractionDigits: 0,
  }).format(v || 0);

const moneyExact = (v: number) =>
  new Intl.NumberFormat("en-SG", {
    style: "currency",
    currency: "SGD",
    minimumFractionDigits: 2,
  }).format(v || 0);

function invoiceBalance(inv: { totalAmount?: string | number; paidAmount?: string | number; balance?: string | number }) {
  if (inv.balance != null && inv.balance !== "") {
    return Math.max(0, parseFloat(String(inv.balance)) || 0);
  }
  const total = parseFloat(String(inv.totalAmount)) || 0;
  const paid = parseFloat(String(inv.paidAmount)) || 0;
  return Math.max(0, total - paid);
}

function isOpenReceivable(status: string | null | undefined) {
  return !["paid", "void", "cancelled", "draft"].includes(String(status || ""));
}

function vendorOutstanding(vi: { totalAmount?: string | number; paidAmount?: string | number; status?: string }) {
  if (vi.status === "paid") return 0;
  const total = parseFloat(String(vi.totalAmount)) || 0;
  const paid = parseFloat(String(vi.paidAmount)) || 0;
  return Math.max(0, total - paid);
}

function formatAxisTick(v: number) {
  if (v <= 0) return "0";
  if (v >= 1_000_000) {
    const m = v / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (v >= 1000) {
    const k = v / 1000;
    return `${Number.isInteger(k) ? k : Math.round(k * 10) / 10}k`;
  }
  return String(Math.round(v));
}

function niceChartMax(rawMax: number) {
  if (rawMax <= 0) return 160;
  const padded = rawMax * 1.15;
  const mag = Math.pow(10, Math.floor(Math.log10(padded)));
  const norm = padded / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 4 ? 4 : norm <= 5 ? 5 : 8;
  return nice * mag;
}

type ChartSeriesFocus = "both" | "income" | "expense";

function tipMoney(v: number) {
  return `$${new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Math.round(v || 0))}`;
}

function monthShortLabel(d: Date) {
  return d.toLocaleDateString("en-US", { month: "short" });
}

/** Build a smooth Catmull-Rom → cubic Bezier path through points. */
function smoothLinePath(points: Array<{ x: number; y: number }>) {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

function AreaChart({
  incomeValues,
  expenseValues,
  labels,
  tipLabels,
  focus = "both",
}: {
  incomeValues: number[];
  expenseValues: number[];
  labels: string[];
  tipLabels?: string[];
  focus?: ChartSeriesFocus;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const padL = 44;
  const padR = 20;
  const padT = 24;
  const padB = 36;
  const width = 640;
  const height = 292;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const baselineY = padT + plotH;
  const n = Math.max(incomeValues.length, expenseValues.length, labels.length, 1);
  const incomeDimmed = focus === "expense";
  const expenseDimmed = focus === "income";
  const showIncome = focus !== "expense";
  const showExpense = focus !== "income";
  const rawMax = Math.max(...incomeValues, ...expenseValues, 0);
  const maxVal = niceChartMax(rawMax);
  const ticks = [0, 1, 2, 3, 4].map((i) => (maxVal * (4 - i)) / 4);

  const points = Array.from({ length: n }, (_, i) => {
    const x = n === 1 ? padL + plotW / 2 : padL + (i / (n - 1)) * plotW;
    const income = Math.max(0, incomeValues[i] ?? 0);
    const expense = Math.max(0, expenseValues[i] ?? 0);
    return {
      i,
      label: labels[i] ?? "",
      tipLabel: tipLabels?.[i] || labels[i] || "",
      income,
      expense,
      x,
      incomeY: baselineY - (income / maxVal) * plotH,
      expenseY: baselineY - (expense / maxVal) * plotH,
    };
  });

  const incomePts = points.map((p) => ({ x: p.x, y: p.incomeY }));
  const expensePts = points.map((p) => ({ x: p.x, y: p.expenseY }));
  const incomeLine = smoothLinePath(incomePts);
  const expenseLine = smoothLinePath(expensePts);
  const incomeArea =
    incomeLine
      ? `${incomeLine} L ${points[points.length - 1].x} ${baselineY} L ${points[0].x} ${baselineY} Z`
      : "";
  const expenseArea =
    expenseLine
      ? `${expenseLine} L ${points[points.length - 1].x} ${baselineY} L ${points[0].x} ${baselineY} Z`
      : "";

  const tipW = 168;
  const tipH = 108;
  const active = hoverIdx != null ? points[hoverIdx] : null;
  const tipX = active
    ? Math.min(Math.max(active.x - tipW / 2, padL), width - padR - tipW)
    : padL;
  const tipY = active
    ? Math.max(padT + 4, Math.min(active.incomeY, active.expenseY) - tipH - 14)
    : padT;
  const netAtPoint = active ? active.income - active.expense : 0;

  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * width;
    if (x < padL || x > width - padR) {
      setHoverIdx(null);
      return;
    }
    let best = 0;
    let bestDist = Infinity;
    for (const p of points) {
      const d = Math.abs(p.x - x);
      if (d < bestDist) {
        bestDist = d;
        best = p.i;
      }
    }
    setHoverIdx(best);
  };

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-full min-h-[280px] w-full cursor-crosshair"
      preserveAspectRatio="xMidYMin meet"
      role="img"
      aria-label="Income vs expense area chart"
      onMouseMove={onMove}
      onMouseLeave={() => setHoverIdx(null)}
    >
      <defs>
        <linearGradient id="dashIncomeArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.45" />
          <stop offset="55%" stopColor="#93C5FD" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#DBEAFE" stopOpacity="0.02" />
        </linearGradient>
        <linearGradient id="dashExpenseArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1E3A8A" stopOpacity="0.42" />
          <stop offset="55%" stopColor="#274690" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0.02" />
        </linearGradient>
        <filter id="dashTipSoft" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="8" stdDeviation="6" floodColor="#0B1630" floodOpacity="0.22" />
        </filter>
      </defs>

      {ticks.map((tick, i) => {
        const y = padT + (i / 4) * plotH;
        return (
          <g key={`tick-${i}`}>
            <line
              x1={padL}
              y1={y}
              x2={width - padR}
              y2={y}
              stroke="#E2E8F0"
              strokeWidth={1}
              strokeDasharray={i === 4 ? undefined : "3 5"}
            />
            <text
              x={padL - 8}
              y={y + 3.5}
              textAnchor="end"
              fill="#94A3B8"
              fontSize="10.5"
              fontFamily="ui-sans-serif, system-ui, sans-serif"
              fontWeight="500"
            >
              ${formatAxisTick(tick)}
            </text>
          </g>
        );
      })}

      {showExpense && expenseArea ? (
        <path d={expenseArea} fill="url(#dashExpenseArea)" opacity={expenseDimmed ? 0.2 : 1} />
      ) : null}
      {showIncome && incomeArea ? (
        <path d={incomeArea} fill="url(#dashIncomeArea)" opacity={incomeDimmed ? 0.2 : 1} />
      ) : null}

      {showExpense && expenseLine ? (
        <path
          d={expenseLine}
          fill="none"
          stroke="#1E3A8A"
          strokeWidth={2.6}
          strokeLinejoin="round"
          strokeLinecap="round"
          opacity={expenseDimmed ? 0.25 : 1}
        />
      ) : null}
      {showIncome && incomeLine ? (
        <path
          d={incomeLine}
          fill="none"
          stroke="#60A5FA"
          strokeWidth={2.6}
          strokeLinejoin="round"
          strokeLinecap="round"
          opacity={incomeDimmed ? 0.25 : 1}
        />
      ) : null}

      {points.map((p) => (
        <g key={`x-${p.i}`}>
          <rect x={p.x - 2.5} y={baselineY + 4} width="5" height="5" rx="1" fill="#CBD5E1" />
          <text
            x={p.x}
            y={height - 8}
            fill={hoverIdx === p.i ? "#1E3A8A" : "#94A3B8"}
            fontSize="10.5"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
            fontWeight={hoverIdx === p.i ? "700" : "500"}
            textAnchor="middle"
          >
            {p.label}
          </text>
        </g>
      ))}

      {/* Legend */}
      <g transform={`translate(${padL}, 8)`}>
        <rect width="148" height="22" rx="11" fill="#FFFFFF" stroke="#E8EEF5" />
        <circle cx="14" cy="11" r="3.5" fill="#60A5FA" />
        <text x="22" y="14.5" fill="#64748B" fontSize="10" fontWeight="600">Income</text>
        <circle cx="78" cy="11" r="3.5" fill="#1E3A8A" />
        <text x="86" y="14.5" fill="#64748B" fontSize="10" fontWeight="600">Expense</text>
      </g>

      {active ? (
        <g pointerEvents="none">
          <line
            x1={active.x}
            y1={padT}
            x2={active.x}
            y2={baselineY}
            stroke="#94A3B8"
            strokeWidth={1.2}
            strokeDasharray="3 4"
          />
          {showExpense ? (
            <circle cx={active.x} cy={active.expenseY} r="5" fill="#FFFFFF" stroke="#1E3A8A" strokeWidth="2.5" />
          ) : null}
          {showIncome ? (
            <circle cx={active.x} cy={active.incomeY} r="5" fill="#FFFFFF" stroke="#60A5FA" strokeWidth="2.5" />
          ) : null}

          <g filter="url(#dashTipSoft)">
            <rect x={tipX} y={tipY} width={tipW} height={tipH} rx="14" fill="#FFFFFF" stroke="#E8EEF5" />
            <text x={tipX + 14} y={tipY + 22} fill="#0F172A" fontSize="12" fontWeight="700">
              {active.tipLabel}
            </text>
            <circle cx={tipX + 18} cy={tipY + 42} r="3.5" fill="#60A5FA" />
            <text x={tipX + 28} y={tipY + 45} fill="#64748B" fontSize="11">Income</text>
            <text x={tipX + tipW - 14} y={tipY + 45} fill="#0F172A" fontSize="12" fontWeight="700" textAnchor="end">
              {tipMoney(active.income)}
            </text>
            <circle cx={tipX + 18} cy={tipY + 64} r="3.5" fill="#1E3A8A" />
            <text x={tipX + 28} y={tipY + 67} fill="#64748B" fontSize="11">Expense</text>
            <text x={tipX + tipW - 14} y={tipY + 67} fill="#0F172A" fontSize="12" fontWeight="700" textAnchor="end">
              {tipMoney(active.expense)}
            </text>
            <circle cx={tipX + 18} cy={tipY + 86} r="3.5" fill="#94A3B8" />
            <text x={tipX + 28} y={tipY + 89} fill="#64748B" fontSize="11">Net</text>
            <text
              x={tipX + tipW - 14}
              y={tipY + 89}
              fill={netAtPoint >= 0 ? "#16A34A" : "#DC2626"}
              fontSize="12"
              fontWeight="700"
              textAnchor="end"
            >
              {tipMoney(netAtPoint)}
            </text>
          </g>
        </g>
      ) : null}
    </svg>
  );
}

export default function Dashboard() {
  const { user, hasModuleAccess, selectedCompany } = useAuth();
  const { readOnly: fyReadOnly } = usePeriodReadOnly();
  const companyId = selectedCompany?.id ?? null;
  // Generated User schema exposes username; some sessions may also carry fullName.
  const userName =
    String((user as { fullName?: string | null } | null)?.fullName || user?.username || "there").trim() ||
    "there";

  const {
    periodPreset,
    rangeFrom,
    rangeTo,
    rangeFromStr,
    rangeToStr,
    applyDateRange,
    applyThisYear,
    applyFinancialYear,
    reconcileAgainstFinancialYears,
  } = useDateRangeOptional();
  const [fyRolloverRequest, setFyRolloverRequest] = useState<{ from: string; to: string } | null>(null);
  const [selectedCard, setSelectedCard] = useState("Total Income");
  const [chartFocus, setChartFocus] = useState<ChartSeriesFocus>("both");
  const cardHighlightStyle: CSSProperties = {
    background: "linear-gradient(135deg, #2F4FC4 0%, #2B7BE8 100%)",
  };

  const chartPeriodOptions: { id: PeriodPreset; label: string }[] = [
    { id: "this-month", label: "Monthly" },
    { id: "this-quarter", label: "Quarterly" },
    { id: "this-year", label: "Yearly" },
  ];
  const chartPeriodLabel =
    chartPeriodOptions.find((p) => p.id === periodPreset)?.label
    ?? (periodPreset === "last-month" ? "Monthly" : "Yearly");
  const periodLabel = fmtRangeLabel(rangeFrom, rangeTo);

  const applyChartPeriod = (preset: PeriodPreset) => {
    const { from, to } = rangeForPreset(preset, rangeFrom, rangeTo);
    applyDateRange(preset, from, to);
  };

  const fyQuery = useQuery({
    queryKey: ["financial-years", companyId],
    ...DASHBOARD_REFRESH,
    enabled: !!companyId,
    queryFn: async () => {
      const res = await fetch("/api/financial-years", { credentials: "include" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(
          typeof body?.error === "string" && body.error.trim()
            ? body.error
            : `Financial years request failed (${res.status})`,
        );
      }
      return res.json() as Promise<{
        years: FinancialYearSummary[];
        active: FinancialYearSummary | null;
      }>;
    },
    retry: false,
  });

  const activeFy = fyQuery.data?.active?.status === "active" ? fyQuery.data.active : null;
  const selectedFy = (fyQuery.data?.years || []).find(
    (year) => !!year.id && year.startDate >= rangeFromStr && year.startDate <= rangeToStr,
  );
  const openingQuery = useQuery({
    queryKey: ["fy-opening-summary", companyId, selectedFy?.id ?? null],
    ...DASHBOARD_REFRESH,
    enabled: !!companyId && !!selectedFy?.id,
    queryFn: async () => {
      const res = await fetch(`/api/financial-years/${selectedFy!.id}/opening-summary`, { credentials: "include" });
      if (!res.ok) return { receivables: 0, payables: 0, generated: false };
      return res.json() as Promise<{ receivables: number; payables: number; generated: boolean }>;
    },
  });
  const carriedReceivable = Number(openingQuery.data?.receivables) || 0;
  const carriedPayable = Number(openingQuery.data?.payables) || 0;

  useEffect(() => {
    if (!fyQuery.data?.years) return;
    reconcileAgainstFinancialYears(fyQuery.data.years, fyQuery.data.active ?? null);
  }, [fyQuery.data, reconcileAgainstFinancialYears]);

  const country = String(selectedCompany?.country || "").toLowerCase();
  const isSingapore = country === "singapore" || country === "sg";
  const invoicesEnabled = hasModuleAccess("invoices") && !!companyId;
  const purchaseOrdersEnabled = hasModuleAccess("purchase_orders") && !!companyId;
  const quotationsEnabled = hasModuleAccess("quotations") && !!companyId;
  const deliveryOrdersEnabled = hasModuleAccess("delivery_orders") && !!companyId;
  // Include Income & Expenses (accounting_pl) so dashboard still loads when those modules drive the books.
  const expensesEnabled =
    !!companyId && (hasModuleAccess("accounting_expenses") || hasModuleAccess("accounting_pl"));
  const incomeEnabled =
    !!companyId && (hasModuleAccess("accounting_income") || hasModuleAccess("accounting_pl"));
  const ieEnabled =
    !!companyId &&
    isSingapore &&
    (hasModuleAccess("accounting_pl") ||
      hasModuleAccess("accounting_income") ||
      hasModuleAccess("accounting_expenses"));
  const vendorInvoicesEnabled = hasModuleAccess("vendor_invoices") && !!companyId;
  const purchaseQuotationsEnabled = hasModuleAccess("purchase_quotations") && !!companyId;
  const stockEnabled = hasModuleAccess("stock_items") && !!companyId;

  const { data: invoices = [] } = useListInvoices({
    query: {
      queryKey: [...getListInvoicesQueryKey(), companyId],
      ...DASHBOARD_REFRESH,
      enabled: invoicesEnabled,
    },
  });
  const { data: purchaseOrders = [] } = useListPurchaseOrders({
    query: {
      queryKey: [...getListPurchaseOrdersQueryKey(), companyId],
      ...DASHBOARD_REFRESH,
      enabled: purchaseOrdersEnabled,
    },
  });
  const { data: quotations = [] } = useListQuotations({
    query: {
      queryKey: [...getListQuotationsQueryKey(), companyId],
      ...DASHBOARD_REFRESH,
      enabled: quotationsEnabled,
    },
  });
  const { data: deliveryOrders = [] } = useListDeliveryOrders({
    query: {
      queryKey: [...getListDeliveryOrdersQueryKey(), companyId],
      ...DASHBOARD_REFRESH,
      enabled: deliveryOrdersEnabled,
    },
  });

  const expensesQuery = useQuery({
    queryKey: ["dashboard-expenses", companyId],
    ...DASHBOARD_REFRESH,
    enabled: expensesEnabled,
    queryFn: () => fetchJsonList("/api/expenses"),
    retry: false,
    refetchOnMount: "always",
  });
  const incomeQuery = useQuery({
    queryKey: ["dashboard-income", companyId],
    ...DASHBOARD_REFRESH,
    enabled: incomeEnabled,
    queryFn: () => fetchJsonList("/api/income"),
    retry: false,
    refetchOnMount: "always",
  });
  const ieDashQuery = useQuery({
    queryKey: ["dashboard-income-expenses", companyId, rangeFromStr, rangeToStr],
    ...DASHBOARD_REFRESH,
    enabled: ieEnabled,
    queryFn: async () => {
      const qs = new URLSearchParams({ from: rangeFromStr, to: rangeToStr });
      const res = await fetch(`/api/income-expenses/dashboard?${qs}`, { credentials: "include" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(
          typeof body?.error === "string" && body.error.trim()
            ? body.error
            : `Income & Expenses request failed (${res.status})`,
        );
      }
      return res.json() as Promise<{
        totalIncome: number;
        totalExpenses: number;
        netProfit: number;
        monthlySeries?: Array<{ month: string; income: number; expense: number; net: number }>;
      }>;
    },
    retry: false,
    refetchOnMount: "always",
    staleTime: 0,
  });
  const stockQuery = useQuery({
    queryKey: ["stock-items-dashboard", companyId],
    ...DASHBOARD_REFRESH,
    enabled: stockEnabled,
    queryFn: () => fetchJsonList("/api/stock-items"),
    retry: false,
  });
  const vendorInvoicesQuery = useQuery({
    queryKey: ["dashboard-vendor-invoices", companyId],
    ...DASHBOARD_REFRESH,
    enabled: vendorInvoicesEnabled,
    queryFn: () => fetchJsonList("/api/vendor-invoices"),
    retry: false,
  });
  const purchaseQuotationsQuery = useQuery({
    queryKey: ["dashboard-purchase-quotations", companyId],
    ...DASHBOARD_REFRESH,
    enabled: purchaseQuotationsEnabled,
    queryFn: () => fetchJsonList("/api/purchase-quotations"),
    retry: false,
  });

  // The cards show 0.00 until these first load; marked busy so the assistant waits for them.
  const cardsLoading = expensesQuery.isLoading || incomeQuery.isLoading || ieDashQuery.isLoading
    || stockQuery.isLoading || vendorInvoicesQuery.isLoading;
  const expenses = expensesQuery.data ?? [];
  const incomeRecords = incomeQuery.data ?? [];
  const ieDash = ieDashQuery.data ?? null;
  const stockItems = stockQuery.data ?? [];
  const vendorInvoices = vendorInvoicesQuery.data ?? [];

  const metrics = useMemo(() => {
    const invList = (invoices as any[]) || [];
    const expList = (expenses as any[]) || [];
    const incomeList = (incomeRecords as any[]) || [];
    const poList = (purchaseOrders as any[]) || [];
    const viList = (vendorInvoices as any[]) || [];

    const monthInvoices = invList.filter((i) =>
      inRange(i.issueDate || i.createdAt, new Date(rangeFrom), new Date(rangeTo)),
    );
    const monthExpenses = expList.filter((e) =>
      inRange(e.expenseDate || e.createdAt, new Date(rangeFrom), new Date(rangeTo)),
    );
    const monthVendorInvoices = viList.filter((vi) =>
      inRange(vi.piDate || vi.createdAt, new Date(rangeFrom), new Date(rangeTo)),
    );
    const monthIncomeExtra = incomeList.filter((r) =>
      inRange(r.incomeDate || r.createdAt, new Date(rangeFrom), new Date(rangeTo)),
    );
    const monthPurchaseOrders = poList.filter((po) =>
      inRange(po.issueDate || po.createdAt, new Date(rangeFrom), new Date(rangeTo)),
    );

    const incomeRecordAmount = (r: any) =>
      parseFloat(String(r.amount ?? r.totalAmount ?? 0)) || 0;
    const expenseRecordAmount = (e: any) =>
      parseFloat(String(e.amount ?? e.totalAmount ?? 0)) || 0;

    const invoiceIncome = monthInvoices
      .filter((i) => i.status !== "void" && i.status !== "cancelled" && i.status !== "draft")
      .reduce((s, i) => s + (parseFloat(i.totalAmount) || 0), 0);
    const otherIncome = monthIncomeExtra
      .filter((r) => String(r.status || "").toLowerCase() !== "void")
      .reduce((s, r) => s + incomeRecordAmount(r), 0);
    const documentIncome = invoiceIncome + otherIncome;

    const documentExpenses =
      monthExpenses
        .filter((e) => String(e.status || "").toLowerCase() !== "void")
        .reduce((s, e) => s + expenseRecordAmount(e), 0)
      + monthVendorInvoices
        .filter((vi) => vi.status !== "void" && vi.status !== "cancelled" && vi.status !== "draft")
        .reduce((s, vi) => s + (parseFloat(String(vi.totalAmount)) || 0), 0);

    // Prefer Income & Expenses cash/bank totals so confirmed IE entries drive the dashboard.
    // Draft income/expense rows (no JE yet) are added on top so just-saved amounts still show.
    const useIeTotals = !!ieDash;
    const draftIncome = monthIncomeExtra
      .filter((r) => String(r.status || "").toLowerCase() === "draft")
      .reduce((s, r) => s + incomeRecordAmount(r), 0);
    const draftExpenses = monthExpenses
      .filter((e) => String(e.status || "").toLowerCase() === "draft")
      .reduce((s, e) => s + expenseRecordAmount(e), 0);
    const totalIncome = useIeTotals
      ? (Number(ieDash.totalIncome) || 0) + draftIncome
      : documentIncome;
    const totalExpenses = useIeTotals
      ? (Number(ieDash.totalExpenses) || 0) + draftExpenses
      : documentExpenses;
    // Always derive Net from the same income/expense totals shown on the cards.
    const netProfit = totalIncome - totalExpenses;

    const receivable = monthInvoices
      .filter((i) => isOpenReceivable(i.status))
      .reduce((s, i) => s + invoiceBalance(i), 0);

    const overdueReceivable = monthInvoices
      .filter((i) => {
        if (!isOpenReceivable(i.status)) return false;
        const due = i.deliveryDate || i.dueDate;
        if (!due) return i.status === "overdue";
        return new Date(due) < new Date(new Date().toISOString().slice(0, 10));
      })
      .reduce((s, i) => s + invoiceBalance(i), 0);

    const payable = monthVendorInvoices
      .reduce((s, vi) => s + vendorOutstanding(vi), 0);

    // Chart series: prefer Income & Expenses monthly series; pad every calendar month in range
    const ieSeries = Array.isArray(ieDash?.monthlySeries) ? ieDash.monthlySeries : [];
    const ieByMonth = new Map(ieSeries.map((row) => [String(row.month), row]));
    const monthBuckets: Array<{ key: string; start: Date; end: Date }> = [];
    {
      const cursor = new Date(rangeFrom.getFullYear(), rangeFrom.getMonth(), 1);
      const last = new Date(rangeTo.getFullYear(), rangeTo.getMonth(), 1);
      while (cursor <= last && monthBuckets.length < 24) {
        const y = cursor.getFullYear();
        const m = cursor.getMonth();
        monthBuckets.push({
          key: `${y}-${String(m + 1).padStart(2, "0")}`,
          start: new Date(y, m, 1),
          end: new Date(y, m + 1, 0),
        });
        cursor.setMonth(cursor.getMonth() + 1);
      }
    }

    let weeks: Array<{ inc: number; exp: number; start: Date; end: Date; label?: string; tipLabel?: string }>;
    if (useIeTotals && (ieSeries.length > 0 || monthBuckets.length > 0)) {
      const buckets = monthBuckets.length > 0 ? monthBuckets : ieSeries.map((row) => {
        const [y, m] = String(row.month || "").split("-").map(Number);
        return {
          key: String(row.month),
          start: new Date(y || rangeFrom.getFullYear(), (m || 1) - 1, 1),
          end: new Date(y || rangeFrom.getFullYear(), m || 1, 0),
        };
      });
      weeks = buckets.map((b) => {
        const row = ieByMonth.get(b.key);
        return {
          inc: Number(row?.income) || 0,
          exp: Number(row?.expense) || 0,
          start: b.start,
          end: b.end,
          label: monthShortLabel(b.start),
          tipLabel: b.start.toLocaleDateString("en-US", { month: "long" }),
        };
      });
    } else if (monthBuckets.length >= 2) {
      weeks = monthBuckets.map((b) => {
        const inc =
          invList
            .filter((i) => inRange(i.issueDate || i.createdAt, b.start, b.end))
            .filter((i) => i.status !== "void" && i.status !== "cancelled" && i.status !== "draft")
            .reduce((s, i) => s + (parseFloat(i.totalAmount) || 0), 0)
          + incomeList
            .filter((r) => inRange(r.incomeDate || r.createdAt, b.start, b.end))
            .filter((r) => String(r.status || "").toLowerCase() !== "void")
            .reduce((s, r) => s + incomeRecordAmount(r), 0);
        const exp =
          expList
            .filter((e) => inRange(e.expenseDate || e.createdAt, b.start, b.end))
            .filter((e) => String(e.status || "").toLowerCase() !== "void")
            .reduce((s, e) => s + expenseRecordAmount(e), 0)
          + viList
            .filter((vi) => inRange(vi.piDate || vi.createdAt, b.start, b.end))
            .filter((vi) => vi.status !== "void" && vi.status !== "cancelled" && vi.status !== "draft")
            .reduce((s, vi) => s + (parseFloat(String(vi.totalAmount)) || 0), 0);
        return {
          inc,
          exp,
          start: b.start,
          end: b.end,
          label: monthShortLabel(b.start),
          tipLabel: b.start.toLocaleDateString("en-US", { month: "long" }),
        };
      });
    } else {
      // Short ranges: split into up to 5 buckets
      const spanMs = Math.max(rangeTo.getTime() - rangeFrom.getTime(), 24 * 60 * 60 * 1000);
      const bucketCount = 5;
      const bucketMs = spanMs / bucketCount;
      weeks = Array.from({ length: bucketCount }, (_, w) => {
        const start = new Date(rangeFrom.getTime() + w * bucketMs);
        const end = new Date(Math.min(rangeFrom.getTime() + (w + 1) * bucketMs - 1, rangeTo.getTime()));
        const inc =
          invList
            .filter((i) => inRange(i.issueDate || i.createdAt, start, end))
            .filter((i) => i.status !== "void" && i.status !== "cancelled" && i.status !== "draft")
            .reduce((s, i) => s + (parseFloat(i.totalAmount) || 0), 0)
          + incomeList
            .filter((r) => inRange(r.incomeDate || r.createdAt, start, end))
            .filter((r) => String(r.status || "").toLowerCase() !== "void")
            .reduce((s, r) => s + incomeRecordAmount(r), 0);
        const exp =
          expList
            .filter((e) => inRange(e.expenseDate || e.createdAt, start, end))
            .filter((e) => String(e.status || "").toLowerCase() !== "void")
            .reduce((s, e) => s + expenseRecordAmount(e), 0)
          + viList
            .filter((vi) => inRange(vi.piDate || vi.createdAt, start, end))
            .filter((vi) => vi.status !== "void" && vi.status !== "cancelled" && vi.status !== "draft")
            .reduce((s, vi) => s + (parseFloat(String(vi.totalAmount)) || 0), 0);
        return {
          inc,
          exp,
          start,
          end,
          label: start.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }),
          tipLabel: start.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }),
        };
      });
    }

    const sales = invoiceIncome;
    const services = otherIncome;
    const discounts = monthInvoices.reduce((s, i) => s + (parseFloat(i.discountAmount) || 0), 0);
    const categoryTotal = sales + services + discounts || 1;
    const incomeCategories = [
      { label: "Sales", value: money(sales), pct: `${((sales / categoryTotal) * 100).toFixed(1)}%`, color: "#1a73e8", raw: sales },
      { label: "Other Income", value: money(services), pct: `${((services / categoryTotal) * 100).toFixed(1)}%`, color: "#16a34a", raw: services },
      { label: "Discounts", value: money(discounts), pct: `${((discounts / categoryTotal) * 100).toFixed(1)}%`, color: "#f59e0b", raw: discounts },
    ].filter((c) => c.raw > 0 || categoryTotal === 1);

    // If no category data, keep India-like placeholders so donut still renders
    const cats = incomeCategories.length
      ? incomeCategories
      : [
          { label: "Sales", value: money(0), pct: "0%", color: "#1a73e8", raw: 0 },
          { label: "Other Income", value: money(0), pct: "0%", color: "#16a34a", raw: 0 },
          { label: "Discounts", value: money(0), pct: "0%", color: "#f59e0b", raw: 0 },
        ];

    let offset = 0;
    const donutSegments = cats.map((c) => {
      const pct = categoryTotal > 0 ? (c.raw / categoryTotal) * 100 : 0;
      const seg = { pct: Math.max(pct, 0), color: c.color, offset };
      offset += pct;
      return seg;
    });

    const chartLabels = weeks.map((w, i) =>
      w.label
        || (i === weeks.length - 1 ? rangeTo : w.start).toLocaleDateString("en-US", {
          month: "short",
        }),
    );
    const chartTipLabels = weeks.map((w, i) =>
      w.tipLabel
        || chartLabels[i]
        || "",
    );
    const incomeValues = weeks.map((w) => w.inc);
    const expenseValues = weeks.map((w) => w.exp);
    // Chart point Net = income − expense (same rule as card Net Profit).
    // Series sums should match card totals when IE monthly series drives both.

    const overdueCount = monthInvoices.filter((i) => {
      if (["paid", "void", "cancelled", "draft"].includes(String(i.status))) return false;
      const due = i.deliveryDate || i.dueDate;
      if (!due) return i.status === "overdue";
      return new Date(due) < new Date(new Date().toISOString().slice(0, 10));
    }).length;

    const draftCount = monthInvoices.filter((i) => i.status === "draft").length;
    const lowStock = (stockItems as any[]).filter((i) => Number(i.stockQty) <= 5).length;

    // Recent transactions mix
    const txns: {
      date: string;
      type: string;
      typeCode: string;
      typeColor: string;
      number: string;
      party: string;
      amount: string;
      status: string;
      statusColor: string;
      href: string;
      sort: number;
    }[] = [];

    for (const inv of monthInvoices.slice(0, 20)) {
      const status = String(inv.status || "draft");
      const statusColor =
        status === "paid" ? "bg-[#dcfce7] text-[#16a34a]"
        : status === "confirmed" || status === "sent" ? "bg-[#dbeafe] text-[#1a73e8]"
        : status === "overdue" ? "bg-[#fee2e2] text-[#dc2626]"
        : status === "draft" ? "bg-[#ffedd5] text-[#ea580c]"
        : "bg-[#f1f5f9] text-[#64748b]";
      txns.push({
        date: fmtDate(inv.issueDate || inv.createdAt) || "—",
        type: "Invoice",
        typeCode: "I",
        typeColor: "bg-[#dbeafe] text-[#1a73e8]",
        number: inv.invNumber,
        party: inv.customerName,
        amount: moneyExact(parseFloat(inv.totalAmount) || 0),
        status: status.charAt(0).toUpperCase() + status.slice(1),
        statusColor,
        href: `/invoices/${inv.id}`,
        sort: new Date(inv.issueDate || inv.createdAt || 0).getTime(),
      });
    }
    for (const exp of monthExpenses.slice(0, 10)) {
      txns.push({
        date: fmtDate(exp.expenseDate || exp.createdAt) || "—",
        type: "Expense",
        typeCode: "E",
        typeColor: "bg-[#fee2e2] text-[#dc2626]",
        number: exp.reference || `EXP-${exp.id}`,
        party: exp.vendorName || exp.payee || "Expense",
        amount: moneyExact(parseFloat(exp.amount ?? exp.totalAmount) || 0),
        status: String(exp.status || "Recorded").charAt(0).toUpperCase() + String(exp.status || "recorded").slice(1),
        statusColor: "bg-[#dcfce7] text-[#16a34a]",
        href: `/accounting/expenses/${exp.id}`,
        sort: new Date(exp.expenseDate || exp.createdAt || 0).getTime(),
      });
    }
    for (const po of monthPurchaseOrders.slice(0, 10)) {
      txns.push({
        date: fmtDate(po.issueDate || po.createdAt) || "—",
        type: "Purchase",
        typeCode: "P",
        typeColor: "bg-[#fee2e2] text-[#dc2626]",
        number: po.poNumber,
        party: po.vendorName,
        amount: moneyExact(parseFloat(String(po.totalAmount)) || 0),
        status: String(po.status || "draft").charAt(0).toUpperCase() + String(po.status || "draft").slice(1),
        statusColor:
          po.status === "confirmed" ? "bg-[#dcfce7] text-[#16a34a]"
          : po.status === "draft" ? "bg-[#ffedd5] text-[#ea580c]"
          : "bg-[#f1f5f9] text-[#64748b]",
        href: `/purchase-orders/${po.id}`,
        sort: new Date(po.issueDate || po.createdAt || 0).getTime(),
      });
    }
    txns.sort((a, b) => b.sort - a.sort);

    const hasSourceActivity =
      invList.length > 0 ||
      expList.length > 0 ||
      incomeList.length > 0 ||
      viList.length > 0 ||
      poList.length > 0 ||
      (useIeTotals && (totalIncome > 0 || totalExpenses > 0));
    const hasPeriodActivity =
      monthInvoices.length > 0 ||
      monthExpenses.length > 0 ||
      monthIncomeExtra.length > 0 ||
      monthVendorInvoices.length > 0 ||
      (useIeTotals && (totalIncome > 0 || totalExpenses > 0));

    return {
      totalIncome,
      totalExpenses,
      netProfit,
      receivable,
      overdueReceivable,
      payable,
      cats,
      donutSegments,
      incomeValues,
      expenseValues,
      chartLabels,
      chartTipLabels,
      overdueCount,
      overdueAmount: overdueReceivable,
      draftCount,
      lowStock,
      transactions: txns.slice(0, 5),
      hasSourceActivity,
      hasPeriodActivity,
    };
  }, [invoices, expenses, incomeRecords, purchaseOrders, vendorInvoices, stockItems, rangeFrom, rangeTo, ieDash]);

  const showEmptyPeriodBanner =
    metrics.hasSourceActivity && !metrics.hasPeriodActivity;
  const carriedForward = carriedReceivable > 0 || carriedPayable > 0;
  const rangeIsActiveYear =
    !!activeFy && rangeFromStr === activeFy.startDate && rangeToStr === activeFy.endDate;
  const summaryCards = [
    {
      title: "Total Income",
      value: money(metrics.totalIncome),
      icon: TrendingUp,
    },
    {
      title: "Total Expenses",
      value: money(metrics.totalExpenses),
      icon: TrendingDown,
    },
    {
      title: "Net Profit",
      value: money(metrics.netProfit),
      icon: DollarSign,
    },
    {
      title: "Outstanding Receivable",
      value: money(metrics.receivable + carriedReceivable),
      icon: ArrowUpRight,
    },
    {
      title: "Outstanding Payable",
      value: money(metrics.payable + carriedPayable),
      icon: ArrowDownRight,
    },
  ];

  const byLatest = (a: any, b: any) => {
    const tb = new Date(b.issueDate || b.createdAt || 0).getTime() - new Date(a.issueDate || a.createdAt || 0).getTime();
    if (tb !== 0) return tb;
    return Number(b.id || 0) - Number(a.id || 0);
  };

  const formatStatusLabel = (status: string) => {
    const value = String(status || "draft").trim().toLowerCase();
    if (!value) return "Draft";
    if (value === "converted_to_so" || value === "converted to so") return "Converted to so";
    return value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, " ");
  };

  const isPositiveStatus = (status: string) =>
    ["paid", "confirmed", "delivered", "accepted", "approved", "completed"].includes(
      String(status || "").toLowerCase(),
    );

  const statusBadgeClass = (status: string) => {
    const value = String(status || "").toLowerCase();
    if (isPositiveStatus(value)) return "bg-[#E7F8EE] text-[#16A34A]";
    if (["sent", "issued", "partial"].includes(value)) return "bg-[#E8F1FC] text-[#2563EB]";
    if (["overdue", "void", "cancelled", "rejected"].includes(value)) return "bg-[#FEE2E2] text-[#DC2626]";
    if (value.includes("converted")) return "bg-[#FFF1E6] text-[#EA580C]";
    return "bg-[#FFF1E6] text-[#EA580C]";
  };

  const statusDotClass = (status: string) => {
    const value = String(status || "").toLowerCase();
    if (isPositiveStatus(value)) return "bg-[#16A34A]";
    if (["sent", "issued", "partial"].includes(value)) return "bg-[#2563EB]";
    if (["overdue", "void", "cancelled", "rejected"].includes(value)) return "bg-[#DC2626]";
    return "bg-[#EA580C]";
  };

  const recentPurchaseQuotations = ((purchaseQuotationsQuery.data as any[]) || [])
    .slice()
    .sort(byLatest)
    .slice(0, 5)
    .map((pq) => ({
      id: pq.id,
      number: pq.pqNumber || pq.number || "—",
      party: pq.vendorName || pq.supplierName || "—",
      amount: moneyExact(parseFloat(String(pq.totalAmount ?? pq.amount ?? 0)) || 0),
      status: String(pq.status || "draft"),
      href: `/manpower/suppliers/quotations/${pq.id}`,
    }));

  const recentVendorInvoices = ((vendorInvoicesQuery.data as any[]) || [])
    .slice()
    .sort(byLatest)
    .slice(0, 5)
    .map((vi) => ({
      id: vi.id,
      number: vi.viNumber || vi.invoiceNumber || vi.number || "—",
      party: vi.vendorName || vi.supplierName || "—",
      amount: moneyExact(parseFloat(String(vi.totalAmount ?? vi.amount ?? 0)) || 0),
      status: String(vi.status || "draft"),
      href: `/manpower/suppliers/vendor-invoices/${vi.id}`,
    }));

  const recentQuotations = ((quotations as any[]) || [])
    .slice()
    .sort(byLatest)
    .slice(0, 5)
    .map((qt) => ({
      id: qt.id,
      number: qt.qtNumber || "—",
      party: qt.customerName || "—",
      amount: moneyExact(parseFloat(String(qt.totalAmount)) || 0),
      status: String(qt.status || "draft"),
      href: `/manpower/customers/quotations/${qt.id}`,
    }));

  const recentInvoices = ((invoices as any[]) || [])
    .slice()
    .sort(byLatest)
    .slice(0, 5)
    .map((inv) => ({
      id: inv.id,
      number: inv.invNumber || "—",
      party: inv.customerName || "—",
      amount: moneyExact(parseFloat(String(inv.totalAmount)) || 0),
      status: String(inv.status || "draft"),
      href: `/manpower/customers/tax-invoices/${inv.id}`,
    }));

  const activityPanels: Array<{
    title: string;
    href: string;
    show: boolean;
    icon: LucideIcon;
    cols: readonly ["Invoice", "Customer", "Amount", "Status"];
    rows: Array<{
      key: string;
      href: string;
      invoice: string;
      customer: string;
      amount: string;
      status: string;
    }>;
  }> = [
    {
      title: "Purchase Quotation",
      href: "/manpower/suppliers/quotations",
      show: purchaseQuotationsEnabled,
      icon: FileSpreadsheet,
      cols: ["Invoice", "Customer", "Amount", "Status"] as const,
      rows: recentPurchaseQuotations.map((r) => ({
        key: String(r.id),
        href: r.href,
        invoice: r.number,
        customer: r.party,
        amount: r.amount,
        status: r.status,
      })),
    },
    {
      title: "Vendor Invoice",
      href: "/manpower/suppliers/vendor-invoices",
      show: vendorInvoicesEnabled,
      icon: Package,
      cols: ["Invoice", "Customer", "Amount", "Status"] as const,
      rows: recentVendorInvoices.map((r) => ({
        key: String(r.id),
        href: r.href,
        invoice: r.number,
        customer: r.party,
        amount: r.amount,
        status: r.status,
      })),
    },
    {
      title: "Customer Quotations",
      href: "/manpower/customers/quotations",
      show: quotationsEnabled,
      icon: FileSpreadsheet,
      cols: ["Invoice", "Customer", "Amount", "Status"] as const,
      rows: recentQuotations.map((r) => ({
        key: String(r.id),
        href: r.href,
        invoice: r.number,
        customer: r.party,
        amount: r.amount,
        status: r.status,
      })),
    },
    {
      title: "Tax Invoice",
      href: "/manpower/customers/tax-invoices",
      show: invoicesEnabled,
      icon: FileText,
      cols: ["Invoice", "Customer", "Amount", "Status"] as const,
      rows: recentInvoices.map((r) => ({
        key: String(r.id),
        href: r.href,
        invoice: r.number,
        customer: r.party,
        amount: r.amount,
        status: r.status,
      })),
    },
  ].filter((p) => p.show);

  const quickActions = [
    { label: "New Tax Invoice", icon: FileText, bg: "bg-[#DBEAFE]", color: "text-[#2563EB]", href: "/manpower/customers/tax-invoices/new", module: "invoices" as const },
    { label: "New Receipt", icon: Receipt, bg: "bg-[#DCFCE7]", color: "text-[#16A34A]", href: "/accounting/income/new", module: "accounting_income" as const },
    { label: "New Purchase Order", icon: ShoppingCart, bg: "bg-[#FFEDD5]", color: "text-[#EA580C]", href: "/manpower/suppliers/purchase-orders/new", module: "purchase_orders" as const },
    { label: "New Payment", icon: CreditCard, bg: "bg-[#F3E8FF]", color: "text-[#9333EA]", href: "/accounting/expenses/new", module: "accounting_expenses" as const },
    { label: "New Vendor Invoice", icon: Package, bg: "bg-[#CCFBF1]", color: "text-[#0D9488]", href: "/manpower/suppliers/vendor-invoices/new", module: "vendor_invoices" as const },
    { label: "New Credit Note", icon: RotateCcw, bg: "bg-[#FEE2E2]", color: "text-[#DC2626]", href: "/manpower/customers/credit-notes/new", module: "credit_notes" as const },
  ].filter((action) =>
    fyReadOnly ? false : hasModuleAccess(action.module),
  );

  const reminders = [
    {
      title: "Accounts Receivable",
      amount: moneyExact(metrics.receivable + carriedReceivable),
      icon: Wallet,
      href: "/accounting/ar",
      show: true,
    },
    {
      title: "Accounts Payable",
      amount: moneyExact(metrics.payable + carriedPayable),
      icon: HandCoins,
      href: "/accounting/ap",
      show: true,
    },
  ].filter((r) => r.show);

  return (
    <div className="space-y-6 pb-8" data-dashboard-company={companyId}
      data-dashboard-from={rangeFromStr} data-dashboard-to={rangeToStr}>
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 text-[28px] font-bold tracking-tight text-[#2F4FC4]">
            Dashboard
          </h1>
          <p className="mt-1 text-[14px] text-[#64748b]">
            Welcome back, {userName}!
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <DateRangeFilter
            preset={periodPreset}
            rangeFrom={rangeFrom}
            rangeTo={rangeTo}
            onApply={applyDateRange}
            showCloseFyButton
            onCloseFyClick={(from, to) => setFyRolloverRequest({ from, to })}
          />
        </div>
      </div>

      <CloseFyStartNextWizard
        openRequest={fyRolloverRequest}
        onOpenRequestHandled={() => setFyRolloverRequest(null)}
      />

      {showEmptyPeriodBanner && (
        <div className="rounded-xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 text-sm text-[#92400e]">
          <p className="font-semibold">
            {carriedForward ? "New year — balances carried forward" : "No activity in the selected period"}
          </p>
          <p className="mt-1 text-[13px]">
            {carriedForward
              ? `${periodLabel} has no new income or expense documents. Income, expenses, and profit start at zero. Outstanding receivable and payable include balances carried forward from the previous year.`
              : `${periodLabel} has no income or expense documents in this range. Income, expenses, outstanding balances, and recent transactions follow the selected dates.`}
          </p>
          {!rangeIsActiveYear && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-[#f59e0b] bg-white text-[#92400e] hover:bg-[#fff7ed]"
                onClick={() => applyThisYear()}
              >
                Use This Year
              </Button>
              {activeFy && (
                <Button
                  type="button"
                  size="sm"
                  className="bg-[#2F4FC4] text-white hover:bg-[#2540a8]"
                  onClick={() => applyFinancialYear(activeFy)}
                >
                  Use Active FY{activeFy.label ? ` (${activeFy.label})` : ""}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Summary Cards — equal size, full-width row; blue only on selected (click) */}
      <div
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
        aria-busy={cardsLoading || undefined}
      >
        {summaryCards.map((card) => {
          const Icon = card.icon;
          const highlighted = selectedCard === card.title;
          return (
            <button
              type="button"
              key={card.title}
              data-veda-metric={card.title}
              onClick={() => setSelectedCard(card.title)}
              className={`flex h-[128px] w-full min-w-0 flex-col justify-between rounded-[16px] p-5 text-left shadow-[0_4px_16px_rgba(47,79,196,0.08)] transition-shadow outline-none focus-visible:ring-2 focus-visible:ring-[#2B7BE8]/40 ${
                highlighted
                  ? "border border-transparent text-white"
                  : "border border-[#e4ebf7] bg-white text-[#0F1C33] hover:shadow-[0_4px_16px_rgba(47,79,196,0.14)]"
              }`}
              style={highlighted ? cardHighlightStyle : undefined}
            >
              <div
                className={`flex h-10 w-10 items-center justify-center rounded-full ${
                  highlighted ? "bg-white/20" : "bg-[#E8F1FC]"
                }`}
              >
                <Icon size={18} className={highlighted ? "text-white" : "text-[#2F4FC4]"} />
              </div>
              <div className="min-w-0">
                <p
                  className={`mb-1 truncate text-[13px] font-medium ${
                    highlighted ? "text-white/90" : "text-[#64748b]"
                  }`}
                  title={card.title}
                >
                  {card.title}
                </p>
                <p
                  className={`truncate text-[26px] font-bold leading-none tracking-tight ${
                    highlighted ? "text-white" : "text-[#0F1C33]"
                  }`}
                  title={card.value}
                  data-veda-metric-value
                >
                  {card.value}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Charts + Reminders + Quick Actions */}
      <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-12">
        <div className="relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden rounded-[28px] border border-[#D8E3F4] bg-white p-5 shadow-[0_10px_28px_rgba(30,58,138,0.08)] xl:col-span-7">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-28 opacity-90"
            style={{
              background:
                "radial-gradient(120% 80% at 0% 0%, rgba(43,123,232,0.12) 0%, transparent 55%), radial-gradient(90% 70% at 100% 0%, rgba(30,58,138,0.1) 0%, transparent 50%)",
            }}
          />

          <div className="relative mb-4 flex shrink-0 flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[20px] font-bold tracking-tight text-[#0F1C33]">
                Income vs Expense Overview
              </h2>
              <p className="mt-1 text-[12px] text-[#7B8BA5]">
                Hover the chart for details • Click a tile to focus a series
              </p>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-full border border-[#D6E2F5] bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-[#2F4FC4] shadow-sm outline-none transition-colors hover:bg-[#F5F8FD] focus-visible:ring-2 focus-visible:ring-[#2B7BE8]/30"
                >
                  {chartPeriodLabel}
                  <ChevronDown size={12} className="opacity-70" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[132px] p-1">
                {chartPeriodOptions.map((opt) => (
                  <DropdownMenuItem
                    key={opt.id}
                    className={`cursor-pointer rounded-md px-2.5 py-1.5 text-[13px] font-medium ${
                      periodPreset === opt.id ? "bg-[#EEF4FF] text-[#1E3A8A]" : "text-[#0F1C33]"
                    }`}
                    onSelect={() => applyChartPeriod(opt.id)}
                  >
                    {opt.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {(() => {
            const net = metrics.netProfit;
            const incomeShare =
              metrics.totalIncome + metrics.totalExpenses > 0
                ? (metrics.totalIncome / (metrics.totalIncome + metrics.totalExpenses)) * 100
                : 50;
            const tiles: {
              key: ChartSeriesFocus;
              label: string;
              value: string;
              hint: string;
              accent: string;
              soft: string;
            }[] = [
              {
                key: "income",
                label: "Income",
                value: money(metrics.totalIncome),
                hint: `${Math.round(incomeShare)}% of flow`,
                accent: "#2B7BE8",
                soft: "rgba(43,123,232,0.12)",
              },
              {
                key: "expense",
                label: "Expense",
                value: money(metrics.totalExpenses),
                hint: `${Math.round(100 - incomeShare)}% of flow`,
                accent: "#1E3A8A",
                soft: "rgba(30,58,138,0.12)",
              },
              {
                key: "both",
                label: "Net",
                value: money(net),
                hint: net >= 0 ? "Surplus" : "Deficit",
                accent: net >= 0 ? "#059669" : "#DC2626",
                soft: net >= 0 ? "rgba(5,150,105,0.12)" : "rgba(220,38,38,0.1)",
              },
            ];
            return (
              <div className="relative mb-4 grid shrink-0 grid-cols-1 gap-2.5 sm:grid-cols-3">
                {tiles.map((tile) => {
                  const selected = chartFocus === tile.key;
                  return (
                    <button
                      key={tile.key}
                      type="button"
                      onClick={() => setChartFocus(tile.key)}
                      className={`rounded-2xl border px-3.5 py-3 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-[#2B7BE8]/35 ${
                        selected
                          ? "border-transparent text-white shadow-[0_8px_20px_rgba(47,79,196,0.22)]"
                          : "border-[#DCE5F5] bg-white/90 text-[#0F1C33] hover:border-[#C5D4EE]"
                      }`}
                      style={
                        selected
                          ? {
                              background:
                                tile.key === "both"
                                  ? net >= 0
                                    ? "linear-gradient(135deg, #0F766E 0%, #059669 100%)"
                                    : "linear-gradient(135deg, #B91C1C 0%, #DC2626 100%)"
                                  : tile.key === "income"
                                    ? "linear-gradient(135deg, #2563EB 0%, #2B7BE8 100%)"
                                    : "linear-gradient(135deg, #1E3A8A 0%, #274690 100%)",
                            }
                          : undefined
                      }
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide ${
                            selected ? "text-white/85" : "text-[#6B7C99]"
                          }`}
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ background: selected ? "rgba(255,255,255,0.9)" : tile.accent }}
                          />
                          {tile.label}
                        </span>
                        {!selected ? (
                          <span
                            className="rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                            style={{ background: tile.soft, color: tile.accent }}
                          >
                            Focus
                          </span>
                        ) : (
                          <span className="rounded-md bg-white/15 px-1.5 py-0.5 text-[10px] font-medium text-white/90">
                            Selected
                          </span>
                        )}
                      </div>
                      <p className={`text-[18px] font-bold leading-none tracking-tight ${selected ? "text-white" : "text-[#0F1C33]"}`}>
                        {tile.value}
                      </p>
                      <p className={`mt-1.5 text-[11px] ${selected ? "text-white/75" : "text-[#8B9BB4]"}`}>
                        {tile.hint}
                      </p>
                    </button>
                  );
                })}
              </div>
            );
          })()}

          <div className="relative mt-auto min-h-[280px] flex-1 rounded-2xl border border-[#E6EDF8] bg-[#FBFCFE] px-1 pt-1 pb-0">
            <AreaChart
              incomeValues={metrics.incomeValues}
              expenseValues={metrics.expenseValues}
              labels={metrics.chartLabels}
              tipLabels={metrics.chartTipLabels}
              focus={chartFocus}
            />
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-4 xl:col-span-5">
          <div className="rounded-[20px] border border-[#e4ebf7] bg-white p-5 shadow-[0_4px_16px_rgba(47,79,196,0.06)]">
            <h2 className="mb-3 text-[15px] font-semibold text-[#0F1C33]">Reminders</h2>
            <div className="space-y-3">
              {reminders.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="flex items-center gap-3 rounded-xl border border-[#eef2f8] bg-white p-3"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E8EEF9] p-[3px]">
                      <div className="flex h-full w-full items-center justify-center rounded-full bg-[#1E3A8A]">
                        <Icon size={16} className="text-white" strokeWidth={2} />
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-[#0F1C33]">{item.title}</p>
                      <p className="text-[11px] text-[#64748b]">{item.amount}</p>
                    </div>
                    <Link
                      href={item.href}
                      className="shrink-0 rounded-lg bg-[#2B7BE8] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#2569c7]"
                    >
                      View All
                    </Link>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-[20px] border border-[#e4ebf7] bg-white p-5 shadow-[0_4px_16px_rgba(47,79,196,0.06)]">
            <h2 className="mb-4 text-[15px] font-semibold text-[#0F1C33]">Quick Actions</h2>
            <div className="grid grid-cols-2 gap-3">
              {quickActions.length === 0 ? (
                <p className="col-span-full text-[12px] text-[#94a3b8]">No actions for your assigned modules.</p>
              ) : quickActions.map((action) => {
                const Icon = action.icon;
                return (
                  <Link
                    key={action.label}
                    href={action.href}
                    className="flex flex-col items-center gap-2 rounded-xl border border-[#e8edf5] bg-[#F5F7FB] px-3 py-4 transition hover:border-[#dce5f5] hover:shadow-sm"
                  >
                    <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${action.bg}`}>
                      <Icon size={18} className={action.color} />
                    </div>
                    <span className="text-center text-[13px] font-semibold text-[#334155]">
                      {action.label}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* PO / Quotations / Invoices / DO — light-blue heading style */}
      {activityPanels.length > 0 && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {activityPanels.map((panel) => {
            const Icon = panel.icon;
            return (
              <div
                key={panel.title}
                className="overflow-hidden rounded-[18px] bg-white shadow-[0_8px_28px_rgba(59,130,246,0.12)]"
              >
                <div className="bg-[#EEF4FF] px-5 pt-4 pb-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#3B82F6] shadow-[0_4px_12px_rgba(59,130,246,0.35)]">
                        <Icon className="h-4 w-4 text-white" strokeWidth={2.2} />
                      </span>
                      <h2 className="truncate text-[17px] font-bold text-[#0F172A]">{panel.title}</h2>
                    </div>
                    <Link
                      href={panel.href}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#93C5FD] bg-white px-3 py-[3px] text-[13px] font-semibold text-[#3B82F6] hover:bg-[#EFF6FF]"
                    >
                      All <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.5} />
                    </Link>
                  </div>

                  <div className="mt-3 grid grid-cols-[1fr_1.2fr_0.8fr_1.1fr] gap-2 rounded-xl bg-[#E0EAFF] px-3 py-2 text-[12px] font-medium text-[#64748B]">
                    <span>Invoice</span>
                    <span>Customer</span>
                    <span>Amount</span>
                    <span className="text-right">Status</span>
                  </div>
                </div>

                {panel.rows.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-5 py-12">
                    <span className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-[#DBEAFE]">
                      <Icon className="h-7 w-7 text-[#3B82F6]" strokeWidth={1.8} />
                    </span>
                    <p className="text-[14px] text-[#94A3B8]">No records yet.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#F1F5F9] px-5 pb-2">
                    {panel.rows.map((row) => (
                      <div
                        key={row.key}
                        className="grid grid-cols-[1fr_1.2fr_0.8fr_1.1fr] items-center gap-2 py-3"
                      >
                        <div>
                          <Link
                            href={row.href}
                            className="inline-flex rounded-[6px] bg-[#DBEAFE] px-2 py-[3px] text-[12px] font-bold text-[#1E40AF] hover:bg-[#BFDBFE]"
                          >
                            {row.invoice}
                          </Link>
                        </div>
                        <div className="truncate text-[13px] font-medium text-[#0F172A]">
                          {row.customer}
                        </div>
                        <div className="text-[13px] font-bold tabular-nums text-[#0F172A]">
                          {row.amount}
                        </div>
                        <div className="flex justify-end">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusBadgeClass(row.status)}`}
                          >
                            {isPositiveStatus(row.status) ? (
                              <Check className="h-3 w-3" strokeWidth={3} />
                            ) : (
                              <span className={`h-1.5 w-1.5 rounded-full ${statusDotClass(row.status)}`} />
                            )}
                            {formatStatusLabel(row.status)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
