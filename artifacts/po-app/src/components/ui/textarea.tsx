import * as React from "react"

import { cn } from "@/lib/utils"
import {
  blockBrowserSuggestions,
  makeAutofillBlockToken,
  neutralizeAutofillName,
  resolveBlockedAutocomplete,
  withOriginalFieldName,
} from "@/lib/block-browser-suggestions"

type TextareaProps = React.ComponentProps<"textarea"> & {
  "data-allow-autofill"?: boolean | "true" | "false"
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, autoComplete, name, readOnly, onFocus, onMouseDown, onChange, onBlur, ...props }, ref) => {
    const allowAutofill =
      props["data-allow-autofill"] === true || props["data-allow-autofill"] === "true"

    const uniqueToken = React.useMemo(
      () => (allowAutofill ? "" : makeAutofillBlockToken()),
      [allowAutofill],
    )
    const safeName = React.useMemo(
      () => (allowAutofill ? name : neutralizeAutofillName(name)),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [allowAutofill],
    )

    const [unlocked, setUnlocked] = React.useState(allowAutofill)
    const unlock = React.useCallback(() => {
      if (!allowAutofill) setUnlocked(true)
    }, [allowAutofill])

    // register() handlers need the real field name (see withOriginalFieldName)
    const handleChange = allowAutofill ? onChange : withOriginalFieldName(name, onChange)
    const handleBlur = allowAutofill ? onBlur : withOriginalFieldName(name, onBlur)

    return (
      <textarea
        {...props}
        ref={ref}
        name={safeName}
        onChange={handleChange}
        onBlur={handleBlur}
        role={allowAutofill ? props.role : "presentation"}
        readOnly={allowAutofill ? readOnly : readOnly || !unlocked}
        data-autofill-lock={allowAutofill ? undefined : "1"}
        autoComplete={resolveBlockedAutocomplete(autoComplete, {
          allowAutofill,
          uniqueToken: uniqueToken || undefined,
        })}
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        data-1p-ignore={allowAutofill ? undefined : "true"}
        data-lpignore={allowAutofill ? undefined : "true"}
        data-form-type={allowAutofill ? undefined : "other"}
        data-bwignore={allowAutofill ? undefined : "true"}
        onMouseDown={(event) => {
          unlock()
          onMouseDown?.(event)
        }}
        onFocus={(event) => {
          unlock()
          if (!allowAutofill) {
            event.currentTarget.readOnly = false
            event.currentTarget.removeAttribute("readonly")
            blockBrowserSuggestions(event.currentTarget)
          }
          onFocus?.(event)
        }}
        className={cn(
          "flex min-h-[60px] w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-[16px] font-normal text-[#334155] shadow-none placeholder:text-[#94A3B8] focus-visible:outline-none focus-visible:border-[#2B7BE8] focus-visible:ring-1 focus-visible:ring-[#3B82F6]/25 disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
      />
    )
  }
)
Textarea.displayName = "Textarea"

export { Textarea }
