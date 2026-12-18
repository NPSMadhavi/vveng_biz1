/**
 * SyncBridge date picker — month/year/decade views matching product design.
 * Full-date mode adds a day grid after month selection.
 */
import * as React from "react";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

const TEAL = "hsl(180 45% 22%)";
const TEAL_MUTED = "hsl(180 20% 55%)";
const PILL_BG = "hsl(0 0% 96%)";

export type DatePickerMode = "date" | "month" | "year";

export interface SyncBridgeDatePickerProps {
  value?: string | null;
  onChange: (value: string) => void;
  mode?: DatePickerMode;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  min?: string;
  max?: string;
  disabledDate?: (date: Date) => boolean;
}

function parseYmd(v?: string | null): Date | null {
  if (!v) return null;
  const raw = v.includes("T") ? v.split("T")[0] : v.trim();
  // Bare "YYYY" is ambiguous across timezones — reject and let year mode handle it.
  if (/^\d{4}$/.test(raw)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  const [y, m, day] = raw.split("-").map(Number);
  return new Date(y, m - 1, day);
}

function toYmd(d: Date | string | number | null | undefined): string {
  if (d == null || d === "") return "";
  let date: Date | null = null;
  if (d instanceof Date) {
    date = Number.isNaN(d.getTime()) ? null : d;
  } else if (typeof d === "string") {
    date = parseYmd(d);
  } else if (typeof d === "number") {
    const tmp = new Date(d);
    date = Number.isNaN(tmp.getTime()) ? null : tmp;
  }
  if (!date) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatDisplay(value: string | null | undefined, mode: DatePickerMode): string {
  if (!value) return "";
  // Year-only values must not go through Date("YYYY") — UTC parsing can show the previous year.
  if (mode === "year") {
    const yearOnly = value.trim();
    if (/^\d{4}$/.test(yearOnly)) return yearOnly;
    const d = parseYearValue(value);
    return d ? String(d.getFullYear()) : "";
  }
  const d = parseYmd(value);
  if (!d) return "";
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  if (mode === "month") return `${mm}/${yyyy}`;
  const dd = String(d.getDate()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy}`;
}

function parseYearValue(v?: string | null): Date | null {
  if (!v) return null;
  const trimmed = v.trim();
  if (/^\d{4}$/.test(trimmed)) return new Date(Number(trimmed), 0, 1);
  const ymd = parseYmd(trimmed);
  if (ymd) return new Date(ymd.getFullYear(), 0, 1);
  const match = trimmed.match(/^(\d{4})/);
  if (match) return new Date(Number(match[1]), 0, 1);
  return null;
}

function isDisabled(
  d: Date,
  min?: string,
  max?: string,
  disabledDate?: (date: Date) => boolean
): boolean {
  if (disabledDate?.(d)) return true;
  const minD = parseYmd(min);
  const maxD = parseYmd(max);
  if (minD && d < startOfDay(minD)) return true;
  if (maxD && d > startOfDay(maxD)) return true;
  return false;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

type PanelView = "month" | "year" | "day";

interface DatePickerPanelProps {
  viewYear: number;
  viewMonth: number;
  selected: Date | null;
  mode: DatePickerMode;
  panelView: PanelView;
  onPanelViewChange: (v: PanelView) => void;
  onViewYearChange: (y: number) => void;
  onViewMonthChange: (m: number) => void;
  onSelect: (d: Date) => void;
  onClear: () => void;
  min?: string;
  max?: string;
  disabledDate?: (date: Date) => boolean;
}

function NavButton({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex h-8 w-8 items-center justify-center rounded-full transition-colors",
        "disabled:cursor-not-allowed disabled:opacity-40"
      )}
      style={{ backgroundColor: PILL_BG, color: TEAL }}
    >
      {children}
    </button>
  );
}

function YearPill({
  children,
  onClick,
}: {
  children: React.ReactNode;
  onClick?: () => void;
}) {
  const Tag = onClick ? "button" : "span";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "rounded-full px-5 py-1.5 text-sm font-semibold",
        onClick && "cursor-pointer hover:opacity-90"
      )}
      style={{ backgroundColor: PILL_BG, color: TEAL }}
    >
      {children}
    </Tag>
  );
}

export function DatePickerPanel({
  viewYear,
  viewMonth,
  selected,
  mode,
  panelView,
  onPanelViewChange,
  onViewYearChange,
  onViewMonthChange,
  onSelect,
  onClear,
  min,
  max,
  disabledDate,
}: DatePickerPanelProps) {
  const decadeStart = Math.floor(viewYear / 10) * 10;

  const trySelect = (d: Date) => {
    if (!isDisabled(d, min, max, disabledDate)) onSelect(d);
  };

  if (panelView === "year") {
    const years: number[] = [];
    for (let i = -1; i <= 10; i++) years.push(decadeStart + i);

    return (
      <div className="w-[280px] select-none p-4">
        <div className="mb-5 flex items-center justify-between">
          <NavButton onClick={() => onViewYearChange(decadeStart - 10)}>
            <ChevronLeft className="h-4 w-4" />
          </NavButton>
          <YearPill>
            {decadeStart}–{decadeStart + 9}
          </YearPill>
          <NavButton onClick={() => onViewYearChange(decadeStart + 10)}>
            <ChevronRight className="h-4 w-4" />
          </NavButton>
        </div>
        <div className="grid grid-cols-3 gap-y-4 gap-x-2">
          {years.map((y) => {
            const inDecade = y >= decadeStart && y <= decadeStart + 9;
            const isSelected = selected?.getFullYear() === y;
            return (
              <button
                key={y}
                type="button"
                onClick={() => {
                  if (mode === "year") {
                    // Use local noon to avoid any UTC day-boundary edge cases.
                    onSelect(new Date(y, 0, 15));
                    return;
                  }
                  onViewYearChange(y);
                  onPanelViewChange("month");
                }}
                className={cn(
                  "rounded-md py-2 text-sm font-medium transition-colors",
                  isSelected && "border bg-white",
                )}
                style={{
                  color: inDecade ? TEAL : TEAL_MUTED,
                  borderColor: isSelected ? "hsl(0 0% 82%)" : "transparent",
                }}
              >
                {y}
              </button>
            );
          })}
        </div>
        <ClearFooter onClear={onClear} />
      </div>
    );
  }

  if (panelView === "day" && mode === "date") {
    const first = new Date(viewYear, viewMonth, 1);
    const startPad = first.getDay();
    const total = daysInMonth(viewYear, viewMonth);
    const cells: (number | null)[] = [];
    for (let i = 0; i < startPad; i++) cells.push(null);
    for (let d = 1; d <= total; d++) cells.push(d);

    return (
      <div className="w-[280px] select-none p-4">
        <div className="mb-4 flex items-center justify-between">
          <NavButton
            onClick={() => {
              if (viewMonth === 0) {
                onViewMonthChange(11);
                onViewYearChange(viewYear - 1);
              } else {
                onViewMonthChange(viewMonth - 1);
              }
            }}
          >
            <ChevronLeft className="h-4 w-4" />
          </NavButton>
          <YearPill onClick={() => onPanelViewChange("month")}>
            {MONTHS[viewMonth]} {viewYear}
          </YearPill>
          <NavButton
            onClick={() => {
              if (viewMonth === 11) {
                onViewMonthChange(0);
                onViewYearChange(viewYear + 1);
              } else {
                onViewMonthChange(viewMonth + 1);
              }
            }}
          >
            <ChevronRight className="h-4 w-4" />
          </NavButton>
        </div>
        <div className="mb-2 grid grid-cols-7 gap-1">
          {WEEKDAYS.map((w) => (
            <div
              key={w}
              className="py-1 text-center text-xs font-medium"
              style={{ color: TEAL_MUTED }}
            >
              {w}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((day, idx) => {
            if (day === null) return <div key={`e-${idx}`} />;
            const d = new Date(viewYear, viewMonth, day);
            const disabled = isDisabled(d, min, max, disabledDate);
            const isSelected =
              selected &&
              selected.getFullYear() === viewYear &&
              selected.getMonth() === viewMonth &&
              selected.getDate() === day;
            return (
              <button
                key={day}
                type="button"
                disabled={disabled}
                onClick={() => trySelect(d)}
                className={cn(
                  "rounded-full py-1.5 text-sm font-medium transition-colors",
                  "disabled:cursor-not-allowed disabled:opacity-35",
                  isSelected && "border bg-white"
                )}
                style={{
                  color: TEAL,
                  borderColor: isSelected ? "hsl(0 0% 82%)" : "transparent",
                }}
              >
                {day}
              </button>
            );
          })}
        </div>
        <ClearFooter onClear={onClear} />
      </div>
    );
  }

  return (
    <div className="w-[280px] select-none p-4">
      <div className="mb-5 flex items-center justify-between">
        <NavButton onClick={() => onViewYearChange(viewYear - 1)}>
          <ChevronLeft className="h-4 w-4" />
        </NavButton>
        <YearPill onClick={() => onPanelViewChange("year")}>{viewYear}</YearPill>
        <NavButton onClick={() => onViewYearChange(viewYear + 1)}>
          <ChevronRight className="h-4 w-4" />
        </NavButton>
      </div>
      <div className="grid grid-cols-3 gap-y-3 gap-x-2">
        {MONTHS.map((label, mi) => {
          const minimum = parseYmd(min);
          const beforeMinimum = !!minimum && new Date(viewYear, mi + 1, 0) < minimum;
          const isSelected =
            selected &&
            selected.getFullYear() === viewYear &&
            selected.getMonth() === mi;
          return (
            <button
              key={label}
              disabled={beforeMinimum}
              type="button"
              onClick={() => {
                onViewMonthChange(mi);
                if (mode === "month") {
                  trySelect(new Date(viewYear, mi, 1));
                } else {
                  onPanelViewChange("day");
                }
              }}
              className={cn(
                "rounded-full py-2.5 text-sm font-medium transition-colors disabled:opacity-35 disabled:cursor-not-allowed",
                isSelected && "border bg-white"
              )}
              style={{
                color: TEAL,
                borderColor: isSelected ? "hsl(0 0% 82%)" : "transparent",
              }}
            >
              {label}
            </button>
          );
        })}
      </div>
      <ClearFooter onClear={onClear} />
    </div>
  );
}

function ClearFooter({ onClear }: { onClear: () => void }) {
  return (
    <button
      type="button"
      onClick={onClear}
      className="mt-5 flex items-center gap-2 text-sm font-semibold transition-opacity hover:opacity-80"
      style={{ color: TEAL }}
    >
      Clear Selection
      <RotateCcw className="h-3.5 w-3.5" />
    </button>
  );
}

export function SyncBridgeDatePicker({
  value,
  onChange,
  mode = "date",
  placeholder,
  className,
  disabled,
  min,
  max,
  disabledDate,
}: SyncBridgeDatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const selected = mode === "year" ? parseYearValue(value) : parseYmd(value);
  const today = new Date();
  const initialPanelView: PanelView = mode === "year" ? "year" : "month";

  const [viewYear, setViewYear] = React.useState(
    selected?.getFullYear() ?? today.getFullYear()
  );
  const [viewMonth, setViewMonth] = React.useState(
    selected?.getMonth() ?? today.getMonth()
  );
  const [panelView, setPanelView] = React.useState<PanelView>(initialPanelView);

  React.useEffect(() => {
    if (!open) return;
    const year = selected?.getFullYear() ?? today.getFullYear();
    setViewYear(year);
    setViewMonth(selected?.getMonth() ?? today.getMonth());
    setPanelView(mode === "year" ? "year" : "month");
  }, [open, mode, value]);

  const displayPlaceholder =
    placeholder ?? (mode === "year" ? "YYYY" : mode === "month" ? "MM/YYYY" : "DD/MM/YYYY");
  const displayValue = value ? formatDisplay(value, mode) : "";

  const handleSelect = (d: Date) => {
    if (mode === "year") {
      onChange(String(d.getFullYear()));
    } else {
      onChange(toYmd(d));
    }
    setOpen(false);
  };

  const handleClear = () => {
    onChange("");
    setOpen(false);
  };

  // The assistant sets the date directly (no clicking through month and day grids): the form
  // filler sends "veda:set-date" with YYYY-MM-DD and reads data-veda-date-value back to check it.
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  React.useEffect(() => {
    const el = triggerRef.current;
    if (!el) return;
    const onSet = (e: Event) => {
      const raw = String((e as CustomEvent<{ value?: string }>).detail?.value || "");
      if (!raw) { onChangeRef.current(""); return; }
      if (mode === "year") { onChangeRef.current(raw.slice(0, 4)); return; }
      const d = parseYmd(raw);
      if (d) onChangeRef.current(toYmd(d));
    };
    el.addEventListener("veda:set-date", onSet);
    return () => el.removeEventListener("veda:set-date", onSet);
  }, [mode]);

  return (
    <div className="w-full min-w-0 max-w-full">
      <Popover open={open} onOpenChange={setOpen} modal={false}>
        <PopoverTrigger asChild>
          <button
            ref={triggerRef}
            type="button"
            disabled={disabled}
            data-veda-date-picker={mode}
            data-veda-date-value={value || ""}
            className={cn(
              "box-border flex h-11 w-full max-w-full min-w-0 items-center gap-2 overflow-hidden rounded-xl border border-[#D6E4F5] bg-white px-3 py-1 text-left text-[16px] font-normal text-[#334155] shadow-[0_1px_2px_rgba(43,123,232,0.08)] transition-colors",
              "placeholder:text-[#94A3B8] hover:border-[#BFDBFE]",
              "focus-visible:outline-none focus-visible:border-[#2B7BE8] focus-visible:ring-1 focus-visible:ring-[#2B7BE8]/25",
              "disabled:cursor-not-allowed disabled:opacity-50",
              className
            )}
          >
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                !displayValue && "text-muted-foreground font-normal"
              )}
            >
              {displayValue || displayPlaceholder}
            </span>
            <CalendarIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          className="z-[80] w-[280px] overflow-visible border bg-white p-0 shadow-lg"
          align="start"
          side="bottom"
          sideOffset={6}
          collisionPadding={16}
          style={{ borderColor: "hsl(0 0% 85%)" }}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <DatePickerPanel
            viewYear={viewYear}
            viewMonth={viewMonth}
            selected={selected}
            mode={mode}
            panelView={mode === "year" ? "year" : panelView}
            onPanelViewChange={setPanelView}
            onViewYearChange={setViewYear}
            onViewMonthChange={setViewMonth}
            onSelect={handleSelect}
            onClear={handleClear}
            min={min}
            max={max}
            disabledDate={disabledDate}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

export interface SyncBridgeDateObjectPickerProps {
  value?: Date | string | null;
  onChange: (value?: Date) => void;
  mode?: DatePickerMode;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  min?: string;
  max?: string;
  disabledDate?: (date: Date) => boolean;
}

export function SyncBridgeDateObjectPicker({
  value,
  onChange,
  ...rest
}: SyncBridgeDateObjectPickerProps) {
  const str = value ? toYmd(value) : "";
  return (
    <SyncBridgeDatePicker
      {...rest}
      value={str}
      onChange={(v) => {
        if (!v) {
          onChange(undefined);
          return;
        }
        const d = parseYmd(v);
        onChange(d ?? undefined);
      }}
    />
  );
}

export { parseYmd, toYmd, formatDisplay };
