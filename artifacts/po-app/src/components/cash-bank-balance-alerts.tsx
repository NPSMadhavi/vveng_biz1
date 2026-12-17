import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/auth-context";
import { useToast } from "@/hooks/use-toast";

type Balance = { id: number; code: string; name: string; kind: "cash" | "bank"; balance: number };

/** Advisory only: this query and toast never participate in payment validation. */
export function CashBankBalanceAlerts() {
  const { user, selectedCompany, hasModuleAccess } = useAuth();
  const { toast } = useToast();
  const country = String(selectedCompany?.country ?? "").trim().toLowerCase();
  const supported = ["sg", "sgp", "singapore", "in", "ind", "india"].includes(country);
  const allowed = hasModuleAccess("accounting_pl") || hasModuleAccess("accounting_income")
    || hasModuleAccess("accounting_expenses") || hasModuleAccess("invoices") || hasModuleAccess("vendor_invoices");
  const companyId = selectedCompany?.id;
  const { data } = useQuery<Balance[]>({
    queryKey: ["payment-ledger-balances", companyId],
    enabled: !!user && !!companyId && supported && allowed,
    queryFn: async () => {
      const res = await fetch("/api/payment-ledgers/balances", { credentials: "include" });
      if (!res.ok) throw new Error("Unable to load cash/bank balances");
      return res.json();
    },
    staleTime: 0,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const seen = useRef(new Map<string, number>());
  useEffect(() => {
    if (!data) return;
    const changed = data.filter((row) => row.balance < -0.004
      && seen.current.get(`${companyId}:${row.id}`) !== row.balance);
    for (const row of data) seen.current.set(`${companyId}:${row.id}`, row.balance);
    if (changed.length) toast({
      title: "Cash / Bank balance warning",
      description: `${changed.map((row) => `${row.code} ${row.name}: ${row.balance.toFixed(2)}`).join("; ")}. Transactions can still be saved.`,
      duration: 8000,
    });
  }, [data, companyId, toast]);
  return null;
}
