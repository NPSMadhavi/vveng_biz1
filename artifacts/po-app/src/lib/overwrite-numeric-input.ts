import { useMemo, useRef } from "react";
import type { FocusEvent, KeyboardEvent, MouseEvent } from "react";

export type OverwriteNumericOptions = {
  allowDecimal?: boolean;
  onReplaceWithKey: (key: string) => void;
  onEditStarted?: () => void;
};

export function selectInputAll(el: HTMLInputElement | null | undefined) {
  if (!el || typeof el.select !== "function") return;
  try {
    el.select();
  } catch {
    /* input may be detached */
  }
}

/** Select all on focus; first digit typed replaces the whole value (no manual delete). */
export function useOverwriteNumericInput(opts: OverwriteNumericOptions) {
  const replaceOnNextKeyRef = useRef(true);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  return useMemo(
    () => ({
      onFocus: (e: FocusEvent<HTMLInputElement>) => {
        replaceOnNextKeyRef.current = true;
        const el = e.currentTarget;
        selectInputAll(el);
        // After autofill-unlock readonly, selection may need a later frame — never use pooled e.currentTarget.
        requestAnimationFrame(() => selectInputAll(el));
      },
      onMouseUp: (e: MouseEvent<HTMLInputElement>) => {
        if (e.button !== 0) return;
        const el = e.currentTarget;
        e.preventDefault();
        selectInputAll(el);
      },
      onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
        if (!replaceOnNextKeyRef.current) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (
          e.key === "Tab" ||
          e.key === "Enter" ||
          e.key === "ArrowLeft" ||
          e.key === "ArrowRight" ||
          e.key === "ArrowUp" ||
          e.key === "ArrowDown" ||
          e.key === "Home" ||
          e.key === "End"
        ) {
          return;
        }
        if (e.key === "Backspace" || e.key === "Delete") {
          replaceOnNextKeyRef.current = false;
          optsRef.current.onEditStarted?.();
          return;
        }
        const allowDecimal = optsRef.current.allowDecimal !== false;
        const ok = allowDecimal ? /^[0-9.]$/.test(e.key) : /^[0-9]$/.test(e.key);
        if (e.key.length === 1 && ok) {
          e.preventDefault();
          optsRef.current.onReplaceWithKey(e.key);
          replaceOnNextKeyRef.current = false;
          optsRef.current.onEditStarted?.();
        }
      },
      markEdited: () => {
        replaceOnNextKeyRef.current = false;
        optsRef.current.onEditStarted?.();
      },
      resetReplaceMode: () => {
        replaceOnNextKeyRef.current = true;
      },
    }),
    [],
  );
}