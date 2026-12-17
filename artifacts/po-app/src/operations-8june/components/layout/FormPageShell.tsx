import type { ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

export function FormPageShell({
  title,
  description,
  backHref,
  children,
  footer,
  headerAction,
  className,
}: {
  title: string;
  description?: string;
  backHref: string;
  children: ReactNode;
  footer?: ReactNode;
  headerAction?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-6 pb-8", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <Link
            href={backHref}
            className="mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-[#1E3A8A] transition-opacity hover:opacity-75"
            aria-label="Back"
          >
            <ArrowLeft className="h-6 w-6" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-[32px] font-bold leading-tight tracking-tight text-[#1E3A8A]">{title}</h1>
            {description ? (
              <p className="mt-1 text-sm text-[#64748B]">{description}</p>
            ) : null}
          </div>
        </div>
        {headerAction ? <div className="shrink-0 pt-1">{headerAction}</div> : null}
      </div>

      <div
        data-veda-form="true"
        className={cn(
          "rounded-2xl border border-[#E2E9F5] bg-white p-4 shadow-[0_4px_16px_rgba(43,123,232,0.06)] md:p-5",
          // Project-module field visibility: clear blue-tinted borders + focus ring
          "[&_input:not([type=checkbox]):not([type=radio])]:h-11 [&_input:not([type=checkbox]):not([type=radio])]:rounded-xl [&_input:not([type=checkbox]):not([type=radio])]:border-[#D6E4F5] [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:text-[#0F172A] [&_input:not([type=checkbox]):not([type=radio])]:shadow-[0_1px_2px_rgba(43,123,232,0.08)] [&_input:not([type=checkbox]):not([type=radio])]:placeholder:text-[#94A3B8] [&_input:not([type=checkbox]):not([type=radio])]:hover:border-[#BFDBFE] [&_input:not([type=checkbox]):not([type=radio])]:focus-visible:border-[#2B7BE8] [&_input:not([type=checkbox]):not([type=radio])]:focus-visible:ring-[#2B7BE8]/25",
          "[&_textarea]:rounded-xl [&_textarea]:border-[#D6E4F5] [&_textarea]:bg-white [&_textarea]:text-[#0F172A] [&_textarea]:shadow-[0_1px_2px_rgba(43,123,232,0.08)] [&_textarea]:placeholder:text-[#94A3B8] [&_textarea]:hover:border-[#BFDBFE] [&_textarea]:focus-visible:border-[#2B7BE8] [&_textarea]:focus-visible:ring-[#2B7BE8]/25",
          "[&_[role=combobox]]:h-11 [&_[role=combobox]]:rounded-xl [&_[role=combobox]]:border-[#D6E4F5] [&_[role=combobox]]:bg-white [&_[role=combobox]]:text-[#0F172A] [&_[role=combobox]]:shadow-[0_1px_2px_rgba(43,123,232,0.08)] [&_[role=combobox]]:hover:border-[#BFDBFE] [&_[role=combobox]]:focus:border-[#2B7BE8] [&_[role=combobox]]:focus:ring-[#2B7BE8]/25 [&_[role=combobox]]:data-[placeholder]:text-[#94A3B8]",
          // Date-picker trigger buttons (SyncBridge)
          "[&_button[type=button].box-border]:h-11 [&_button[type=button].box-border]:rounded-xl [&_button[type=button].box-border]:border-[#D6E4F5] [&_button[type=button].box-border]:bg-white",
        )}
      >
        {children}
      </div>

      {footer ? (
        <div className="flex w-full items-center justify-end gap-3 [&>div]:min-w-full [&>div]:w-full">{footer}</div>
      ) : null}
    </div>
  );
}
