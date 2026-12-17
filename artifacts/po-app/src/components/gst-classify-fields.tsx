import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  classifyTransaction,
  GST_CATEGORY_OPTIONS,
  GST_TREATMENTS,
  type ClassificationResult,
  type GstTreatment,
} from "@/lib/gst-classification";
import { cn } from "@/lib/utils";

const TREATMENT_LABELS: Record<string, string> = {
  none: "None",
  standard_rated: "Standard-Rated (9%)",
  zero_rated: "Zero-Rated (0%)",
  exempt: "Exempt",
  out_of_scope: "Out of Scope",
};

interface Props {
  side: "supply" | "purchase";
  value: GstTreatment | string;
  onChange: (treatment: GstTreatment, result: ClassificationResult) => void;
  category?: string;
  onCategoryChange?: (category: string) => void;
  partyCountry?: string;
  partyGstRegistered?: boolean | null;
  isOverseasParty?: boolean;
  exportStatus?: boolean;
  importStatus?: boolean;
  reverseChargeCandidate?: boolean;
  companyGstRegistered?: boolean;
  standardRate?: number;
  className?: string;
}

/**
 * Shared GST treatment + category fields with live IRAS classification recommendation.
 */
export function GstClassifyFields({
  side,
  value,
  onChange,
  category,
  onCategoryChange,
  partyCountry,
  partyGstRegistered,
  isOverseasParty,
  exportStatus,
  importStatus,
  reverseChargeCandidate,
  companyGstRegistered,
  standardRate = 9,
  className,
}: Props) {
  return (
    <div className={cn("space-y-3", className)}>
      {onCategoryChange && (
        <div className="space-y-1.5">
          <Label>Product / Service Category</Label>
          <Select value={category || "other"} onValueChange={onCategoryChange}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72">
              {GST_CATEGORY_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="space-y-1.5">
        <Label>GST Treatment</Label>
        <Select
          value={value || "standard_rated"}
          onValueChange={(v) => {
            const treatment = v as GstTreatment;
            const r = classifyTransaction({
              side,
              category: category || "other",
              overrideTaxCode: treatment === "standard_rated"
                ? (side === "supply" ? "SR" : "TX7")
                : treatment === "zero_rated"
                  ? (side === "supply" ? "ZR" : "ZP")
                  : treatment === "exempt"
                    ? (side === "supply" ? "ES33" : "EP")
                    : (side === "supply" ? "OS" : "OP"),
              overrideReason: "User selected GST treatment",
              standardRate,
            });
            onChange(treatment, treatment === "none" ? { ...r, gstTreatment: "none" } : r);
          }}
        >
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {GST_TREATMENTS.map((t) => (
              <SelectItem key={t} value={t}>{TREATMENT_LABELS[t] ?? t}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
