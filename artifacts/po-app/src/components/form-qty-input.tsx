import { NumericCellInput } from "@/components/numeric-cell-input";
import { cn } from "@/lib/utils";

type FormQtyInputProps = {
  value?: number | string;
  onChange: (value: number) => void;
  className?: string;
  placeholder?: string;
};

/** Line-item Qty cell — full number visible, type to replace existing value. */
const lineNumericClass =
  "h-9 min-h-9 text-sm text-right border-0 bg-transparent focus:bg-background min-w-[3.25rem] w-full max-w-[6rem] leading-normal tabular-nums";

export function FormQtyInput({ value, onChange, className, placeholder = "" }: FormQtyInputProps) {
  const num =
    typeof value === "string"
      ? value === ""
        ? 0
        : parseFloat(value) || 0
      : Number(value) || 0;

  return (
    <NumericCellInput
      value={num}
      onChange={onChange}
      allowDecimals
      placeholder={placeholder}
      className={cn(lineNumericClass, className)}
    />
  );
}

/** Unit price / amount cells — empty when zero (shows placeholder like Disc %), type to replace on focus. */
export function FormAmountInput({ value, onChange, className, placeholder = "0" }: FormQtyInputProps) {
  const num =
    typeof value === "string"
      ? value === ""
        ? 0
        : parseFloat(value) || 0
      : Number(value) || 0;

  return (
    <NumericCellInput
      value={num}
      onChange={onChange}
      allowDecimals
      placeholder={placeholder}
      className={cn(lineNumericClass, className)}
    />
  );
}