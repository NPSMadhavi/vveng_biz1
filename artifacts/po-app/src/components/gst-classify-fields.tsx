import { useEffect, useState } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Info } from "lucide-react";
import {
  classifyTransaction,
  GST_CATEGORY_OPTIONS,
  GST_TREATMENTS,
  type ClassificationResult,
  type ClassifyTransactionInput,
  type GstTreatment,
} from "@/lib/gst-classification";
import { cn } from "@/lib/utils";

const TREATMENT_LABELS: Record<string, string> = {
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
  const [result, setResult] = useState<ClassificationResult | null>(null);

  useEffect(() => {
    const input: ClassifyTransactionInput = {
      side,
      category: category || "other",
      partyCountry: partyCountry as any,
      partyGstRegistered,
      isOverseasParty,
      exportStatus,
      importStatus,
      reverseChargeCandidate,
      companyGstRegistered,
      standardRate,
      hasExportEvidence: exportStatus ? null : undefined,
      hasTaxInvoice: side === "purchase" ? null : undefined,
      businessPurpose: side === "purchase" ? true : undefined,
    };
    const r = classifyTransaction(input);
    setResult(r);
  }, [
    side, category, partyCountry, partyGstRegistered, isOverseasParty,
    exportStatus, importStatus, reverseChargeCandidate, companyGstRegistered, standardRate,
  ]);

  function applyRecommended() {
    if (!result) return;
    onChange(result.gstTreatment, result);
  }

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
            onChange(treatment, r);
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

      {result && (
        <div className="rounded-md border bg-muted/20 px-3 py-2 text-xs space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Recommended:</span>
            <Badge variant="outline" className="text-[10px]">{result.taxCode}</Badge>
            <span>{TREATMENT_LABELS[result.gstTreatment]}</span>
            <span className="text-muted-foreground">@ {result.gstRate}%</span>
            {result.needsManualReview && (
              <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 text-[10px]">Needs review</Badge>
            )}
            {result.gstTreatment !== value && (
              <button type="button" className="text-primary underline text-[10px]" onClick={applyRecommended}>
                Apply
              </button>
            )}
          </div>
          <div className="text-muted-foreground">
            F5: {[...result.f5.valueBoxes, ...result.f5.gstBoxes].map((b) => `Box ${b}`).join(", ") || "—"}
            {side === "purchase" && result.inputTaxReason ? ` · Input tax: ${result.inputTaxEligibility.replace(/_/g, " ")}` : ""}
          </div>
          {result.explanation[0] && (
            <p className="flex gap-1 text-muted-foreground">
              <Info className="h-3 w-3 shrink-0 mt-0.5" />
              <span>{result.explanation[0]}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
