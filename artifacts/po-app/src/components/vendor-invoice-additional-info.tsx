import { AdditionalInfoTextarea } from "@/components/document-additional-info-fields";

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

export function VendorInvoiceAdditionalInfo({
  termsAndConditions,
  onTermsAndConditionsChange,
}: Props) {
  return (
    <div className="grid grid-cols-1 gap-4 items-stretch">
      <AdditionalInfoTextarea
        value={termsAndConditions}
        onChange={onTermsAndConditionsChange}
      />
    </div>
  );
}
