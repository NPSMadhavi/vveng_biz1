export type PaymentLedgerKind = "bank" | "cash";
export type PaymentLedger = {
  id: number; code: string; name: string; type: string;
  subType?: string | null; description?: string | null; isActive?: boolean;
};

export function paymentLedgerKind(method: string): PaymentLedgerKind | null {
  const normalized = method.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (normalized === "cash" || normalized === "petty_cash") return "cash";
  if (/bank|cheque|check|online|paynow|paylah|nets|upi|card/.test(normalized)) return "bank";
  return null;
}

export function filterPaymentLedgers(accounts: PaymentLedger[], kind: PaymentLedgerKind, knownBankIds: number[] = []) {
  return accounts.filter((account) => {
    if (account.isActive === false || account.type !== "asset" || account.subType === "fixed_asset") return false;
    const name = account.name.toLowerCase();
    const subType = String(account.subType || "").toLowerCase();
    const bank = /^10[12]\d(?:\D|$)/.test(account.code)
      || /bank|\b(dbs|posb|ocbc|uob|hsbc|citi|citibank|maybank|icici|hdfc|sbi|boc)\b|standard chartered/.test(name)
      || /bank/.test(subType)
      || /bank account|bank ledger/i.test(account.description || "")
      || knownBankIds.includes(account.id);
    if (bank) return kind === "bank";
    return kind === "cash" && (["1000", "1030"].includes(account.code) || /\bcash\b/.test(name) || subType === "cash");
  }).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

export function choosePaymentLedger(accounts: PaymentLedger[], method: string | null | undefined, selection?: string | number | null) {
  const kind = paymentLedgerKind(method || "bank_transfer") || "bank";
  const eligible = filterPaymentLedgers(accounts, kind);
  const value = String(selection ?? "").trim();
  if (value) {
    const numeric = /^\d+$/.test(value);
    const matching = eligible.filter((a) => numeric ? a.id === Number(value) : [a.name, `${a.code} - ${a.name}`, a.description?.replace(/^Bank account from Expenses: /, "")].some((v) => v?.toLowerCase() === value.toLowerCase()));
    if (matching.length !== 1) throw new Error(`Select a valid active ${kind} ledger for this company`);
    return matching[0];
  }
  const defaults = kind === "cash" ? ["1000", "1030"] : ["1010", "1020"];
  for (const code of defaults) { const account = eligible.find((a) => a.code === code); if (account) return account; }
  throw new Error(`No active ${kind} ledger is configured`);
}
