import { useState, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/auth-context";
import { filterPaymentLedgers, paymentLedgerKind, type PaymentLedger, type PaymentLedgerKind } from "@/lib/payment-ledgers";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Building2 } from "lucide-react";

export type BankAccountItem = {
  id: string;
  bankName: string;
  bankCode?: string;
  branchCode?: string;
  accountNumber: string;
  swiftBic?: string;
  accountHolder?: string;
  currency?: string;
  label: string;
};

export function getStoredBankAccounts(): BankAccountItem[] {
  try {
    const raw = localStorage.getItem("custom-bank-accounts-v1");
    if (raw) {
      const custom = JSON.parse(raw);
      if (Array.isArray(custom)) {
        return custom;
      }
    }
  } catch {
    /* empty */
  }
  return [];
}

/** Mask account number like XXXXXXX2424 for ledger display names. */
export function maskedBankAccountName(bank: BankAccountItem): string {
  const num = String(bank.accountNumber || "");
  const masked =
    num.length <= 4 ? num : `${"X".repeat(Math.min(7, Math.max(0, num.length - 4)))}${num.slice(-4)}`;
  return `${bank.bankName}${masked ? masked : ""}`.trim();
}

export function bankMatchesAccount(
  bank: BankAccountItem,
  account: { code: string; name: string },
): boolean {
  const name = account.name.toLowerCase();
  const bankName = (bank.bankName || "").toLowerCase();
  const accNum = String(bank.accountNumber || "");
  const label = (bank.label || "").toLowerCase();
  if (label && (name === label || `${account.code} ${account.name}`.toLowerCase() === label)) return true;
  if (bankName && name.includes(bankName)) return true;
  if (accNum && name.includes(accNum)) return true;
  if (accNum.length > 4 && name.includes(accNum.slice(-4))) return true;
  return false;
}

/**
 * Ensure each Expenses "Select Bank Account" entry exists in Chart of Accounts
 * so Bank Reconciliation (and JEs) can select them.
 */
export async function syncStoredBanksToChartOfAccounts(): Promise<void> {
  const banks = getStoredBankAccounts();
  if (banks.length === 0) return;

  let accounts: { id: number; code: string; name: string }[] = [];
  try {
    const res = await fetch("/api/accounts", { credentials: "include" });
    if (!res.ok) return;
    accounts = await res.json();
  } catch {
    return;
  }

  const usedCodes = new Set(accounts.map(a => a.code));

  for (const bank of banks) {
    if (accounts.some(a => bankMatchesAccount(bank, a))) continue;

    let code = (bank.bankCode || "").trim();
    if (!code || usedCodes.has(code)) {
      // Prefer 10xx cash-bank range; fall back to BA-xxxx
      let n = 1050;
      while (usedCodes.has(String(n)) && n < 1099) n += 1;
      code = usedCodes.has(String(n)) ? `BA${String(bank.accountNumber || Date.now()).slice(-4)}` : String(n);
    }
    usedCodes.add(code);

    try {
      const res = await fetch("/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          code,
          name: maskedBankAccountName(bank) || bank.label,
          type: "asset",
          subType: "current_asset",
          description: `Bank account from Expenses: ${bank.label}`,
        }),
      });
      if (res.ok) {
        const created = await res.json();
        accounts.push(created);
      }
    } catch {
      /* ignore — may require admin */
    }
  }
}

export function saveNewBankAccount(item: Omit<BankAccountItem, "id" | "label">): BankAccountItem {
  const label = `${item.bankName} - ${item.accountNumber}${item.currency ? ` (${item.currency})` : ""}`;
  const newItem: BankAccountItem = {
    ...item,
    id: `bank-${Date.now()}`,
    label,
  };
  try {
    const raw = localStorage.getItem("custom-bank-accounts-v1");
    const existing = raw ? JSON.parse(raw) : [];
    const updated = [newItem, ...(Array.isArray(existing) ? existing : [])];
    localStorage.setItem("custom-bank-accounts-v1", JSON.stringify(updated));
  } catch {
    /* empty */
  }
  return newItem;
}

export interface SelectBankAccountFieldProps {
  accountKind?: PaymentLedgerKind;
  value?: string | null;
  onChange: (val: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export function SelectBankAccountField({
  accountKind = "bank",
  value,
  onChange,
  placeholder = "Select Bank Account",
  disabled = false,
  className = "",
}: SelectBankAccountFieldProps) {
  const [bankAccounts, setBankAccounts] = useState<BankAccountItem[]>([]);
  const { selectedCompany } = useAuth();
  const queryClient = useQueryClient();
  const { data: ledgerAccounts = [], isLoading, isError, refetch } = useQuery<PaymentLedger[]>({
    queryKey: ["payment-ledgers", selectedCompany?.id],
    enabled: !!selectedCompany?.id,
    queryFn: async () => {
      const response = await fetch("/api/accounts", { credentials: "include" });
      if (!response.ok) throw new Error("Could not load payment ledgers");
      return response.json();
    },
  });
  const ledgerOptions = useMemo(() => {
    const knownBankIds = ledgerAccounts.filter((account) => bankAccounts.some((bank) => bankMatchesAccount(bank, account))).map((account) => account.id);
    return filterPaymentLedgers(ledgerAccounts, accountKind, knownBankIds);
  }, [ledgerAccounts, accountKind, bankAccounts]);
  const options = ledgerOptions.map((account) => ({ id: `ledger-${account.id}`, value: String(account.id), label: `${account.code} - ${account.name}` }));
  if (accountKind === "bank") {
    for (const bank of bankAccounts) {
      if (!ledgerAccounts.some((account) => bankMatchesAccount(bank, account))) {
        options.push({ id: bank.id, value: bank.label, label: bank.label });
      }
    }
  }
  const accountLabel = accountKind === "cash" ? "Cash" : "Bank";
  const [createBankOpen, setCreateBankOpen] = useState(false);
  const [newBankName, setNewBankName] = useState("");
  const [newBankCode, setNewBankCode] = useState("");
  const [newBranchCode, setNewBranchCode] = useState("");
  const [newAccountNum, setNewAccountNum] = useState("");
  const [newSwiftBic, setNewSwiftBic] = useState("");

  const refreshAccounts = () => {
    setBankAccounts(getStoredBankAccounts());
  };

  useEffect(() => {
    refreshAccounts();
  }, [createBankOpen]);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === "custom-bank-accounts-v1") {
        refreshAccounts();
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const resetCreateForm = () => {
    setNewBankName("");
    setNewBankCode("");
    setNewBranchCode("");
    setNewAccountNum("");
    setNewSwiftBic("");
  };

  const handleCreateBank = async () => {
    if (!newBankName.trim() || !newAccountNum.trim()) return;
    const created = saveNewBankAccount({
      bankName: newBankName.trim(),
      bankCode: newBankCode.trim() || undefined,
      branchCode: newBranchCode.trim() || undefined,
      accountNumber: newAccountNum.trim(),
      swiftBic: newSwiftBic.trim() || undefined,
    });
    setBankAccounts(getStoredBankAccounts());
    onChange(created.label);
    resetCreateForm();
    setCreateBankOpen(false);
    await syncStoredBanksToChartOfAccounts();
    await queryClient.invalidateQueries({ queryKey: ["payment-ledgers"] });
  };

  const safeVal = value || "";

  return (
    <>
      <Select
        disabled={disabled}
        value={safeVal}
        onOpenChange={(open) => { if (open) void refetch(); }}
        onValueChange={(val) => {
          if (val === "CREATE_NEW_BANK_ACCOUNT") {
            setCreateBankOpen(true);
          } else if (val === "__CLEAR_BANK_ACCOUNT__") {
            onChange("");
          } else {
            onChange(val);
          }
        }}
      >
        <SelectTrigger className={className || "w-full"}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent
          position="popper"
          className="w-[var(--radix-select-trigger-width)] max-w-[var(--radix-select-trigger-width)]"
        >
          {accountKind === "bank" && <SelectItem
            value="CREATE_NEW_BANK_ACCOUNT"
            className="text-xs font-medium text-[#2563EB] cursor-pointer border-b pb-1.5 mb-1 truncate"
          >
            + Create Bank Account
          </SelectItem>}
          {safeVal && (
            <SelectItem
              value="__CLEAR_BANK_ACCOUNT__"
              className="text-xs text-muted-foreground cursor-pointer border-b pb-1 mb-1 truncate italic"
            >
              Clear {accountLabel} Account
            </SelectItem>
          )}
          {options.length === 0 && !safeVal && (
            <div className="px-3 py-2 text-xs text-muted-foreground italic leading-tight">
              {isLoading ? "Loading ledgers..." : isError ? "Could not load ledgers. Close and reopen to retry." : `No ${accountKind} ledgers available.`}
            </div>
          )}
          {safeVal && !options.some((acc) => acc.value === safeVal) && (
            <SelectItem value={safeVal} className="truncate">
              {safeVal}
            </SelectItem>
          )}
          {options.map((acc) => (
            <SelectItem key={acc.id} value={acc.value} className="truncate">
              {acc.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Dialog
        open={createBankOpen}
        onOpenChange={(open) => {
          setCreateBankOpen(open);
          if (!open) resetCreateForm();
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#2563EB]">
              <Building2 className="h-5 w-5" /> Create Bank Account
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs">Bank Name *</Label>
              <Input
                value={newBankName}
                onChange={(e) => setNewBankName(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Bank Code</Label>
                <Input
                  value={newBankCode}
                  onChange={(e) => setNewBankCode(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Branch Code</Label>
                <Input
                  value={newBranchCode}
                  onChange={(e) => setNewBranchCode(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Account Number *</Label>
              <Input
                value={newAccountNum}
                onChange={(e) => setNewAccountNum(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">SWIFT / BIC Code</Label>
              <Input
                value={newSwiftBic}
                onChange={(e) => setNewSwiftBic(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                resetCreateForm();
                setCreateBankOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-[#2563EB] hover:bg-[#1D4ED8]"
              disabled={!newBankName.trim() || !newAccountNum.trim()}
              onClick={handleCreateBank}
            >
              Save Bank Account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

interface BankAccountFieldProps {
  paymentMethod: string;
  onPaymentMethodChange: (val: string) => void;
  selectedBankAccount: string;
  onBankAccountChange: (val: string) => void;
  paymentMethods: { value: string; label: string }[];
}

export function BankAccountField({
  paymentMethod,
  onPaymentMethodChange,
  selectedBankAccount,
  onBankAccountChange,
  paymentMethods,
  className,
}: BankAccountFieldProps & { className?: string }) {
  const accountKind = paymentLedgerKind(paymentMethod);
  const enabled = accountKind !== null;
  const accountLabel = accountKind === "cash" ? "Cash" : "Bank";

  return (
    <div className={className ?? "grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0"}>
      <div className="space-y-1.5">
        <Label className="text-[16px] font-semibold text-[#334155]">Payment Method</Label>
        <Select value={paymentMethod} onValueChange={(method) => {
          if (paymentLedgerKind(method) !== accountKind) onBankAccountChange("");
          onPaymentMethodChange(method);
        }}>
          <SelectTrigger>
            <SelectValue placeholder="Select Payment Method" />
          </SelectTrigger>
          <SelectContent>
            {paymentMethods.map((m) => (
              <SelectItem key={m.value} value={m.value}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5 min-w-0">
        <Label className="text-[16px] font-semibold text-[#334155]">Select {accountLabel} Account</Label>
        <SelectBankAccountField
          accountKind={accountKind || "bank"}
          disabled={!enabled}
          value={enabled ? selectedBankAccount : ""}
          onChange={onBankAccountChange}
          placeholder={`Select ${accountLabel.toLowerCase()} account...`}
          className={`w-full ${enabled
              ? "border-[#2563EB]/40 bg-blue-50/20 focus:ring-2 focus:ring-[#2563EB]"
              : "bg-muted/50 text-muted-foreground opacity-70"
            }`}
        />
      </div>
    </div>
  );
}
