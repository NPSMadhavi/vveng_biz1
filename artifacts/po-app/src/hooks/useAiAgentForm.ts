import { useEffect, useRef } from "react";
import type { UseFormReturn } from "react-hook-form";
import { validateFieldValue } from "@/lib/ai-agent-field-value";

export type VedaFieldType =
  | "text"
  | "email"
  | "phone"
  | "date"
  | "number"
  | "select"
  | "radio"
  | "checkbox"
  | "textarea";

export interface VedaFormFieldMeta {
  name: string;
  label: string;
  type: VedaFieldType;
  required?: boolean;
  options?: { value: string; label: string }[];
  rules?: string;
  ask?: string;
  when?: (values: Record<string, unknown>) => boolean;
}

export interface VedaRegisteredForm {
  formId: string;
  fields: VedaFormFieldMeta[];
  getValues: () => Record<string, unknown>;
  setValue: (name: string, value: unknown) => Promise<{ ok: boolean; error?: string; expectedType?: string; validOptions?: string[] }>;
  trigger: (name?: string | string[]) => Promise<boolean>;
  getErrors: () => Record<string, string>;
  isDirty: () => boolean;
  focusField: (name: string) => void;
}

let _activeForm: VedaRegisteredForm | null = null;
const _listeners = new Set<() => void>();

export function getActiveVedaForm(): VedaRegisteredForm | null {
  return _activeForm;
}

export function subscribeActiveVedaForm(cb: () => void): () => void {
  _listeners.add(cb);
  return () => _listeners.delete(cb);
}

export function focusVedaFieldInDom(fieldName: string) {
  if (typeof document === "undefined" || !fieldName) return;
  const el =
    document.querySelector<HTMLElement>(`[name="${CSS.escape(fieldName)}"]`) ||
    document.querySelector<HTMLElement>(`[data-field-name="${CSS.escape(fieldName)}"]`);
  if (!el) return;
  try {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus?.({ preventScroll: true });
    el.classList.add("ring-2", "ring-primary", "ring-offset-2");
    window.setTimeout(() => {
      el.classList.remove("ring-2", "ring-primary", "ring-offset-2");
    }, 1800);
  } catch {}
}

/**
 * Register a react-hook-form instance and its field schema with Veda so
 * guided form filling uses setValue + trigger + real form errors instead of raw DOM writes.
 */
export function useAiAgentForm(
  formId: string,
  form: UseFormReturn<any>,
  fields: VedaFormFieldMeta[],
) {
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;

  useEffect(() => {
    const reg: VedaRegisteredForm = {
      formId,
      get fields() {
        return fieldsRef.current;
      },
      getValues: () => form.getValues() as Record<string, unknown>,
      setValue: async (name: string, rawValue: unknown) => {
        const meta = fieldsRef.current.find((f) => f.name === name);
        const inputType = meta?.type === "phone" ? "tel" : meta?.type === "select" || meta?.type === "radio" || meta?.type === "checkbox" || meta?.type === "textarea" ? "" : meta?.type || "";
        const check = validateFieldValue(name, rawValue, meta?.label || "", inputType, meta?.options);
        if (!check.ok) {
          return {
            ok: false,
            error: check.reason,
            expectedType: check.expectedType,
            validOptions: check.validOptions,
          };
        }
        // Date fields are stored as Date objects (z.date()): ISO YYYY-MM-DD becomes a Date.
        const isoDate = typeof check.value === "string" ? check.value.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
        const value = meta?.type === "date" && isoDate ? new Date(+isoDate[1], +isoDate[2] - 1, +isoDate[3]) : check.value;
        form.setValue(name, value, {
          shouldDirty: true,
          shouldTouch: true,
          shouldValidate: true,
        });
        const valid = await form.trigger(name);
        const err = (form.formState.errors as Record<string, any>)?.[name]?.message;
        return {
          ok: valid && !err,
          error: typeof err === "string" ? err : undefined,
        };
      },
      trigger: (name?: string | string[]) => form.trigger(name as any),
      getErrors: () => {
        const out: Record<string, string> = {};
        const errs = form.formState.errors as Record<string, any>;
        for (const k of Object.keys(errs || {})) {
          const msg = errs[k]?.message;
          if (typeof msg === "string" && msg) out[k] = msg;
        }
        return out;
      },
      isDirty: () => Boolean(form.formState.isDirty),
      focusField: (name: string) => focusVedaFieldInDom(name),
    };

    _activeForm = reg;
    _listeners.forEach((cb) => cb());

    return () => {
      if (_activeForm === reg) {
        _activeForm = null;
        _listeners.forEach((cb) => cb());
      }
    };
  }, [formId, form]);
}
