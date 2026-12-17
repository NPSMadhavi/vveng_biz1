import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SyncBridgeDatePicker } from "@/components/ui/sync-bridge-date-picker";
import { cn } from "@/lib/utils";

/** Quick labels only — do not auto-fill a calendar date into the date box. */
const QUICK_OPTIONS = ["1 Week", "2 Weeks", "1 Month", "ETA TBC"] as const;

interface DeliveryDateFieldProps {
  value?: string;
  onChange: (val: string) => void;
  /** When false, hides the "or" custom text input (date picker + select only). */
  allowCustomText?: boolean;
  /** Keep the select and calendar on one line. */
  nowrap?: boolean;
  /** Two equal columns (select | date) for one-row form grids. */
  compact?: boolean;
}

export function DeliveryDateField({
  value = "",
  onChange,
  allowCustomText = true,
  nowrap = false,
  compact = false,
}: DeliveryDateFieldProps) {
  const isDateString = /^\d{4}-\d{2}-\d{2}$/.test(value || "");
  const activeQuick = QUICK_OPTIONS.find((label) => value === label) ?? "";

  const orLabel = <span className="shrink-0 text-xs text-[#94A3B8]">or</span>;

  const equalBoxes = compact || !allowCustomText;

  const quickSelect = (
    <Select
      value={activeQuick || undefined}
      onValueChange={(label) => {
        onChange(label);
      }}
    >
      <SelectTrigger
        className={cn(
          "h-11 rounded-xl border border-[#E2E8F0] bg-white text-[14px] text-[#0F172A] shadow-none data-[placeholder]:text-[#94A3B8]",
          "focus:border-[#2B7BE8] focus:ring-1 focus:ring-[#3B82F6]/25",
          "data-[state=open]:border-[#2B7BE8] data-[state=open]:ring-1 data-[state=open]:ring-[#3B82F6]/25",
          equalBoxes || nowrap ? "w-full min-w-0" : "w-[11rem] shrink-0",
        )}
      >
        <SelectValue placeholder="Select" />
      </SelectTrigger>
      <SelectContent>
        {QUICK_OPTIONS.map((label) => (
          <SelectItem key={label} value={label}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const datePicker = (
    <SyncBridgeDatePicker
      value={isDateString ? value : ""}
      onChange={onChange}
      placeholder="DD/MM/YYYY"
    />
  );

  if (equalBoxes) {
    return (
      <div className="flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1">{quickSelect}</div>
        {orLabel}
        <div className="min-w-0 flex-1">{datePicker}</div>
      </div>
    );
  }

  return (
    <div className={nowrap ? "flex flex-nowrap items-center gap-2" : "flex flex-wrap items-center gap-2"}>
      {quickSelect}
      {orLabel}
      <div className="flex min-w-[12rem] flex-1 items-center gap-2">
        <div className="min-w-0 flex-1">
          {datePicker}
        </div>
        {orLabel}
        <Input
          placeholder="Custom text (e.g. Q2 2026)"
          value={isDateString || activeQuick ? "" : (value || "")}
          onChange={(e) => onChange(e.target.value)}
          className="flex-1"
        />
      </div>
    </div>
  );
}
