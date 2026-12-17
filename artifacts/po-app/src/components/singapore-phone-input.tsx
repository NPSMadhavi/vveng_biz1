import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  parseSingaporePhoneDigits,
  SG_PHONE_DIGITS,
  SG_PHONE_PREFIX,
} from "@/lib/singapore-phone";

type SingaporePhoneInputProps = {
  value: string;
  onChange: (localDigits: string) => void;
  className?: string;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
  /** Set by FormControl: lets screen readers (and Veda) see the field's error. */
  "aria-invalid"?: boolean | "true" | "false";
  "aria-describedby"?: string;
};

/** Split phone field: fixed +65 prefix + local number (matches register / design mock). */
export function SingaporePhoneInput({
  value,
  onChange,
  className,
  id,
  disabled,
  placeholder = "9123 4567",
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
}: SingaporePhoneInputProps) {
  const digits = parseSingaporePhoneDigits(value || "");

  return (
    <div
      className={cn(
        "flex h-10 w-full overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] shadow-none",
        disabled && "opacity-50",
        className,
      )}
    >
      <span className="flex shrink-0 items-center border-r border-input bg-muted/60 px-3 text-sm font-semibold text-foreground">
        {SG_PHONE_PREFIX}
      </span>
      <Input
        id={id}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        type="text"
        inputMode="numeric"
        autoComplete="nope"
        name="local-digits"
        placeholder={placeholder}
        maxLength={SG_PHONE_DIGITS}
        disabled={disabled}
        value={digits}
        onChange={(e) => onChange(parseSingaporePhoneDigits(e.target.value))}
        className="h-full flex-1 rounded-none border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
      />
    </div>
  );
}
