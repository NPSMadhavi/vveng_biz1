import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CURRENCIES } from "@/lib/currencies";
import { cn } from "@/lib/utils";

const pillClass = (active: boolean) =>
  cn(
    "inline-flex items-center rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
    active
      ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
      : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
  );

type CurrencyFieldCardProps = {
  value: string;
  onChange: (code: string) => void;
};

/** Shared Currency card — Employees-style pill highlight + aligned select. */
export function CurrencyFieldCard({ value, onChange }: CurrencyFieldCardProps) {
  const quick = CURRENCIES.slice(0, 6);
  const inQuick = quick.some((c) => c.code === value);

  return (
    <Card className="overflow-hidden rounded-xl border border-[#E8EEF5] shadow-sm">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold text-[#0F172A]">Currency</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {quick.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => onChange(c.code)}
                className={pillClass(value === c.code)}
              >
                {c.code} – {c.symbol}
              </button>
            ))}
            {!inQuick && (
              <button type="button" className={pillClass(true)}>
                {CURRENCIES.find((c) => c.code === value)?.label || value}
              </button>
            )}
          </div>
          <div className="w-full shrink-0 lg:w-56">
            <Select value={value} onValueChange={onChange}>
              <SelectTrigger className="h-11 rounded-xl border-[#E2E8F0] bg-white text-[14px] text-[#0F172A] shadow-none placeholder:text-[#94A3B8] focus:ring-[#3B82F6]/25 data-[placeholder]:text-[#94A3B8]">
                <SelectValue placeholder="Select currency" />
              </SelectTrigger>
              <SelectContent className="max-h-60">
                {CURRENCIES.map((c) => (
                  <SelectItem key={c.code} value={c.code} className="text-sm">
                    {c.label} ({c.name})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
