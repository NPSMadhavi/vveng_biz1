import { Textarea } from "@/components/ui/textarea";

interface Props {
  customerNote?: string;
  onCustomerNoteChange?: (v: string) => void;
  deliveryInstructions?: string;
  onDeliveryInstructionsChange?: (v: string) => void;
  termsAndConditions: string;
  onTermsAndConditionsChange: (v: string) => void;
  authorisedSignature?: string;
  onAuthorisedSignatureChange?: (v: string) => void;
}

/** Sized to roughly match the Upload Documents card height beside it. */
export function VendorInvoiceAdditionalInfo({
  termsAndConditions,
  onTermsAndConditionsChange,
}: Props) {
  return (
    <Textarea
      value={termsAndConditions ?? ""}
      onChange={(e) => onTermsAndConditionsChange(e.target.value)}
      placeholder=""
      className="min-h-[140px] resize-y bg-white"
      rows={5}
    />
  );
}
