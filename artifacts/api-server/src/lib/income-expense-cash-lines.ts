import { filterPaymentLedgers, type PaymentLedger } from "./payment-ledger-choice.js";
import type { IeTransaction } from "./income-expenses.js";

const REF_SOURCE: Record<string, string> = {
  invoice: "Sales Invoice",
  invoice_payment: "AR Collection",
  credit_note: "Credit Note",
  vendor_invoice: "Vendor Invoice",
  vendor_payment: "AP Payment",
  debit_note: "Debit Note",
  expense: "Expense",
  income_record: "Income",
  payroll: "Payroll",
  cpf: "CPF Payment",
  asset_depreciation: "Depreciation",
  manual: "Journal Entry",
  bank_recon: "Bank Reconciliation",
  pos_sale: "Point of Sale",
};

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function mapIncomeCategory(code: string, name: string, subType: string | null): string {
  if (code === "4000" || /sales revenue/i.test(name)) return "Sales Income";
  if (code === "4100" || /service revenue/i.test(name)) return "Service Income";
  if (code === "4300" || /interest income/i.test(name)) return "Interest Income";
  if (code === "4200" || subType === "other_income" || /other operating/i.test(name)) return "Other Operating Income";
  if (subType === "sales") return "Sales Income";
  return "Other Non-Operating Income";
}

function mapExpenseCategory(code: string, name: string, subType: string | null): string {
  const n = name.toLowerCase();
  if (subType === "cost_of_sales" || code.startsWith("5")) return "Purchase Expenses";
  if (code === "6000" || /salaries|wages/i.test(n)) return "Salaries and Wages";
  if (code === "6010" || /cpf.*employer|employer.*cpf/i.test(n)) return "CPF Employer Contributions";
  if (code === "6100" || /^rent/i.test(n)) return "Office Rent";
  if (code === "6110" || /electricity|water|utilities/i.test(n)) return "Utilities";
  if (code === "6300" || /telephone|internet/i.test(n)) return "Internet and Telephone";
  if (code === "6600" || /travel|transport/i.test(n)) return "Transportation";
  if (code === "6500" || /marketing|advertis/i.test(n)) return "Marketing and Advertising";
  if (/software|subscription/i.test(n)) return "Software and Subscriptions";
  if (code === "6800" || /bank charge/i.test(n)) return "Bank Charges";
  if (code === "6400" || /professional fee/i.test(n)) return "Professional Fees";
  if (code === "7000" || /repair|maintenance/i.test(n)) return "Repairs and Maintenance";
  if (code === "6700" || /depreciation/i.test(n)) return "Depreciation";
  if (/interest expense|interest on/i.test(n)) return "Interest Expenses";
  return "Other Operating Expenses";
}

function sourceFromRef(refType: string | null | undefined): string {
  if (!refType) return "Journal Entry";
  return REF_SOURCE[refType] || refType.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function partyFromDescription(desc: string, refType: string): string {
  const d = String(desc || "");
  const m =
    d.match(/—\s*(.+?)(?:\s*\(|$)/) ||
    d.match(/-\s*(.+?)(?:\s*\(|$)/) ||
    d.match(/for\s+(.+)$/i);
  let party = m?.[1]?.trim() || "";
  // Strip period / date ranges: "Name — 2026-10-01 to 2026-10-31"
  party = party
    .replace(/\s*[—–-]\s*\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}\s*$/i, "")
    .replace(/\s+\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}\s*$/i, "")
    .replace(/\s*\(\d{4}-\d{2}-\d{2}\s*(?:to|–|-)\s*\d{4}-\d{2}-\d{2}\)\s*$/i, "")
    .trim();
  if (party) return party.slice(0, 120);
  if (refType === "payroll" || refType === "cpf") return "Employees / CPF";
  return "—";
}


export function cashBankMethods(accounts: PaymentLedger[]) {
  // Inactive ledgers can still have valid historical transactions.
  const historical = accounts.map((account) => ({ ...account, isActive: true }));
  return new Map<number, "cash" | "bank">([
    ...filterPaymentLedgers(historical, "cash").map((account) => [account.id, "cash"] as [number, "cash"]),
    ...filterPaymentLedgers(historical, "bank").map((account) => [account.id, "bank"] as [number, "bank"]),
  ]);
}

type Entry = { id: number; entryDate: string; description: string | null; refType: string | null; refId: number | null; refNumber: string | null; status: string; isDeleted?: number; reversalOfId?: number | null };
type Line = { id: number; journalEntryId: number; accountId: number; description?: string | null; debit: string | null; credit: string | null };
export function projectCashBankTransactions(entries: Entry[], lines: Line[], accounts: PaymentLedger[]): IeTransaction[] {
  const methods = cashBankMethods(accounts);
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const byEntry = new Map<number, Line[]>();
  for (const line of lines) {
    const group = byEntry.get(line.journalEntryId) || []; group.push(line); byEntry.set(line.journalEntryId, group);
  }
  const out: IeTransaction[] = [];
  for (const entry of entries) {
    if (entry.status !== "posted" || entry.isDeleted || entry.reversalOfId || ["fy_opening", "ledger_ob_adjust"].includes(entry.refType || "")) continue;
    const entryLines = byEntry.get(entry.id) || [];
    for (const line of entryLines) {
      const method = methods.get(line.accountId);
      const account = byId.get(line.accountId);
      if (!method || !account) continue;
      const net = round2((Number(line.debit) || 0) - (Number(line.credit) || 0));
      if (Math.abs(net) < 0.005) continue;
      const income = net > 0;
      const others = entryLines.filter((other) => !methods.has(other.accountId) && (income ? Number(other.credit) > 0 : Number(other.debit) > 0));
      const counter = others.map((other) => byId.get(other.accountId)).find((other) => other && (other.type === "revenue" || other.type === "expense"))
        || others.map((other) => byId.get(other.accountId)).find(Boolean);
      const source = sourceFromRef(entry.refType);
      const category = counter?.type === "revenue" ? mapIncomeCategory(counter.code, counter.name, counter.subType || null)
        : counter?.type === "expense" ? mapExpenseCategory(counter.code, counter.name, counter.subType || null)
        : counter?.name || (entryLines.some((other) => other.accountId !== line.accountId && methods.has(other.accountId)) ? "Cash/Bank Transfer" : source);
      const description = line.description || entry.description || "";
      out.push({
        id: `${entry.id}-${line.id}`, journalEntryId: entry.id, entryDate: String(entry.entryDate).slice(0, 10),
        reference: entry.refNumber || `JE-${entry.id}`, description, sourceModule: source,
        party: partyFromDescription(description, entry.refType || ""), category, categoryCode: counter?.code || account.code,
        transactionType: income ? "income" : "expense", paymentMethod: method,
        accountCode: account.code, accountName: account.name,
        incomeAmount: income ? net : 0, expenseAmount: income ? 0 : -net, netAmount: net,
        status: entry.status, refType: entry.refType || "manual", refId: entry.refId,
      });
    }
  }
  return out;
}
