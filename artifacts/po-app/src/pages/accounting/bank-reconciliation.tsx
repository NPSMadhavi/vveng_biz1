import { useState, useMemo, useRef, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { usePagination } from "@/hooks/use-pagination";
import { ListPagination } from "@/components/list-pagination";
import {
  getStoredBankAccounts,
  bankMatchesAccount,
  syncStoredBanksToChartOfAccounts,
} from "@/components/bank-account-field";
import {
  Upload,
  CheckCircle2,
  AlertCircle,
  XCircle,
  MinusCircle,
  ChevronRight,
  ChevronLeft,
  FileText,
  Download,
  FileSpreadsheet,
  Search,
  Check,
  ArrowRight,
  Landmark,
  BookOpen,
  Loader2,
  Trash2,
  Clock,
} from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { SyncBridgeDatePicker } from "@/components/ui/sync-bridge-date-picker";
import { GST_TREATMENTS, type GstTreatment } from "@/lib/gst-classification";

const VOUCHER_GST_LABELS: Record<string, string> = {
  select: "SELECT",
  none: "None",
  standard_rated: "Standard-Rated (9%)",
  zero_rated: "Zero-Rated (0%)",
  exempt: "Exempt",
  out_of_scope: "Out of Scope",
};
import { jsPDF } from "jspdf";
import "jspdf-autotable";
import * as XLSX from "xlsx";
import * as pdfjsLib from "pdfjs-dist";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

// Types
interface BankTransaction {
  id: number;
  date: string;
  dateDisplay?: string;
  valueDate?: string;
  valueDateDisplay?: string;
  description: string;
  refNo?: string;
  amount: number;
  type: "credit" | "debit";
  balance?: number;
  balanceDisplay?: string;
  matchedType?: string;
  matchedRef?: string;
  matchedDetails?: string;
  matchedJournalId?: number;
  matchedSourceKey?: string;
  status: "matched" | "need_review" | "unmatched" | "ignored";
}

interface BookMatchCandidate {
  key: string;
  journalEntryId?: number;
  date: string;
  amount: number;
  /** bank statement credit = money in; debit = money out */
  direction: "credit" | "debit";
  matchedType: string;
  matchedRef: string;
  matchedDetails: string;
  description: string;
  reference?: string | null;
}

interface QuickMatchDialogState {
  open: boolean;
  title: string;
  message: string;
  detail?: string;
  tx?: BankTransaction;
  canCreateVoucher?: boolean;
}

interface Account {
  id: number;
  code: string;
  name: string;
  type: string;
  subType: string;
  isActive: boolean;
}

function formatReportDate(value: string) {
  if (!value) return "—";
  const parts = value.includes("-") ? value.split("-") : value.split("/");
  if (parts.length === 3 && parts[0].length === 4) {
    const [y, m, d] = parts;
    return `${Number(d)}/${Number(m)}/${y}`;
  }
  return value;
}

function formatPeriodDate(value: string) {
  if (!value) return "—";
  const [y, m, d] = value.split("-");
  if (!y || !m || !d) return value;
  return `${Number(d)} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(m) - 1]} ${y}`;
}

function isValidIsoDate(value?: string): value is string {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function compareIsoDates(a: string, b: string): number {
  const aa = isValidIsoDate(a) ? a : "";
  const bb = isValidIsoDate(b) ? b : "";
  if (aa && bb) return aa.localeCompare(bb);
  if (aa) return -1;
  if (bb) return 1;
  return 0;
}

function getTransactionSortDate(tx: BankTransaction): string {
  if (isValidIsoDate(tx.date)) return tx.date;
  if (isValidIsoDate(tx.valueDate)) return tx.valueDate;
  return "";
}

function sortBankTransactions(rows: BankTransaction[], reassignIds = false): BankTransaction[] {
  const sorted = [...rows].sort((a, b) => {
    const byTxnDate = compareIsoDates(a.date, b.date);
    if (byTxnDate !== 0) return byTxnDate;
    const byValueDate = compareIsoDates(a.valueDate || "", b.valueDate || "");
    if (byValueDate !== 0) return byValueDate;
    return a.id - b.id;
  });
  if (!reassignIds) return sorted;
  return sorted.map((row, index) => ({ ...row, id: index + 1 }));
}

function normalizeFilterDate(value: string): string {
  if (!value) return "";
  const raw = value.includes("T") ? value.split("T")[0] : value.trim();
  if (isValidIsoDate(raw)) return raw;
  return "";
}

function daysBetweenIso(a: string, b: string): number | null {
  if (!isValidIsoDate(a) || !isValidIsoDate(b)) return null;
  const ms = Math.abs(new Date(a + "T00:00:00").getTime() - new Date(b + "T00:00:00").getTime());
  return Math.round(ms / 86_400_000);
}

function amountsClose(a: number, b: number, tol = 0.02): boolean {
  return Math.abs(Number(a) - Number(b)) <= tol;
}

function tokenizeMatchText(...parts: Array<string | null | undefined>): string[] {
  return parts
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3);
}

function scoreBookMatch(tx: BankTransaction, cand: BookMatchCandidate): number {
  if (cand.direction !== tx.type) return -1;
  if (!amountsClose(tx.amount, cand.amount)) return -1;

  let score = 100; // exact amount + direction
  const txDate = getTransactionSortDate(tx);
  const dayGap = daysBetweenIso(txDate, cand.date);
  if (dayGap == null) score += 5;
  else if (dayGap === 0) score += 40;
  else if (dayGap <= 3) score += 25;
  else if (dayGap <= 7) score += 10;
  else if (dayGap <= 14) score += 0;
  else return -1; // too far — treat as mismatch / no usable match

  const txTokens = new Set(tokenizeMatchText(tx.description, tx.refNo));
  const bookTokens = tokenizeMatchText(cand.description, cand.matchedDetails, cand.matchedRef, cand.reference || "");
  let overlap = 0;
  for (const t of bookTokens) if (txTokens.has(t)) overlap += 1;
  score += Math.min(30, overlap * 8);

  if (tx.refNo && cand.matchedRef && tx.refNo.toLowerCase().includes(cand.matchedRef.toLowerCase().replace(/^je-/i, ""))) {
    score += 20;
  }
  if (tx.refNo && cand.reference && String(cand.reference).toLowerCase() === tx.refNo.toLowerCase()) {
    score += 25;
  }

  return score;
}

function buildCandidatesFromSources(glTxs: any[], incomes: any[], expenses: any[]): BookMatchCandidate[] {
  const list: BookMatchCandidate[] = [];
  for (const row of glTxs || []) {
    const debit = Number(row.debit) || 0;
    const credit = Number(row.credit) || 0;
    if (debit > 0) {
      list.push({
        key: `je-${row.journalEntryId}-dr`,
        journalEntryId: row.journalEntryId,
        date: String(row.date || "").slice(0, 10),
        amount: +debit.toFixed(2),
        direction: "credit",
        matchedType: row.voucherType || "Journal Entry",
        matchedRef: row.reference || `JE-${row.journalEntryId}`,
        matchedDetails: row.description || "Bank ledger entry",
        description: row.description || "",
        reference: row.reference,
      });
    }
    if (credit > 0) {
      list.push({
        key: `je-${row.journalEntryId}-cr`,
        journalEntryId: row.journalEntryId,
        date: String(row.date || "").slice(0, 10),
        amount: +credit.toFixed(2),
        direction: "debit",
        matchedType: row.voucherType || "Journal Entry",
        matchedRef: row.reference || `JE-${row.journalEntryId}`,
        matchedDetails: row.description || "Bank ledger entry",
        description: row.description || "",
        reference: row.reference,
      });
    }
  }
  for (const r of incomes || []) {
    if (String(r.status || "").toLowerCase() === "void") continue;
    const total = +((parseFloat(r.amount ?? "0") || 0) + (parseFloat(r.gstAmount ?? "0") || 0)).toFixed(2);
    if (total <= 0) continue;
    list.push({
      key: `income-${r.id}`,
      date: String(r.incomeDate || "").slice(0, 10),
      amount: total,
      direction: "credit",
      matchedType: "Income",
      matchedRef: r.reference || `INC-${r.id}`,
      matchedDetails: r.payerName || r.description || "Income",
      description: `${r.payerName || ""} ${r.description || ""}`,
      reference: r.reference,
    });
  }
  for (const e of expenses || []) {
    if (String(e.status || "").toLowerCase() === "void") continue;
    const total = +((parseFloat(e.amount ?? "0") || 0) + (parseFloat(e.gstAmount ?? "0") || 0)).toFixed(2);
    if (total <= 0) continue;
    list.push({
      key: `expense-${e.id}`,
      date: String(e.expenseDate || "").slice(0, 10),
      amount: total,
      direction: "debit",
      matchedType: "Expense",
      matchedRef: e.reference || `EXP-${e.id}`,
      matchedDetails: e.vendorName || e.description || "Expense",
      description: `${e.vendorName || ""} ${e.description || ""}`,
      reference: e.reference,
    });
  }
  return list;
}

function validateAndFilterStatementByPeriod(
  rows: BankTransaction[],
  dateFrom: string,
  dateTo: string,
): {
  filtered: BankTransaction[];
  error: string | null;
  excluded: number;
  /** When selected period has zero overlap, suggest aligning UI to these statement dates. */
  alignPeriod?: { from: string; to: string };
} {
  const from = normalizeFilterDate(dateFrom);
  const to = normalizeFilterDate(dateTo);
  if (!from || !to) {
    return {
      filtered: [],
      error: "Please select a date range before uploading the statement.",
      excluded: 0,
    };
  }
  if (from > to) {
    return {
      filtered: [],
      error: "Start date must be before end date.",
      excluded: 0,
    };
  }

  const periodLabel = `${formatPeriodDate(from)} – ${formatPeriodDate(to)}`;
  const datedRows = rows
    .map((row) => ({ row, date: getTransactionSortDate(row) }))
    .filter((entry): entry is { row: BankTransaction; date: string } => isValidIsoDate(entry.date));

  if (datedRows.length === 0) {
    return {
      filtered: [],
      error: "Could not read transaction dates from this statement. Please check the file format.",
      excluded: 0,
    };
  }

  const stmtDates = datedRows.map((entry) => entry.date);
  const stmtMin = stmtDates.reduce((a, b) => (a < b ? a : b));
  const stmtMax = stmtDates.reduce((a, b) => (a > b ? a : b));

  // Zero overlap with selected filter → offer to align period to statement dates.
  if (stmtMax < from || stmtMin > to) {
    return {
      filtered: sortBankTransactions(rows.filter((row) => isValidIsoDate(getTransactionSortDate(row))), true),
      error: null,
      excluded: 0,
      alignPeriod: { from: stmtMin, to: stmtMax },
    };
  }

  const filtered = rows.filter((row) => {
    const date = getTransactionSortDate(row);
    if (!isValidIsoDate(date)) return false;
    return date >= from && date <= to;
  });

  const excluded = rows.length - filtered.length;
  if (filtered.length === 0) {
    return {
      filtered: [],
      error: `No transactions found within the selected period (${periodLabel}). Please upload the ${formatPeriodDate(from)} to ${formatPeriodDate(to)} statement.`,
      excluded,
    };
  }

  return {
    filtered: sortBankTransactions(filtered, true),
    error: null,
    excluded,
  };
}

/** Indian numbering: 100000 → 1,00,000.00 */
function formatIndianAmount(value: number): string {
  const [intPart, dec = "00"] = Math.abs(value).toFixed(2).split(".");
  if (intPart.length <= 3) return `${intPart}.${dec}`;
  const last3 = intPart.slice(-3);
  let rest = intPart.slice(0, -3);
  const groups: string[] = [last3];
  while (rest.length > 0) {
    groups.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  return `${groups.join(",")}.${dec}`;
}

const MONTH_NAME_MAP: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

/** Expand 2-digit year: 00–50 → 2000–2050, 51–99 → 1951–1999 */
function expandTwoDigitYear(yyyy: string): string {
  if (yyyy.length !== 2) return yyyy;
  return Number(yyyy) > 50 ? `19${yyyy}` : `20${yyyy}`;
}

/** Match bank dates like 17-Apr-26, 17-Apr-2026, 17 Apr 26, 17/04/2026 */
const BANK_DATE_TOKEN_RE =
  /(\d{1,2})(?:[\/\-. ]+)([A-Za-z]{3,9}|\d{1,2})(?:[\/\-. ]+)(\d{2,4})\b/g;

function isoFromBankDateParts(day: string, monthOrName: string, year: string): string | null {
  const dd = day.padStart(2, "0");
  let mm = "";
  if (/^\d{1,2}$/.test(monthOrName)) {
    mm = monthOrName.padStart(2, "0");
  } else {
    mm = MONTH_NAME_MAP[monthOrName.slice(0, 3).toLowerCase()] || "";
  }
  if (!mm) return null;
  const yyyy = expandTwoDigitYear(year);
  const iso = `${yyyy}-${mm}-${dd}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = Number(dd);
  const m = Number(mm);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return iso;
}

export default function BankReconciliation() {
  const { toast } = useToast();
  const { selectedCompany, user } = useAuth();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step state: 1 = Match dashboard (Upload New here), 2 = Review, 3 = Tally, 4 = Finish
  // First empty "Upload Bank Statement" landing page is skipped
  const [step, setStep] = useState<number>(1);
  const [selectedAccount, setSelectedAccount] = useState<string>("");
  const [dateFrom, setDateFrom] = useState("2026-08-01");
  const [dateTo, setDateTo] = useState("2026-08-31");
  const [activeTab, setActiveTab] = useState<"all" | "matched" | "need_review" | "unmatched" | "ignored">("all");
  const [searchQuery, setSearchTerm] = useState("");

  // Start on match dashboard with no dummy rows — load via Upload Statement
  const [transactions, setTransactions] = useState<BankTransaction[]>([]);

  // Step 2 Create Voucher Modal State
  const [selectedTxForVoucher, setSelectedTxForVoucher] = useState<BankTransaction | null>(null);
  const [voucherType, setVoucherType] = useState("payment");
  const [ledgerAccount, setLedgerAccount] = useState<string>("");
  const [voucherGstTreatment, setVoucherGstTreatment] = useState<GstTreatment | string>("select");
  const [voucherDesc, setVoucherDescription] = useState("");
  const [quickMatchDialog, setQuickMatchDialog] = useState<QuickMatchDialogState>({
    open: false,
    title: "",
    message: "",
  });
  const [quickMatchLoadingId, setQuickMatchLoadingId] = useState<number | null>(null);

  // Fetch real accounts from Chart of Accounts
  const { data: accounts = [], isLoading: accountsLoading } = useQuery<Account[]>({
    queryKey: ["accounts"],
    queryFn: async () => {
      const res = await fetch("/api/accounts", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch accounts");
      return res.json();
    }
  });

  // Book vouchers posted to the selected bank account (for Quick Match)
  const { data: bankLedger } = useQuery<{
    transactions: Array<{
      journalEntryId: number;
      date: string;
      reference?: string | null;
      voucherType?: string;
      description?: string;
      debit: number;
      credit: number;
      refType?: string | null;
      refId?: number | null;
    }>;
  }>({
    queryKey: ["bank-recon-gl", selectedAccount, dateFrom, dateTo],
    enabled: !!selectedAccount,
    queryFn: async () => {
      const from = normalizeFilterDate(dateFrom) || dateFrom;
      const to = normalizeFilterDate(dateTo) || dateTo;
      // widen ±14 days so near-date vouchers still match
      const padFrom = (() => {
        if (!isValidIsoDate(from)) return from;
        const d = new Date(from + "T00:00:00");
        d.setDate(d.getDate() - 14);
        return d.toISOString().slice(0, 10);
      })();
      const padTo = (() => {
        if (!isValidIsoDate(to)) return to;
        const d = new Date(to + "T00:00:00");
        d.setDate(d.getDate() + 14);
        return d.toISOString().slice(0, 10);
      })();
      const qs = new URLSearchParams({
        accountId: selectedAccount,
        from: padFrom,
        to: padTo,
      });
      const res = await fetch(`/api/general-ledger?${qs}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load bank ledger");
      return res.json();
    },
    staleTime: 30_000,
  });

  const { data: incomeRecords = [] } = useQuery<any[]>({
    queryKey: ["income", "bank-recon"],
    queryFn: async () => {
      const res = await fetch("/api/income", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    staleTime: 60_000,
  });

  const { data: expenseRecords = [] } = useQuery<any[]>({
    queryKey: ["expenses", "bank-recon"],
    queryFn: async () => {
      const res = await fetch("/api/expenses", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    staleTime: 60_000,
  });

  const bookCandidates = useMemo(
    () => buildCandidatesFromSources(bankLedger?.transactions || [], incomeRecords, expenseRecords),
    [bankLedger, incomeRecords, expenseRecords],
  );

  // Sync Expenses "Select Bank Account" banks into Chart of Accounts so they appear here
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await syncStoredBanksToChartOfAccounts();
      if (!cancelled) {
        queryClient.invalidateQueries({ queryKey: ["accounts"] });
      }
    })();
    return () => { cancelled = true; };
  }, [queryClient]);

  const storedExpenseBanks = useMemo(() => getStoredBankAccounts(), [accounts]);

  // Show the same banks as Expenses → Select Bank Account (matched in COA),
  // plus Cash at Bank defaults — not every asset starting with "1".
  const bankAccounts = useMemo(() => {
    const activeAssets = accounts.filter(a => a.isActive && a.type === "asset");
    const map = new Map<number, Account>();

    for (const a of activeAssets) {
      if (storedExpenseBanks.some(b => bankMatchesAccount(b, a))) {
        map.set(a.id, a);
      }
    }

    // If no expense banks yet, keep useful cash/bank defaults so the page isn't empty
    if (map.size === 0) {
      for (const a of activeAssets) {
        const n = a.name.toLowerCase();
        if (
          n.includes("cash at bank") ||
          n.includes("petty cash") ||
          n.includes("cash & cash") ||
          (n.includes("bank") && !n.includes("loan") && !n.includes("charge"))
        ) {
          map.set(a.id, a);
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  }, [accounts, storedExpenseBanks]);

  // Set default selected bank account once loaded
  useEffect(() => {
    if (bankAccounts.length > 0 && !selectedAccount) {
      setSelectedAccount(String(bankAccounts[0].id));
    }
  }, [bankAccounts, selectedAccount]);

  // Mutation to create a real Journal Entry when reconciling
  const createJournalEntryMutation = useMutation({
    mutationFn: async (payload: {
      entryDate: string;
      description: string;
      lines: { accountId: number; description: string; debit: number; credit: number }[];
    }) => {
      const res = await fetch("/api/journal-entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const e = await res.json();
        throw new Error(e.error || "Failed to create journal entry");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["journal-entries"] });
    },
    onError: (err: any) => {
      toast({
        title: "Error creating journal entry",
        description: err.message,
        variant: "destructive"
      });
    }
  });

  function rowsToTransactions(rows: ParsedStatementRow[]) {
    const mapped = rows.map((row, idx) => {
      // Only fill missing dates from narration — never replace column dates
      let date = row.date;
      let dateDisplay = row.dateDisplay;
      let description = row.description;
      const dateMissing = !isValidIsoDate(date);
      if (dateMissing) {
        const descDate = extractDateFromText(description);
        if (descDate) {
          date = descDate.iso;
          dateDisplay = descDate.display;
          if (description.trimStart().toLowerCase().startsWith(descDate.matched.toLowerCase())) {
            description = description
              .trimStart()
              .slice(descDate.matched.length)
              .replace(/^[\s,;|:–—-]+/, "")
              .trim() || description;
          }
        }
      }
      return {
        id: idx + 1,
        date,
        dateDisplay,
        valueDate: row.valueDate,
        valueDateDisplay: row.valueDateDisplay,
        description,
        refNo: row.refNo,
        amount: row.amount,
        type: row.type,
        balance: row.balance,
        balanceDisplay: row.balanceDisplay,
        status: "need_review" as const,
      } satisfies BankTransaction;
    });

    return sortBankTransactions(mapped, true);
  }

  function normalizeType(raw: string, signedAmount: number): "credit" | "debit" {
    const t = raw.trim().toLowerCase();
    if (/(credit|cr\b|deposit|inflow|receipt|received)/.test(t)) return "credit";
    if (/(debit|dr\b|withdrawal|outflow|payment|paid)/.test(t)) return "debit";
    return signedAmount < 0 ? "debit" : "credit";
  }

  function parseAmountValue(raw: unknown): number | null {
    if (raw == null || raw === "") return null;
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
    let s = String(raw).trim();
    if (!s || /^[-–—]$/.test(s)) return null;
    // Reject date/time strings — they become nonsense amounts
    if (/^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d/.test(s)) return null;
    if (/^\d{1,2}[\/\-. ][A-Za-z]{3,9}[\/\-. ]\d{2,4}/.test(s)) return null;
    if (/^\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}/.test(s)) return null;
    if (/\d{1,2}:\d{2}(:\d{2})?/.test(s) && !/[\d,]+\.\d{1,2}/.test(s)) return null;
    // If cell accidentally has "amount balance", keep only the first money token
    const token = s.match(/[+-]?\s*\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|[+-]?\s*\d+(?:\.\d{1,2})/);
    if (token) s = token[0].replace(/\s+/g, "");
    const neg = /^\(.*\)$/.test(s) || /^[-−]/.test(s);
    // Indian (1,00,000.00) and Western (1,000,000.00) grouping — strip commas
    const cleaned = s.replace(/[₹$+\s()]/g, "").replace(/,/g, "").replace(/[^\d.\-]/g, "");
    const n = parseFloat(cleaned);
    if (isNaN(n)) return null;
    return neg ? -Math.abs(n) : n;
  }

  function parseSignedAmount(raw: unknown): { amount: number; type: "credit" | "debit" } | null {
    const original = String(raw ?? "").trim();
    if (!original) return null;
    // Prefer explicit +/− token (Kotak DEBIT/CREDIT column)
    const signedToken = original.match(/[+-]\s*\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|[+-]\s*\d+(?:\.\d{1,2})/);
    const s = signedToken ? signedToken[0].replace(/\s+/g, "") : original;
    const val = parseAmountValue(s);
    if (val == null || Math.abs(val) < 0.001) return null;
    let type: "credit" | "debit" = "credit";
    if (/^[-−]/.test(s) || /^[-−]/.test(original)) type = "debit";
    else if (/^\+/.test(s) || /^\+/.test(original)) type = "credit";
    else if (val < 0) type = "debit";
    return { amount: Math.abs(val), type };
  }

  function parseDateTimeCell(raw: unknown): { iso: string; display: string } {
    const s = String(raw ?? "").trim();
    const iso = formatCellDate(raw);
    const displayDate = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? formatPeriodDate(iso) : (s || "—");
    const timeMatch = s.match(/\b(\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)\b/i);
    const display = timeMatch ? `${displayDate}\n${timeMatch[1].trim()}` : displayDate;
    return { iso: /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : "", display };
  }

  function formatCellDate(raw: unknown): string {
    if (raw instanceof Date && !isNaN(raw.getTime())) {
      return `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, "0")}-${String(raw.getDate()).padStart(2, "0")}`;
    }
    if (typeof raw === "number" && raw > 20000 && XLSX.SSF?.parse_date_code) {
      const parsed = XLSX.SSF.parse_date_code(raw);
      if (parsed) {
        return `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
      }
    }
    const s = String(raw ?? "").trim();
    if (!s) return "";
    // already yyyy-mm-dd
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    // 10 Sep 2025 or 10 Sep 2025 01:19 PM
    const textDate = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{2,4})\b/);
    if (textDate) {
      const iso = isoFromBankDateParts(textDate[1], textDate[2], textDate[3]);
      if (iso) return iso;
    }
    // 17-Apr-26 / 17-Apr-2026 / 17/Apr/26 (common in SG bank PDF narrations)
    const namedDmy = s.match(/^(\d{1,2})[\/\-.]([A-Za-z]{3,9})[\/\-.](\d{2,4})\b/);
    if (namedDmy) {
      const iso = isoFromBankDateParts(namedDmy[1], namedDmy[2], namedDmy[3]);
      if (iso) return iso;
    }
    // dd/mm/yyyy with optional time suffix (e.g. 31/03/2025 06:48:06 PM)
    const dmyWithTime = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/);
    if (dmyWithTime) {
      const iso = isoFromBankDateParts(dmyWithTime[1], dmyWithTime[2], dmyWithTime[3]);
      if (iso) return iso;
    }
    // dd/mm/yyyy or dd-mm-yyyy
    const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
    if (dmy) {
      const iso = isoFromBankDateParts(dmy[1], dmy[2], dmy[3]);
      if (iso) return iso;
    }
    // Avoid Date.parse on ambiguous bank strings (it often shifts months/years)
    return s;
  }

  function looksLikeDateOrTime(text: string): boolean {
    const t = text.trim();
    if (!t) return false;
    if (/^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d/.test(t)) return true;
    if (/^\d{1,2}[\/\-. ][A-Za-z]{3,9}[\/\-. ]\d{2,4}/.test(t)) return true;
    if (/^\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}/.test(t)) return true;
    if (/^\d{1,2}:\d{2}(:\d{2})?(\s*(AM|PM))?$/i.test(t)) return true;
    if (/^:\d{2}(:\d{2})?(\s*(AM|PM))?$/i.test(t)) return true;
    if (/^-\s*\d{1,2}[\/\-.]\d/.test(t)) return true;
    return false;
  }

  /** Find first bank-style date token in free text (e.g. narration "17-Apr-26 …"). */
  function extractDateFromText(text: string): { iso: string; display: string; matched: string } | null {
    const s = String(text ?? "").trim();
    if (!s) return null;
    BANK_DATE_TOKEN_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = BANK_DATE_TOKEN_RE.exec(s)) !== null) {
      const iso = isoFromBankDateParts(m[1], m[2], m[3]);
      if (!iso) continue;
      const y = Number(iso.slice(0, 4));
      if (y < 2000 || y > 2040) continue;
      // Keep PDF/Excel token text exactly (e.g. 14-Apr-26)
      return { iso, display: m[0], matched: m[0] };
    }
    return null;
  }

  /** Pick the transaction amount when a line has deposit, withdrawal, and running balance. */
  function pickStatementAmount(
    amounts: Array<{ value: number; raw: string; index?: number }>,
  ): { value: number; raw: string; type?: "credit" | "debit" } | null {
    if (amounts.length === 0) return null;

    // Prefer amounts with explicit +/- (Debit/Credit column)
    const signedTokens = amounts.filter((a) => /^[+-]/.test(a.raw.trim()));
    for (const tok of signedTokens) {
      const s = parseSignedAmount(tok.raw);
      if (s) return { ...tok, value: s.amount, type: s.type };
    }

    const ordered = [...amounts].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

    // Singapore bank export order: Deposit | Withdrawal | Ledger Balance
    if (ordered.length >= 3) {
      const deposit = ordered[0];
      const withdrawal = ordered[1];
      if (Math.abs(withdrawal.value) > 0.001) {
        return { ...withdrawal, type: "debit" };
      }
      if (Math.abs(deposit.value) > 0.001) {
        return { ...deposit, type: "credit" };
      }
      return null;
    }

    // Indian bank: Debit/Credit | Balance (two columns)
    if (ordered.length === 2) {
      const [first, second] = ordered;
      const firstSigned = parseSignedAmount(first.raw);
      if (firstSigned) return { ...first, type: firstSigned.type };
      if (Math.abs(second.value) > 0 && Math.abs(first.value) > 0) {
        if (Math.abs(second.value) / Math.abs(first.value) >= 3) {
          return { ...first, type: first.value < 0 ? "debit" : "credit" };
        }
        if (Math.abs(first.value) / Math.abs(second.value) >= 3) {
          return { ...second, type: second.value < 0 ? "debit" : "credit" };
        }
      }
    }

    const nonZero = amounts.filter((a) => Math.abs(a.value) > 0.001);
    if (nonZero.length === 0) return null;
    if (nonZero.length === 1) return nonZero[0];

    const absValues = nonZero.map((a) => Math.abs(a.value)).sort((a, b) => b - a);
    const largest = absValues[0];
    const second = absValues[1] ?? 0;
    if (second > 0 && largest / second >= 5) {
      const txn = nonZero.find((a) => Math.abs(a.value) < largest * 0.9);
      if (txn) return txn;
    }
    return nonZero[nonZero.length - 2] ?? nonZero[nonZero.length - 1];
  }

  function isTimeAmountToken(line: string, index: number, rawNum: string): boolean {
    const before = line.slice(Math.max(0, index - 2), index);
    const after = line.slice(index + rawNum.length, index + rawNum.length + 2);
    if (/:\d*$/.test(before) || /^\d:/.test(after) || /^:\d/.test(after)) return true;
    // Bare integers 0–59 without decimals are usually time fragments (HH:MM:SS)
    if (!rawNum.includes(".") && !rawNum.includes(",") && Math.abs(parseFloat(rawNum)) <= 59) {
      const context = line.slice(Math.max(0, index - 8), index + rawNum.length + 8);
      if (/\d{1,2}:\d{2}/.test(context)) return true;
    }
    return false;
  }

  interface PdfTextItem {
    text: string;
    x: number;
    y: number;
  }

  interface PdfColumn {
    label: string;
    xMid: number;
    xStart: number;
    xEnd: number;
  }

  type ParsedStatementRow = {
    date: string;
    dateDisplay?: string;
    valueDate?: string;
    valueDateDisplay?: string;
    description: string;
    refNo?: string;
    amount: number;
    type: "credit" | "debit";
    balance?: number;
    balanceDisplay?: string;
  };

  function parseTxnDateCell(raw: unknown): { iso: string; display: string } {
    const s = String(raw ?? "").trim();
    if (!s) return { iso: "", display: "—" };
    const cleaned = s
      .replace(/account\s*statement/gi, "")
      .replace(/\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}\s*[-–—]\s*\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}/gi, "")
      .replace(/private\s*limited/gi, "")
      .replace(/netopsys/gi, "")
      .replace(/\s+/g, " ")
      .trim();

    // Prefer any bank-style token (incl. 17-Apr-26) over loose text matching
    const fromText = extractDateFromText(cleaned);
    if (fromText) {
      const times = [...cleaned.matchAll(/\b(\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)\b/gi)];
      const time = times.length ? times[times.length - 1][1].trim() : "";
      return { iso: fromText.iso, display: time ? `${fromText.display}\n${time}` : fromText.display };
    }

    return parseDateTimeCell(cleaned);
  }

  function parseValueDateCell(raw: unknown): { iso: string; display: string } {
    const s = String(raw ?? "").trim();
    if (!s) return { iso: "", display: "—" };
    const fromText = extractDateFromText(s);
    if (fromText) return { iso: fromText.iso, display: fromText.display };
    const iso = formatCellDate(s);
    return { iso: /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : "", display: /^\d{4}-\d{2}-\d{2}$/.test(iso) ? formatPeriodDate(iso) : "—" };
  }

  function parseBalanceValue(raw: unknown): number | null {
    const s = String(raw ?? "").trim();
    if (!s) return null;
    const val = parseAmountValue(s.replace(/^[+−]/, ""));
    return val != null && val > 0 ? Math.abs(val) : null;
  }

  function isStatementMetadata(text: string, serial: string, hasSignedAmount: boolean): boolean {
    const t = text.toLowerCase();
    if (/account\s*statement|private\s*limited|customer\s*id|account\s*number|ifsc|branch\s*name|netopsys/.test(t)) return true;
    if (/statement\s*(period|date|from|to)|as\s*of\b|period\s*from/.test(t) && !hasSignedAmount) return true;
    if (/^page\s+\d+|continued\s+on|end\s+of\s*statement/.test(t)) return true;
    if (!hasSignedAmount && !/^\d+$/.test(serial.trim())) return true;
    return false;
  }

  function buildStatementRow(input: {
    txnDateRaw: unknown;
    valueDateRaw?: unknown;
    description: string;
    refNo?: string;
    extracted: { amount: number; type: "credit" | "debit" } | null;
    balanceRaw?: unknown;
  }): ParsedStatementRow | null {
    if (!input.extracted) return null;
    const txn = parseTxnDateCell(input.txnDateRaw);
    const value = input.valueDateRaw ? parseValueDateCell(input.valueDateRaw) : { iso: "", display: "—" };
    const balance = input.balanceRaw != null ? parseBalanceValue(input.balanceRaw) : null;
    let desc = input.description.trim();

    // Only recover date from narration when the date column is empty.
    // Never override a real Statement/Transaction Date with ref codes in description.
    const descDate = extractDateFromText(desc);
    let finalIso = txn.iso;
    let finalDisplay = txn.display;
    if (!finalIso && descDate) {
      const descStartsWithDate = desc.trimStart().toLowerCase().startsWith(descDate.matched.toLowerCase());
      finalIso = descDate.iso;
      finalDisplay = descDate.display;
      if (descStartsWithDate) {
        desc = desc.trimStart().slice(descDate.matched.length).replace(/^[\s,;|:–—-]+/, "").trim();
      }
    }
    if (!finalIso && value.iso) {
      finalIso = value.iso;
      finalDisplay = value.display !== "—" ? value.display : formatPeriodDate(value.iso);
    }

    if (!desc && !finalIso) return null;
    return {
      date: finalIso || "—",
      dateDisplay: finalDisplay || undefined,
      valueDate: value.iso || undefined,
      valueDateDisplay: value.display !== "—" ? value.display : undefined,
      description: desc || "Bank transaction",
      refNo: input.refNo?.trim() || undefined,
      amount: input.extracted.amount,
      type: input.extracted.type,
      balance: balance ?? undefined,
      balanceDisplay: balance != null ? formatIndianAmount(balance) : undefined,
    };
  }

  async function extractPdfTextRows(buffer: ArrayBuffer): Promise<PdfTextItem[][]> {
    const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
    const allRows: PdfTextItem[][] = [];

    for (let pn = 1; pn <= pdf.numPages; pn++) {
      const page = await pdf.getPage(pn);
      const tc = await page.getTextContent();
      const items: PdfTextItem[] = [];
      for (const raw of tc.items) {
        if (!("str" in raw)) continue;
        const item = raw as { str: string; transform: number[] };
        const text = (item.str || "").replace(/\s+/g, " ").trim();
        if (!text) continue;
        items.push({ text, x: item.transform[4], y: Math.round(item.transform[5]) });
      }
      if (items.length === 0) continue;

      // Keep page reading order — never merge pages by Y (breaks multi-page statements)
      items.sort((a, b) => b.y - a.y || a.x - b.x);

      let currentRow: PdfTextItem[] = [];
      let currentY: number | null = null;
      for (const item of items) {
        if (currentY === null || Math.abs(item.y - currentY) <= 5) {
          currentRow.push(item);
          currentY = currentY ?? item.y;
        } else {
          if (currentRow.length) {
            currentRow.sort((a, b) => a.x - b.x);
            allRows.push(currentRow);
          }
          currentRow = [item];
          currentY = item.y;
        }
      }
      if (currentRow.length) {
        currentRow.sort((a, b) => a.x - b.x);
        allRows.push(currentRow);
      }
    }
    return allRows;
  }

  function normalizePdfLabel(label: string): string {
    return label.trim().toLowerCase().replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
  }

  function buildPdfColumnsFromCells(cells: PdfTextItem[]): PdfColumn[] {
    const sorted = [...cells].sort((a, b) => a.x - b.x);
    const groups: PdfTextItem[][] = [];
    for (const cell of sorted) {
      const last = groups[groups.length - 1];
      if (!last || cell.x - last[last.length - 1].x > 35) groups.push([cell]);
      else last.push(cell);
    }
    return groups.map((group, idx) => {
      const label = group.map((g) => g.text).join(" ");
      const xMid = group.reduce((s, g) => s + g.x, 0) / group.length;
      const prevMid = idx > 0
        ? groups[idx - 1].reduce((s, g) => s + g.x, 0) / groups[idx - 1].length
        : null;
      const nextMid = idx < groups.length - 1
        ? groups[idx + 1].reduce((s, g) => s + g.x, 0) / groups[idx + 1].length
        : null;
      return {
        label: normalizePdfLabel(label),
        xMid,
        xStart: prevMid != null ? (prevMid + xMid) / 2 : xMid - 40,
        xEnd: nextMid != null ? (xMid + nextMid) / 2 : xMid + 500,
      };
    });
  }

  function rowTextLooksLikeHeader(cells: PdfTextItem[]): boolean {
    const joined = cells.map((c) => normalizePdfLabel(c.text)).join(" ");
    const hasDate =
      /transaction\s*date/.test(joined) ||
      /statement\s*date/.test(joined) ||
      /value\s*date/.test(joined) ||
      (/\bdate\b/.test(joined) && (/transaction/.test(joined) || /value/.test(joined))) ||
      /\bdate\b/.test(joined);
    // DBS splits "Transaction Details" across lines: "Transaction" + "Details"
    const hasDesc =
      /description/.test(joined) ||
      /transaction\s*details/.test(joined) ||
      (/transaction/.test(joined) && /\bdetails\b/.test(joined)) ||
      /particulars/.test(joined) ||
      /narration/.test(joined);
    const hasMoney =
      /deposit/.test(joined) ||
      /withdrawal/.test(joined) ||
      /debit\s*\/\s*credit/.test(joined) ||
      /dr\s*\/\s*cr/.test(joined) ||
      /\bamount\b/.test(joined) ||
      /\bdebit\b/.test(joined) ||
      /\bcredit\b/.test(joined) ||
      /\bbalance\b/.test(joined);
    return hasDate && hasDesc && hasMoney;
  }

  function isPdfJunkRow(text: string): boolean {
    const t = text.replace(/\s+/g, " ").trim().toLowerCase();
    if (!t) return true;
    if (/^balance\s+brought\s+forward/.test(t)) return true;
    if (/^balance\s+carried\s+forward/.test(t)) return true;
    if (/^total\b/.test(t)) return true;
    if (/^currency\s*:/.test(t)) return true;
    if (/^messages?\s+for\s+you/.test(t)) return true;
    if (/deposit\s+insurance\s+scheme/.test(t)) return true;
    if (/please\s+check\s+this\s+statement/.test(t)) return true;
    if (/co\.\s*reg\.?\s*no/.test(t)) return true;
    if (/continue\s+on\s+the\s+next\s+page/.test(t)) return true;
    if (/^page\b.*\bof\b/.test(t)) return true;
    if (/dbs\s+bank\s+ltd/.test(t) && t.length < 40) return true;
    if (/details\s+of\s+your\s+dbs/.test(t)) return true;
    if (/\d{1,2}-[a-z]{3}-\d{4}\s+to\s+\d{1,2}-[a-z]{3}-\d{4}/.test(t)) return true;
    if (/account\s*no\s*:/.test(t)) return true;
    // Repeated column headers on page 2+
    if (/transaction/.test(t) && /value/.test(t) && (/details/.test(t) || /\bdate\b/.test(t)) && !/\d{1,2}-[a-z]{3}-\d{2}/.test(t)) return true;
    if (/withdrawal/.test(t) && /deposit/.test(t) && /balance/.test(t) && !/\d+\.\d{2}/.test(t)) return true;
    if (/^date\s+date\s+details$/.test(t)) return true;
    if (/statement\s+generated\s+on/.test(t)) return true;
    if (/\bpage\b.*\bof\b/.test(t)) return true;
    if (/^account\s+activities$/.test(t)) return true;
    if (/^\d+\s+records\b/.test(t)) return true;
    if (/^date\s+of\s+export/.test(t)) return true;
    if (/^account\s+transactions$/.test(t)) return true;
    if (/withdrawal\s+and\s+deposit/.test(t) && !/\d+\.\d{2}/.test(t)) return true;
    return false;
  }

  function findPdfTableHeader(rows: PdfTextItem[][]): { headerIdx: number; columns: PdfColumn[] } | null {
    const isPollutedLabel = (label: string) =>
      label.length > 42 ||
      /\d{5,}/.test(label) ||
      /hyderabad|singapore|boulevard|colony|private\s*limited|marina|account\s*#|netopsys|infotech/.test(label);

    const tryFind = (spans: number[]) => {
      for (let i = 0; i < Math.min(rows.length, 120); i++) {
        for (const span of spans) {
          if (i + span > rows.length) break;
          const cells = rows.slice(i, i + span).flat();
          if (!rowTextLooksLikeHeader(cells)) continue;
          const columns = buildPdfColumnsFromCells(cells);
          if (columns.length < 3) continue;
          if (columns.some((c) => isPollutedLabel(c.label))) continue;
          const hasMoneyCol = columns.some((c) =>
            /debit|credit|deposit|withdrawal|amount|balance/.test(c.label),
          );
          const hasDateCol = columns.some((c) => /\bdate\b/.test(c.label));
          if (!hasMoneyCol || !hasDateCol) continue;
          return { headerIdx: i + span - 1, columns };
        }
      }
      return null;
    };

    // Prefer a single clean header row (Kotak) before multi-line headers (DBS)
    return tryFind([1]) || tryFind([2, 3]);
  }

  function isMoneyTokenText(text: string): boolean {
    const t = text.trim();
    return /^[+-]?\d{1,3}(?:,\d{2,3})*(?:\.\d{2})$/.test(t) || /^[+-]?\d+\.\d{2}$/.test(t);
  }

  function isZeroMoney(raw: string): boolean {
    const v = parseAmountValue(raw);
    return v != null && Math.abs(v) < 0.001;
  }

  function assignPdfRowToColumns(row: PdfTextItem[], columns: PdfColumn[]): string[] {
    const cells = columns.map(() => "");
    const moneyColIdxs = columns
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => /deposit|withdrawal|debit|credit|amount|balance/.test(c.label))
      .sort((a, b) => a.c.xMid - b.c.xMid)
      .map(({ i }) => i);

    for (const item of row) {
      let colIdx = -1;

      // Money figures: zone by midpoints between Deposit / Withdrawal / Balance headers
      // (right-aligned PDF values sit between headers; rebalanceMoneyCells fixes edge cases)
      if (isMoneyTokenText(item.text) && moneyColIdxs.length > 0) {
        if (moneyColIdxs.length === 1) {
          colIdx = moneyColIdxs[0];
        } else {
          colIdx = moneyColIdxs[moneyColIdxs.length - 1];
          for (let m = 0; m < moneyColIdxs.length - 1; m++) {
            const leftIdx = moneyColIdxs[m];
            const rightIdx = moneyColIdxs[m + 1];
            const leftLabel = columns[leftIdx].label;
            const rightLabel = columns[rightIdx].label;
            const left = columns[leftIdx].xMid;
            const right = columns[rightIdx].xMid;
            // UOB right-aligns Withdrawal toward Balance — give Withdrawal a wider right zone
            let ratio = 0.5;
            if (/withdrawal|debit/.test(leftLabel) && /balance/.test(rightLabel)) ratio = 0.72;
            else if (/deposit|credit/.test(leftLabel) && /withdrawal|debit/.test(rightLabel)) ratio = 0.55;
            const boundary = left + (right - left) * ratio;
            if (item.x < boundary) {
              colIdx = leftIdx;
              break;
            }
          }
        }
      } else {
        colIdx = columns.findIndex((col) => item.x >= col.xStart && item.x < col.xEnd);
        if (colIdx < 0) {
          let bestDist = Infinity;
          for (let i = 0; i < columns.length; i++) {
            const dist = Math.abs(item.x - columns[i].xMid);
            if (dist < bestDist) {
              bestDist = dist;
              colIdx = i;
            }
          }
        }
      }

      if (colIdx >= 0) {
        cells[colIdx] += (cells[colIdx] ? " " : "") + item.text;
      }
    }
    return cells.map((c) => c.trim());
  }

  /**
   * Fix money cells when PDF right-alignment drops Deposit/Withdrawal into Balance
   * (common on UOB: Deposit | Withdrawal | Ledger Balance).
   */
  function rebalanceMoneyCells(
    cells: string[],
    signedCol: number,
    balanceCol: number,
    depositCol: number,
    withdrawalCol: number,
  ): string[] {
    if (balanceCol < 0) return cells;
    const out = [...cells];
    const bal = (out[balanceCol] || "").trim();

    if (signedCol >= 0 && !(out[signedCol] || "").trim()) {
      const pair = bal.match(/^([+-]\s*\d[\d,]*\.\d{2})\s+(\d[\d,]*\.\d{2})$/);
      if (pair) {
        out[signedCol] = pair[1].replace(/\s+/g, "");
        out[balanceCol] = pair[2];
        return out;
      }
      const onlySigned = bal.match(/^([+-]\s*\d[\d,]*\.\d{2})$/);
      if (onlySigned) {
        out[signedCol] = onlySigned[1].replace(/\s+/g, "");
        out[balanceCol] = "";
        return out;
      }
    }

    if (depositCol >= 0 && withdrawalCol >= 0) {
      let dep = (out[depositCol] || "").trim();
      let wdr = (out[withdrawalCol] || "").trim();

      // Withdrawal cell: "0.00 657.27" while ledger is already in balance
      {
        const wdrParts = [...wdr.matchAll(/\d[\d,]*\.\d{2}/g)].map((m) => m[0]);
        if (wdrParts.length >= 2 && isZeroMoney(wdrParts[0]) && !isZeroMoney(wdrParts[1])) {
          const ledgerAlready = (out[balanceCol] || "").trim();
          out[depositCol] = dep && !isZeroMoney(dep) ? dep : "0.00";
          if (ledgerAlready) {
            out[withdrawalCol] = wdrParts[1];
          } else {
            // "0.00 runningBal" only in withdrawal (deposit row)
            out[withdrawalCol] = "0.00";
            out[balanceCol] = wdrParts[1];
          }
          dep = (out[depositCol] || "").trim();
          wdr = (out[withdrawalCol] || "").trim();
        }
      }

      if (!(out[balanceCol] || "").trim()) {
        const gluedDep = dep.match(/^(\d[\d,]*\.\d{2})\s+(\d[\d,]*\.\d{2})$/);
        if (gluedDep && (!wdr || isZeroMoney(wdr))) {
          out[depositCol] = gluedDep[1];
          out[balanceCol] = gluedDep[2];
          dep = out[depositCol];
        }
      }

      dep = (out[depositCol] || "").trim();
      wdr = (out[withdrawalCol] || "").trim();
      let balParts = [...(out[balanceCol] || "").matchAll(/\d[\d,]*\.\d{2}/g)].map((m) => m[0]);

      // Deposit filled; balance holds "0.00 runningBalance"
      if (dep && !isZeroMoney(dep) && (!wdr || isZeroMoney(wdr)) && balParts.length >= 2 && isZeroMoney(balParts[0])) {
        out[withdrawalCol] = balParts[0];
        out[balanceCol] = balParts[balParts.length - 1];
        return out;
      }

      // deposit empty/0, withdrawal empty/0, balance "txnAmt runningBal" → withdrawal
      if ((!dep || isZeroMoney(dep)) && (!wdr || isZeroMoney(wdr)) && balParts.length >= 2) {
        out[depositCol] = "0.00";
        out[withdrawalCol] = balParts[0];
        out[balanceCol] = balParts[balParts.length - 1];
        return out;
      }

      if (balParts.length >= 2 && wdr && !isZeroMoney(wdr)) {
        out[balanceCol] = balParts[balParts.length - 1];
        return out;
      }
      if (balParts.length >= 2 && dep && !isZeroMoney(dep)) {
        out[balanceCol] = balParts[balParts.length - 1];
        return out;
      }
    }

    return out;
  }

  function findPdfColumn(columns: PdfColumn[], patterns: RegExp[]): number {
    return columns.findIndex((c) => patterns.some((p) => p.test(c.label)));
  }

  function parsePdfTableStatement(rows: PdfTextItem[][]): ParsedStatementRow[] {
    const header = findPdfTableHeader(rows);
    if (!header) return [];

    const { headerIdx, columns } = header;
    const serialCol = findPdfColumn(columns, [/^(#|s\.?\s*no|sr)/]);
    const txnDateCol = findPdfColumn(columns, [/transaction\s*date/, /posting\s*date/, /^txn\s*date$/, /^trans\.?\s*date$/, /^date$/]);
    const valueDateCol = findPdfColumn(columns, [/value\s*date/]);
    const stmtDateCol = findPdfColumn(columns, [/statement\s*date/]);
    // Never treat Statement Date as the transaction date column
    const effectiveTxnDateCol =
      txnDateCol >= 0 && txnDateCol !== stmtDateCol
        ? txnDateCol
        : txnDateCol >= 0 && valueDateCol >= 0 && txnDateCol === valueDateCol
          ? txnDateCol
          : txnDateCol >= 0 && stmtDateCol < 0
            ? txnDateCol
            : -1;
    // When header labels both date columns as "date", pick leftmost as txn and next as value
    let resolvedTxnCol = effectiveTxnDateCol;
    let resolvedValueCol = valueDateCol;
    if (resolvedTxnCol < 0) {
      const dateCols = columns
        .map((c, idx) => ({ c, idx }))
        .filter(({ c }) => /\bdate\b/.test(c.label) && !/statement/.test(c.label));
      if (dateCols.length >= 1) resolvedTxnCol = dateCols[0].idx;
      if (dateCols.length >= 2 && resolvedValueCol < 0) resolvedValueCol = dateCols[1].idx;
    }
    const descCol = findPdfColumn(columns, [/transaction\s*details/, /description/, /narration/, /particulars/, /\bdetails\b/]);
    const refCol = findPdfColumn(columns, [/chq/, /ref\s*no/, /reference/, /cheque/]);
    const depositCol = findPdfColumn(columns, [/^deposit\b/, /^credit$/, /^deposits?\b/]);
    const withdrawalCol = findPdfColumn(columns, [/^withdrawal\b/, /^debit$/, /^withdrawals?\b/]);
    const signedAmountCol = findPdfColumn(columns, [/debit\s*\/\s*credit/, /dr\s*\/\s*cr/]);
    const amountCol = findPdfColumn(columns, [/^amount$/, /txn\s*amount/]);
    const balanceCol = findPdfColumn(columns, [/ledger\s*balance/, /running\s*balance/, /^balance$/]);
    const stmtDateFallbackCol = stmtDateCol >= 0 && stmtDateCol !== resolvedTxnCol ? stmtDateCol : -1;

    // Stop before bank messages / legal footer pages
    let endIdx = rows.length;
    for (let i = headerIdx + 1; i < rows.length; i++) {
      const t = rows[i].map((c) => c.text).join(" ").toLowerCase();
      if (/messages?\s+for\s+you/.test(t) || /deposit\s+insurance\s+scheme/.test(t)) {
        endIdx = i;
        break;
      }
    }

    const mergedRows: PdfTextItem[][] = [];
    let pendingDescItems: PdfTextItem[] = [];

    for (let i = headerIdx + 1; i < endIdx; i++) {
      const row = rows[i];
      const rowText = row.map((c) => c.text).join(" ");
      if (isPdfJunkRow(rowText)) continue;
      if (rowTextLooksLikeHeader(row)) continue;
      // Totals / notes after transactions
      if (/^total\s+deposits|^total\s+withdrawals|^note\b|balances\s+and\s+details\s+reflected/i.test(rowText)) {
        break;
      }

      const cells = rebalanceMoneyCells(
        assignPdfRowToColumns(row, columns),
        signedAmountCol,
        balanceCol,
        depositCol,
        withdrawalCol,
      );
      const serialRaw = serialCol >= 0 ? cells[serialCol].trim() : "";
      const serialMatch = resolvedTxnCol >= 0 ? cells[resolvedTxnCol].match(/^(\d+)\b/) : null;
      const serial =
        /^\d+$/.test(serialRaw)
          ? serialRaw
          : (serialMatch ? serialMatch[1] : "");
      const hasNewSerial = /^\d+$/.test(serial);
      const extracted = extractSignedAmountFromCells(cells, signedAmountCol, depositCol, withdrawalCol, amountCol, balanceCol);
      const descText = descCol >= 0 ? cells[descCol].trim() : "";
      const txnDateText = resolvedTxnCol >= 0 ? cells[resolvedTxnCol].trim() : "";
      const stmtDateText = stmtDateFallbackCol >= 0 ? cells[stmtDateFallbackCol].trim() : "";
      const hasAnyDate = !!extractDateFromText(txnDateText) || !!extractDateFromText(stmtDateText);

      if (!extracted && !hasAnyDate && !descText && !hasNewSerial) continue;
      if (/account\s*statement|customer\s*id|account\s*no|dbs\s+bank\s+ltd|statement\s+generated|account\s+balance|available\s+balance/i.test(rowText) && !extracted && !hasAnyDate) continue;

      // UOB: only amount rows open a new transaction. Date/description lines buffer
      // or merge as continuation — never invent a txn from a date-only line.
      if (!extracted) {
        if (mergedRows.length > 0 && descText && !hasAnyDate) {
          const prev = mergedRows[mergedRows.length - 1];
          for (const item of row) {
            const match = prev.find((p) => Math.abs(p.x - item.x) < 30);
            if (match) match.text = `${match.text} ${item.text}`.replace(/\s+/g, " ").trim();
            else prev.push({ ...item });
          }
          prev.sort((a, b) => a.x - b.x);
        } else {
          pendingDescItems.push(...row.map((item) => ({ ...item })));
        }
        continue;
      }

      const prevHasAmount =
        mergedRows.length > 0 &&
        !!extractSignedAmountFromCells(
          rebalanceMoneyCells(
            assignPdfRowToColumns(mergedRows[mergedRows.length - 1], columns),
            signedAmountCol,
            balanceCol,
            depositCol,
            withdrawalCol,
          ),
          signedAmountCol,
          depositCol,
          withdrawalCol,
          amountCol,
          balanceCol,
        );

      const startsNewTxn = hasNewSerial || mergedRows.length === 0 || prevHasAmount;

      if (startsNewTxn) {
        const newRow = row.map((item) => ({ ...item }));
        if (pendingDescItems.length) {
          for (const item of pendingDescItems) {
            const match = newRow.find((p) => Math.abs(p.x - item.x) < 40);
            if (match) match.text = `${item.text} ${match.text}`.replace(/\s+/g, " ").trim();
            else newRow.push({ ...item });
          }
          newRow.sort((a, b) => a.x - b.x);
          pendingDescItems = [];
        }
        mergedRows.push(newRow);
        continue;
      }

      const prev = mergedRows[mergedRows.length - 1];
      for (const item of row) {
        const match = prev.find((p) => Math.abs(p.x - item.x) < 30);
        if (match) match.text = `${match.text} ${item.text}`.replace(/\s+/g, " ").trim();
        else prev.push({ ...item });
      }
      prev.sort((a, b) => a.x - b.x);
    }

    const out: ParsedStatementRow[] = [];

    for (const row of mergedRows) {
      const rowText = row.map((c) => c.text).join(" ");
      if (isPdfJunkRow(rowText)) continue;

      const cells = rebalanceMoneyCells(
        assignPdfRowToColumns(row, columns),
        signedAmountCol,
        balanceCol,
        depositCol,
        withdrawalCol,
      );
      const extracted = extractSignedAmountFromCells(cells, signedAmountCol, depositCol, withdrawalCol, amountCol, balanceCol);
      if (!extracted) continue;

      const desc = descCol >= 0 ? cells[descCol].trim() : "";
      if (!desc && resolvedTxnCol < 0 && stmtDateFallbackCol < 0) continue;
      if (/statement\s+generated|\bpage\b.*\bof\b|total\s+deposits|total\s+withdrawals/i.test(rowText)) continue;
      if (extracted.amount > 0 && extracted.amount < 3 && /page|generated/i.test(rowText)) continue;

      // UOB: Statement Date on the amount row is the date shown on the statement.
      // Transaction Date (may be previous calendar day) goes to Value Date — never override.
      const stmtRaw = stmtDateFallbackCol >= 0 ? cells[stmtDateFallbackCol].trim() : "";
      const txnDtRaw = resolvedTxnCol >= 0 ? cells[resolvedTxnCol].trim() : "";
      const valueColRaw = resolvedValueCol >= 0 ? cells[resolvedValueCol].trim() : "";
      const primaryRaw = (stmtRaw && extractDateFromText(stmtRaw) ? stmtRaw : "") ||
        (txnDtRaw && extractDateFromText(txnDtRaw) ? txnDtRaw : "") ||
        valueColRaw;
      const secondaryRaw =
        stmtRaw && txnDtRaw && extractDateFromText(stmtRaw) && extractDateFromText(txnDtRaw)
          ? txnDtRaw
          : valueColRaw || undefined;

      const built = buildStatementRow({
        txnDateRaw: primaryRaw,
        valueDateRaw: secondaryRaw,
        description: desc,
        refNo: refCol >= 0 ? cells[refCol].trim() : undefined,
        extracted,
        balanceRaw: balanceCol >= 0 ? cells[balanceCol] : undefined,
      });

      if (!built) continue;

      // Never let narration/ref codes replace the column date
      const primaryParsed = extractDateFromText(primaryRaw);
      if (primaryParsed) {
        built.date = primaryParsed.iso;
        built.dateDisplay = primaryParsed.matched;
      }
      if (secondaryRaw) {
        const secondaryParsed = extractDateFromText(secondaryRaw);
        if (secondaryParsed) {
          built.valueDate = secondaryParsed.iso;
          built.valueDateDisplay = secondaryParsed.matched;
        }
      }
      out.push(built);
    }

    return out;
  }

  function extractAmountsFromLine(cleaned: string, afterIndex = 0): Array<{ raw: string; value: number; hint: string; index: number }> {
    const amountTokenRe = /([+-]\s*\d[\d,]*\.\d{2}|[+-]\d[\d,]*\.\d{2}|\d[\d,]*\.\d{2})/g;
    const amounts: Array<{ raw: string; value: number; hint: string; index: number }> = [];
    let m: RegExpExecArray | null;
    amountTokenRe.lastIndex = 0;
    while ((m = amountTokenRe.exec(cleaned)) !== null) {
      if (m.index < afterIndex) continue;
      const rawNum = m[1].replace(/\s+/g, "");
      if (isTimeAmountToken(cleaned, m.index, rawNum)) continue;
      const signed = parseSignedAmount(rawNum);
      if (!signed) continue;
      const value = signed.type === "debit" ? -signed.amount : signed.amount;
      amounts.push({
        raw: m[0],
        value,
        hint: signed.type === "debit" ? "debit" : "credit",
        index: m.index,
      });
    }
    return amounts;
  }

  function parsePdfLineStatement(lines: string[]): ParsedStatementRow[] {
    const dateRe =
      /(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}|\d{1,2}[\/\-.][A-Za-z]{3,9}[\/\-.]\d{2,4}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2})/g;
    const rows: ParsedStatementRow[] = [];
    let pendingDate = "";
    let pendingDateDisplay = "";
    let pendingDesc: string[] = [];

    function flushPendingAmounts(line: string) {
      const amounts = extractAmountsFromLine(line, 0);
      const pick = pickStatementAmount(amounts);
      if (!pick) return false;

      let description = pendingDesc.join(" ").trim();
      if (!description) {
        description = line;
        for (const dm of line.matchAll(dateRe)) description = description.replace(dm[0], " ");
        description = description.replace(pick.raw, " ");
        description = description.replace(/\d{1,2}:\d{2}(:\d{2})?(\s*(AM|PM))?/gi, " ");
        description = description.replace(/\d{1,3}(?:,\d{3})*(?:\.\d{2})/g, " ");
        description = description.replace(/\s+/g, " ").trim();
      }

      if (!description || looksLikeDateOrTime(description)) description = "Bank transaction";
      if (/^(total|balance|opening|closing)/i.test(description)) return false;

      const descDate = extractDateFromText(description);
      let rowDate = pendingDate || "—";
      let rowDateDisplay = pendingDateDisplay || undefined;
      if (descDate) {
        rowDate = descDate.iso;
        rowDateDisplay = descDate.display;
        if (description.trimStart().toLowerCase().startsWith(descDate.matched.toLowerCase())) {
          description = description
            .trimStart()
            .slice(descDate.matched.length)
            .replace(/^[\s,;|:–—-]+/, "")
            .trim() || "Bank transaction";
        }
        pendingDate = descDate.iso;
        pendingDateDisplay = descDate.display;
      }

      rows.push({
        date: rowDate,
        dateDisplay: rowDateDisplay,
        description,
        amount: Math.abs(pick.value),
        type: pick.type ?? normalizeType(pick.value < 0 ? "debit" : "credit", pick.value),
      });
      pendingDesc = [];
      return true;
    }

    for (const line of lines) {
      const cleaned = line.replace(/\s+/g, " ").trim();
      if (!cleaned || cleaned.length < 4) continue;
      if (/^(date|description|amount|balance|particulars|debit|credit|statement|deposit|withdrawal|ledger)/i.test(cleaned)) continue;
      // Never treat statement header / period lines as a transaction date for following rows
      if (/account\s*statement|statement\s*(period|date|from|to)|period\s*from|as\s*of\b/i.test(cleaned) && !extractAmountsFromLine(cleaned, 0).length) {
        continue;
      }

      const dateMatches = [...cleaned.matchAll(dateRe)];
      const amounts = extractAmountsFromLine(cleaned, 0);

      if (dateMatches.length > 0) {
        // Prefer Transaction Date (2nd) when Statement Date + Txn Date both present
        const dateMatch = dateMatches.length > 1 ? dateMatches[1] : dateMatches[0];
        const parsedDt = parseTxnDateCell(dateMatch[0]);
        // Only adopt as pending txn date when it looks like a real day token (not bare header noise)
        if (parsedDt.iso) {
          pendingDate = parsedDt.iso;
          pendingDateDisplay = parsedDt.display;
        }
        const dateEndIndex = (dateMatch.index ?? 0) + dateMatch[0].length;

        if (amounts.some((a) => a.index >= dateEndIndex)) {
          let descPart = cleaned;
          for (const dm of dateMatches) descPart = descPart.replace(dm[0], " ");
          descPart = descPart.replace(/\d{1,2}:\d{2}(:\d{2})?(\s*(AM|PM))?/gi, " ");
          for (const a of amounts) descPart = descPart.replace(a.raw, " ");
          descPart = descPart.replace(/\s+/g, " ").trim();
          pendingDesc = descPart && !looksLikeDateOrTime(descPart) ? [descPart] : [];
          flushPendingAmounts(cleaned);
          continue;
        }

        let descPart = cleaned;
        for (const dm of dateMatches) descPart = descPart.replace(dm[0], " ");
        descPart = descPart.replace(/\d{1,2}:\d{2}(:\d{2})?(\s*(AM|PM))?/gi, " ");
        descPart = descPart.replace(/\s+/g, " ").trim();
        if (descPart && !looksLikeDateOrTime(descPart)) pendingDesc.push(descPart);
        continue;
      }

      // Narration-only line may still carry 17-Apr-26 at the start — capture it as pending date
      const narrDate = extractDateFromText(cleaned);
      if (narrDate && amounts.length === 0) {
        pendingDate = narrDate.iso;
        pendingDateDisplay = narrDate.display;
        let descPart = cleaned;
        if (descPart.trimStart().toLowerCase().startsWith(narrDate.matched.toLowerCase())) {
          descPart = descPart
            .trimStart()
            .slice(narrDate.matched.length)
            .replace(/^[\s,;|:–—-]+/, "")
            .trim();
        }
        if (descPart && !looksLikeDateOrTime(descPart)) pendingDesc.push(descPart);
        continue;
      }

      if (amounts.length > 0 && flushPendingAmounts(cleaned)) continue;

      if (!looksLikeDateOrTime(cleaned) && !/^\d+\.\d{2}/.test(cleaned)) {
        pendingDesc.push(cleaned);
      }
    }

    return rows;
  }

  function parsePdfLineStatementSingleLine(lines: string[]): ParsedStatementRow[] {
    const dateRe =
      /(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}|\d{1,2}[\/\-.][A-Za-z]{3,9}[\/\-.]\d{2,4}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2})/g;
    const rows: ParsedStatementRow[] = [];

    for (const line of lines) {
      const cleaned = line.replace(/\s+/g, " ").trim();
      if (!cleaned || cleaned.length < 6) continue;
      if (/^(date|description|amount|balance|particulars|debit|credit|statement|deposit|withdrawal|ledger)/i.test(cleaned)) continue;
      if (/account\s*statement|statement\s*(period|date)|as\s*of\b/i.test(cleaned) && extractAmountsFromLine(cleaned, 0).length === 0) continue;

      const dateMatches = [...cleaned.matchAll(dateRe)];
      const narrDate = extractDateFromText(cleaned);
      if (dateMatches.length === 0 && !narrDate) continue;

      const dateMatch = dateMatches.length > 1 ? dateMatches[1] : dateMatches[0];
      const chosenRaw = narrDate?.matched || dateMatch?.[0] || "";
      const dateEndIndex = dateMatch
        ? (dateMatch.index ?? 0) + dateMatch[0].length
        : cleaned.toLowerCase().indexOf(chosenRaw.toLowerCase()) + chosenRaw.length;
      const amounts = extractAmountsFromLine(cleaned, Math.max(0, dateEndIndex));
      const pick = pickStatementAmount(amounts);
      if (!pick) continue;

      let description = cleaned;
      for (const dm of dateMatches) description = description.replace(dm[0], " ");
      if (narrDate) description = description.replace(narrDate.matched, " ");
      description = description.replace(pick.raw, " ");
      description = description.replace(/\d{1,2}:\d{2}(:\d{2})?(\s*(AM|PM))?/gi, " ");
      description = description.replace(/\d{1,3}(?:,\d{3})*(?:\.\d{2})/g, " ");
      description = description.replace(/\s+/g, " ").trim();
      if (!description || /^(total|balance|opening|closing)/i.test(description)) continue;
      if (looksLikeDateOrTime(description)) continue;

      const parsedDt = narrDate
        ? { iso: narrDate.iso, display: narrDate.display }
        : parseTxnDateCell(chosenRaw);
      rows.push({
        date: parsedDt.iso || formatCellDate(chosenRaw),
        dateDisplay: parsedDt.display,
        description,
        amount: Math.abs(pick.value),
        type: pick.type ?? normalizeType(pick.value < 0 ? "debit" : "credit", pick.value),
      });
    }
    return rows;
  }

  function headerMatches(header: string, patterns: RegExp[]) {
    const h = header.trim().toLowerCase().replace(/\([^)]*\)/g, "").replace(/[₹$]/g, "").replace(/\s+/g, " ");
    return patterns.some((p) => p.test(h));
  }

  /** Read amount from Debit/Credit, Deposit, or Withdrawal — never from Balance. */
  function extractSignedAmountFromCells(
    cells: string[],
    signedCol: number,
    depositCol: number,
    withdrawalCol: number,
    amountCol: number,
    balanceCol = -1,
  ): { amount: number; type: "credit" | "debit" } | null {
    if (signedCol >= 0 && signedCol !== balanceCol) {
      const signed = parseSignedAmount(cells[signedCol]);
      if (signed) return signed;
    }
    if (amountCol >= 0 && amountCol !== signedCol && amountCol !== balanceCol) {
      const signed = parseSignedAmount(cells[amountCol]);
      if (signed) return signed;
    }
    // Separate Deposit / Withdrawal columns (DBS / UOB)
    const pickNonZero = (raw: string): number | null => {
      const parts = [...String(raw || "").matchAll(/\d[\d,]*\.\d{2}/g)].map((m) => parseAmountValue(m[0]));
      for (const v of parts) {
        if (v != null && Math.abs(v) > 0) return v;
      }
      return parseAmountValue(raw);
    };
    const withdrawalVal =
      withdrawalCol >= 0 && withdrawalCol !== balanceCol ? pickNonZero(cells[withdrawalCol]) : null;
    const depositVal =
      depositCol >= 0 && depositCol !== balanceCol ? pickNonZero(cells[depositCol]) : null;
    const hasWithdrawal = withdrawalVal != null && Math.abs(withdrawalVal) > 0;
    const hasDeposit = depositVal != null && Math.abs(depositVal) > 0;
    if (hasWithdrawal && !hasDeposit) return { amount: Math.abs(withdrawalVal!), type: "debit" };
    if (hasDeposit && !hasWithdrawal) return { amount: Math.abs(depositVal!), type: "credit" };
    if (hasWithdrawal && hasDeposit) {
      return Math.abs(withdrawalVal!) >= Math.abs(depositVal!)
        ? { amount: Math.abs(withdrawalVal!), type: "debit" }
        : { amount: Math.abs(depositVal!), type: "credit" };
    }
    // Scan non-balance cells for explicit +/- amounts only
    for (let i = 0; i < cells.length; i++) {
      if (i === balanceCol) continue;
      const t = String(cells[i] ?? "").trim();
      if (!/^[+-]/.test(t)) continue;
      const signed = parseSignedAmount(t);
      if (signed) return signed;
    }
    return null;
  }

  function appendRefToDescription(description: string, ref: string): string {
    const r = ref.trim();
    if (!r || description.includes(r)) return description;
    return description ? `${description} | Ref: ${r}` : r;
  }

  function pickColumn(headers: string[], patterns: RegExp[]) {
    const idx = headers.findIndex((h) => headerMatches(h, patterns));
    return idx >= 0 ? idx : -1;
  }

  function parseExcelStatement(buffer: ArrayBuffer, isCsv = false) {
    const workbook = isCsv
      ? XLSX.read(new TextDecoder("utf-8").decode(buffer), { type: "string", cellDates: true })
      : XLSX.read(buffer, { type: "array", cellDates: true });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) throw new Error("Excel file has no sheets.");

    // Raw rows — find the header row (bank exports often have title rows above)
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: "",
      raw: true,
      blankrows: false,
    }) as unknown[][];

    if (!aoa.length) throw new Error("Excel sheet is empty.");

    const datePats = [/transaction\s*date/, /value\s*date/, /posting\s*date/, /^(txn\s*)?date$/, /^trans\.?\s*date$/, /^dt$/];
    const statementDatePats = [/statement\s*date/];
    const descPats = [/description/, /narration/, /particulars/, /details/, /memo/, /remarks?/, /transaction\s*details/, /^payee$/, /^text$/];
    const amountPats = [/^amount$/, /^amt\.?$/, /^value$/, /txn\s*amount/, /transaction\s*amount/, /debit\s*\/\s*credit/, /dr\s*\/\s*cr/];
    const typePats = [/^type$/, /dr\s*\/\s*cr/, /credit\s*\/\s*debit/, /txn\s*type/, /transaction\s*type/, /^cd$/];
    const debitPats = [/^debit$/, /^dr$/, /withdrawal/, /money\s*out/, /paid\s*out/, /^withdrawals?$/, /debit\s*amount/];
    const creditPats = [/^credit$/, /^cr$/, /deposit/, /money\s*in/, /paid\s*in/, /^deposits?$/, /credit\s*amount/];
    const balancePats = [/ledger\s*balance/, /running\s*balance/, /closing\s*balance/, /available\s*balance/, /balance/];
    const refPats = [/chq/, /ref\s*no/, /reference/, /cheque/];
    const serialPats = [/^(#|s\.?\s*no|sr\.?\s*no|serial)$/];

    let headerRowIdx = -1;
    let headers: string[] = [];

    for (let i = 0; i < Math.min(aoa.length, 30); i++) {
      const cells = (aoa[i] || []).map((c) => String(c ?? "").trim());
      if (cells.filter(Boolean).length < 2) continue;
      const hasDate = cells.some((c) => headerMatches(c, datePats));
      const hasDesc = cells.some((c) => headerMatches(c, descPats));
      const hasAmt =
        cells.some((c) => headerMatches(c, amountPats)) ||
        cells.some((c) => headerMatches(c, debitPats)) ||
        cells.some((c) => headerMatches(c, creditPats));
      if (hasDate && (hasDesc || hasAmt)) {
        headerRowIdx = i;
        headers = cells;
        break;
      }
    }

    // Fallback: first non-empty row as headers
    if (headerRowIdx < 0) {
      headerRowIdx = aoa.findIndex((r) => (r || []).some((c) => String(c ?? "").trim()));
      if (headerRowIdx < 0) throw new Error("Excel sheet is empty.");
      headers = (aoa[headerRowIdx] || []).map((c) => String(c ?? "").trim());
    }

    const signedAmountIdx = pickColumn(headers, [/debit\s*\/\s*credit/, /dr\s*\/\s*cr/]);
    const dateIdx = pickColumn(headers, [/transaction\s*date/, /posting\s*date/, /^(txn\s*)?date$/, /^trans\.?\s*date$/, /^dt$/]);
    const valueDateIdx = pickColumn(headers, [/value\s*date/]);
    const statementDateIdx = pickColumn(headers, statementDatePats);
    const descIdx = pickColumn(headers, descPats);
    const amountIdx = pickColumn(headers, amountPats);
    const typeIdx = pickColumn(headers, typePats);
    const debitIdx = pickColumn(headers, debitPats);
    const creditIdx = pickColumn(headers, creditPats);
    const balanceIdx = pickColumn(headers, balancePats);
    const refIdx = pickColumn(headers, refPats);
    const serialIdx = pickColumn(headers, serialPats);

    const effectiveAmountIdx = signedAmountIdx >= 0 ? signedAmountIdx : amountIdx;

    const excludedFromScan = new Set(
      [dateIdx, valueDateIdx, statementDateIdx, descIdx, effectiveAmountIdx, typeIdx, balanceIdx, refIdx, serialIdx, debitIdx, creditIdx].filter((idx) => idx >= 0),
    );

    const rows: ParsedStatementRow[] = [];

    for (let i = headerRowIdx + 1; i < aoa.length; i++) {
      const row = aoa[i] || [];
      if (!row.some((c) => c !== "" && c != null)) continue;

      const cells = row.map((c) => String(c ?? "").trim());
      const serial = serialIdx >= 0 ? cells[serialIdx] : "";
      const rowText = cells.join(" ");

      let extracted = extractSignedAmountFromCells(
        cells,
        signedAmountIdx,
        creditIdx,
        debitIdx,
        effectiveAmountIdx,
        balanceIdx,
      );
      // Amount + Type columns (sample Excel / bank exports)
      if (!extracted && amountIdx >= 0 && typeIdx >= 0) {
        const val = parseAmountValue(cells[amountIdx]);
        if (val != null && Math.abs(val) > 0) {
          extracted = {
            amount: Math.abs(val),
            type: normalizeType(cells[typeIdx], val),
          };
        }
      } else if (extracted && typeIdx >= 0 && signedAmountIdx < 0 && debitIdx < 0 && creditIdx < 0) {
        extracted = {
          ...extracted,
          type: normalizeType(cells[typeIdx], extracted.type === "debit" ? -extracted.amount : extracted.amount),
        };
      }
      if (isStatementMetadata(rowText, serial, !!extracted)) continue;

      let description = descIdx >= 0 ? cells[descIdx] : "";
      if (!description) {
        description = row
          .map((c, idx) => ({ c, idx }))
          .filter(({ idx }) => !excludedFromScan.has(idx))
          .map(({ c }) => String(c ?? "").trim())
          .filter((t) => t && !/^[\d.,+\-]+$/.test(t) && !looksLikeDateOrTime(t))
          .join(" ")
          .trim();
      }

      const built = buildStatementRow({
        txnDateRaw: dateIdx >= 0 ? row[dateIdx] : (valueDateIdx >= 0 ? row[valueDateIdx] : ""),
        valueDateRaw: valueDateIdx >= 0 ? row[valueDateIdx] : undefined,
        description,
        refNo: refIdx >= 0 ? cells[refIdx] : undefined,
        extracted,
        balanceRaw: balanceIdx >= 0 ? row[balanceIdx] : undefined,
      });

      if (!built) continue;
      if (looksLikeDateOrTime(built.description)) continue;
      const descLower = built.description.toLowerCase();
      if (/^(total|balance|opening|closing|brought\s*forward|carried\s*forward)/i.test(descLower)) continue;

      rows.push(built);
    }

    if (rows.length === 0) {
      throw new Error(
        "No valid transactions found. Excel needs a header row with Date + Description, and Amount (or Debit/Credit) columns.",
      );
    }
    return rowsToTransactions(rows);
  }

  async function parsePdfStatement(buffer: ArrayBuffer) {
    const textRows = await extractPdfTextRows(buffer);
    if (textRows.length === 0) {
      throw new Error(
        "This PDF has no readable text (it may be a scanned image). Please download your statement as Excel (.xlsx) from your bank and upload that instead.",
      );
    }

    const lines = textRows.map((row) => row.map((c) => c.text).join(" "));

    // 1) Table layout (Statement Date | Transaction Date | Description | Deposit | Withdrawal | Balance)
    let parsed = parsePdfTableStatement(textRows);

    // 2) Multi-line PDF where date, description, and amounts are on separate lines
    if (parsed.length === 0) parsed = parsePdfLineStatement(lines);

    // 3) Single-line fallback
    if (parsed.length === 0) parsed = parsePdfLineStatementSingleLine(lines);

    if (parsed.length === 0) {
      throw new Error(
        "Could not read transactions from this PDF. Please download your bank statement as Excel (.xlsx) — it gives the most accurate results.",
      );
    }
    return rowsToTransactions(parsed);
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const name = file.name.toLowerCase();
    const isCsv = name.endsWith(".csv") || file.type === "text/csv";
    const isExcel =
      isCsv ||
      name.endsWith(".xlsx") ||
      name.endsWith(".xls") ||
      file.type.includes("sheet") ||
      file.type.includes("excel");
    const isPdf = name.endsWith(".pdf") || file.type === "application/pdf";

    if (!isExcel && !isPdf) {
      toast({
        title: "Unsupported file",
        description: "Upload Excel (.xlsx / .xls), CSV, or PDF.",
        variant: "destructive",
      });
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      let parsed: BankTransaction[];

      if (isExcel) {
        parsed = parseExcelStatement(buffer, isCsv);
      } else if (isPdf) {
        parsed = await parsePdfStatement(buffer);
      } else {
        return;
      }

      const { filtered, error: periodError, excluded, alignPeriod } = validateAndFilterStatementByPeriod(
        parsed,
        dateFrom,
        dateTo,
      );
      if (periodError) {
        toast({
          title: "Wrong statement period",
          description: periodError,
          variant: "destructive",
        });
        return;
      }

      if (alignPeriod) {
        setDateFrom(alignPeriod.from);
        setDateTo(alignPeriod.to);
        setTransactions(filtered);
        toast({
          title: "Statement Uploaded Successfully",
          description: `Period updated to statement dates (${formatPeriodDate(alignPeriod.from)} – ${formatPeriodDate(alignPeriod.to)}). Loaded ${filtered.length} transactions.`,
        });
        return;
      }

      setTransactions(filtered);
      toast({
        title: "Statement Uploaded Successfully",
        description:
          excluded > 0
            ? `Loaded ${filtered.length} transactions within ${formatPeriodDate(normalizeFilterDate(dateFrom))} – ${formatPeriodDate(normalizeFilterDate(dateTo))}. ${excluded} row(s) outside this period were skipped.`
            : `Parsed ${filtered.length} transactions from ${file.name}.`,
      });
    } catch (err: any) {
      toast({
        title: "Failed to parse statement",
        description: err?.message || "Please check the file format.",
        variant: "destructive",
      });
    }
  };

  // Download sample Excel template
  const handleDownloadSampleExcel = () => {
    const rows = [
      ["Date", "Description", "Amount", "Type"],
      ["2026-08-10", "PAYMENT ABC PTE LTD Ref: 12345", 1250.0, "credit"],
      ["2026-08-11", "UOB BANK CHARGE", 25.0, "debit"],
      ["2026-08-12", "PAYNOW XYZ PTE LTD Ref: PAY123", 2500.0, "credit"],
      ["2026-08-13", "ACME PTE LTD Ref: 67890", 3000.0, "credit"],
      ["2026-08-14", "GIRO CREDIT Ref: GIRO567", 1000.0, "credit"],
      ["2026-08-09", "DBS BANK CHARGES", 35.0, "debit"],
      ["2026-08-12", "PAYNOW RECEIPT - ABC PTE LTD", 250.0, "credit"],
      ["2026-08-15", "SUPPLIER PAYMENT - XYZ PTE LTD", 120.0, "debit"],
    ];
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Statement");
    XLSX.writeFile(workbook, "sample_bank_statement.xlsx");
  };

  // Report meta + rows (ID, Date, Description, credit, debit)
  const reportMeta = useMemo(() => {
    const bankAccount =
      accounts.find(a => String(a.id) === selectedAccount)?.name || "—";
    const period = `${formatPeriodDate(dateFrom)} - ${formatPeriodDate(dateTo)}`;
    const preparedBy =
      (user as { fullName?: string | null } | null)?.fullName?.trim() ||
      user?.username ||
      "Admin";
    const preparedOn = new Date().toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
    return { bankAccount, period, preparedBy, preparedOn };
  }, [accounts, selectedAccount, dateFrom, dateTo, user]);

  const reportTable = useMemo(() => {
    let totalCredit = 0;
    let totalDebit = 0;
    const rows = transactions.map((t) => {
      const credit = t.type === "credit" ? t.amount : 0;
      const debit = t.type === "debit" ? t.amount : 0;
      totalCredit += credit;
      totalDebit += debit;
      return {
        id: t.id,
        date: formatReportDate(t.date),
        description: t.description,
        credit,
        debit,
      };
    });
    return { rows, totalCredit, totalDebit };
  }, [transactions]);

// Statistics
  const stats = useMemo(() => {
    const total = transactions.length;
    const matched = transactions.filter(t => t.status === "matched");
    const needReview = transactions.filter(t => t.status === "need_review");
    const unmatched = transactions.filter(t => t.status === "unmatched");
    const ignored = transactions.filter(t => t.status === "ignored");

    const matchedAmt = matched.reduce((sum, t) => sum + t.amount, 0);
    const needReviewAmt = needReview.reduce((sum, t) => sum + t.amount, 0);
    const unmatchedAmt = unmatched.reduce((sum, t) => sum + t.amount, 0);
    const ignoredAmt = ignored.reduce((sum, t) => sum + t.amount, 0);

    return {
      totalCount: total,
      matchedCount: matched.length,
      matchedAmount: matchedAmt,
      needReviewCount: needReview.length,
      needReviewAmount: needReviewAmt,
      unmatchedCount: unmatched.length,
      unmatchedAmount: unmatchedAmt,
      ignoredCount: ignored.length,
      ignoredAmount: ignoredAmt,
      progressPercent: total > 0 ? Math.round((matched.length / total) * 100) : 0
    };
  }, [transactions]);

  // Step 3 / sidebar amounts from uploaded statement
  const reconSummary = useMemo(() => {
    const signedNet = (list: BankTransaction[]) =>
      list.reduce((sum, t) => sum + (t.type === "credit" ? t.amount : -t.amount), 0);

    const matched = transactions.filter(t => t.status === "matched");
    const pending = transactions.filter(t => t.status === "need_review" || t.status === "unmatched");
    const pendingCredits = pending.filter(t => t.type === "credit");
    const pendingDebits = pending.filter(t => t.type === "debit");

    const booksBalance = signedNet(matched);
    const depositsInTransit = pendingCredits.reduce((sum, t) => sum + t.amount, 0);
    const outstandingPayments = pendingDebits.reduce((sum, t) => sum + t.amount, 0);
    const bankStatementClosing = booksBalance;
    const adjustedBankBalance = bankStatementClosing + depositsInTransit - outstandingPayments;
    const difference = adjustedBankBalance - booksBalance;

    return {
      bankStatementClosing,
      depositsInTransit,
      outstandingPayments,
      adjustedBankBalance,
      booksBalance,
      difference,
      isBalanced: Math.abs(difference) < 0.005,
    };
  }, [transactions]);

  const ensureReportData = () => {
    if (transactions.length === 0) {
      toast({
        title: "No transactions",
        description: "Upload a bank statement before exporting the report.",
        variant: "destructive",
      });
      return false;
    }
    return true;
  };

  const handlePrintReport = () => {
    if (!ensureReportData()) return;
    const { rows, totalCredit, totalDebit } = reportTable;
    const { bankAccount, period, preparedBy, preparedOn } = reportMeta;
    const tableRows = rows
      .map(
        (r) =>
          `<tr>
            <td>${r.id}</td>
            <td>${r.date}</td>
            <td>${r.description.replace(/</g, "&lt;")}</td>
            <td style="text-align:right">${r.credit || ""}</td>
            <td style="text-align:right">${r.debit || ""}</td>
          </tr>`
      )
      .join("");
    const html = `<!DOCTYPE html>
<html><head><title>Reconciliation Report</title>
<style>
  body { font-family: Arial, sans-serif; padding: 24px; color: #111; }
  h1 { font-size: 18px; margin: 0 0 12px; }
  .meta { margin-bottom: 16px; font-size: 12px; }
  .meta div { display: flex; justify-content: space-between; max-width: 420px; margin: 4px 0; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #333; padding: 6px 8px; }
  th { background: #f3f4f6; text-align: left; }
  tfoot td { font-weight: bold; }
</style></head><body>
  <h1>Reconciliation</h1>
  <div class="meta">
    <div><span>Bank Account</span><strong>${bankAccount}</strong></div>
    <div><span>Period</span><strong>${period}</strong></div>
    <div><span>Prepared By</span><strong>${preparedBy}</strong></div>
    <div><span>Prepared On</span><strong>${preparedOn}</strong></div>
    <div><span>Status</span><strong style="color: ${reconSummary.isBalanced ? '#16a34a' : '#dc2626'}">${reconSummary.isBalanced ? "RECONCILED" : "NOT RECONCILED"}</strong></div>
    <div><span>Bank Balance</span><strong>${formatCurrency(reconSummary.adjustedBankBalance)}</strong></div>
    <div><span>Book Balance</span><strong>${formatCurrency(reconSummary.booksBalance)}</strong></div>
    <div><span>Difference</span><strong style="color: ${reconSummary.isBalanced ? '#16a34a' : '#dc2626'}">${formatCurrency(reconSummary.difference)}</strong></div>
  </div>
  <table>
    <thead>
      <tr><th>ID</th><th>Date</th><th>Description</th><th>credit</th><th>debit</th></tr>
    </thead>
    <tbody>${tableRows}</tbody>
    <tfoot>
      <tr>
        <td></td><td></td><td>Total</td>
        <td style="text-align:right">${totalCredit}</td>
        <td style="text-align:right">${totalDebit}</td>
      </tr>
    </tfoot>
  </table>
</body></html>`;
    const w = window.open("", "_blank", "width=900,height=700");
    if (!w) {
      toast({ title: "Popup blocked", description: "Allow popups to print the report.", variant: "destructive" });
      return;
    }
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 250);
  };

  const handleExportExcel = () => {
    if (!ensureReportData()) return;
    const { rows, totalCredit, totalDebit } = reportTable;
    const { bankAccount, period, preparedBy, preparedOn } = reportMeta;

    const sheetData: (string | number)[][] = [
      ["Reconciliation"],
      ["Bank Account", bankAccount],
      ["Period", period],
      ["Prepared By", preparedBy],
      ["Prepared On", preparedOn],
      ["Status", reconSummary.isBalanced ? "RECONCILED" : "NOT RECONCILED"],
      ["Bank Balance", formatCurrency(reconSummary.adjustedBankBalance)],
      ["Book Balance", formatCurrency(reconSummary.booksBalance)],
      ["Difference", formatCurrency(reconSummary.difference)],
      [],
      ["ID", "Date", "Description", "credit", "debit"],
      ...rows.map((r) => [
        r.id,
        r.date,
        r.description,
        r.credit || "",
        r.debit || "",
      ]),
      ["", "", "Total", totalCredit, totalDebit],
    ];

    const worksheet = XLSX.utils.aoa_to_sheet(sheetData);

    // Auto-fit column widths from cell content (so Date/Description don't clip)
    const colCount = 5;
    const colWidths = Array.from({ length: colCount }, () => 10);
    sheetData.forEach((row) => {
      for (let c = 0; c < colCount; c++) {
        const value = row[c];
        if (value === undefined || value === null || value === "") continue;
        const len = String(value).length + 2;
        colWidths[c] = Math.max(colWidths[c], Math.min(len, 55));
      }
    });
    // Minimums so Date / amounts never show as #####
    colWidths[0] = Math.max(colWidths[0], 8);
    colWidths[1] = Math.max(colWidths[1], 14);
    colWidths[2] = Math.max(colWidths[2], 28);
    colWidths[3] = Math.max(colWidths[3], 12);
    colWidths[4] = Math.max(colWidths[4], 12);
    worksheet["!cols"] = colWidths.map((wch) => ({ wch }));

    // Keep Date cells as text so Excel doesn't reformat/narrow them
    const headerRowIndex = sheetData.findIndex((r) => r[0] === "ID"); // 0-based; row with ID/Date/...
    rows.forEach((_, i) => {
      const cellRef = XLSX.utils.encode_cell({ r: headerRowIndex + 1 + i, c: 1 });
      const cell = worksheet[cellRef];
      if (cell) {
        cell.t = "s";
        cell.v = String(cell.v ?? "");
        cell.z = "@";
      }
    });

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Reconciliation");
    XLSX.writeFile(workbook, "reconciliation_report.xlsx");

    toast({ title: "Excel export ready", description: "Report downloaded with auto-sized columns." });
  };

  const handleDownloadPdf = () => {
    if (!ensureReportData()) return;
    const { rows, totalCredit, totalDebit } = reportTable;
    const { bankAccount, period, preparedBy, preparedOn } = reportMeta;
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    doc.setFontSize(16);
    doc.text("Reconciliation", 14, 18);
    doc.setFontSize(10);
    let y = 28;
    const metaLines = [
      ["Bank Account", bankAccount],
      ["Period", period],
      ["Prepared By", preparedBy],
      ["Prepared On", preparedOn],
      ["Status", reconSummary.isBalanced ? "RECONCILED" : "NOT RECONCILED"],
      ["Bank Balance", formatCurrency(reconSummary.adjustedBankBalance)],
      ["Book Balance", formatCurrency(reconSummary.booksBalance)],
      ["Difference", formatCurrency(reconSummary.difference)],
    ] as const;
    metaLines.forEach(([label, value]) => {
      doc.setFont("helvetica", "normal");
      doc.setTextColor(100);
      doc.text(label, 14, y);
      doc.setTextColor(20);
      doc.setFont("helvetica", "bold");
      doc.text(String(value), 55, y);
      y += 6;
    });
    (doc as any).autoTable({
      startY: y + 4,
      head: [["ID", "Date", "Description", "credit", "debit"]],
      body: [
        ...rows.map((r) => [
          String(r.id),
          r.date,
          r.description,
          r.credit ? String(r.credit) : "",
          r.debit ? String(r.debit) : "",
        ]),
        ["", "", "Total", String(totalCredit), String(totalDebit)],
      ],
      theme: "grid",
      headStyles: { fillColor: [243, 244, 246], textColor: 20, fontStyle: "bold", fontSize: 9 },
      bodyStyles: { fontSize: 9 },
      columnStyles: {
        0: { cellWidth: 14 },
        1: { cellWidth: 28 },
        2: { cellWidth: "auto" },
        3: { halign: "right", cellWidth: 28 },
        4: { halign: "right", cellWidth: 28 },
      },
      didParseCell: (data: any) => {
        if (data.section === "body" && data.row.index === rows.length) {
          data.cell.styles.fontStyle = "bold";
        }
      },
      margin: { left: 14, right: 14 },
    });
    doc.save("reconciliation_report.pdf");
    toast({ title: "PDF downloaded", description: "Reconciliation report PDF saved." });
  };


  // Filtered transactions for Step 1
  const filteredTransactions = useMemo(() => {
    const filtered = transactions.filter(t => {
      const matchesTab = 
        activeTab === "all" ||
        (activeTab === "matched" && t.status === "matched") ||
        (activeTab === "need_review" && t.status === "need_review") ||
        (activeTab === "unmatched" && t.status === "unmatched") ||
        (activeTab === "ignored" && t.status === "ignored");

      const matchesSearch =
        t.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (t.refNo || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        (t.matchedRef || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        (t.matchedDetails || "").toLowerCase().includes(searchQuery.toLowerCase());

      return matchesTab && matchesSearch;
    });
    return sortBankTransactions(filtered);
  }, [transactions, activeTab, searchQuery]);

  const { page: txPage, setPage: setTxPage, totalPages: txTotalPages, paginatedItems: paginatedTransactions } = usePagination(filteredTransactions);

  const handleCreateVoucherClick = (tx: BankTransaction) => {
    setSelectedTxForVoucher(tx);
    setVoucherType(tx.type === "debit" ? "payment" : "receipt");
    setVoucherDescription(tx.description);
    // Same GST Treatment options as Expenses — start on SELECT so user picks one
    setVoucherGstTreatment("select");

    // Auto select ledger account if possible
    if (tx.description.toLowerCase().includes("charge")) {
      const chargeAcc = accounts.find(a => a.name.toLowerCase().includes("charge"));
      if (chargeAcc) setLedgerAccount(String(chargeAcc.id));
    } else {
      const suspenseAcc = accounts.find(a => a.name.toLowerCase().includes("suspense"));
      if (suspenseAcc) setLedgerAccount(String(suspenseAcc.id));
    }
  };

  const handleSaveVoucher = async () => {
    if (!selectedTxForVoucher || !ledgerAccount || !selectedAccount) {
      toast({
        title: "Missing Information",
        description: "Please select a ledger account and ensure a bank account is selected.",
        variant: "destructive"
      });
      return;
    }
    if (!voucherGstTreatment || voucherGstTreatment === "select") {
      toast({
        title: "GST Treatment required",
        description: "Please select a GST Treatment before saving.",
        variant: "destructive",
      });
      return;
    }
    
    const ledgerAccId = parseInt(ledgerAccount);
    const bankAccId = parseInt(selectedAccount);
    const amount = selectedTxForVoucher.amount;

    // Build double-entry lines
    const lines = [];
    if (selectedTxForVoucher.type === "debit") {
      // Money leaving bank: Debit Expense/Ledger, Credit Bank
      lines.push({ accountId: ledgerAccId, description: voucherDesc, debit: amount, credit: 0 });
      lines.push({ accountId: bankAccId, description: voucherDesc, debit: 0, credit: amount });
    } else {
      // Money entering bank: Debit Bank, Credit Income/Ledger
      lines.push({ accountId: bankAccId, description: voucherDesc, debit: amount, credit: 0 });
      lines.push({ accountId: ledgerAccId, description: voucherDesc, debit: 0, credit: amount });
    }

    try {
      const result = await createJournalEntryMutation.mutateAsync({
        entryDate: selectedTxForVoucher.date,
        description: `Bank Reconciliation: ${voucherDesc}`,
        lines
      });

      // Update local state to matched
      setTransactions(prev => prev.map(t => {
        if (t.id === selectedTxForVoucher.id) {
          const matchedAcc = accounts.find(a => a.id === ledgerAccId);
          return {
            ...t,
            status: "matched",
            matchedType: "Journal Entry",
            matchedRef: `JE-${result.id}`,
            matchedDetails: matchedAcc ? `${matchedAcc.code} ${matchedAcc.name}` : "Reconciled Account"
          };
        }
        return t;
      }));

      setSelectedTxForVoucher(null);
      toast({
        title: "Voucher Created & Reconciled",
        description: `Successfully posted Journal Entry JE-${result.id} to the general ledger.`
      });
    } catch (err: any) {
      // Handled in mutation onError
    }
  };

  function applyBookMatch(tx: BankTransaction, cand: BookMatchCandidate) {
    setTransactions((prev) =>
      prev.map((t) =>
        t.id === tx.id
          ? {
              ...t,
              status: "matched" as const,
              matchedType: cand.matchedType,
              matchedRef: cand.matchedRef,
              matchedDetails: cand.matchedDetails,
              matchedJournalId: cand.journalEntryId,
              matchedSourceKey: cand.key,
            }
          : t,
      ),
    );
    toast({
      title: "Matched",
      description: `Linked to ${cand.matchedType} ${cand.matchedRef}${cand.matchedDetails ? ` — ${cand.matchedDetails}` : ""}.`,
    });
  }

  function openQuickMatchPopup(opts: Omit<QuickMatchDialogState, "open">) {
    setQuickMatchDialog({ open: true, ...opts });
  }

  function findBestBookMatches(
    tx: BankTransaction,
    candidates: BookMatchCandidate[],
  ): { best: BookMatchCandidate | null; runners: Array<{ cand: BookMatchCandidate; score: number }>; nearAmount: BookMatchCandidate[] } {
    const usedKeys = new Set(
      transactions
        .filter((t) => t.id !== tx.id && t.status === "matched" && t.matchedSourceKey)
        .map((t) => t.matchedSourceKey as string),
    );
    const usedJes = new Set(
      transactions
        .filter((t) => t.id !== tx.id && t.status === "matched" && t.matchedJournalId)
        .map((t) => t.matchedJournalId as number),
    );

    const scored: Array<{ cand: BookMatchCandidate; score: number }> = [];
    const nearAmount: BookMatchCandidate[] = [];

    for (const cand of candidates) {
      if (usedKeys.has(cand.key)) continue;
      if (cand.journalEntryId && usedJes.has(cand.journalEntryId)) continue;

      const score = scoreBookMatch(tx, cand);
      if (score >= 0) {
        scored.push({ cand, score });
        continue;
      }

      // Same direction + amount close but failed date/token gate → potential mismatch
      if (cand.direction === tx.type && amountsClose(tx.amount, cand.amount, 0.5)) {
        nearAmount.push(cand);
      } else if (cand.direction === tx.type && Math.abs(cand.amount - tx.amount) <= Math.max(1, tx.amount * 0.05)) {
        nearAmount.push(cand);
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const best = scored[0] && scored[0].score >= 100 ? scored[0].cand : null;
    return { best, runners: scored, nearAmount };
  }

  async function fetchFreshBookCandidates(): Promise<BookMatchCandidate[]> {
    if (!selectedAccount) return bookCandidates;
    const from = normalizeFilterDate(dateFrom) || dateFrom;
    const to = normalizeFilterDate(dateTo) || dateTo;
    const padFrom = (() => {
      if (!isValidIsoDate(from)) return from;
      const d = new Date(from + "T00:00:00");
      d.setDate(d.getDate() - 14);
      return d.toISOString().slice(0, 10);
    })();
    const padTo = (() => {
      if (!isValidIsoDate(to)) return to;
      const d = new Date(to + "T00:00:00");
      d.setDate(d.getDate() + 14);
      return d.toISOString().slice(0, 10);
    })();
    const qs = new URLSearchParams({ accountId: selectedAccount, from: padFrom, to: padTo });
    const [glRes, incRes, expRes] = await Promise.all([
      fetch(`/api/general-ledger?${qs}`, { credentials: "include" }),
      fetch("/api/income", { credentials: "include" }),
      fetch("/api/expenses", { credentials: "include" }),
    ]);
    const gl = glRes.ok ? await glRes.json() : { transactions: [] };
    const incomes = incRes.ok ? await incRes.json() : [];
    const expenses = expRes.ok ? await expRes.json() : [];
    return buildCandidatesFromSources(gl.transactions || [], incomes, expenses);
  }

  async function handleQuickMatch(tx: BankTransaction) {
    setQuickMatchLoadingId(tx.id);
    try {
      const candidates = await fetchFreshBookCandidates();
      const { best, runners, nearAmount } = findBestBookMatches(tx, candidates);
      const top = runners[0];
      const second = runners[1];

      // Clear unique match in books
      if (best && (!second || top.score - second.score >= 15 || second.score < 100)) {
        applyBookMatch(tx, best);
        return;
      }

      // Multiple equally good matches
      if (runners.length >= 2 && top && second && top.score >= 100 && top.score - second.score < 15) {
        openQuickMatchPopup({
          title: "Multiple matches found",
          message:
            "More than one voucher in the application matches this bank line (same amount / similar date). Quick Match cannot choose safely.",
          detail: `Bank: ${tx.type === "credit" ? "Inflow" : "Outflow"} S$ ${formatIndianAmount(tx.amount)} on ${tx.dateDisplay || formatPeriodDate(tx.date) || tx.date}.\nCandidates: ${runners
            .slice(0, 3)
            .map((r) => `${r.cand.matchedType} ${r.cand.matchedRef} (S$ ${formatIndianAmount(r.cand.amount)}, ${formatPeriodDate(r.cand.date)})`)
            .join("; ")}.`,
          tx,
          canCreateVoucher: true,
        });
        return;
      }

      // Amount-like voucher exists but date/details mismatch
      if (!best && nearAmount.length > 0) {
        const sample = nearAmount[0];
        const dayGap = daysBetweenIso(getTransactionSortDate(tx), sample.date);
        openQuickMatchPopup({
          title: "Mismatch — cannot Quick Match",
          message:
            "A similar voucher exists in the application, but it does not line up cleanly with this bank statement row (date or details differ).",
          detail: `Bank line: ${tx.description.slice(0, 120)}${tx.description.length > 120 ? "…" : ""}\nAmount: S$ ${formatIndianAmount(tx.amount)}\nClosest book voucher: ${sample.matchedType} ${sample.matchedRef} — S$ ${formatIndianAmount(sample.amount)} on ${formatPeriodDate(sample.date)}${dayGap != null ? ` (${dayGap} day${dayGap === 1 ? "" : "s"} apart)` : ""}.\nUse Create Voucher if this bank movement is not yet recorded, or fix the voucher and try again.`,
          tx,
          canCreateVoucher: true,
        });
        return;
      }

      // Nothing in application
      openQuickMatchPopup({
        title: "No match in application",
        message:
          "No matching receipt, payment, income, expense, or journal entry was found for this bank transaction.",
        detail: `Bank: ${tx.type === "credit" ? "Credit (inflow)" : "Debit (outflow)"} S$ ${formatIndianAmount(tx.amount)} · ${tx.dateDisplay || formatPeriodDate(tx.date) || tx.date}${tx.refNo ? ` · Ref ${tx.refNo}` : ""}.\nCreate a voucher first (or record the AR/AP payment), then Quick Match will link it.`,
        tx,
        canCreateVoucher: true,
      });
    } catch (err: any) {
      openQuickMatchPopup({
        title: "Quick Match failed",
        message: err?.message || "Could not search application vouchers. Please try again.",
        tx,
        canCreateVoucher: true,
      });
    } finally {
      setQuickMatchLoadingId(null);
    }
  }

  const handleActionClick = (tx: BankTransaction, action: "match" | "ignore" | "review") => {
    if (action === "match") {
      void handleQuickMatch(tx);
      return;
    }
    setTransactions(prev => prev.map(t => {
      if (t.id === tx.id) {
        if (action === "ignore") {
          return { ...t, status: "ignored" };
        } else if (action === "review") {
          return { ...t, status: "need_review" };
        }
      }
      return t;
    }));
    toast({
      title: `Transaction updated`,
      description: `Status changed to ${action}.`
    });
  };

  const formatCurrency = (v: number) => {
    return new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD" }).format(v);
  };

  return (
    <div className="space-y-6 pb-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[32px] font-bold leading-tight tracking-tight text-[#1E3A8A]">Bank Reconciliation</h1>
            {step === 4 && (
              <Badge className={reconSummary.isBalanced ? "bg-emerald-600 text-white" : "bg-rose-600 text-white"}>
                {reconSummary.isBalanced ? "Reconciled" : "Not Reconciled"}
              </Badge>
            )}
          </div>
        </div>

        {/* Wizard Steps indicator */}
        <div className="flex flex-wrap items-center gap-2 text-[14px] font-semibold">
          {[
            { n: 1, label: "1. Upload & Match" },
            { n: 2, label: "2. Review & Resolve" },
            { n: 3, label: "3. Reconciliation" },
            { n: 4, label: "4. Finish" },
          ].map((s, i) => (
            <div key={s.n} className="flex items-center gap-2">
              {i > 0 && <ChevronRight className="h-4 w-4 text-[#94A3B8]" />}
              <span
                className={
                  step === s.n
                    ? "rounded-full bg-[#2563EB] px-4 py-2 text-white shadow-[0_4px_12px_rgba(37,99,235,0.28)]"
                    : "rounded-full border border-[#E2E8F0] bg-white px-4 py-2 text-[#64748B]"
                }
              >
                {s.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* STEP 1: Match dashboard (empty landing upload page skipped — use Upload New below) */}
      {step === 1 && (
        <div className="space-y-6">
            {/* Filters + KPIs full width */}
            <div className="space-y-6">
                {/* Filters Bar */}
                <div className="min-w-0">
                  <div className="grid w-full grid-cols-1 items-center gap-2 rounded-2xl border border-[#E5E7EB] bg-white p-3 shadow-sm sm:grid-cols-[minmax(0,1.4fr)_minmax(130px,0.9fr)_auto_minmax(130px,0.9fr)_auto_auto] sm:gap-2.5 sm:p-3.5">
                    <select
                      value={selectedAccount}
                      onChange={(e) => setSelectedAccount(e.target.value)}
                      className="h-9 w-full min-w-0 truncate rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[15px] font-medium text-[#0F172A] shadow-sm focus:border-[#2563EB] focus:outline-none"
                    >
                      {bankAccounts.length > 0 ? (
                        bankAccounts.map(a => (
                          <option key={a.id} value={String(a.id)}>{a.code} {a.name}</option>
                        ))
                      ) : (
                        <option value="">No Bank Accounts Found</option>
                      )}
                    </select>

                    <div className="min-w-0 overflow-hidden rounded-lg">
                      <SyncBridgeDatePicker
                        value={dateFrom}
                        onChange={setDateFrom}
                        placeholder="From"
                        max={dateTo || undefined}
                        className="h-9 w-full"
                      />
                    </div>
                    <span className="hidden self-center justify-self-center text-[13px] leading-none text-[#94A3B8] sm:inline">to</span>
                    <div className="min-w-0 overflow-hidden rounded-lg">
                      <SyncBridgeDatePicker
                        value={dateTo}
                        onChange={setDateTo}
                        placeholder="To"
                        min={dateFrom || undefined}
                        className="h-9 w-full"
                      />
                    </div>

                    <Button
                      variant="outline"
                      onClick={() => setTransactions([])}
                      className="h-9 w-full gap-1.5 whitespace-nowrap rounded-lg border-rose-200 px-3 text-[14px] font-semibold text-rose-600 hover:bg-rose-50 sm:w-auto"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear Statement
                    </Button>
                    <Button
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-3.5 text-[14px] font-semibold text-white shadow-[0_4px_12px_rgba(37,99,235,0.28)] hover:bg-[#1D4ED8] sm:w-auto"
                    >
                      <Upload className="h-3.5 w-3.5 shrink-0" />
                      <span>Upload Statement</span>
                    </Button>
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleFileUpload}
                      accept=".xlsx,.xls,.csv,.pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,application/pdf"
                      className="hidden"
                    />
                  </div>
                </div>

                {/* KPI Cards */}
                <div className="grid grid-cols-2 gap-3 md:grid-cols-5 md:gap-4">
                  <Card className="rounded-2xl border border-emerald-100 bg-[#F0FDF4] shadow-sm">
                    <CardContent className="flex h-full flex-col justify-between p-4 sm:p-5">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-emerald-700">Auto Matched</span>
                        <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                      </div>
                      <div className="mt-2">
                        <p className="text-3xl font-bold text-emerald-600">{stats.matchedCount}</p>
                        <p className="mt-0.5 text-xs font-medium text-emerald-700/70">{formatCurrency(stats.matchedAmount)}</p>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="rounded-2xl border border-amber-100 bg-[#FFFBEB] shadow-sm">
                    <CardContent className="flex h-full flex-col justify-between p-4 sm:p-5">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-amber-700">Need Review</span>
                        <Clock className="h-5 w-5 text-amber-500" />
                      </div>
                      <div className="mt-2">
                        <p className="text-3xl font-bold text-amber-600">{stats.needReviewCount}</p>
                        <p className="mt-0.5 text-xs font-medium text-amber-700/70">{formatCurrency(stats.needReviewAmount)}</p>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="rounded-2xl border border-rose-100 bg-[#FFF1F2] shadow-sm">
                    <CardContent className="flex h-full flex-col justify-between p-4 sm:p-5">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-rose-700">Unmatched</span>
                        <AlertCircle className="h-5 w-5 text-rose-500" />
                      </div>
                      <div className="mt-2">
                        <p className="text-3xl font-bold text-rose-600">{stats.unmatchedCount}</p>
                        <p className="mt-0.5 text-xs font-medium text-rose-700/70">{formatCurrency(stats.unmatchedAmount)}</p>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="rounded-2xl border border-slate-200 bg-[#F8FAFC] shadow-sm">
                    <CardContent className="flex h-full flex-col justify-between p-4 sm:p-5">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-600">Ignored</span>
                        <MinusCircle className="h-5 w-5 text-slate-400" />
                      </div>
                      <div className="mt-2">
                        <p className="text-3xl font-bold text-slate-600">{stats.ignoredCount}</p>
                        <p className="mt-0.5 text-xs font-medium text-slate-500">{formatCurrency(stats.ignoredAmount)}</p>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="rounded-2xl border border-blue-100 bg-gradient-to-br from-[#EFF6FF] to-[#DBEAFE] shadow-sm">
                    <CardContent className="flex h-full items-center gap-3 p-4 sm:p-5">
                      <div
                        className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-full"
                        style={{
                          background: `conic-gradient(#2563EB ${Math.min(100, stats.progressPercent)}%, #BFDBFE 0)`,
                        }}
                      >
                        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-xs font-bold text-[#2563EB]">
                          {stats.progressPercent}%
                        </div>
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#1D4ED8]">Progress</p>
                        <p className="mt-0.5 text-[13px] font-semibold text-[#2563EB]">
                          {stats.matchedCount}/{stats.totalCount} Items
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </div>

            </div>

            {/* Table + sidebar: same bottom edge */}
            <div className="grid grid-cols-1 items-stretch gap-6 xl:grid-cols-4">
              <div className="flex min-h-[560px] min-w-0 flex-col xl:col-span-3">
                <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] shadow-sm">
                  <CardHeader className="shrink-0 border-b border-[#EEF2F7] pb-3.5 pt-4">
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                      <div className="flex w-fit flex-wrap items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1.5 text-sm font-semibold">
                        <button onClick={() => setActiveTab("all")} className={`rounded-lg px-3.5 py-2 transition-colors ${activeTab === "all" ? "bg-white text-[#2563EB] shadow-sm" : "text-[#64748B] hover:text-[#0F172A]"}`}>All ({stats.totalCount})</button>
                        <button onClick={() => setActiveTab("matched")} className={`rounded-lg px-3.5 py-2 transition-colors ${activeTab === "matched" ? "bg-white text-emerald-600 shadow-sm" : "text-[#64748B] hover:text-[#0F172A]"}`}>Auto Matched ({stats.matchedCount})</button>
                        <button onClick={() => setActiveTab("need_review")} className={`rounded-lg px-3.5 py-2 transition-colors ${activeTab === "need_review" ? "bg-white text-amber-600 shadow-sm" : "text-[#64748B] hover:text-[#0F172A]"}`}>Need Review ({stats.needReviewCount})</button>
                        <button onClick={() => setActiveTab("unmatched")} className={`rounded-lg px-3.5 py-2 transition-colors ${activeTab === "unmatched" ? "bg-white text-rose-600 shadow-sm" : "text-[#64748B] hover:text-[#0F172A]"}`}>Unmatched ({stats.unmatchedCount})</button>
                        <button onClick={() => setActiveTab("ignored")} className={`rounded-lg px-3.5 py-2 transition-colors ${activeTab === "ignored" ? "bg-white text-slate-600 shadow-sm" : "text-[#64748B] hover:text-[#0F172A]"}`}>Ignored ({stats.ignoredCount})</button>
                      </div>

                      <div className="relative w-full max-w-md sm:w-72">
                        <Search className="absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-[#94A3B8]" />
                        <Input
                          placeholder="Search description, reference..."
                          className="h-11 rounded-xl border-[#E2E8F0] bg-white pl-10 text-sm placeholder:text-[#94A3B8] focus-visible:border-[#2563EB] focus-visible:ring-[#2563EB]/25"
                          value={searchQuery}
                          onChange={(e) => setSearchTerm(e.target.value)}
                        />
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="flex min-h-0 flex-1 flex-col p-0">
                    <div className="min-h-0 flex-1 overflow-x-auto">
                      <table className="w-full border-collapse text-[13px]">
                        <thead>
                          <tr className="border-b border-[#EEF2F7] bg-[#F8FAFC] font-sans text-[13px] font-semibold uppercase tracking-wider text-[#334155]">
                            <th className="whitespace-nowrap px-3.5 py-3.5 text-left">Transaction Date</th>
                            <th className="whitespace-nowrap px-3.5 py-3.5 text-left">Value Date</th>
                            <th className="min-w-[200px] px-3.5 py-3.5 text-left">Transaction Details</th>
                            <th className="whitespace-nowrap px-3.5 py-3.5 text-left">Chq / Ref No.</th>
                            <th className="whitespace-nowrap px-3.5 py-3.5 text-right">Credit</th>
                            <th className="whitespace-nowrap px-3.5 py-3.5 text-right">Debit</th>
                            <th className="whitespace-nowrap px-3.5 py-3.5 text-right">Balance</th>
                            <th className="px-3.5 py-3.5 text-left">Matched With (Books)</th>
                            <th className="px-3.5 py-3.5 text-center">Status</th>
                            <th className="px-3.5 py-3.5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EEF2F7] text-[13px]">
                          {paginatedTransactions.length === 0 ? (
                            <tr>
                              <td colSpan={10} className="px-6 py-20">
                                <div className="mx-auto flex max-w-md flex-col items-center text-center">
                                  <div className="mb-4 flex h-[4.5rem] w-[4.5rem] items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
                                    <Search className="h-8 w-8" strokeWidth={1.75} />
                                  </div>
                                  <p className="text-[15px] font-semibold text-[#0F172A]">No transactions found</p>
                                  <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">
                                    Upload a bank statement to view and match transactions.
                                  </p>
                                </div>
                              </td>
                            </tr>
                          ) : null}
                          {paginatedTransactions.map((tx) => (
                            <tr key={tx.id} className="hover:bg-muted/10 transition-colors">
                              <td className="px-3.5 py-3.5 font-medium text-muted-foreground whitespace-pre-line leading-snug">
                                {tx.dateDisplay || formatPeriodDate(tx.date) || tx.date}
                              </td>
                              <td className="px-3.5 py-3.5 text-muted-foreground whitespace-nowrap">
                                {tx.valueDateDisplay || (tx.valueDate ? formatPeriodDate(tx.valueDate) : "—")}
                              </td>
                              <td className="px-3.5 py-3.5 font-medium max-w-[320px]" title={tx.description}>
                                <span className="whitespace-normal break-words leading-snug">{tx.description}</span>
                              </td>
                              <td className="px-3.5 py-3.5 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                                {tx.refNo || "—"}
                              </td>
                              <td className="px-3.5 py-3.5 text-right font-bold tabular-nums whitespace-nowrap text-emerald-600">
                                {tx.type === "credit" ? formatIndianAmount(tx.amount) : "—"}
                              </td>
                              <td className="px-3.5 py-3.5 text-right font-bold tabular-nums whitespace-nowrap text-rose-600">
                                {tx.type === "debit" ? formatIndianAmount(tx.amount) : "—"}
                              </td>
                              <td className="px-3.5 py-3.5 text-right font-bold tabular-nums whitespace-nowrap text-slate-800">
                                {tx.balanceDisplay ?? (tx.balance != null ? formatIndianAmount(tx.balance) : "—")}
                              </td>
                              <td className="px-3.5 py-3.5 font-semibold text-slate-700">
                                {tx.matchedType ? (
                                  <span className="flex items-center gap-1">
                                    <FileText className="h-3.5 w-3.5 text-blue-500" />
                                    {tx.matchedType} <span className="font-mono text-[11px] text-muted-foreground">({tx.matchedRef})</span>
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground italic">No Match Found</span>
                                )}
                              </td>
                              <td className="px-3.5 py-3.5 text-center whitespace-nowrap">
                                {tx.status === "matched" ? (
                                  <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50 shadow-none">Matched</Badge>
                                ) : tx.status === "need_review" ? (
                                  <Badge className="bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-50 shadow-none">Need Review</Badge>
                                ) : tx.status === "unmatched" ? (
                                  <Badge className="bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-50 shadow-none">Unmatched</Badge>
                                ) : (
                                  <Badge className="bg-gray-50 text-gray-700 border border-gray-200 hover:bg-gray-50 shadow-none">Ignored</Badge>
                                )}
                              </td>
                              <td className="px-4 py-3.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                <div className="flex items-center justify-end gap-1.5">
                                  {tx.status === "need_review" && (
                                    <>
                                      <Button size="sm" variant="outline" className="h-8 text-xs border-emerald-500 text-emerald-600 hover:bg-emerald-50" disabled={quickMatchLoadingId === tx.id} onClick={() => handleActionClick(tx, "match")}>
                                        {quickMatchLoadingId === tx.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Quick Match"}
                                      </Button>
                                      <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => { setStep(2); handleCreateVoucherClick(tx); }}>Create Voucher</Button>
                                    </>
                                  )}
                                  {tx.status === "unmatched" && (
                                    <>
                                      <Button size="sm" variant="outline" className="h-8 text-xs border-amber-500 text-amber-600 hover:bg-amber-50" onClick={() => handleActionClick(tx, "review")}>Mark Review</Button>
                                      <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => handleActionClick(tx, "ignore")}>Ignore</Button>
                                    </>
                                  )}
                                  {tx.status === "matched" && (
                                    <span className="text-emerald-600 font-semibold flex items-center gap-1"><Check className="h-4.5 w-4.5" /> Verified</span>
                                  )}
                                  {tx.status === "ignored" && (
                                    <Button size="sm" variant="ghost" className="h-8 text-xs text-muted-foreground" onClick={() => handleActionClick(tx, "review")}>Restore</Button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <ListPagination page={txPage} totalPages={txTotalPages} onPageChange={setTxPage} alwaysShow />
                  </CardContent>
                </Card>
              </div>

              {/* Right Sidebar */}
              <div className="flex min-w-0 flex-col gap-4 self-start">
                <Card className="min-w-0 shrink-0 overflow-hidden rounded-2xl border border-[#E5E7EB] shadow-sm">
                  <CardHeader className="border-b border-[#EEF2F7] pb-3.5 pt-4">
                    <CardTitle className="text-base font-bold text-[#0F172A]">Reconciliation Summary</CardTitle>
                    <p className="text-xs text-[#94A3B8]">as on 31 Jul 2026</p>
                  </CardHeader>
                  <CardContent className="min-w-0 space-y-4 p-4 text-sm">
                    <div className="flex min-w-0 items-start justify-between gap-3">
                      <span className="min-w-0 flex-1 leading-snug text-[#64748B]">Bank Statement Closing Balance</span>
                      <span className="shrink-0 text-right font-bold tabular-nums text-[#0F172A]">
                        {formatCurrency(reconSummary.adjustedBankBalance)}
                      </span>
                    </div>
                    <div className="flex min-w-0 items-start justify-between gap-3">
                      <span className="min-w-0 flex-1 leading-snug text-[#64748B]">Book Balance (As per Books)</span>
                      <span className="shrink-0 text-right font-bold tabular-nums text-[#0F172A]">
                        {formatCurrency(reconSummary.booksBalance)}
                      </span>
                    </div>
                    <div className="min-w-0 space-y-2 border-t border-[#EEF2F7] pt-3">
                      <div className="flex min-w-0 items-center justify-between gap-3">
                        <span className="shrink-0 font-semibold text-[#0F172A]">Difference</span>
                        <p className={`shrink-0 text-right font-bold tabular-nums ${reconSummary.isBalanced ? "text-emerald-600" : "text-rose-600"}`}>
                          {formatCurrency(reconSummary.difference)}
                        </p>
                      </div>
                      <div className="flex min-w-0 justify-end">
                        <Badge className={`max-w-full whitespace-nowrap shadow-none ${transactions.length === 0 ? "border border-emerald-200 bg-emerald-50 text-emerald-700" : reconSummary.isBalanced ? "border border-emerald-200 bg-emerald-50 text-emerald-700" : "border border-amber-200 bg-amber-50 text-amber-700"}`}>
                          {transactions.length === 0 ? "No statement" : reconSummary.isBalanced ? "Perfectly Matched" : "Needs Attention"}
                        </Badge>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card className="shrink-0 overflow-hidden rounded-2xl border border-[#E5E7EB] shadow-sm">
                  <CardHeader className="border-b border-[#EEF2F7] py-3">
                    <CardTitle className="text-base font-bold text-[#0F172A]">Breakdown</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 p-4 text-sm">
                    <div className="flex justify-center">
                      <div
                        className="relative flex h-20 w-20 items-center justify-center rounded-full"
                        style={{
                          background: `conic-gradient(#10B981 0 ${stats.progressPercent}%, #F59E0B ${stats.progressPercent}% ${stats.progressPercent + (stats.totalCount ? (stats.needReviewCount / Math.max(stats.totalCount, 1)) * 100 : 0)}%, #F43F5E ${stats.progressPercent + (stats.totalCount ? (stats.needReviewCount / Math.max(stats.totalCount, 1)) * 100 : 0)}% ${stats.progressPercent + (stats.totalCount ? ((stats.needReviewCount + stats.unmatchedCount) / Math.max(stats.totalCount, 1)) * 100 : 0)}%, #94A3B8 0)`,
                        }}
                      >
                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-sm font-bold text-[#0F172A]">
                          {stats.totalCount || 0}
                        </div>
                      </div>
                    </div>
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                          <span className="text-[#64748B]">Auto Matched</span>
                        </div>
                        <span className="font-semibold text-[#0F172A]">{stats.matchedCount} ({stats.progressPercent}%)</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                          <span className="text-[#64748B]">Need Review</span>
                        </div>
                        <span className="font-semibold text-[#0F172A]">{stats.needReviewCount}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                          <span className="text-[#64748B]">Unmatched</span>
                        </div>
                        <span className="font-semibold text-[#0F172A]">{stats.unmatchedCount}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
                          <span className="text-[#64748B]">Ignored</span>
                        </div>
                        <span className="font-semibold text-[#0F172A]">{stats.ignoredCount}</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card className="shrink-0 overflow-hidden rounded-2xl border border-[#E5E7EB] shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between border-b border-[#EEF2F7] py-3">
                    <CardTitle className="text-base font-bold text-[#0F172A]">Recent Reconciliations</CardTitle>
                    <Button variant="link" size="sm" className="h-auto p-0 text-sm font-semibold text-[#2563EB]">View All →</Button>
                  </CardHeader>
                  <CardContent className="space-y-2.5 px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#334155]">01 Jul - 31 Jul 2026</span>
                      <div className="flex items-center gap-2">
                        <Badge className="border border-emerald-100 bg-emerald-50 text-emerald-700 shadow-none">Reconciled</Badge>
                        <span className="font-semibold text-[#0F172A]">100%</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#334155]">01 Jun - 30 Jun 2026</span>
                      <div className="flex items-center gap-2">
                        <Badge className="border border-emerald-100 bg-emerald-50 text-emerald-700 shadow-none">Reconciled</Badge>
                        <span className="font-semibold text-[#0F172A]">100%</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#334155]">01 May - 31 May 2026</span>
                      <div className="flex items-center gap-2">
                        <Badge className="border border-emerald-100 bg-emerald-50 text-emerald-700 shadow-none">Reconciled</Badge>
                        <span className="font-semibold text-[#0F172A]">100%</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>

            <div className="flex items-center justify-end xl:w-3/4 xl:pr-6">
              <Button
                onClick={() => setStep(2)}
                className="h-12 gap-2 rounded-xl border-0 px-7 text-[15px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
                style={{
                  backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                  backgroundColor: "#2B7BE8",
                  borderColor: "transparent",
                }}
              >
                Next: Review {stats.needReviewCount} Items <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
        </div>
      )}

      {/* STEP 2: REVIEW & RESOLVE */}
      {step === 2 && (
        <div className="space-y-6">
          <Card className="shadow-sm">
            <CardHeader className="pb-3 border-b flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-bold text-slate-800 flex items-center gap-2">
                  <span className="bg-rose-100 text-rose-700 px-2 py-0.5 rounded-md text-xs font-bold">STEP 2 OF 3</span>
                  FIX — Items Need Your Attention
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">These transactions have no clear match in your books. Create a voucher or find a match.</p>
              </div>
              <Badge className="bg-rose-100 text-rose-800 border border-rose-200 hover:bg-rose-100">
                {transactions.filter(t => t.status === "need_review").length} Items Pending
              </Badge>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-hidden">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b bg-muted/20 font-sans text-[13px] font-semibold text-[#334155] uppercase">
                      <th className="px-4 py-3 text-left whitespace-nowrap">Date</th>
                      <th className="px-4 py-3 text-left">Description (Bank)</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Credit</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Debit</th>
                      <th className="px-4 py-3 text-center whitespace-nowrap">Status</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y text-xs">
                    {transactions.filter(t => t.status === "need_review").length === 0 ? (
                      <tr>
                        <td colSpan={6} className="text-center py-10 text-muted-foreground">
                          All pending items have been resolved! Click &quot;Next&quot; to view the summary.
                        </td>
                      </tr>
                    ) : (
                      transactions.filter(t => t.status === "need_review").map((tx) => (
                        <tr key={tx.id} className="hover:bg-muted/10 transition-colors">
                          <td className="px-4 py-3.5 font-medium text-muted-foreground whitespace-pre-line leading-snug">
                            {tx.dateDisplay || formatPeriodDate(tx.date) || tx.date}
                          </td>
                          <td className="px-4 py-3.5 font-semibold text-slate-800">{tx.description}</td>
                          <td className="px-4 py-3.5 text-right font-bold tabular-nums whitespace-nowrap text-emerald-600">
                            {tx.type === "credit" ? formatIndianAmount(tx.amount) : "—"}
                          </td>
                          <td className="px-4 py-3.5 text-right font-bold tabular-nums whitespace-nowrap text-rose-600">
                            {tx.type === "debit" ? formatIndianAmount(tx.amount) : "—"}
                          </td>
                          <td className="px-4 py-3.5 text-center whitespace-nowrap">
                            <Badge className="bg-amber-100 text-amber-800 border border-amber-200 hover:bg-amber-100 shadow-none">
                              Create Voucher
                            </Badge>
                          </td>
                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                className="h-8 bg-rose-600 hover:bg-rose-700 text-white text-xs gap-1"
                                onClick={() => handleCreateVoucherClick(tx)}
                              >
                                Create Voucher
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 text-amber-600 border-amber-200 hover:bg-amber-50 text-xs"
                                disabled={quickMatchLoadingId === tx.id}
                                onClick={() => handleActionClick(tx, "match")}
                              >
                                {quickMatchLoadingId === tx.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Find Match"}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Navigation buttons */}
          <div className="flex justify-between items-center bg-card p-4 rounded-xl border shadow-sm">
            <Button variant="outline" onClick={() => setStep(1)} className="gap-1.5">
              <ChevronLeft className="h-4 w-4" /> Back to Step 1
            </Button>
            <Button onClick={() => setStep(3)} className="bg-[#2563EB] hover:bg-[#1D4ED8] gap-2">
              Next: Summary <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Create Voucher popup */}
      <Dialog open={!!selectedTxForVoucher} onOpenChange={(open) => { if (!open) setSelectedTxForVoucher(null); }}>
        <DialogContent className="max-w-md sm:max-w-lg">
          {selectedTxForVoucher && (
            <>
              <DialogHeader>
                <div className="flex items-start justify-between gap-3 pr-6">
                  <div>
                    <DialogTitle>Create Voucher</DialogTitle>
                    <DialogDescription className="mt-1">
                      {selectedTxForVoucher.date} | {selectedTxForVoucher.description}
                    </DialogDescription>
                  </div>
                  <span className="text-sm font-bold text-rose-600 shrink-0 pt-0.5">
                    {formatCurrency(selectedTxForVoucher.amount)}
                  </span>
                </div>
              </DialogHeader>

              <div className="space-y-4 text-sm py-1">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700">Voucher Type</label>
                  <select
                    value={voucherType}
                    onChange={(e) => setVoucherType(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus:outline-none"
                  >
                    <option value="payment">Payment</option>
                    <option value="receipt">Receipt</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700">Date</label>
                  <Input type="text" value={selectedTxForVoucher.date} disabled className="h-9" />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700">Ledger Account</label>
                  <Select
                    value={ledgerAccount || undefined}
                    onValueChange={setLedgerAccount}
                  >
                    <SelectTrigger className="h-9 bg-background">
                      <SelectValue placeholder="-- Select Account --" />
                    </SelectTrigger>
                    <SelectContent className="max-h-[17.5rem]" position="popper">
                      {accounts.filter(a => a.isActive).map(a => (
                        <SelectItem key={a.id} value={String(a.id)}>
                          {a.code} {a.name} ({a.type})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700">Amount</label>
                    <Input type="number" value={selectedTxForVoucher.amount} disabled className="h-9" />
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <label className="text-xs font-semibold text-slate-700">GST Treatment</label>
                    <Select
                      value={voucherGstTreatment || "select"}
                      onValueChange={setVoucherGstTreatment}
                    >
                      <SelectTrigger className="h-9 bg-background">
                        <SelectValue placeholder="SELECT" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="select">SELECT</SelectItem>
                        {GST_TREATMENTS.map((t) => (
                          <SelectItem key={t} value={t}>
                            {VOUCHER_GST_LABELS[t] ?? t}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700">Description</label>
                  <Textarea
                    value={voucherDesc}
                    onChange={(e) => setVoucherDescription(e.target.value)}
                    rows={3}
                    className="resize-none text-sm"
                  />
                </div>
              </div>

              <DialogFooter>
                <Button variant="outline" className="h-9" onClick={() => setSelectedTxForVoucher(null)}>
                  Cancel
                </Button>
                <Button
                  className="bg-emerald-600 hover:bg-emerald-700 text-white h-9"
                  onClick={handleSaveVoucher}
                  disabled={createJournalEntryMutation.isPending}
                >
                  {createJournalEntryMutation.isPending ? "Saving…" : "Save & Reconcile"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* STEP 3: TALLY SUMMARY */}
      {step === 3 && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Left: Tally Checklist & Summary */}
          <div className="xl:col-span-2 space-y-6">
            <Card className="shadow-sm">
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base font-bold text-slate-800 flex items-center gap-2">
                  <span className="bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-md text-xs font-bold">STEP 3 OF 3</span>
                  Reconciliation Summary
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">Verify that your adjusted bank statement balance matches your adjusted general ledger books balance.</p>
              </CardHeader>
              <CardContent className="p-6 space-y-6 text-sm">
                <div className="space-y-4 border rounded-xl p-5 bg-slate-50/50">
                  <div className="flex justify-between items-center pb-2 border-b">
                    <span className="text-slate-600">Bank Statement Closing Balance</span>
                    <span className="font-bold text-slate-800">{formatCurrency(reconSummary.bankStatementClosing)}</span>
                  </div>
                  <div className="flex justify-between items-center text-emerald-600 font-medium">
                    <span>Add: Deposits in Transit</span>
                    <span>+{formatCurrency(reconSummary.depositsInTransit)}</span>
                  </div>
                  <div className="flex justify-between items-center text-rose-600 font-medium pb-2 border-b">
                    <span>Less: Outstanding Payments</span>
                    <span>-{formatCurrency(reconSummary.outstandingPayments)}</span>
                  </div>
                  <div className="flex justify-between items-center font-bold text-slate-800 text-base pt-1">
                    <span>Adjusted Bank Balance</span>
                    <span>{formatCurrency(reconSummary.adjustedBankBalance)}</span>
                  </div>
                  <div className="flex justify-between items-center font-bold text-slate-800 text-base pt-2 border-t border-dashed">
                    <span>Books Balance (After Adjustments)</span>
                    <span>{formatCurrency(reconSummary.booksBalance)}</span>
                  </div>
                </div>

                <div className={`flex flex-col items-center justify-center border-2 rounded-xl p-6 text-center ${reconSummary.isBalanced ? "border-emerald-500 bg-emerald-50/30" : "border-rose-400 bg-rose-50/30"}`}>
                  <div className={`p-2.5 rounded-full mb-3 ${reconSummary.isBalanced ? "bg-emerald-100 text-emerald-600" : "bg-rose-100 text-rose-600"}`}>
                    {reconSummary.isBalanced ? <Check className="h-6 w-6 stroke-[3]" /> : <AlertCircle className="h-6 w-6" />}
                  </div>
                  <h3 className={`text-2xl font-black ${reconSummary.isBalanced ? "text-emerald-700" : "text-rose-700"}`}>
                    DIFFERENCE: {formatCurrency(reconSummary.difference)}
                  </h3>
                  <p className={`text-xs font-bold mt-1 ${reconSummary.isBalanced ? "text-emerald-600" : "text-rose-700"}`}>
                    {reconSummary.isBalanced
                      ? "Perfectly balanced! Bank and Book balances are completely reconciled."
                      : "Balances do not match (Not Reconciled). Bank balance and book balance must be equal to reconcile."}
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Navigation buttons */}
            <div className="flex justify-between items-center bg-card p-4 rounded-xl border shadow-sm">
              <Button variant="outline" onClick={() => setStep(2)} className="gap-1.5">
                <ChevronLeft className="h-4 w-4" /> Back to Step 2
              </Button>
              <Button
                onClick={() => setStep(4)}
                className={`gap-2 ${
                  reconSummary.isBalanced
                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                    : "bg-rose-600 hover:bg-rose-700 text-white"
                }`}
              >
                {reconSummary.isBalanced ? (
                  <>
                    Complete Reconciliation <CheckCircle2 className="h-4 w-4" />
                  </>
                ) : (
                  <>
                    View Status (Not Reconciled) <AlertCircle className="h-4 w-4" />
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Right Sidebar: Report Info */}
          <div className="space-y-6">
            <Card className="shadow-sm">
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-sm font-bold text-slate-800">Reconciliation</CardTitle>
              </CardHeader>
              <CardContent className="p-4 space-y-4 text-xs">
                <div className="space-y-3">
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground shrink-0">Bank Account</span>
                    <span className="font-semibold text-slate-800 text-right">{reportMeta.bankAccount}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground shrink-0">Period</span>
                    <span className="font-semibold text-slate-800 text-right">{reportMeta.period}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground shrink-0">Prepared By</span>
                    <span className="font-semibold text-slate-800 text-right">{reportMeta.preparedBy}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground shrink-0">Prepared On</span>
                    <span className="font-semibold text-slate-800 text-right">{reportMeta.preparedOn}</span>
                  </div>
                </div>

                <div className="border-t pt-4 space-y-2">
                  <Button variant="outline" onClick={handlePrintReport} className="w-full justify-start gap-2 h-9 text-xs">
                    <FileText className="h-4 w-4 text-blue-500" /> Print
                  </Button>
                  <Button variant="outline" onClick={handleExportExcel} className="w-full justify-start gap-2 h-9 text-xs">
                    <FileSpreadsheet className="h-4 w-4 text-emerald-500" /> Export to Excel
                  </Button>
                  <Button variant="outline" onClick={handleDownloadPdf} className="w-full justify-start gap-2 h-9 text-xs">
                    <Download className="h-4 w-4 text-red-500" /> Download PDF
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* STEP 4: RECONCILIATION RESULT / STATUS */}
      {step === 4 && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Left Main Result Card */}
          <div className="xl:col-span-2 space-y-6">
            <Card className={`shadow-lg overflow-hidden relative ${reconSummary.isBalanced ? "border-emerald-100" : "border-rose-200"}`}>
              {/* Glow background effect */}
              {reconSummary.isBalanced ? (
                <>
                  <div className="absolute top-0 right-0 h-40 w-40 bg-emerald-100/30 rounded-full blur-3xl -z-10" />
                  <div className="absolute bottom-0 left-0 h-40 w-40 bg-teal-100/20 rounded-full blur-3xl -z-10" />
                </>
              ) : (
                <>
                  <div className="absolute top-0 right-0 h-40 w-40 bg-rose-100/30 rounded-full blur-3xl -z-10" />
                  <div className="absolute bottom-0 left-0 h-40 w-40 bg-amber-100/20 rounded-full blur-3xl -z-10" />
                </>
              )}

              <CardContent className="p-8 flex flex-col items-center justify-center text-center space-y-6">
                {/* Big Circle Icon: Green Check when balanced, Red X when not */}
                {reconSummary.isBalanced ? (
                  <div className="h-24 w-24 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center shadow-inner animate-bounce">
                    <Check className="h-12 w-12 stroke-[3]" />
                  </div>
                ) : (
                  <div className="h-24 w-24 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center shadow-inner">
                    <XCircle className="h-12 w-12 stroke-[2.5]" />
                  </div>
                )}

                <div className="space-y-2">
                  <h2 className={`text-2xl font-black ${reconSummary.isBalanced ? "text-slate-800" : "text-rose-700"}`}>
                    {reconSummary.isBalanced ? "Reconciliation Completed Successfully!" : "Reconciliation Not Reconciled!"}
                  </h2>
                  <p className="text-sm text-muted-foreground max-w-md">
                    {reconSummary.isBalanced
                      ? "Great job! Your bank and book balances are now matched."
                      : `Your bank balance and book balance do not match. A difference of ${formatCurrency(Math.abs(reconSummary.difference))} remains.`}
                  </p>
                </div>

                {/* Balances Match Box — shows = when balanced, ≠ when not equal */}
                <div className="flex items-center justify-center gap-3 w-full max-w-xl">
                  <div className={`flex items-center gap-3 flex-1 bg-white border rounded-xl px-4 py-3 shadow-sm text-left ${reconSummary.isBalanced ? "border-slate-200" : "border-rose-200"}`}>
                    <div className={`h-11 w-11 rounded-full text-white flex items-center justify-center shrink-0 shadow-sm ${reconSummary.isBalanced ? "bg-[#1B7543]" : "bg-rose-600"}`}>
                      <Landmark className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-700">Bank Balance</p>
                      <p className={`text-base font-bold truncate ${reconSummary.isBalanced ? "text-[#1B7543]" : "text-rose-700"}`}>
                        {formatCurrency(reconSummary.adjustedBankBalance)}
                      </p>
                    </div>
                  </div>

                  <div className={`h-9 w-9 rounded-full border flex items-center justify-center shrink-0 font-bold ${
                    reconSummary.isBalanced
                      ? "bg-emerald-50 border-emerald-100 text-[#1B7543] text-sm"
                      : "bg-rose-100 border-rose-300 text-rose-700 text-lg font-black"
                  }`} title={reconSummary.isBalanced ? "Balances match" : "Balances do not match"}>
                    {reconSummary.isBalanced ? "=" : "≠"}
                  </div>

                  <div className={`flex items-center gap-3 flex-1 bg-white border rounded-xl px-4 py-3 shadow-sm text-left ${reconSummary.isBalanced ? "border-slate-200" : "border-rose-200"}`}>
                    <div className={`h-11 w-11 rounded-full text-white flex items-center justify-center shrink-0 shadow-sm ${reconSummary.isBalanced ? "bg-[#1B7543]" : "bg-rose-600"}`}>
                      <BookOpen className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-700">Book Balance</p>
                      <p className={`text-base font-bold truncate ${reconSummary.isBalanced ? "text-[#1B7543]" : "text-rose-700"}`}>
                        {formatCurrency(reconSummary.booksBalance)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* If Not Balanced, show alert banner with shortcut to Step 2 to match */}
                {!reconSummary.isBalanced && (
                  <div className="w-full max-w-xl bg-rose-50 border border-rose-200 rounded-xl p-4 flex flex-col sm:flex-row items-center justify-between text-left gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <AlertCircle className="h-5 w-5 text-rose-600 shrink-0" />
                      <div>
                        <p className="text-xs font-semibold text-rose-900">Unreconciled Difference</p>
                        <p className="text-sm font-bold text-rose-700">
                          {formatCurrency(reconSummary.difference)}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setStep(2)}
                      className="border-rose-300 text-rose-700 hover:bg-rose-100 shrink-0 h-8 text-xs font-semibold gap-1.5"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" /> Back to Step 2 (Match)
                    </Button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2 w-full max-w-lg">
                  <Button variant="outline" onClick={handlePrintReport} className="h-9 text-xs flex-1 min-w-[100px]">
                    Print
                  </Button>
                  <Button variant="outline" onClick={handleExportExcel} className="h-9 text-xs flex-1 min-w-[100px]">
                    Excel
                  </Button>
                  <Button variant="outline" onClick={handleDownloadPdf} className="h-9 text-xs flex-1 min-w-[100px]">
                    PDF
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Right Sidebar Completed Info */}
          <div className="space-y-6">
            {/* Status Card */}
            <Card className="shadow-sm relative overflow-hidden">
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-sm font-bold text-slate-800">Status</CardTitle>
              </CardHeader>
              <CardContent className="p-4 space-y-4 text-xs">
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Status</span>
                    {reconSummary.isBalanced ? (
                      <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-200 shadow-none font-bold">RECONCILED</Badge>
                    ) : (
                      <Badge className="bg-rose-100 text-rose-800 border border-rose-200 shadow-none font-bold">NOT RECONCILED</Badge>
                    )}
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Completed On</span>
                    <span className="font-semibold text-slate-800">{reportMeta.preparedOn}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Reconciled By</span>
                    <span className="font-semibold text-slate-800">{reportMeta.preparedBy}</span>
                  </div>
                </div>

                {/* Stamp Effect: RECONCILED (green) or NOT RECONCILED (rose) */}
                <div className="border-t pt-4 flex justify-center">
                  {reconSummary.isBalanced ? (
                    <div className="border-4 border-emerald-500/30 text-emerald-600/70 font-black text-xl uppercase tracking-widest px-6 py-2 rounded-lg rotate-12 border-double">
                      RECONCILED
                    </div>
                  ) : (
                    <div className="border-4 border-rose-500/40 text-rose-600/80 font-black text-xl uppercase tracking-widest px-6 py-2 rounded-lg -rotate-12 border-double">
                      NOT RECONCILED
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Reconciliation Summary Card */}
            <Card className="shadow-sm">
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-sm font-bold text-slate-800">Reconciliation Summary</CardTitle>
              </CardHeader>
              <CardContent className="p-4 space-y-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Auto Matched</span>
                  <span className="font-semibold text-slate-800">{stats.matchedCount} ({formatCurrency(stats.matchedAmount)})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Reviewed</span>
                  <span className="font-semibold text-slate-800">{stats.needReviewCount} ({formatCurrency(stats.needReviewAmount)})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Manually Created</span>
                  <span className="font-semibold text-slate-800">0 ($0.00)</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Exceptions</span>
                  <span className="font-semibold text-slate-800">0 ($0.00)</span>
                </div>
                <div className="border-t pt-3 space-y-2">
                  <div className="flex justify-between font-bold text-slate-800">
                    <span>Total Transactions</span>
                    <span>{stats.totalCount}</span>
                  </div>
                  <div className="flex justify-between font-bold text-slate-800">
                    <span>Total Amount</span>
                    <span>{formatCurrency(stats.matchedAmount + stats.needReviewAmount)}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Quick Match result popup — shown when no book match / mismatch / ambiguous */}
      <Dialog
        open={quickMatchDialog.open}
        onOpenChange={(open) => {
          if (!open) setQuickMatchDialog((prev) => ({ ...prev, open: false }));
        }}
      >
        <DialogContent className="max-w-md sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-amber-500 shrink-0" />
              {quickMatchDialog.title}
            </DialogTitle>
            <DialogDescription className="text-sm text-foreground/80 pt-1 whitespace-pre-line">
              {quickMatchDialog.message}
            </DialogDescription>
          </DialogHeader>
          {quickMatchDialog.detail && (
            <div className="rounded-lg border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground whitespace-pre-line leading-relaxed">
              {quickMatchDialog.detail}
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="outline"
              onClick={() => setQuickMatchDialog((prev) => ({ ...prev, open: false }))}
            >
              Close
            </Button>
            {quickMatchDialog.canCreateVoucher && quickMatchDialog.tx && (
              <Button
                className="bg-[#2563EB] hover:bg-[#1D4ED8]"
                onClick={() => {
                  const tx = quickMatchDialog.tx!;
                  setQuickMatchDialog((prev) => ({ ...prev, open: false }));
                  setStep(2);
                  handleCreateVoucherClick(tx);
                }}
              >
                Create Voucher
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
