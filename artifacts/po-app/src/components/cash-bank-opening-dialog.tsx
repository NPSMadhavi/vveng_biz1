import { Fragment, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { AlertTriangle, CheckCircle2, Landmark, Loader2, Search } from "lucide-react";
import { cn } from "@/lib/utils";

interface OpeningAccountRow {
  id: number;
  code: string;
  name: string;
  type: "asset" | "liability" | "equity";
  subType: string | null;
  openingBalance: number;
  openingDebit: number;
  openingCredit: number;
}

interface CashBankOpeningDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultFromDate?: string;
}

const TYPE_GROUPS: Array<{ key: "asset" | "liability" | "equity"; label: string }> = [
  { key: "asset", label: "Assets (Cash, Bank, Receivables, Fixed Assets)" },
  { key: "liability", label: "Liabilities (Payables, GST, Loans)" },
  { key: "equity", label: "Equity (Share Capital, Retained Earnings, Reserves)" },
];

function fmtMoney(n: number) {
  return new Intl.NumberFormat("en-SG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

export function CashBankOpeningDialog({
  open,
  onOpenChange,
  defaultFromDate,
}: CashBankOpeningDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [fromDate, setFromDate] = useState(defaultFromDate || "");
  const [accounts, setAccounts] = useState<OpeningAccountRow[]>([]);
  const [debitDrafts, setDebitDrafts] = useState<Record<number, string>>({});
  const [creditDrafts, setCreditDrafts] = useState<Record<number, string>>({});
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  async function loadAccounts(targetFrom?: string) {
    setLoading(true);
    try {
      const q = targetFrom ? `?from=${encodeURIComponent(targetFrom)}` : "";
      const res = await fetch(`/api/accounting/opening-balances${q}`, {
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to load opening balances");
      }
      const data = await res.json();
      setFromDate(data.fromDate || targetFrom || "");
      const list: OpeningAccountRow[] = data.accounts || [];
      setAccounts(list);
      const nextDr: Record<number, string> = {};
      const nextCr: Record<number, string> = {};
      for (const a of list) {
        nextDr[a.id] = a.openingDebit > 0.005 ? a.openingDebit.toFixed(2) : "";
        nextCr[a.id] = a.openingCredit > 0.005 ? a.openingCredit.toFixed(2) : "";
      }
      setDebitDrafts(nextDr);
      setCreditDrafts(nextCr);
    } catch (err: any) {
      toast({
        title: err?.message || "Failed to load opening balances",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) {
      setSearch("");
      void loadAccounts(defaultFromDate || undefined);
    }
  }, [open, defaultFromDate]);

  const { totalDebit, totalCredit, difference, balanced } = useMemo(() => {
    let dr = 0;
    let cr = 0;
    for (const a of accounts) {
      const d = Number(String(debitDrafts[a.id] ?? "").replace(/,/g, "").trim()) || 0;
      const c = Number(String(creditDrafts[a.id] ?? "").replace(/,/g, "").trim()) || 0;
      if (Number.isFinite(d) && d > 0) dr += d;
      if (Number.isFinite(c) && c > 0) cr += c;
    }
    const diff = +(dr - cr).toFixed(2);
    return {
      totalDebit: +dr.toFixed(2),
      totalCredit: +cr.toFixed(2),
      difference: diff,
      balanced: Math.abs(diff) < 0.01,
    };
  }, [accounts, debitDrafts, creditDrafts]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (a) => a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q)
    );
  }, [accounts, search]);

  async function handleSave() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
      toast({ title: "Enter a valid opening date", variant: "destructive" });
      return;
    }

    const entries: Array<{ accountId: number; amount: number }> = [];
    for (const a of accounts) {
      const rawDr = String(debitDrafts[a.id] ?? "").replace(/,/g, "").trim();
      const rawCr = String(creditDrafts[a.id] ?? "").replace(/,/g, "").trim();
      const dr = rawDr === "" ? 0 : Number(rawDr);
      const cr = rawCr === "" ? 0 : Number(rawCr);
      if (!Number.isFinite(dr) || dr < 0 || !Number.isFinite(cr) || cr < 0) {
        toast({
          title: `Enter valid non-negative amounts for ${a.code} ${a.name}`,
          variant: "destructive",
        });
        return;
      }
      const net = +(dr - cr).toFixed(2);
      // Only send accounts that have a value or had an existing opening balance to update/clear
      if (Math.abs(net) >= 0.005 || Math.abs(a.openingBalance) >= 0.005) {
        entries.push({ accountId: a.id, amount: net });
      }
    }

    if (entries.length === 0) {
      onOpenChange(false);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/accounting/opening-balances", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ from: fromDate, entries }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to save opening balances");
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["trial-balance"] }),
        queryClient.invalidateQueries({ queryKey: ["balance-sheet"] }),
        queryClient.invalidateQueries({ queryKey: ["general-ledger"] }),
        queryClient.invalidateQueries({ queryKey: ["cash-flow"] }),
        queryClient.invalidateQueries({ queryKey: ["profit-loss"] }),
        queryClient.invalidateQueries({ queryKey: ["account-activity"] }),
      ]);
      toast({
        title: balanced
          ? "Opening balances saved and reconciled"
          : "Opening balances saved (unreconciled difference remains)",
      });
      onOpenChange(false);
    } catch (err: any) {
      toast({
        title: err?.message || "Failed to save opening balances",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "gap-0 overflow-hidden border-0 p-0 sm:max-w-3xl sm:rounded-2xl",
          "shadow-[0_24px_64px_rgba(15,23,42,0.22)]",
          "[&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8",
          "[&>button]:items-center [&>button]:justify-center [&>button]:rounded-full",
          "[&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100",
          "[&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC] [&>button]:focus:ring-[#3B82F6]/30",
        )}
      >
        <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
          <div
            className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
            aria-hidden
          />
          <DialogHeader className="relative space-y-0 text-left">
            <div className="flex items-start gap-3 pr-10">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                <Landmark className="h-5 w-5" strokeWidth={2.1} />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                  Opening Balances &amp; Reconciliation
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] leading-relaxed text-[#64748B]">
                  Enter previous year&apos;s closing balances directly into their respective Balance Sheet
                  ledgers (Cash, Bank, Fixed Assets, Debtors, Creditors, Liabilities, Capital, and
                  Retained Earnings). Total Opening Debit must equal Total Opening Credit — Retained
                  Earnings is never overwritten as a balancing plug.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label className="font-semibold text-[#334155]">Opening Balance Date</Label>
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    const next = e.target.value;
                    setFromDate(next);
                    if (/^\d{4}-\d{2}-\d{2}$/.test(next)) {
                      void loadAccounts(next);
                    }
                  }}
                  className="h-10 w-44 rounded-xl border-[#E2E8F0] bg-white px-3 text-[14px] text-[#0F172A] focus-visible:ring-[#3B82F6]/25"
                />
              </div>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                <Input
                  placeholder="Filter accounts…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-10 w-56 rounded-xl border-[#E2E8F0] bg-white pl-9 text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25"
                />
              </div>
            </div>

            <div
              className={cn(
                "flex h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold",
                balanced
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-amber-300 bg-amber-50 text-amber-900"
              )}
            >
              {balanced ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>Dr {fmtMoney(totalDebit)} = Cr {fmtMoney(totalCredit)} (Balanced)</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  <span>
                    Dr {fmtMoney(totalDebit)} vs Cr {fmtMoney(totalCredit)} · Difference:{" "}
                    {fmtMoney(Math.abs(difference))} ({difference > 0 ? "Need Credit" : "Need Debit"})
                  </span>
                </>
              )}
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading Balance Sheet accounts…
            </div>
          ) : (
            <div className="max-h-[360px] overflow-y-auto rounded-xl border border-[#E2E8F0] bg-white">
              <table className="w-full border-collapse text-sm">
                <thead className="sticky top-0 z-10 border-b border-[#EEF2F7] bg-[#F8FAFC]">
                  <tr>
                    <th className="w-20 px-3.5 py-2.5 text-left text-xs font-semibold text-[#334155]">Code</th>
                    <th className="px-3.5 py-2.5 text-left text-xs font-semibold text-[#334155]">Account</th>
                    <th className="w-36 px-3.5 py-2.5 text-right text-xs font-semibold text-[#334155]">Opening Debit</th>
                    <th className="w-36 px-3.5 py-2.5 text-right text-xs font-semibold text-[#334155]">Opening Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {TYPE_GROUPS.map((grp) => {
                    const rows = filteredAccounts.filter((a) => a.type === grp.key);
                    if (rows.length === 0) return null;
                    return (
                      <Fragment key={grp.key}>
                        <tr className="border-y border-[#EEF2F7] bg-[#F1F5F9]/80">
                          <td colSpan={4} className="px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                            {grp.label}
                          </td>
                        </tr>
                        {rows.map((acct) => (
                          <tr key={acct.id} className="border-b border-[#EEF2F7] last:border-b-0 hover:bg-[#F8FAFC]">
                            <td className="px-3.5 py-2 font-mono text-xs text-[#64748B]">{acct.code}</td>
                            <td className="px-3.5 py-2 text-sm text-[#0F172A]">{acct.name}</td>
                            <td className="px-3.5 py-2">
                              <Input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0.00"
                                value={debitDrafts[acct.id] ?? ""}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setDebitDrafts((prev) => ({ ...prev, [acct.id]: v }));
                                  if (v && Number(v) > 0) {
                                    setCreditDrafts((prev) => ({ ...prev, [acct.id]: "" }));
                                  }
                                }}
                                className="h-8 rounded-lg border-[#E2E8F0] bg-white text-right font-mono text-xs tabular-nums focus-visible:ring-[#3B82F6]/25"
                              />
                            </td>
                            <td className="px-3.5 py-2">
                              <Input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0.00"
                                value={creditDrafts[acct.id] ?? ""}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setCreditDrafts((prev) => ({ ...prev, [acct.id]: v }));
                                  if (v && Number(v) > 0) {
                                    setDebitDrafts((prev) => ({ ...prev, [acct.id]: "" }));
                                  }
                                }}
                                className="h-8 rounded-lg border-[#E2E8F0] bg-white text-right font-mono text-xs tabular-nums focus-visible:ring-[#3B82F6]/25"
                              />
                            </td>
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                  {filteredAccounts.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                        No matching Balance Sheet accounts found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            disabled={saving}
            className="h-10 rounded-xl border-2 border-[#CBD5E1] bg-white px-5 text-[13px] font-semibold text-[#334155] shadow-sm transition-colors hover:border-[#94A3B8] hover:bg-[#F8FAFC] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={loading || saving || accounts.length === 0}
            className="inline-flex h-10 items-center justify-center rounded-xl border-0 px-5 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] transition-opacity hover:opacity-95 disabled:opacity-50"
            style={{
              backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
              backgroundColor: "#2B7BE8",
            }}
          >
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save Opening Balances
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
