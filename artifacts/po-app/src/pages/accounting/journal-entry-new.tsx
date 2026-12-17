import { useState, useCallback, type ReactNode } from "react";
import { OptionalMark } from "@/components/optional-mark";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2, CheckCircle2, AlertTriangle, ChevronsUpDown, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
} from "@/operations-8june/components/layout/ManagementPageUI";
import { FormStickyActions } from "@/components/form-sticky-actions";
import {
  acctFilterLabelClass,
  acctInputClass,
  acctThClass,
  acctTrClass,
} from "@/pages/accounting/accounting-ui";

interface Account {
  id: number;
  code: string;
  name: string;
  type: string;
  subType: string;
  isActive: boolean;
}

interface JournalLine {
  accountId: number | null;
  description: string;
  debit: string;
  credit: string;
}

const TYPE_ORDER = ["asset", "liability", "equity", "revenue", "expense"];
const TYPE_LABELS: Record<string, string> = {
  asset: "Assets", liability: "Liabilities", equity: "Equity",
  revenue: "Revenue", expense: "Expenses",
};

const blankLine = (): JournalLine => ({ accountId: null, description: "", debit: "", credit: "" });

function getToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function parseAmt(s: string): number {
  const n = parseFloat(s.replace(/,/g, ""));
  return isNaN(n) ? 0 : n;
}

async function fetchAccounts(): Promise<Account[]> {
  const res = await fetch("/api/accounts", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch accounts");
  return res.json();
}

async function createEntry(payload: {
  entryDate: string;
  description: string;
  lines: { accountId: number; description: string; debit: number; credit: number }[];
}): Promise<{ id: number }> {
  const res = await fetch("/api/journal-entries", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });
  if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Failed to create journal entry"); }
  return res.json();
}

function AccountPicker({
  accounts, value, onChange,
}: {
  accounts: Account[];
  value: number | null;
  onChange: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = accounts.find(a => a.id === value);

  const grouped = TYPE_ORDER
    .map(type => ({ type, accs: accounts.filter(a => a.type === type && a.isActive) }))
    .filter(g => g.accs.length > 0);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn(
            "h-10 w-full justify-between rounded-xl border-[#E5E7EB] bg-white px-3 text-left text-sm font-normal shadow-none",
            !selected && "text-[#94A3B8]"
          )}
        >
          <span className="truncate">
            {selected
              ? <span><span className="mr-2 font-mono text-xs text-[#94A3B8]">{selected.code}</span>{selected.name}</span>
              : "Select account…"}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 rounded-xl border-[#E5E7EB] p-0 shadow-lg" align="start">
        <Command>
          <CommandInput placeholder="Search accounts…" className="h-10" />
          <CommandList>
            <CommandEmpty>No account found.</CommandEmpty>
            {grouped.map(({ type, accs }) => (
              <CommandGroup key={type} heading={TYPE_LABELS[type]}>
                {accs.map(a => (
                  <CommandItem
                    key={a.id}
                    value={`${a.code} ${a.name}`}
                    onSelect={() => { onChange(a.id); setOpen(false); }}
                    className="gap-2"
                  >
                    <span className="w-10 shrink-0 font-mono text-xs text-[#94A3B8]">{a.code}</span>
                    <span className="flex-1">{a.name}</span>
                    {a.id === value && <Check className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export default function JournalEntryNew() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [entryDate, setEntryDate] = useState(getToday());
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<JournalLine[]>([blankLine(), blankLine()]);
  const [submitting, setSubmitting] = useState(false);

  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: fetchAccounts,
  });

  const createMutation = useMutation({
    mutationFn: createEntry,
    onSuccess: (data) => {
      toast({ title: "Journal entry created." });
      setLocation(`/accounting/journal-entries/${data.id}`);
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
      setSubmitting(false);
    },
  });

  const setLine = useCallback((idx: number, patch: Partial<JournalLine>) => {
    setLines(prev => prev.map((l, i) => i === idx ? { ...l, ...patch } : l));
  }, []);

  const addLine = () => setLines(prev => [...prev, blankLine()]);

  const removeLine = (idx: number) => {
    if (lines.length <= 2) return;
    setLines(prev => prev.filter((_, i) => i !== idx));
  };

  const totalDebit  = lines.reduce((s, l) => s + parseAmt(l.debit),  0);
  const totalCredit = lines.reduce((s, l) => s + parseAmt(l.credit), 0);
  const diff        = Math.abs(totalDebit - totalCredit);
  const isBalanced  = diff < 0.005;
  const fmtAmt      = (n: number) => n > 0
    ? new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
    : "—";

  function handleAmountBlur(idx: number, side: "debit" | "credit") {
    const line = lines[idx];
    const val = parseAmt(line[side]);
    if (val <= 0) return;
    const otherSide = side === "debit" ? "credit" : "debit";
    const remaining = side === "debit" ? totalDebit - totalCredit : totalCredit - totalDebit;
    const emptyOthers = lines.filter((l, i) => i !== idx && parseAmt(l[otherSide]) === 0 && parseAmt(l[side]) === 0);
    if (emptyOthers.length === 1 && Math.abs(remaining) > 0.005) {
      const emptyIdx = lines.findIndex((l, i) => i !== idx && parseAmt(l[otherSide]) === 0 && parseAmt(l[side]) === 0);
      if (emptyIdx >= 0) {
        setLine(emptyIdx, { [otherSide]: Math.abs(remaining).toFixed(2) });
      }
    }
  }

  async function handleSubmit() {
    if (!entryDate) { toast({ title: "Entry date is required", variant: "destructive" }); return; }
    if (!description.trim()) { toast({ title: "Description is required", variant: "destructive" }); return; }

    const filledLines = lines.filter(l => l.accountId !== null && (parseAmt(l.debit) > 0 || parseAmt(l.credit) > 0));
    if (filledLines.length < 2) {
      toast({ title: "At least 2 filled lines are required", variant: "destructive" }); return;
    }
    if (!isBalanced) {
      toast({ title: "Entry is not balanced", description: `Difference: ${diff.toFixed(2)}`, variant: "destructive" }); return;
    }
    const invalidLine = filledLines.find(l => parseAmt(l.debit) > 0 && parseAmt(l.credit) > 0);
    if (invalidLine) {
      toast({ title: "A line cannot have both debit and credit", variant: "destructive" }); return;
    }

    setSubmitting(true);
    createMutation.mutate({
      entryDate,
      description: description.trim(),
      lines: filledLines.map(l => ({
        accountId:   l.accountId!,
        description: l.description.trim(),
        debit:       parseAmt(l.debit),
        credit:      parseAmt(l.credit),
      })),
    });
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-300 pb-24">
      <ManagementPageHeader
        title="New Journal Entry"
        onBack={() => setLocation("/accounting/journal-entries")}
      />

      <ManagementTableCard>
        <div className="border-b border-[#E8EDF5] px-4 py-3">
          <h3 className="text-[16px] font-bold text-[#0F172A]">Entry Details</h3>
        </div>
        <div className="grid grid-cols-1 gap-4 px-4 py-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="entry-date" className={acctFilterLabelClass}>
              Entry Date <span className="text-red-500">*</span>
            </Label>
            <Input
              id="entry-date"
              type="date"
              value={entryDate}
              max={getToday()}
              onChange={e => setEntryDate(e.target.value)}
              className={acctInputClass}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="entry-desc" className={acctFilterLabelClass}>
              Description <span className="text-red-500">*</span>
            </Label>
            <Input
              id="entry-desc"
              placeholder="e.g. Record sales revenue for June 2026"
              value={description}
              onChange={e => setDescription(e.target.value)}
              className={acctInputClass}
            />
          </div>
        </div>
      </ManagementTableCard>

      <ManagementTableCard>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8EDF5] px-4 py-3">
          <h3 className="text-[16px] font-bold text-[#0F172A]">Journal Lines</h3>
          {(totalDebit > 0 || totalCredit > 0) && (
            <div className={cn(
              "inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-sm font-semibold",
              isBalanced
                ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]"
                : "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]"
            )}>
              {isBalanced
                ? <><CheckCircle2 className="h-4 w-4" /> Balanced</>
                : <><AlertTriangle className="h-4 w-4" /> Off by {diff.toFixed(2)}</>
              }
            </div>
          )}
        </div>

        <ManagementTableContainer>
          <table className="w-full min-w-[720px] border-collapse">
            <thead>
              <tr className="border-0">
                {(
                  [
                  { label: "Account", align: "left" as const },
                  {
                    label: (
                      <>
                        Note <OptionalMark className="text-xs" />
                      </>
                    ),
                    align: "left" as const,
                  },
                  { label: "Debit (SGD)", align: "right" as const },
                  { label: "Credit (SGD)", align: "right" as const },
                  { label: "", align: "right" as const },
                ] as { label: ReactNode; align: "left" | "right" }[]
                ).map((col, index, arr) => (
                  <th
                    key={index}
                    className={acctThClass({
                      align: col.align,
                      first: index === 0,
                      last: index === arr.length - 1,
                      className: index === arr.length - 1 ? "w-12" : undefined,
                    })}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((line, idx) => (
                <tr key={idx} className={acctTrClass}>
                  <td className="px-4 py-2.5">
                    <AccountPicker
                      accounts={accounts}
                      value={line.accountId}
                      onChange={id => setLine(idx, { accountId: id })}
                    />
                  </td>
                  <td className="px-4 py-2.5">
                    <Input
                      placeholder="Optional note…"
                      value={line.description}
                      onChange={e => setLine(idx, { description: e.target.value })}
                      className={cn(acctInputClass, "h-10")}
                    />
                  </td>
                  <td className="px-4 py-2.5">
                    <Input
                      placeholder="0.00"
                      value={line.debit}
                      onChange={e => setLine(idx, { debit: e.target.value, credit: e.target.value ? "" : line.credit })}
                      onBlur={() => handleAmountBlur(idx, "debit")}
                      className={cn(
                        acctInputClass,
                        "h-10 text-right font-mono",
                        parseAmt(line.debit) > 0 && "bg-[#EFF6FF]",
                      )}
                      disabled={parseAmt(line.credit) > 0}
                    />
                  </td>
                  <td className="px-4 py-2.5">
                    <Input
                      placeholder="0.00"
                      value={line.credit}
                      onChange={e => setLine(idx, { credit: e.target.value, debit: e.target.value ? "" : line.debit })}
                      onBlur={() => handleAmountBlur(idx, "credit")}
                      className={cn(
                        acctInputClass,
                        "h-10 text-right font-mono",
                        parseAmt(line.credit) > 0 && "bg-[#FFFBEB]",
                      )}
                      disabled={parseAmt(line.debit) > 0}
                    />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button
                      variant="ghost" size="icon"
                      className="h-8 w-8 text-[#64748B] hover:text-destructive"
                      onClick={() => removeLine(idx)}
                      disabled={lines.length <= 2}
                      tabIndex={-1}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-[#E8EDF5] bg-[#F8FAFC]">
                <td colSpan={2} className="px-4 py-3">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-9 gap-1.5 rounded-xl border-[#BFDBFE] text-sm font-semibold text-[#2563EB] hover:bg-[#F8FBFF]"
                    onClick={addLine}
                  >
                    <Plus className="h-4 w-4" /> Add Line
                  </Button>
                </td>
                <td className="px-4 py-3 text-right text-sm font-semibold tabular-nums text-[#111827]">{fmtAmt(totalDebit)}</td>
                <td className="px-4 py-3 text-right text-sm font-semibold tabular-nums text-[#111827]">{fmtAmt(totalCredit)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </ManagementTableContainer>
      </ManagementTableCard>

      <FormStickyActions>
        <Button type="button" variant="outline" onClick={() => setLocation("/accounting/journal-entries")}>
          Cancel
        </Button>
        <Button
          type="button"
          onClick={handleSubmit}
          disabled={submitting || !isBalanced || totalDebit === 0}
        >
          {submitting ? "Posting…" : "Post Journal Entry"}
        </Button>
      </FormStickyActions>
    </div>
  );
}
