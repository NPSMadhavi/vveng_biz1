import { useMemo, useRef, useState } from "react";
import {
  useListQuotations,
  useListPurchaseQuotations,
  getListQuotationsQueryKey,
  getListPurchaseQuotationsQueryKey,
} from "@workspace/api-client-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Check, ChevronsUpDown, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { filterDocsByManpowerScope, isManpowerPath } from "@/lib/doc-manpower";

interface QuotationRefSelectProps {
  value: string;
  onChange: (value: string) => void;
  onSelect?: (qtNumber: string) => void;
  disabled?: boolean;
  placeholder?: string;
  source?: "sales" | "purchase";
}

/** Already used — hide from new SO/PO refs. Cancelled stay visible so expired quotes still appear. */
const BLOCKED_SALES = new Set(["converted_to_so"]);
const BLOCKED_PURCHASE = new Set(["converted_to_po"]);

export function QuotationRefSelect({
  value,
  onChange,
  onSelect,
  disabled,
  placeholder = "Select quotation",
  source = "sales",
}: QuotationRefSelectProps) {
  const [open, setOpen] = useState(false);
  const lastPickAtRef = useRef(0);
  const manpowerScope = isManpowerPath();

  const salesQuery = useListQuotations({
    query: { queryKey: getListQuotationsQueryKey(), enabled: source === "sales" },
  });
  const purchaseQuery = useListPurchaseQuotations({
    query: { queryKey: getListPurchaseQuotationsQueryKey(), enabled: source === "purchase" },
  });
  const isLoading = source === "purchase" ? purchaseQuery.isLoading : salesQuery.isLoading;
  const rows = (source === "purchase" ? purchaseQuery.data : salesQuery.data) as any[] | undefined;
  const blocked = source === "purchase" ? BLOCKED_PURCHASE : BLOCKED_SALES;
  const headingLabel = source === "purchase" ? "Purchase Quotation" : "Quotation";
  const numberKey = source === "purchase" ? "pqNumber" : "qtNumber";

  const allNumbers: string[] = useMemo(() => {
    const scoped = filterDocsByManpowerScope(rows, manpowerScope);
    const current = String(value || "").trim();
    const nums = scoped
      .filter((qt: any) => {
        const num = String(qt?.[numberKey] || "").trim();
        if (!num) return false;
        if (current && num === current) return true;
        const status = String(qt?.status || "").toLowerCase();
        return !blocked.has(status);
      })
      .map((qt: any) => String(qt[numberKey]).trim())
      .filter(Boolean);
    return [...new Set(nums)];
  }, [rows, manpowerScope, value, blocked, numberKey]);

  const pick = (qn: string) => {
    const now = Date.now();
    if (now - lastPickAtRef.current < 250) return;
    lastPickAtRef.current = now;
    onChange(qn);
    onSelect?.(qn);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            "flex h-11 w-full items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-3 text-left text-[14px] shadow-none",
            "focus:outline-none focus:border-[#2B7BE8] focus:ring-1 focus:ring-[#3B82F6]/25",
            "disabled:cursor-not-allowed disabled:opacity-50",
            value ? "font-mono text-[#0F172A]" : "text-[#94A3B8]",
          )}
        >
          <span className="truncate">{value || placeholder}</span>
          {isLoading ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
          ) : (
            <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="p-0 w-[var(--radix-popover-trigger-width)] min-w-[var(--radix-popover-trigger-width)]"
        align="start"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <Command>
          <CommandInput placeholder={`Search ${headingLabel.toLowerCase()}…`} />
          <CommandList>
            {allNumbers.length === 0 ? (
              <CommandEmpty className="py-2 text-center text-xs text-muted-foreground">
                {isLoading ? `Loading ${headingLabel.toLowerCase()}s…` : `No ${headingLabel.toLowerCase()}s found`}
              </CommandEmpty>
            ) : (
              <CommandGroup heading={`${allNumbers.length} ${headingLabel}${allNumbers.length !== 1 ? "s" : ""}`}>
                {allNumbers.map((qn) => (
                  <CommandItem key={qn} value={qn} onSelect={() => pick(qn)}>
                    <Check className={cn("mr-2 h-3.5 w-3.5 shrink-0", value === qn ? "opacity-100" : "opacity-0")} />
                    <span className="font-mono text-sm">{qn}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
