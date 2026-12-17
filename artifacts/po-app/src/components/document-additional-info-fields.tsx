import { useEffect, useRef } from "react";
import { Control } from "react-hook-form";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";

type DocumentAdditionalInfoFieldsProps = {
  control: Control<any>;
  signatureHint?: string;
  /** Customer Note, Delivery Instructions, and Terms & Conditions. Signature is never shown. */
  showDocumentNotes?: boolean;
};

export function AdditionalInfoTextarea({
  value,
  onChange,
  placeholder = "",
  className,
}: {
  value?: string | null;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(44, el.scrollHeight)}px`;
  }, [value]);

  return (
    <Textarea
      ref={ref}
      value={value ?? ""}
      onChange={(e) => {
        onChange(e.target.value);
        const el = e.currentTarget;
        el.style.height = "auto";
        el.style.height = `${Math.max(44, el.scrollHeight)}px`;
      }}
      placeholder={placeholder}
      rows={1}
      className={["min-h-[44px] resize-none overflow-hidden", className].filter(Boolean).join(" ")}
    />
  );
}

function NoteField({
  control,
  name,
  label,
}: {
  control: Control<any>;
  name: "customerNote" | "deliveryInstructions" | "termsAndConditions";
  label: string;
}) {
  return (
    <FormField control={control} name={name} render={({ field }) => (
      <FormItem className="flex flex-col gap-2">
        <FormLabel className="text-sm font-medium text-foreground">{label}</FormLabel>
        <FormControl>
          <Textarea
            value={field.value ?? ""}
            onChange={field.onChange}
            rows={4}
            className="min-h-[110px] resize-y bg-[#F8FAFC]"
          />
        </FormControl>
        <FormMessage />
      </FormItem>
    )} />
  );
}

export function DocumentAdditionalInfoFields({
  control,
  showDocumentNotes = false,
}: DocumentAdditionalInfoFieldsProps) {
  if (showDocumentNotes) {
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <NoteField control={control} name="customerNote" label="Customer Note" />
        <NoteField control={control} name="deliveryInstructions" label="Delivery Instructions" />
        <NoteField control={control} name="termsAndConditions" label="Terms & Conditions" />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 items-stretch">
      <FormField control={control} name="termsAndConditions" render={({ field }) => (
        <FormItem className="flex flex-col">
          <FormControl>
            <AdditionalInfoTextarea value={field.value} onChange={field.onChange} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )} />
    </div>
  );
}
