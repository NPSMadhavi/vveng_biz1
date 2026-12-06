import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useAuth } from "@/contexts/auth-context";
import { useFollowWorkingYear } from "@/components/financial-year-controls";
import { useToast } from "@/hooks/use-toast";
import { Check, Download, Loader2, BookOpen, Pencil, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { generateGeneralLedger_PDF } from "@/lib/pdf";

interface GLAccount { id: number; code: string; name: string; type: string }
interface GLTransaction {
  journalEntryId: number;
  date: string;
  reference: string | null;
  voucherType?: string;
  description: string | null;
  debit: number;
  credit: number;
  balance: number;
  sourcePath?: string;
}

type PartyMode = "" | "vendors" | "customers";

interface PartyRow {
  id: number;
  name: string;
}

interface PartyStmtEntry {
  id: number;
  date: string | null;
  number: string;
  amount: number;
  paidAmount: number;
  balance: number;
  status: string;
}

interface PartyStmtData {
  partyName: string;
  entries: PartyStmtEntry[];
  totalBilled: number;
  totalPaid: number;
  balance: number;
}

function initialLedgerFilters() {
  const params = new URLSearchParams(window.location.search);
  const today = new Date().toISOString().split("T")[0];
  const accountRaw = Number(params.get("accountId"));
  return {
    accountId: Number.isFinite(accountRaw) && accountRaw > 0 ? accountRaw : null,
    from: params.get("from") || today.slice(0, 7) + "-01",
    to: params.get("to") || today,
  };
}

function ledgerReturnPath(accountId: number | null, from: string, to: string) {
  const params = new URLSearchParams();
  if (accountId) params.set("accountId", String(accountId));
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const query = params.toString();
  return query ? `/accounting/general-ledger?${query}` : "/accounting/general-ledger";
}

interface GLData {
  account: { id: number; code: string; name: string; type: string; subType: string | null } | null;
  accounts: GLAccount[];
  openingBalance: number;
  closingBalance: number;
  transactions: GLTransaction[];
}

const TYPE_ORDER = ["asset", "liability", "equity", "revenue", "expense"];
const TYPE_LABEL: Record<string, string> = {
  asset: "Assets", liability: "Liabilities", equity: "Equity",
  revenue: "Revenue", expense: "Expenses",
};

function fmtAmt(n: number) {
  if (Math.abs(n) < 0.005) return null;
  return new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(n));
}
function fmtBal(n: number) {
  const s = new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(n));
  return n < 0 ? `(${s})` : s;
}
function fmtBalDrCr(n: number) {
  const s = new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(n));
  if (Math.abs(n) < 0.005) return "0.00";
  return n > 0 ? `${s} Dr` : `${s} Cr`;
}
function fmtDate(d: string | null) {
  if (!d) return "—";
  return new Date(d + "T00:00:00").toLocaleDateString("en-SG", { day: "2-digit", month: "short", year: "numeric" });
}

/** Lower score = better match (exact code → name starts with → name includes → code). */
function matchRank(account: GLAccount, q: string): number {
  const code = account.code.toLowerCase();
  const name = account.name.toLowerCase();
  if (code === q) return 0;
  if (name === q) return 1;
  if (code.startsWith(q)) return 2;
  if (name.startsWith(q)) return 3;
  if (name.includes(q)) return 4;
  if (code.includes(q)) return 5;
  return 90;
}

function buildPartyLedgerRows(
  mode: "vendors" | "customers",
  entries: PartyStmtEntry[],
): GLTransaction[] {
  const rows: GLTransaction[] = [];
  let running = 0;
  for (const entry of entries) {
    if (mode === "customers") {
      // Customer / AR: invoice Debit, receipt Credit
      if (entry.amount > 0.005) {
        running += entry.amount;
        rows.push({
          journalEntryId: entry.id,
          date: entry.date || "",
          reference: entry.number,
          voucherType: "Invoice",
          description: `Invoice — ${entry.number}`,
          debit: entry.amount,
          credit: 0,
          balance: Math.round(running * 100) / 100,
          sourcePath: `/invoices/${entry.id}`,
        });
      }
      if (entry.paidAmount > 0.005) {
        running -= entry.paidAmount;
        rows.push({
          journalEntryId: entry.id,
          date: entry.date || "",
          reference: entry.number,
          voucherType: "Receipt",
          description: `Payment received — ${entry.number}`,
          debit: 0,
          credit: entry.paidAmount,
          balance: Math.round(running * 100) / 100,
          sourcePath: `/invoices/${entry.id}`,
        });
      }
    } else {
      // Vendor / AP: bill Credit, payment Debit
      if (entry.amount > 0.005) {
        running -= entry.amount;
        rows.push({
          journalEntryId: entry.id,
          date: entry.date || "",
          reference: entry.number,
          voucherType: "Bill",
          description: `Vendor invoice — ${entry.number}`,
          debit: 0,
          credit: entry.amount,
          balance: Math.round(running * 100) / 100,
          sourcePath: `/vendor-invoices/${entry.id}`,
        });
      }
      if (entry.paidAmount > 0.005) {
        running += entry.paidAmount;
        rows.push({
          journalEntryId: entry.id,
          date: entry.date || "",
          reference: entry.number,
          voucherType: "Payment",
          description: `Payment made — ${entry.number}`,
          debit: entry.paidAmount,
          credit: 0,
          balance: Math.round(running * 100) / 100,
          sourcePath: `/vendor-invoices/${entry.id}`,
        });
      }
    }
  }
  return rows;
}

export default function GeneralLedgerPage() {
  const { selectedCompany } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const today = new Date().toISOString().split("T")[0];
  const boot = useState(initialLedgerFilters)[0];
  const [selectedAccountId, setSelectedAccountId] = useState<number | null>(boot.accountId);
  const [from, setFrom] = useState(boot.from);
  const [to, setTo] = useState(boot.to);
  const urlLocked = useRef(new URLSearchParams(window.location.search).has("from") || new URLSearchParams(window.location.search).has("to"));
  useFollowWorkingYear(urlLocked.current, (nextFrom, nextTo) => {
    setFrom(nextFrom);
    setTo(nextTo);
  });
  const [search, setSearch] = useState("");
  const [partyMode, setPartyMode] = useState<PartyMode>("");
  const [selectedPartyName, setSelectedPartyName] = useState("");
  const [partyPickerOpen, setPartyPickerOpen] = useState(false);
  const [partyPickerSearch, setPartyPickerSearch] = useState("");
  const [pdfLoading, setPdfLoading] = useState(false);
  const [cachedAccounts, setCachedAccounts] = useState<GLAccount[]>([]);
  const [editingOpening, setEditingOpening] = useState(false);
  const [openingDraft, setOpeningDraft] = useState("");
  const [openingSide, setOpeningSide] = useState<"Dr" | "Cr">("Dr");
  const [savingOpening, setSavingOpening] = useState(false);

  const isPartyMode = partyMode === "vendors" || partyMode === "customers";

  const { data: vendors = [], isLoading: vendorsLoading } = useQuery<PartyRow[]>({
    queryKey: ["/api/vendors"],
    queryFn: async () => {
      const r = await fetch("/api/vendors", { credentials: "include" });
      if (!r.ok) throw new Error("Failed to load vendors");
      const rows = await r.json();
      return (Array.isArray(rows) ? rows : []).map((v: any) => ({
        id: Number(v.id),
        name: String(v.name || "").trim(),
      })).filter((v: PartyRow) => v.id > 0 && v.name);
    },
    enabled: partyMode === "vendors" || partyPickerOpen,
    staleTime: 60_000,
  });

  const { data: customers = [], isLoading: customersLoading } = useQuery<PartyRow[]>({
    queryKey: ["/api/customers"],
    queryFn: async () => {
      const r = await fetch("/api/customers", { credentials: "include" });
      if (!r.ok) throw new Error("Failed to load customers");
      const rows = await r.json();
      return (Array.isArray(rows) ? rows : []).map((c: any) => ({
        id: Number(c.id),
        name: String(c.name || "").trim(),
      })).filter((c: PartyRow) => c.id > 0 && c.name);
    },
    enabled: partyMode === "customers" || partyPickerOpen,
    staleTime: 60_000,
  });

  const partyOptions = useMemo(() => {
    const list = partyMode === "vendors" ? vendors : partyMode === "customers" ? customers : [];
    const q = partyPickerSearch.trim().toLowerCase();
    const filtered = q
      ? list.filter((p) => p.name.toLowerCase().includes(q))
      : list;
    return filtered.slice().sort((a, b) => a.name.localeCompare(b.name));
  }, [partyMode, vendors, customers, partyPickerSearch]);

  const { data: partyStmt, isLoading: partyLoading, isError: partyError, error: partyErr } = useQuery<PartyStmtData>({
    queryKey: ["ledger-party-statement", partyMode, selectedPartyName, from, to],
    enabled: isPartyMode && Boolean(selectedPartyName),
    queryFn: async () => {
      const p = new URLSearchParams();
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      if (partyMode === "vendors") {
        p.set("vendor", selectedPartyName);
        const r = await fetch(`/api/vendor-statement?${p}`, { credentials: "include" });
        if (!r.ok) {
          const e = await r.json().catch(() => ({}));
          throw new Error(e.error || "Failed to load vendor ledger");
        }
        const body = await r.json();
        return {
          partyName: body.vendor || selectedPartyName,
          entries: (body.entries || []).map((e: any) => ({
            id: e.id,
            date: e.piDate,
            number: e.piNumber,
            amount: Number(e.amount) || 0,
            paidAmount: Number(e.paidAmount) || 0,
            balance: Number(e.balance) || 0,
            status: e.status || "",
          })),
          totalBilled: Number(body.totalBilled) || 0,
          totalPaid: Number(body.totalPaid) || 0,
          balance: Number(body.balance) || 0,
        } satisfies PartyStmtData;
      }
      p.set("customer", selectedPartyName);
      const r = await fetch(`/api/customer-statement?${p}`, { credentials: "include" });
      if (!r.ok) {
        const e = await r.json().catch(() => ({}));
        throw new Error(e.error || "Failed to load customer ledger");
      }
      const body = await r.json();
      return {
        partyName: body.customer || selectedPartyName,
        entries: (body.entries || []).map((e: any) => ({
          id: e.id,
          date: e.issueDate,
          number: e.invNumber,
          amount: Number(e.amount) || 0,
          paidAmount: Number(e.paidAmount) || 0,
          balance: Number(e.balance) || 0,
          status: e.status || "",
        })),
        totalBilled: Number(body.totalBilled) || 0,
        totalPaid: Number(body.totalPaid) || 0,
        balance: Number(body.balance) || 0,
      } satisfies PartyStmtData;
    },
    staleTime: 30_000,
  });

  const partyTransactions = useMemo(() => {
    if (!isPartyMode || !partyStmt) return [] as GLTransaction[];
    return buildPartyLedgerRows(partyMode, partyStmt.entries);
  }, [isPartyMode, partyMode, partyStmt]);

  const partyOpening = 0;
  const partyClosing = partyTransactions.length
    ? partyTransactions[partyTransactions.length - 1].balance
    : partyOpening;

  const { data, isLoading, isError, error } = useQuery<GLData>({
    queryKey: ["general-ledger", selectedAccountId, from, to],
    // Keep fetching so Chart of Accounts stays populated even while a party report is open.
    queryFn: async () => {
      const p = new URLSearchParams();
      if (!isPartyMode && selectedAccountId) p.set("accountId", String(selectedAccountId));
      if (from) p.set("from", from);
      if (to)   p.set("to", to);
      const r = await fetch(`/api/general-ledger?${p}`, { credentials: "include" });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || "Failed to load"); }
      return r.json();
    },
    staleTime: 30_000,
  });

  useEffect(() => {
    setEditingOpening(false);
    setOpeningDraft("");
  }, [selectedAccountId, from, to]);

  useEffect(() => {
    if (!isPartyMode) {
      setSelectedPartyName("");
      setPartyPickerOpen(false);
      setPartyPickerSearch("");
    }
  }, [isPartyMode]);

  function openPartyPicker(mode: "vendors" | "customers") {
    setPartyMode(mode);
    setSelectedPartyName("");
    setPartyPickerSearch("");
    setPartyPickerOpen(true);
  }

  function pickParty(name: string) {
    setSelectedPartyName(name);
    setPartyPickerOpen(false);
    setPartyPickerSearch("");
  }

  const displayOpening = isPartyMode ? partyOpening : (data?.openingBalance ?? 0);
  const adjustedTransactions = useMemo(() => {
    if (isPartyMode) return partyTransactions;
    if (!data?.transactions) return [] as GLTransaction[];
    let running = displayOpening;
    return data.transactions.map((tx) => {
      running += tx.debit - tx.credit;
      return { ...tx, balance: Math.round(running * 100) / 100 };
    });
  }, [isPartyMode, partyTransactions, data?.transactions, displayOpening]);
  const displayClosing = isPartyMode
    ? partyClosing
    : adjustedTransactions.length
      ? adjustedTransactions[adjustedTransactions.length - 1].balance
      : displayOpening;

  function startEditOpening() {
    if (!data || isPartyMode) return;
    const bal = data.openingBalance;
    const defaultSide: "Dr" | "Cr" =
      bal > 0.005 ? "Dr"
      : bal < -0.005 ? "Cr"
      : ["liability", "equity", "revenue"].includes(data.account?.type || "") ? "Cr" : "Dr";
    setOpeningSide(defaultSide);
    setOpeningDraft(Math.abs(bal).toFixed(2));
    setEditingOpening(true);
  }

  async function saveOpeningBalance() {
    if (!selectedAccountId || !from) {
      toast({ title: "Select account and From date first", variant: "destructive" });
      return;
    }
    const parsed = Number(String(openingDraft).replace(/,/g, "").trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      toast({ title: "Enter a valid non-negative opening balance", variant: "destructive" });
      return;
    }
    const signedAmount = openingSide === "Cr" ? -Math.abs(parsed) : Math.abs(parsed);
    setSavingOpening(true);
    try {
      const r = await fetch("/api/general-ledger/opening-balance", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: selectedAccountId, from, amount: signedAmount }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || "Failed to save opening balance");
      setEditingOpening(false);
      await queryClient.invalidateQueries({ queryKey: ["general-ledger", selectedAccountId, from, to] });
      await queryClient.invalidateQueries({ queryKey: ["balance-sheet"] });
      await queryClient.invalidateQueries({ queryKey: ["trial-balance"] });
      toast({ title: "Opening balance updated" });
    } catch (e) {
      toast({ title: (e as Error).message, variant: "destructive" });
    } finally {
      setSavingOpening(false);
    }
  }

  useEffect(() => {
    if (data?.accounts?.length) setCachedAccounts(data.accounts);
  }, [data?.accounts]);

  const accounts = cachedAccounts.length > 0 ? cachedAccounts : (data?.accounts ?? []);
  const searchQuery = search.trim().toLowerCase();
  const isSearching = searchQuery.length > 0;

  const filteredAccounts = useMemo(() => {
    if (!isSearching || isPartyMode) return [] as GLAccount[];
    return accounts
      .filter(a =>
        a.code.toLowerCase().includes(searchQuery) ||
        a.name.toLowerCase().includes(searchQuery) ||
        (TYPE_LABEL[a.type] || a.type).toLowerCase().includes(searchQuery)
      )
      .slice()
      .sort((a, b) => {
        const ra = matchRank(a, searchQuery);
        const rb = matchRank(b, searchQuery);
        if (ra !== rb) return ra - rb;
        return a.code.localeCompare(b.code, undefined, { numeric: true });
      });
  }, [accounts, isSearching, searchQuery, isPartyMode]);

  const bestMatchId = filteredAccounts[0]?.id ?? null;

  useEffect(() => {
    if (!isSearching || isPartyMode) return;
    setSelectedAccountId(bestMatchId);
  }, [isSearching, searchQuery, bestMatchId, isPartyMode]);

  // Prefetch Directory parties so popup opens with data ready.
  useEffect(() => {
    if (partyPickerOpen && partyMode === "vendors") void queryClient.prefetchQuery({ queryKey: ["/api/vendors"] });
    if (partyPickerOpen && partyMode === "customers") void queryClient.prefetchQuery({ queryKey: ["/api/customers"] });
  }, [partyPickerOpen, partyMode, queryClient]);

  const dropdownAccounts = accounts;
  const dropdownGrouped = useMemo(() =>
    TYPE_ORDER.reduce<Record<string, GLAccount[]>>((acc, t) => {
      acc[t] = dropdownAccounts.filter(a => a.type === t);
      return acc;
    }, {}),
  [dropdownAccounts]);

  function selectAccount(id: number) {
    setSelectedAccountId(id);
    setSearch("");
  }

  function openTransaction(tx: GLTransaction) {
    const path = tx.sourcePath || `/accounting/journal-entries/${tx.journalEntryId}`;
    const returnTo = encodeURIComponent(ledgerReturnPath(selectedAccountId, from, to));
    const join = path.includes("?") ? "&" : "?";
    setLocation(`${path}${join}returnTo=${returnTo}`);
  }

  async function handleDownloadPDF() {
    if (isPartyMode || !data?.account) return;
    setPdfLoading(true);
    try {
      await generateGeneralLedger_PDF(
        selectedCompany as any, data.account, from || null, to || null,
        displayOpening, displayClosing, adjustedTransactions
      );
    } finally {
      setPdfLoading(false);
    }
  }

  const showAccountLedger = !isPartyMode && Boolean(data?.account && selectedAccountId);
  const showPartyLedger = isPartyMode && Boolean(selectedPartyName);
  const headerTitle = isPartyMode
    ? (selectedPartyName || (partyMode === "vendors" ? "Select a vendor" : "Select a customer"))
    : (data?.account?.name || "");
  const headerSub = isPartyMode
    ? (partyMode === "vendors" ? "VENDOR LEDGER" : "CUSTOMER LEDGER")
    : (data?.account ? `${data.account.code} · ${data.account.type}` : "");

  const loading = isPartyMode
    ? (showPartyLedger && partyLoading)
    : (isLoading && Boolean(selectedAccountId));
  const errorMessage = isPartyMode
    ? (partyError ? (partyErr as Error).message : "")
    : (isError ? (error as Error).message : "");

  return (
    <div className="space-y-6 pb-12">
      <div className="flex items-end justify-between flex-wrap gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="text-2xl font-bold text-[#2563EB]">Account Ledger</h1>
        </div>
        {!isPartyMode && data?.account && (adjustedTransactions.length > 0 || Math.abs(displayOpening) > 0.005) && (
          <Button variant="outline" size="sm" onClick={handleDownloadPDF} disabled={pdfLoading}>
            {pdfLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
            Download PDF
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="pt-5 pb-5">
          <div className="grid grid-cols-1 gap-4 items-end sm:grid-cols-2 xl:grid-cols-5">
            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs text-muted-foreground">Search</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                <Input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search by code or name…"
                  className="pl-9 text-sm"
                  disabled={isPartyMode}
                />
              </div>
            </div>

            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs text-muted-foreground">Chart of Accounts</Label>
              <Select
                value={selectedAccountId != null ? String(selectedAccountId) : undefined}
                onValueChange={(v) => {
                  if (v) selectAccount(Number(v));
                  else setSelectedAccountId(null);
                }}
                disabled={isPartyMode || (isLoading && !data && cachedAccounts.length === 0)}
              >
                <SelectTrigger className="w-full text-sm">
                  <SelectValue placeholder={isLoading && !data && cachedAccounts.length === 0 ? "Loading accounts…" : "Select an account"} />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {dropdownAccounts.length === 0 ? (
                    <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                      No accounts found
                    </div>
                  ) : (
                    TYPE_ORDER.map(type =>
                      dropdownGrouped[type]?.length > 0 ? (
                        <SelectGroup key={type}>
                          <SelectLabel className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                            {TYPE_LABEL[type]}
                          </SelectLabel>
                          {dropdownGrouped[type].map(acct => (
                            <SelectItem key={acct.id} value={String(acct.id)}>
                              <span className="font-mono text-xs text-muted-foreground mr-2">{acct.code}</span>
                              {acct.name}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ) : null
                    )
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs text-muted-foreground">Vendors &amp; Customer wise report</Label>
              <Select
                value={partyMode || "accounts"}
                onValueChange={(v) => {
                  if (v === "accounts") {
                    setPartyMode("");
                    setSelectedPartyName("");
                    setPartyPickerOpen(false);
                    return;
                  }
                  openPartyPicker(v as "vendors" | "customers");
                }}
              >
                <SelectTrigger className="w-full text-sm">
                  <SelectValue placeholder="Select report type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="accounts">Chart of Accounts</SelectItem>
                  <SelectItem value="vendors">Vendors</SelectItem>
                  <SelectItem value="customers">Customers</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs text-muted-foreground">From</Label>
              <Input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} className="text-sm" />
            </div>

            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs text-muted-foreground">To</Label>
              <Input type="date" value={to} min={from} max={today} onChange={e => setTo(e.target.value)} className="text-sm" />
            </div>
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={partyPickerOpen}
        onOpenChange={(open) => {
          setPartyPickerOpen(open);
          if (!open && !selectedPartyName) {
            setPartyMode("");
          }
        }}
      >
        <DialogContent className="max-w-lg gap-0 p-0 overflow-hidden">
          <DialogHeader className="border-b px-5 py-4">
            <DialogTitle>
              {partyMode === "vendors" ? "Select Vendor" : "Select Customer"}
            </DialogTitle>
            <DialogDescription>
              Data loads automatically from Directory. Choose one to open the{" "}
              {partyMode === "vendors" ? "vendor" : "customer"} wise report.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 p-4">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <Input
                value={partyPickerSearch}
                onChange={(e) => setPartyPickerSearch(e.target.value)}
                placeholder={partyMode === "vendors" ? "Search vendors…" : "Search customers…"}
                className="pl-9"
                autoFocus
              />
            </div>
            <div className="max-h-72 overflow-y-auto rounded-md border">
              {(partyMode === "vendors" ? vendorsLoading : customersLoading) ? (
                <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading from Directory…
                </div>
              ) : partyOptions.length === 0 ? (
                <div className="px-4 py-10 text-center text-sm text-muted-foreground">
                  {partyPickerSearch.trim()
                    ? "No matches found"
                    : partyMode === "vendors"
                      ? "No vendors found in Directory"
                      : "No customers found in Directory"}
                </div>
              ) : (
                partyOptions.map((party) => (
                  <button
                    key={party.id}
                    type="button"
                    onClick={() => pickParty(party.name)}
                    className={cn(
                      "flex w-full items-center justify-between border-b px-4 py-2.5 text-left text-sm last:border-b-0 hover:bg-[#EFF6FF]",
                      selectedPartyName === party.name && "bg-[#EFF6FF] font-medium text-[#1D4ED8]",
                    )}
                  >
                    <span>{party.name}</span>
                    {selectedPartyName === party.name ? <Check className="h-4 w-4 text-[#2563EB]" /> : null}
                  </button>
                ))
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <div className="space-y-4">
        {!isPartyMode && isSearching && filteredAccounts.length === 0 && (
          <div className="text-center py-16 text-sm text-muted-foreground border rounded-lg bg-muted/10">
            No accounts match “{search.trim()}”
          </div>
        )}

        {!isPartyMode && !selectedAccountId && !isSearching && (
          <div className="flex flex-col items-center justify-center py-24 text-center border rounded-lg bg-muted/10">
            <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mb-4">
              <BookOpen className="h-5 w-5 text-muted-foreground" />
            </div>
            <p className="text-sm font-medium text-foreground mb-1">Select an account</p>
            <p className="text-xs text-muted-foreground">Search by code/name above, or pick from Chart of Accounts</p>
          </div>
        )}

        {isPartyMode && !selectedPartyName && (
          <div className="flex flex-col items-center justify-center py-24 text-center border rounded-lg bg-muted/10">
            <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mb-4">
              <BookOpen className="h-5 w-5 text-muted-foreground" />
            </div>
            <p className="text-sm font-medium text-foreground mb-1">
              {partyMode === "vendors" ? "Select a vendor" : "Select a customer"}
            </p>
            <p className="text-xs text-muted-foreground">
              Choose from the {partyMode === "vendors" ? "Vendors" : "Customers"} list above to view opening, debit, credit and closing balances
            </p>
          </div>
        )}

        {errorMessage && <div className="text-center py-12 text-red-600 text-sm">{errorMessage}</div>}
        {loading && <div className="text-center py-12 text-muted-foreground text-sm">Loading…</div>}

        {(showAccountLedger || (showPartyLedger && !partyLoading && partyStmt)) && (
          <div className="space-y-4">
            <div className="border rounded-lg overflow-hidden">
              <div className="bg-[#1a365d] text-white px-5 py-3">
                <p className="text-[10px] tracking-widest uppercase opacity-70 mb-0.5">{headerSub}</p>
                <p className="text-base font-bold">{headerTitle}</p>
              </div>
              <div className="grid grid-cols-2 divide-x divide-border bg-muted/30">
                <div className="px-5 py-4">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Opening Balance</p>
                  {!isPartyMode && editingOpening ? (
                    <div className="flex items-center gap-2 flex-wrap">
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={openingDraft}
                        onChange={(e) => setOpeningDraft(e.target.value)}
                        className="h-8 max-w-[140px] font-mono text-sm"
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void saveOpeningBalance();
                          if (e.key === "Escape") setEditingOpening(false);
                        }}
                      />
                      <div className="inline-flex rounded-md border border-input overflow-hidden h-8">
                        <button
                          type="button"
                          onClick={() => setOpeningSide("Dr")}
                          className={cn("px-2.5 text-xs font-semibold transition-colors", openingSide === "Dr" ? "bg-[#1a365d] text-white" : "bg-background text-muted-foreground hover:bg-muted")}
                        >
                          Dr
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpeningSide("Cr")}
                          className={cn("px-2.5 text-xs font-semibold transition-colors border-l border-input", openingSide === "Cr" ? "bg-[#1a365d] text-white" : "bg-background text-muted-foreground hover:bg-muted")}
                        >
                          Cr
                        </button>
                      </div>
                      <Button type="button" size="icon" className="h-8 w-8 shrink-0" onClick={() => void saveOpeningBalance()} disabled={savingOpening}>
                        {savingOpening ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                      </Button>
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={() => setEditingOpening(false)} disabled={savingOpening}>
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold font-mono tabular-nums text-foreground">
                        {fmtBalDrCr(displayOpening)}
                      </p>
                      {!isPartyMode && (
                        <button
                          type="button"
                          onClick={startEditOpening}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#2B7BE8] hover:bg-[#E8F1FC]"
                          title="Edit opening balance"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Dr = Debit (Assets/Expenses) · Cr = Credit (Liabilities/Equity/Income)
                  </p>
                </div>
                <div className="px-5 py-4">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Closing Balance</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-foreground">
                    {fmtBalDrCr(displayClosing)}
                  </p>
                </div>
              </div>
            </div>

            <Card>
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b-2 border-border bg-muted/40">
                      <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase tracking-wider w-28">Date</th>
                      <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase tracking-wider">Particulars</th>
                      <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase tracking-wider w-28">Voucher Type</th>
                      <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase tracking-wider w-28">Voucher No.</th>
                      <th className="text-right px-4 py-3 text-xs font-bold text-muted-foreground uppercase tracking-wider w-32">Debit</th>
                      <th className="text-right px-4 py-3 text-xs font-bold text-muted-foreground uppercase tracking-wider w-32">Credit</th>
                      <th className="text-right px-4 py-3 text-xs font-bold text-muted-foreground uppercase tracking-wider w-40">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-border bg-muted/20">
                      <td className="px-4 py-2.5 text-xs text-muted-foreground italic">{fmtDate(from)}</td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground italic">Opening Balance</td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground italic">Opening</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground italic">OB-001</td>
                      <td className="px-4 py-2.5 text-right text-xs font-mono tabular-nums text-foreground">
                        {displayOpening > 0.005 ? fmtAmt(displayOpening) : "0.00"}
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs font-mono tabular-nums text-foreground">
                        {displayOpening < -0.005 ? fmtAmt(Math.abs(displayOpening)) : "0.00"}
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs font-mono tabular-nums font-semibold text-foreground">
                        {fmtBalDrCr(displayOpening)}
                      </td>
                    </tr>

                    {adjustedTransactions.length === 0 && (
                      <tr>
                        <td colSpan={7} className="text-center py-12 text-sm text-muted-foreground">
                          No transactions for this {isPartyMode ? (partyMode === "vendors" ? "vendor" : "customer") : "account"} in this period.
                        </td>
                      </tr>
                    )}

                    {adjustedTransactions.map((tx, i) => (
                      <tr
                        key={`${tx.journalEntryId}-${tx.voucherType}-${i}`}
                        className="border-b border-border hover:bg-muted/20 transition-colors cursor-pointer"
                        onClick={() => openTransaction(tx)}
                      >
                        <td className="px-4 py-2.5 text-sm text-muted-foreground">{fmtDate(tx.date)}</td>
                        <td className="px-4 py-2.5 text-sm text-foreground max-w-xs truncate">{tx.description || "—"}</td>
                        <td className="px-4 py-2.5 text-xs text-muted-foreground">{tx.voucherType || "Journal"}</td>
                        <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">{tx.reference || "—"}</td>
                        <td className="text-right px-4 py-2.5 font-mono text-sm tabular-nums text-foreground">
                          {fmtAmt(tx.debit) ?? <span className="text-muted-foreground/40">0.00</span>}
                        </td>
                        <td className="text-right px-4 py-2.5 font-mono text-sm tabular-nums text-foreground">
                          {fmtAmt(tx.credit) ?? <span className="text-muted-foreground/40">0.00</span>}
                        </td>
                        <td className="text-right px-4 py-2.5 font-mono text-sm tabular-nums font-semibold text-foreground">
                          {fmtBalDrCr(tx.balance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#1a365d] text-white">
                      <td colSpan={4} className="px-4 py-3 text-xs font-bold uppercase tracking-wider opacity-80">Totals &amp; Closing Balance</td>
                      <td className="text-right px-4 py-3 font-mono text-sm font-bold tabular-nums text-white">
                        {fmtBal(adjustedTransactions.reduce((s, t) => s + t.debit, 0))}
                      </td>
                      <td className="text-right px-4 py-3 font-mono text-sm font-bold tabular-nums text-white">
                        {fmtBal(adjustedTransactions.reduce((s, t) => s + t.credit, 0))}
                      </td>
                      <td className="text-right px-4 py-3 font-mono text-base font-bold tabular-nums text-white">
                        {fmtBalDrCr(displayClosing)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
