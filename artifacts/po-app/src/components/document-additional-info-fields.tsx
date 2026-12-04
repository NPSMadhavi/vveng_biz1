import { useEffect, useRef } from "react";
import { Control } from "react-hook-form";
import { FormControl, FormField, FormItem, FormMessage } from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";

type DocumentAdditionalInfoFieldsProps = {
  control: Control<any>;
  signatureHint?: string;
};

export function AdditionalInfoTextarea({
  value,
  onChange,
  placeholder = "",
}: {
  value?: string | null;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(38, el.scrollHeight)}px`;
  }, [value]);

  return (
    <Textarea
      ref={ref}
      value={value ?? ""}
      onChange={(e) => {
        onChange(e.target.value);
        const el = e.currentTarget;
        el.style.height = "auto";
        el.style.height = `${Math.max(38, el.scrollHeight)}px`;
      }}
      placeholder={placeholder}
      rows={1}
      className="min-h-[38px] resize-none overflow-hidden"
    />
  );
}

export function DocumentAdditionalInfoFields({
  control,
}: DocumentAdditionalInfoFieldsProps) {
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
