import { useEffect, useRef } from "react";

export type VedaFormAction = "save" | "preview" | "download" | "close" | "browseFolder";

const PENDING_KEY = "__vedaPendingFormAction";

let _formActionHandledAt = 0;

function clickVisibleFormButton(action: VedaFormAction): boolean {
  if (typeof document === "undefined") return false;
  // Top-most open dialog that isn't the Veda panel itself, else the page form.
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"]:not([aria-hidden="true"]), [aria-modal="true"]:not([aria-hidden="true"])'),
  ).filter((el) => !el.closest("[data-veda-panel]") && !el.closest("[data-veda-ignore]"));
  const root: Element =
    dialogs[dialogs.length - 1] ||
    document.querySelector('[data-veda-form="true"]') ||
    document.querySelector("main form") ||
    document.querySelector("form") ||
    document.querySelector("main") ||
    document.body;
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("button")).filter((b) => {
    if (b.disabled) return false;
    if (b.closest("[data-veda-panel], [data-veda-ignore]")) return false;
    const rect = b.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
  if (buttons.length === 0) return false;

  let target: HTMLButtonElement | undefined;
  if (action === "save") {
    // Prefer the visibly labelled save button. `b.type === "submit"` alone is unsafe:
    // a <button> with no type attribute reports "submit", which could be Cancel.
    target = buttons.find((b) => /^(save|submit|create|record|confirm|update)\b/i.test((b.textContent || "").trim()))
      || buttons.find((b) => b.getAttribute("type") === "submit" && !/^(cancel|close|back|discard)\b/i.test((b.textContent || "").trim()))
      || buttons.find((b) => /^add\b/i.test((b.textContent || "").trim()) && !!b.closest("form"));
  } else if (action === "close") {
    target = buttons.find((b) => /^(cancel|close)$/i.test((b.textContent || "").trim()));
  } else if (action === "preview") {
    target = buttons.find((b) => /\bpreview\b/i.test((b.textContent || "").trim()));
  } else if (action === "download") {
    target = buttons.find((b) => /\b(download|export|pdf)\b/i.test((b.textContent || "").trim()));
  }
  if (!target) return false;
  target.click();
  return true;
}

export function queueVedaFormAction(action: VedaFormAction): boolean {
  // A pop-up form is open: save/close means the pop-up's own button, not the page form behind it.
  if ((action === "save" || action === "close") && typeof document !== "undefined") {
    const dlg = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]:not([data-state="closed"]), [aria-modal="true"]'))
      .filter((el) => !el.closest("[data-veda-panel], [data-veda-ignore]")).pop();
    if (dlg && dlg.querySelector("input:not([type=hidden]), textarea, select, button[role='combobox']")) {
      return clickVisibleFormButton(action);
    }
  }
  (window as any)[PENDING_KEY] = action;
  const before = _formActionHandledAt;
  window.dispatchEvent(new CustomEvent("veda:form-action", { detail: { action } }));
  if (_formActionHandledAt !== before) return true;
  return clickVisibleFormButton(action);
}

/** Alias used by guided document flows in the agent panel. */
export const dispatchVedaFormAction = queueVedaFormAction;

/**
 * Listen for Veda save / preview / download / close / browseFolder actions on the open page.
 * Also consumes a pending action queued before navigation (list → view/edit).
 */
export function useAiAgentFormActions(handlers: {
  onSave?: () => void;
  onPreview?: () => void;
  onDownload?: () => void;
  onClose?: () => void;
  onBrowseFolder?: () => void;
}) {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    const run = (action?: VedaFormAction) => {
      (window as any)[PENDING_KEY] = null;
      if (action === "save" && ref.current.onSave) { _formActionHandledAt = Date.now(); ref.current.onSave(); }
      else if (action === "preview" && ref.current.onPreview) { _formActionHandledAt = Date.now(); ref.current.onPreview(); }
      else if (action === "download" && ref.current.onDownload) { _formActionHandledAt = Date.now(); ref.current.onDownload(); }
      else if (action === "close" && ref.current.onClose) { _formActionHandledAt = Date.now(); ref.current.onClose(); }
      else if (action === "browseFolder" && ref.current.onBrowseFolder) { _formActionHandledAt = Date.now(); ref.current.onBrowseFolder(); }
    };

    const handler = (e: Event) => {
      run((e as CustomEvent<{ action?: VedaFormAction }>).detail?.action);
    };
    window.addEventListener("veda:form-action", handler);

    const pending = (window as any)[PENDING_KEY] as VedaFormAction | undefined;
    if (pending) {
      (window as any)[PENDING_KEY] = null;
      const t = window.setTimeout(() => run(pending), 250);
      return () => {
        window.clearTimeout(t);
        window.removeEventListener("veda:form-action", handler);
      };
    }

    return () => window.removeEventListener("veda:form-action", handler);
  }, []);
}
