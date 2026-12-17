import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { useOverwriteNumericInput } from "@/lib/overwrite-numeric-input";
import { cn } from "@/lib/utils";

export interface NumericCellInputProps {
  value: number;
  onChange: (val: number) => void;
  className?: string;
  placeholder?: string;
  allowDecimals?: boolean;
}

export function NumericCellInput({
  value,
  onChange,
  className,
  placeholder = "",
  allowDecimals = true,
}: NumericCellInputProps) {
  const [text, setText] = useState<string>(() => (value === 0 ? "" : String(value)));
  const isFocusedRef = useRef(false);

  const overwrite = useOverwriteNumericInput({
    allowDecimal: allowDecimals,
    onReplaceWithKey: (key) => {
      const next = key === "." ? "0." : key;
      if (!allowDecimals && key === ".") return;
      setText(next);
      if (next === "0.") {
        onChange(0);
      } else {
        const parsed = parseFloat(next);
        onChange(Number.isFinite(parsed) ? parsed : 0);
      }
    },
  });

  useEffect(() => {
    if (!isFocusedRef.current) {
      setText(value === 0 ? "" : String(value));
    }
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    overwrite.markEdited();
    const raw = e.target.value;

    if (allowDecimals) {
      if (raw !== "" && !/^\d*\.?\d*$/.test(raw)) return;
    } else {
      if (raw !== "" && !/^\d*$/.test(raw)) return;
    }

    setText(raw);

    if (raw === "" || raw === ".") {
      onChange(0);
    } else {
      const parsed = parseFloat(raw);
      onChange(Number.isFinite(parsed) ? parsed : 0);
    }
  };

  const normalizeDisplayForEdit = (raw: string) => {
    if (raw === "0" || raw === "0.0" || raw === "0.00" || raw === "0.") return "";
    return raw;
  };

  const handleFocus = (el: HTMLInputElement) => {
    isFocusedRef.current = true;
    const cleared = normalizeDisplayForEdit(text);
    if (cleared !== text) {
      setText("");
      onChange(0);
    }
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    if (text === "" || text === ".") {
      setText("");
      onChange(0);
    } else {
      const parsed = parseFloat(text);
      if (Number.isFinite(parsed)) {
        onChange(parsed);
        setText(parsed === 0 ? "" : String(parsed));
      } else {
        setText("");
        onChange(0);
      }
    }
  };

  return (
    <Input
      inputMode={allowDecimals ? "decimal" : "numeric"}
      className={cn(
        "min-h-8 leading-normal tabular-nums [overflow:visible]",
        className,
      )}
      placeholder={placeholder}
      value={text}
      onFocus={(e) => {
        handleFocus(e.currentTarget);
        overwrite.onFocus(e);
      }}
      onMouseUp={overwrite.onMouseUp}
      onKeyDown={overwrite.onKeyDown}
      onChange={handleChange}
      onBlur={handleBlur}
    />
  );
}