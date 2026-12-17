import { useEffect, useState } from "react";
import { Search, Mail, Users, CheckCircle2, SkipForward } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmailSendDialog } from "@/components/email-send-dialog";
import type { BulkPartyGroup } from "@/hooks/use-bulk-party-email";
import { formatCurrency } from "@/lib/currencies";
import { cn } from "@/lib/utils";

export async function markDocsSent(apiPath: string, ids: number[], recipients: string[]) {
  await Promise.all(ids.map(id =>
    fetch(`/api/${apiPath}/${id}/mark-sent`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sentTo: recipients }),
    })
  ));
}

export async function fetchDocJson(apiPath: string, id: number) {
  const res = await fetch(`/api/${apiPath}/${id}`, { credentials: "include" });
  if (!res.ok) throw new Error(`Failed to load document ${id}`);
  return res.json();
}

export function BulkEmailBar({
  searchTerm,
  onSearchChange,
  searchPlaceholder,
  partyLabel,
  partyFilter,
  partyNames,
  onPartyChange,
  selectedCount,
  partyCount,
  selectedPartyName,
  selectedDocs,
  itemNoun,
  onClear,
  onSend,
}: {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  partyLabel: "Vendor" | "Customer";
  partyFilter: string;
  partyNames: string[];
  onPartyChange: (value: string) => void;
  selectedCount: number;
  partyCount?: number;
  selectedPartyName?: string;
  selectedDocs?: any[];
  itemNoun?: string;
  onClear?: () => void;
  onSend: () => void;
}) {
  const allLabel = partyLabel === "Vendor" ? "All vendors" : "All customers";
  const partyWord = partyLabel === "Vendor" ? "vendor" : "customer";
  const isMultiParty = selectedCount > 0 && (partyCount ?? 1) > 1;
  const nounPlural = itemNoun || "items";
  const nounSingular = nounPlural.endsWith("s") ? nounPlural.slice(0, -1) : nounPlural;
  const countLabel = `${selectedCount} ${selectedCount === 1 ? nounSingular : nounPlural} selected`;

  const formatGrouped = (totals: Map<string, number>) =>
    Array.from(totals.entries())
      .map(([curr, amt]) => formatCurrency(amt, curr))
      .join(" + ");

  const { totalText, outstandingText } = (() => {
    if (!selectedDocs || selectedDocs.length === 0) {
      return { totalText: "", outstandingText: "" };
    }
    const totals = new Map<string, number>();
    const outstandings = new Map<string, number>();
    let hasOutstandingField = false;
    let hasAnyAmount = false;
    for (const d of selectedDocs) {
      const curr = String(d.currency || "SGD").toUpperCase();
      const rawTotal = d.totalAmount ?? d.grandTotal ?? d.total ?? d.amount;
      if (rawTotal !== undefined && rawTotal !== null) hasAnyAmount = true;
      const amt = Number(rawTotal ?? 0) || 0;
      totals.set(curr, (totals.get(curr) || 0) + amt);
      if (d.balanceDue !== undefined || d.paidAmount !== undefined || d.outstandingAmount !== undefined) {
        hasOutstandingField = true;
        const out = Number(d.balanceDue ?? d.outstandingAmount ?? Math.max(0, amt - (Number(d.paidAmount ?? 0) || 0))) || 0;
        outstandings.set(curr, (outstandings.get(curr) || 0) + out);
      }
    }
    return {
      totalText: hasAnyAmount ? formatGrouped(totals) : "",
      outstandingText: hasOutstandingField ? formatGrouped(outstandings) : "",
    };
  })();
  const sendButtonStyle = {
    backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
    backgroundColor: "#2B7BE8",
    borderColor: "transparent",
  } as const;
  return (
    <>
      <Card className="flex flex-col gap-3 rounded-xl border border-[#E8EDF5] p-4 shadow-sm sm:flex-row sm:items-center">
        <div className="relative max-w-md flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={searchPlaceholder}
            className="h-10 rounded-xl pl-9"
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
        <Select value={partyFilter} onValueChange={onPartyChange}>
          <SelectTrigger className="h-10 w-full rounded-xl sm:w-[220px]">
            <SelectValue placeholder={`${partyLabel} filter`} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{allLabel}</SelectItem>
            {partyNames.map(name => (
              <SelectItem key={name} value={name}>{name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          className="h-10 gap-2 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95 disabled:opacity-50"
          style={sendButtonStyle}
          disabled={selectedCount === 0}
          onClick={onSend}
        >
          <Mail className="h-4 w-4" />
          Send Email
        </Button>
      </Card>

      {selectedCount > 0 && (
        <div className="fixed bottom-5 left-1/2 z-40 flex w-[min(calc(100vw-2rem),56rem)] -translate-x-1/2 flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-700/80 bg-[#0F172A] px-4 py-3 text-white shadow-[0_16px_40px_rgba(15,23,42,0.35)]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-semibold text-white">
              {countLabel}
            </span>
            {isMultiParty ? (
              <span className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-300">
                {partyCount} {partyWord}s · {partyCount} separate emails
              </span>
            ) : selectedPartyName ? (
              <span className="text-sm font-medium text-slate-200">{selectedPartyName}</span>
            ) : null}
            {totalText && (
              <span className="text-sm text-slate-400">
                | <span className="ml-1.5">Total:</span>{" "}
                <strong className="font-semibold text-white">{totalText}</strong>
              </span>
            )}
            {outstandingText && (
              <span className="text-sm text-slate-400">
                Outstanding:{" "}
                <strong className="font-semibold text-[#FACC15]">{outstandingText}</strong>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {onClear && (
              <button
                type="button"
                onClick={onClear}
                className="h-9 rounded-xl border border-white/20 bg-white/5 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/10"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={onSend}
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-[#0F172A] shadow-sm transition-colors hover:bg-slate-100"
            >
              <Mail className="h-3.5 w-3.5" />
              {isMultiParty ? `Send ${partyCount} Emails` : "Send Email"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function BulkSelectHeader({
  allSelected,
  someSelected,
  disabled,
  onToggle,
  label,
}: {
  allSelected: boolean;
  someSelected: boolean;
  disabled?: boolean;
  onToggle: (checked: boolean | "indeterminate") => void;
  label: string;
}) {
  return (
    <th className="h-12 w-10 rounded-l-xl border-0 bg-[#E8F0FE] px-4">
      <Checkbox
        checked={allSelected ? true : someSelected ? "indeterminate" : false}
        onCheckedChange={onToggle}
        disabled={disabled}
        aria-label={label}
      />
    </th>
  );
}

export function BulkSelectCell({
  checked,
  disabled,
  onToggle,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onToggle: (checked: boolean | "indeterminate") => void;
  label: string;
}) {
  return (
    <td className="px-4 py-4" onClick={e => e.stopPropagation()}>
      <Checkbox checked={checked} disabled={disabled} onCheckedChange={onToggle} aria-label={label} />
    </td>
  );
}

export interface ListBulkGroupItem {
  partyName: string;
  contactName?: string;
  email?: string;
  numbers: string[];
  extraFilenames?: string[];
  generateAttachments: () => Promise<{ filename: string; content: string }[]>;
  onSuccess: (recipients: string[]) => Promise<void> | void;
}

export function ListBulkEmailDialog<T = any>({
  open,
  onOpenChange,
  companyName,
  partyLabel = "Customer",
  partyName = "",
  contactName,
  email,
  docLabel,
  numbers = [],
  extraFilenames = [],
  generateAttachments,
  onSuccess,
  partyGroups,
  getGroupProps,
  onAllDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyName: string;
  partyLabel?: "Vendor" | "Customer";
  partyName?: string;
  contactName?: string;
  email?: string;
  docLabel: string;
  numbers?: string[];
  extraFilenames?: string[];
  generateAttachments?: () => Promise<{ filename: string; content: string }[]>;
  onSuccess?: (recipients: string[]) => Promise<void> | void;
  partyGroups?: BulkPartyGroup<T>[];
  getGroupProps?: (group: BulkPartyGroup<T>) => Omit<ListBulkGroupItem, "partyName">;
  onAllDone?: () => void;
}) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [sentIndices, setSentIndices] = useState<number[]>([]);

  useEffect(() => {
    if (open) {
      setActiveIdx(0);
      setSentIndices([]);
    }
  }, [open]);

  if (!open) return null;

  const resolvedGroups: ListBulkGroupItem[] =
    partyGroups && partyGroups.length > 0 && getGroupProps
      ? partyGroups.map((g) => ({ partyName: g.partyName, ...getGroupProps(g) }))
      : [
          {
            partyName,
            contactName,
            email,
            numbers,
            extraFilenames,
            generateAttachments: generateAttachments || (async () => []),
            onSuccess: onSuccess || (async () => {}),
          },
        ];

  const safeIdx = Math.min(activeIdx, Math.max(0, resolvedGroups.length - 1));
  const current = resolvedGroups[safeIdx];
  const isMulti = resolvedGroups.length > 1;
  const count = current.numbers.length;
  const singularDoc = docLabel.replace(/s$/, "");
  const plural = count === 1 ? singularDoc : docLabel;
  const currentExtras = current.extraFilenames || [];
  const listed = [...current.numbers, ...currentExtras.map((name) => name.replace(/\.pdf$/i, ""))];
  const totalPdfCount = current.numbers.length + currentExtras.length;
  const partyWord = partyLabel === "Vendor" ? "vendor" : "customer";

  const nextUnsentAfter = (completedSet: Set<number>, fromIdx: number) => {
    for (let i = fromIdx + 1; i < resolvedGroups.length; i++) {
      if (!completedSet.has(i)) return i;
    }
    for (let i = 0; i < fromIdx; i++) {
      if (!completedSet.has(i)) return i;
    }
    return -1;
  };

  const sentSet = new Set(sentIndices);
  const nextIfCurrentDone = nextUnsentAfter(new Set([...sentIndices, safeIdx]), safeIdx);
  const hasMoreAfterCurrent = isMulti && nextIfCurrentDone !== -1;

  const handleCloseAndFinish = () => {
    onOpenChange(false);
    onAllDone?.();
  };

  const headerBanner = isMulti ? (
    <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-3.5 space-y-2.5">
      <div className="flex items-start gap-2.5">
        <Users className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" />
        <div className="min-w-0 text-xs leading-relaxed">
          <p className="font-semibold text-[#1E3A8A]">
            Different {partyWord}s selected — sending {resolvedGroups.length} separate emails
          </p>
          <p className="text-[#3B82F6]">
            Each {partyWord} receives only their own {docLabel.toLowerCase()}. Multiple {docLabel.toLowerCase()} for the same {partyWord} are grouped into one email.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {resolvedGroups.map((g, idx) => {
          const isSent = sentSet.has(idx);
          const isActive = idx === safeIdx;
          return (
            <button
              key={`${idx}-${g.partyName}`}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                isSent
                  ? "border border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
                  : isActive
                    ? "bg-[#2563EB] text-white shadow-xs"
                    : "border border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F8FAFC]",
              )}
            >
              {isSent && <CheckCircle2 className="h-3.5 w-3.5" />}
              <span>{idx + 1}. {g.partyName} ({g.numbers.length})</span>
            </button>
          );
        })}
      </div>
    </div>
  ) : undefined;

  const footerLeft = isMulti ? (
    <button
      type="button"
      onClick={() => {
        const nextIdx = nextUnsentAfter(sentSet, safeIdx);
        if (nextIdx !== -1 && nextIdx !== safeIdx) {
          setActiveIdx(nextIdx);
        } else {
          handleCloseAndFinish();
        }
      }}
      className="inline-flex items-center gap-1.5 text-sm font-medium text-[#64748B] hover:text-[#0F172A] transition-colors"
    >
      <SkipForward className="h-4 w-4" />
      {hasMoreAfterCurrent ? "Skip to next" : "Skip & finish"}
    </button>
  ) : undefined;

  return (
    <EmailSendDialog
      key={`${safeIdx}-${current.partyName}`}
      hideTrigger
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && isMulti && sentIndices.length > 0) {
          onAllDone?.();
        }
        onOpenChange(nextOpen);
      }}
      dialogTitle={
        isMulti ? (
          <span>
            Email {safeIdx + 1} of {resolvedGroups.length}: {current.partyName}{" "}
            <span className="text-sm font-normal text-[#64748B]">
              ({count} {count === 1 ? singularDoc.toLowerCase() : docLabel.toLowerCase()})
            </span>
          </span>
        ) : undefined
      }
      headerBanner={headerBanner}
      footerLeft={footerLeft}
      sendButtonLabel={
        isMulti
          ? `Send ${totalPdfCount} PDF${totalPdfCount === 1 ? "" : "s"}`
          : undefined
      }
      keepOpenOnSuccess={hasMoreAfterCurrent}
      defaultTo={current.email || ""}
      defaultSubject={`${docLabel} for ${current.partyName} (${count}) | ${companyName}`}
      defaultBody={`Dear ${current.contactName || "Sir/Madam"},\n\nPlease find attached the following for ${current.partyName}:\n${listed.map(n => `• ${n}`).join("\n")}\n\nThank you.`}
      pdfFilenames={[...current.numbers.map(n => `${n}.pdf`), ...currentExtras]}
      generateAttachments={current.generateAttachments}
      onSuccess={async (recipients) => {
        await current.onSuccess(recipients);
        if (!isMulti) {
          onAllDone?.();
          return;
        }
        const updatedSent = [...sentIndices, safeIdx];
        setSentIndices(updatedSent);
        const nextIdx = nextUnsentAfter(new Set(updatedSent), safeIdx);
        if (nextIdx !== -1) {
          setActiveIdx(nextIdx);
        } else {
          handleCloseAndFinish();
        }
      }}
      docInfo={{
        docType: plural,
        docNumber: current.numbers.join(", "),
        customerName: current.partyName,
        companyName,
        items: current.numbers.map(n => ({ description: n })),
        currency: "SGD",
        totalAmount: 0,
      }}
    />
  );
}
