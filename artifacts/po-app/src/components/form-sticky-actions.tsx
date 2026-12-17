import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const outlineActionClass =
  "h-11 rounded-xl border-2 border-[#CBD5E1] bg-white px-5 text-sm font-semibold text-[#334155] shadow-sm transition-colors hover:border-[#94A3B8] hover:bg-[#F8FAFC]";

const primaryActionClass =
  "h-11 rounded-xl border-0 px-5 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] transition-opacity hover:opacity-95 disabled:opacity-50";

const primaryActionStyle = {
  backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
  backgroundColor: "#2B7BE8",
  borderColor: "transparent",
} as const;

export function FormStickyActions({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const styled = Children.map(children, (child) => {
    if (!isValidElement(child)) return child;
    // Only style Button components — never native elements (div/label) or wrappers.
    if (typeof child.type === "string") return child;
    const el = child as ReactElement<any>;
    const variant = el.props.variant ?? "default";
    const isOutline = variant === "outline" || variant === "secondary" || variant === "ghost";
    const isDestructive = variant === "destructive";
    if (isDestructive) return child;
    return cloneElement(el, {
      className: cn(el.props.className, isOutline ? outlineActionClass : primaryActionClass),
      style: isOutline
        ? el.props.style
        : { ...primaryActionStyle, ...(el.props.style || {}) },
    });
  });

  return (
    <>
      <div className="h-14 shrink-0" aria-hidden />
      <div
        style={{
          right: "var(--app-veda-width, 0px)",
        }}
        className={cn(
          "fixed bottom-0 left-0 z-20 flex gap-3 border-t bg-background/95 px-4 py-3 backdrop-blur md:left-[var(--app-sidebar-width,16rem)] md:px-8 transition-all duration-300 shadow-sm",
          className ?? "justify-end",
        )}
      >
        {styled}
      </div>
    </>
  );
}
