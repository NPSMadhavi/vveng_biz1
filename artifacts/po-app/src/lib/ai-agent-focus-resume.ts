/**
 * The browser window losing focus is not the user leaving the conversation.
 *
 * An export with "Ask where to save each file" opens the computer's own Save As window. While it
 * is up, the page has no focus and Chrome's speech recogniser may stop with "not-allowed" (or just
 * end). That used to be taken as "microphone blocked": listening was switched off for good and the
 * assistant seemed to turn off as soon as the user clicked Save. Now such an error only waits for
 * the page to come back, then listening resumes, unless the user stopped or closed it themselves.
 * Pure, so each case is tested.
 */

/** The page has the user's attention: visible and focused. */
export function pageActive(doc?: { visibilityState?: string; hasFocus?: () => boolean } | null): boolean {
  if (!doc) return true;
  if (doc.visibilityState === "hidden") return false;
  try { return typeof doc.hasFocus === "function" ? doc.hasFocus() : true; } catch { return true; }
}

export type MicErrorAction = "resume_on_focus" | "blocked" | "retry";

/**
 * What a recogniser error means. "not-allowed" while the page is focused is a real permission
 * block; while a Save / Open window (or another app) has focus it is only that window.
 */
export function micErrorAction(code: string, active: boolean): MicErrorAction {
  if (code === "not-allowed" || code === "service-not-allowed" || code === "audio-capture") {
    return active ? (code === "audio-capture" ? "retry" : "blocked") : "resume_on_focus";
  }
  return "retry";
}

/** Back on the page: restart listening when it was wanted and the user did not stop it. */
export function shouldResumeOnReturn(s: {
  active: boolean;
  recDesired: boolean;
  recRunning: boolean;
  waitingForReturn: boolean;
  stoppedByUser: boolean;
}): boolean {
  if (!s.active || s.stoppedByUser || s.recRunning) return false;
  return s.waitingForReturn || s.recDesired;
}

/** Longest stretch away from the page (a Save As window) that does not count as silence. */
export const AWAY_PAUSE_MAX_MS = 3 * 60_000;

/** The silence clock waits while the page is away for a while (Save As), then runs as usual. */
export function idleClockPaused(active: boolean, awayForMs: number): boolean {
  return !active && awayForMs < AWAY_PAUSE_MAX_MS;
}

/**
 * Resolves when the page has the user's attention again (focus, or visible and focused), or at once
 * if it already has. Used by listeners that must not spin while a Save As window is up.
 */
export function waitForPageReturn(signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || typeof document === "undefined" || pageActive(document)) { resolve(true); return; }
    const done = (back: boolean) => {
      window.removeEventListener("focus", onBack);
      document.removeEventListener("visibilitychange", onBack);
      signal?.removeEventListener("abort", onAbort);
      resolve(back);
    };
    const onBack = () => { if (pageActive(document)) done(true); };
    const onAbort = () => done(false);
    window.addEventListener("focus", onBack);
    document.addEventListener("visibilitychange", onBack);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
