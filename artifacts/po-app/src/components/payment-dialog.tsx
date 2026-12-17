import { Children, cloneElement, isValidElement, type ComponentProps, type ReactElement } from "react";
import { CreditCard, WalletCards } from "lucide-react";
import { DialogContent, DialogHeader, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export const paymentPrimaryButtonClass = "h-11 gap-2 rounded-lg border px-4 text-sm font-semibold shadow-[0_1px_4px_rgba(37,99,235,0.16)] transition-colors hover:brightness-[0.98] disabled:opacity-50";
export const paymentPrimaryButtonStyle = {
  backgroundImage: "none",
  backgroundColor: "#EFF6FF",
  border: "1px solid #93C5FD",
  color: "#155DFC",
} as const;

/** Shared form styling for record/edit payment dialogs. */
export function PaymentDialogContent({ children, className, ...props }: ComponentProps<typeof DialogContent>) {
  return (
    <DialogContent {...props} className={cn("flex max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-[540px] flex-col gap-0 overflow-hidden rounded-2xl border-[#E2E8F0] bg-white p-0 shadow-2xl sm:rounded-2xl", className)}>
      {Children.map(children, (child) => {
        if (!isValidElement(child)) return child;
        const element = child as ReactElement<any>;
        if (element.type === DialogHeader) return (
          <DialogHeader className="shrink-0 border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 py-5 text-left">
            <div className="flex items-start gap-3 pr-7">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-sm" style={paymentPrimaryButtonStyle}><CreditCard className="h-5 w-5" /></span>
              <div className="min-w-0 space-y-1 pt-0.5 [&_h2]:text-[21px] [&_h2]:font-bold [&_h2]:text-[#0F172A]">
                {element.props.children}
                <DialogDescription className="text-[13px] text-[#64748B]">Enter the payment details below.</DialogDescription>
              </div>
            </div>
          </DialogHeader>
        );
        if (element.type === DialogFooter) return (
          <DialogFooter className="shrink-0 gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:gap-2 sm:space-x-0">
            {Children.map(element.props.children, (button) => {
              if (!isValidElement(button)) return button;
              const action = button as ReactElement<any>;
              if (action.props.variant === "destructive") return button;
              const outline = action.props.variant === "outline";
              return cloneElement(action, {
                className: cn(action.props.className, outline ? "h-11 rounded-xl border-2 border-[#CBD5E1] bg-white px-5 text-sm font-semibold text-[#334155] hover:bg-[#F8FAFC]" : paymentPrimaryButtonClass),
                style: outline ? action.props.style : { ...action.props.style, ...paymentPrimaryButtonStyle },
                ...(action.props.children === "Payment Record" ? { children: <><WalletCards className="h-4 w-4" />{action.props.children}</> } : {}),
              });
            })}
          </DialogFooter>
        );
        return cloneElement(element, {
          className: cn(element.props.className, "min-h-0 flex-1 overflow-y-auto px-6 py-5 [&_input]:h-11 [&_input]:rounded-xl [&_input]:border-[#E2E8F0] [&_textarea]:rounded-xl [&_textarea]:border-[#E2E8F0] [&_button[role=combobox]]:h-11 [&_button[role=combobox]]:rounded-xl [&_label]:font-semibold [&_label]:text-[#334155]"),
        });
      })}
    </DialogContent>
  );
}
