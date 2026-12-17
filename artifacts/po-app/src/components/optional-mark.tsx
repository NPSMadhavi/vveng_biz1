import { cn } from "@/lib/utils";

/** Orange “(optional)” — matches License upload label (#EA580C). */
export function OptionalMark({ className }: { className?: string }) {
  return <span className={cn("font-normal text-[#EA580C]", className)}>(optional)</span>;
}