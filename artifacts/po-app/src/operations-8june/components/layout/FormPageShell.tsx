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
            className="mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-[#2563EB] transition-opacity hover:opacity-75"
            aria-label="Back"
          >
            <ArrowLeft className="h-6 w-6" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-[#2563EB]">{title}</h1>
            {description ? (
              <p className="mt-1 text-sm text-[#6B7280]">{description}</p>
            ) : null}
          </div>
        </div>
        {headerAction ? <div className="shrink-0 pt-1">{headerAction}</div> : null}
      </div>

      <div
        data-veda-form="true"
        className={cn(
          "rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-sm md:p-5",
          "[&_input:not([type=checkbox]):not([type=radio])]:h-10 [&_input:not([type=checkbox]):not([type=radio])]:rounded-lg [&_input:not([type=checkbox]):not([type=radio])]:border-[#E5E7EB] [&_input:not([type=checkbox]):not([type=radio])]:bg-[#F8FAFC] [&_input:not([type=checkbox]):not([type=radio])]:text-[#111827] [&_input:not([type=checkbox]):not([type=radio])]:shadow-none [&_input:not([type=checkbox]):not([type=radio])]:placeholder:text-[#9CA3AF]",
          "[&_textarea]:rounded-lg [&_textarea]:border-[#E5E7EB] [&_textarea]:bg-[#F8FAFC] [&_textarea]:text-[#111827] [&_textarea]:shadow-none [&_textarea]:placeholder:text-[#9CA3AF]",
          "[&_[role=combobox]]:h-10 [&_[role=combobox]]:rounded-lg [&_[role=combobox]]:border-[#E5E7EB] [&_[role=combobox]]:bg-[#F8FAFC] [&_[role=combobox]]:text-[#111827] [&_[role=combobox]]:shadow-none",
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
