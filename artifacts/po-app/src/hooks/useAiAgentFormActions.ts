import { useEffect, useRef } from "react";
import { getActiveFormRoot, waitForVedaFormFill } from "./useAiAgentFormFill";

export type VedaFormAction = "save" | "preview" | "download" | "close" | "browseFolder";

const PENDING_KEY = "__vedaPendingFormAction";

function clickVisibleFormButton(action: VedaFormAction, formRoot?: Element) {
  if (typeof document === "undefined") return false;
  // Top-most open dialog that isn't the Veda panel itself, else the page form.
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"]:not([aria-hidden="true"]), [aria-modal="true"]:not([aria-hidden="true"])'),
  ).filter((el) => !el.closest("[data-veda-panel]") && !el.closest("[data-veda-ignore]"));
  const root: Element =
    formRoot ||
    dialogs[dialogs.length - 1] ||
    document.querySelector('[data-veda-form="true"]') ||
    document.querySelector("main form") ||
    document.querySelector("form") ||
    document.querySelector("main") ||
    document.body;
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("button")).filter((b) => {
    if (action !== "save" && b.matches(':disabled, [aria-disabled="true"], [aria-busy="true"]')) return false;
    if (b.closest("[data-veda-panel], [data-veda-ignore]")) return false;
    const rect = b.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
  let target: HTMLButtonElement | undefined;
  if (action === "save") {
    const label = (b: HTMLButtonElement) => (b.textContent || b.getAttribute("aria-label") || "").trim();
    target = buttons.find((b) => /^save(?:\s+(?:changes|(?:as\s+)?draft))?$/i.test(label(b)))
      || buttons.find((b) => b.getAttribute("type") === "submit" && !/^(cancel|close|back|discard)\b/i.test(label(b)))
      // "Post Journal Entry", "Post Expense": posting is how accounting pages save.
      || buttons.find((b) => /^(save|submit|create|record|confirm|update|post)\b/i.test(label(b)));
  } else if (action === "close") {
    target = buttons.find((b) => /^(cancel|close)$/i.test((b.textContent || "").trim()));
  } else if (action === "preview") {
    target = buttons.find((b) => /\bpreview\b/i.test((b.textContent || "").trim()));
  } else if (action === "download") {
    target = buttons.find((b) => /\b(download|export|pdf)\b/i.test((b.textContent || "").trim()));
  }
  if (!target || target.matches(':disabled, [aria-disabled="true"], [aria-busy="true"]')) return false;
  target.click();
  return true;
}

export async function queueVedaFormAction(action: VedaFormAction): Promise<boolean> {
  if (action === "save") {
    const root = getActiveFormRoot();
    if (!root) return false;
    if (document.querySelector('[role="alertdialog"]:not([aria-hidden="true"]):not([data-state="closed"])')) return false;
    const location = window.location.href;
    await waitForVedaFormFill();
    if (location !== window.location.href || root !== getActiveFormRoot()) return false;
    if (root.matches('[role="dialog"], [aria-modal="true"]')) return clickVisibleFormButton(action, root);
    const unhandled = window.dispatchEvent(new CustomEvent("veda:form-action", {
      detail: { action },
      cancelable: true,
    }));
    return !unhandled || clickVisibleFormButton(action, root);
  }

  // Close a pop-up without closing the page behind it.
  if (action === "close" && typeof document !== "undefined") {
    const dlg = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]:not([data-state="closed"]), [aria-modal="true"]'))
      .filter((el) => !el.closest("[data-veda-panel], [data-veda-ignore]")).pop();
    if (dlg && dlg.querySelector("input:not([type=hidden]), textarea, select, button[role='combobox']")) {
      return clickVisibleFormButton(action, dlg);
    }
  }
  (window as any)[PENDING_KEY] = action;
  const unhandled = window.dispatchEvent(new CustomEvent("veda:form-action", { detail: { action }, cancelable: true }));
  return !unhandled || clickVisibleFormButton(action);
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
    const run = (action?: VedaFormAction, event?: Event) => {
      const current = ref.current;
      const callback = action === "save" ? current.onSave
        : action === "preview" ? current.onPreview
        : action === "download" ? current.onDownload
        : action === "close" ? current.onClose
        : action === "browseFolder" ? current.onBrowseFolder
        : undefined;
      if (!callback || event?.defaultPrevented) return;
      event?.preventDefault();
      (window as any)[PENDING_KEY] = null;
      callback();
    };

    const handler = (e: Event) => {
      run((e as CustomEvent<{ action?: VedaFormAction }>).detail?.action, e);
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
