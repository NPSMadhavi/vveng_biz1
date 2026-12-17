import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

export {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
  ManagementEmptyState,
  ManagementLoadingRow,
} from "@/operations-8june/components/layout/ManagementPageUI";

/** Primary create / CTA button — matches Employees/Vendors gradient. */
export const inventoryCreateButtonClass =
  "h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95";

export const inventoryCreateButtonStyle: CSSProperties = {
  backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
  backgroundColor: "#2B7BE8",
  borderColor: "transparent",
};

/** Outline action buttons (export, adjust, import, etc.). */
export const inventoryOutlineButtonClass =
  "h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]";

/** Search / filter field look. */
export const inventoryFieldClass =
  "h-11 rounded-xl border-[#E2E8F0] bg-white placeholder:text-[#94A3B8] focus-visible:border-[#2B7BE8] focus-visible:ring-[#2B7BE8]/25";

export const inventorySelectTriggerClass =
  "h-11 rounded-xl border-[#E2E8F0] bg-white focus:border-[#2B7BE8] focus:ring-[#2B7BE8]/25";

/** Table header cell base — use with first/last rounded helpers. */
export const inventoryThClass =
  "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]";

export const inventoryTrClass =
  "border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]";

export function InventoryPageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-4 py-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-[32px] font-bold leading-tight tracking-tight text-[#1E3A8A]">
          {title}
        </h1>
        {subtitle ? <p className="mt-1 text-sm text-[#6B7280]">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{action}</div> : null}
    </div>
  );
}

export function InventoryKpiCard({
  label,
  value,
  icon: Icon,
  tone = "blue",
  hint,
}: {
  label: string;
  value: string | number;
  icon: LucideIcon;
  tone?: "blue" | "green" | "orange" | "red" | "purple";
  hint?: string;
}) {
  const tones = {
    blue: { wrap: "bg-[#E8F1FF]", icon: "text-[#2563EB]" },
    green: { wrap: "bg-[#E7F8EF]", icon: "text-[#16A34A]" },
    orange: { wrap: "bg-[#FFF4E5]", icon: "text-[#D97706]" },
    red: { wrap: "bg-[#FEE2E2]", icon: "text-[#DC2626]" },
    purple: { wrap: "bg-[#F3E8FF]", icon: "text-[#9333EA]" },
  };
  const t = tones[tone];

  return (
    <div className="rounded-2xl border border-[#E8EEF5] bg-white px-5 py-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)]">
      <div className="flex items-center gap-3.5">
        <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-full", t.wrap)}>
          <Icon className={cn("h-5 w-5", t.icon)} strokeWidth={2} />
        </span>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-[#64748B]">{label}</p>
          <p className="mt-0.5 text-[28px] font-bold leading-none tracking-tight text-[#0F172A]">
            {value}
          </p>
          {hint ? <p className="mt-1.5 text-xs text-[#94A3B8]">{hint}</p> : null}
        </div>
      </div>
    </div>
  );
}

export function InventorySectionCard({
  title,
  subtitle,
  action,
  children,
  className,
  contentClassName,
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <div className={cn("rounded-xl border border-[#E8EEF5] bg-white shadow-sm", className)}>
      {title ? (
        <div className="flex items-center justify-between border-b border-[#E8EDF5] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-xs text-[#6B7280]">{subtitle}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      <div className={cn("p-5", contentClassName)}>{children}</div>
    </div>
  );
}

export function InventoryStatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  const styles =
    normalized === "completed" || normalized === "posted" || normalized === "active"
      ? "bg-[#DEF7EC] text-[#0E9F6E]"
      : normalized === "pending"
        ? "bg-[#FEF3C7] text-[#D97706]"
        : normalized === "cancelled" || normalized === "inactive"
          ? "bg-[#FDE8E8] text-[#E02424]"
          : "bg-[#F3F4F6] text-[#6B7280]";

  return (
    <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium capitalize", styles)}>
      {status}
    </span>
  );
}

export function formatCurrency(value: number, currency = "SGD") {
  return new Intl.NumberFormat("en-SG", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
  }).format(value);
}
