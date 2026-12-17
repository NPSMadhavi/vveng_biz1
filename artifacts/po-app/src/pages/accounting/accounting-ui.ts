import { cn } from "@/lib/utils";

/** Shared Employees-style chrome for Core Accounting list/report pages. */
export const acctPageTitleClass =
  "text-[30px] font-bold leading-tight tracking-tight text-[#1E3A8A]";

export const acctFilterLabelClass = "font-sans text-[17px] font-semibold text-[#334155]";

export const acctInputClass =
  "h-10 rounded-xl border border-[#E5E7EB] bg-white text-[14px] text-gray-700 shadow-none outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100";

export const acctToolbarClass =
  "flex flex-col gap-3 border-b border-[#E8EDF5] px-4 py-3 lg:flex-row lg:items-end lg:justify-between";

export function acctThClass(opts?: {
  align?: "left" | "right";
  first?: boolean;
  last?: boolean;
  className?: string;
}) {
  return cn(
    "h-12 border-0 bg-[#E8F0FE] px-4 text-base font-semibold text-[#1E3A8A]",
    opts?.align === "right" ? "text-right" : "text-left",
    opts?.first && "rounded-l-xl",
    opts?.last && "rounded-r-xl",
    opts?.className,
  );
}

export const acctTdClass = "px-4 py-3.5 text-left text-[16px] text-[#475569]";
export const acctTdStrongClass = "px-4 py-3.5 text-left text-[16px] font-semibold text-[#111827]";
export const acctTdRightClass = "px-4 py-3.5 text-right text-[16px] tabular-nums text-[#111827]";
export const acctTrClass = "border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]";

export const acctPillActiveClass =
  "inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-sm font-semibold text-[#2563EB] transition-colors";

export const acctPillIdleClass =
  "inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm font-semibold text-[#64748B] transition-colors hover:bg-[#F8FAFC]";
