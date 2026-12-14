/**
 * Did a save really happen? Clicking Save is not saving: the record is saved only when the form
 * closes, the app moves off the create/edit screen, or a success message appears. A form still
 * open afterwards was not saved: the blockers it shows (field errors, an error message, required
 * fields left empty) are reported to the model so it tells the user exactly what is missing.
 */

export type SaveScreen = { path: string; dialog: string | null; formOpen: boolean };
export type SaveToast = { text: string; error?: boolean };

export type SaveCheck = {
  saved: boolean;
  /** How it showed it was saved. */
  via?: "toast" | "closed" | "navigated";
  /** Why it was not saved: what the form shows. */
  blockers?: string[];
  /** Required fields still empty. */
  emptyRequired?: string[];
  /** Nothing showed either way within the wait (the save click may not have done anything). */
  stillOpen?: boolean;
};

const SUCCESS = /\b(?:saved|created|updated|added|recorded|posted|success(?:fully)?)\b/i;
const FAILURE = /\b(?:fail(?:ed|ure)?|error|unable|could ?not|can ?not|cannot|required|invalid|missing|not saved|already exists|duplicate)\b/i;

const pagePath = (p: string) => (String(p || "").split("?")[0].replace(/\/+$/, "") || "/").toLowerCase();
const isFormPath = (p: string) => /[?&]vedaNew=1\b/.test(p) || /\/(?:new|edit)(?:\/|$|\?)/.test(p);

export function judgeSave(input: {
  before: SaveScreen;
  after: SaveScreen;
  toasts?: SaveToast[];
  fieldErrors?: string[];
  emptyRequired?: string[];
}): SaveCheck {
  const toasts = (input.toasts || []).filter((t) => t.text.trim());
  const errorToasts = toasts.filter((t) => t.error || FAILURE.test(t.text)).map((t) => t.text.trim());
  const successToast = toasts.some((t) => !t.error && SUCCESS.test(t.text) && !FAILURE.test(t.text));
  const fieldErrors = (input.fieldErrors || []).filter(Boolean);
  const emptyRequired = (input.emptyRequired || []).filter(Boolean);
  const { before, after } = input;

  // The form or app said it failed: not saved, whatever else changed.
  if (errorToasts.length || (after.formOpen && fieldErrors.length)) {
    return {
      saved: false,
      blockers: [...fieldErrors, ...errorToasts].slice(0, 8),
      ...(emptyRequired.length ? { emptyRequired } : {}),
    };
  }
  if (successToast) return { saved: true, via: "toast" };
  // The form had already closed by the time the "before" look was taken (a fast save).
  if (!before.formOpen && !before.dialog && !after.formOpen && !after.dialog) return { saved: true, via: "closed" };
  if (before.dialog && !after.dialog) return { saved: true, via: "closed" };
  if (before.formOpen && !after.formOpen) return { saved: true, via: "closed" };
  if (pagePath(before.path) !== pagePath(after.path) && isFormPath(before.path) && !isFormPath(after.path)) {
    return { saved: true, via: "navigated" };
  }
  // Still on the same open form: not saved.
  return {
    saved: false,
    stillOpen: true,
    ...(emptyRequired.length ? { emptyRequired, blockers: emptyRequired.map((f) => `${f} is required`) } : {}),
  };
}

/** Wait no longer than this for a save to show its result (server round-trip included). */
export const SAVE_CHECK_MAX_MS = 6000;
