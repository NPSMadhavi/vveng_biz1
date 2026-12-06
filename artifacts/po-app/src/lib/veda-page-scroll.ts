/**
 * Scroll the page the user is looking at (the app's inner scroll area, not the Veda panel).
 */
export type VedaScrollDirection = "up" | "down" | "top" | "bottom";

function isScrollable(el: Element): boolean {
  const style = window.getComputedStyle(el);
  return /(auto|scroll|overlay)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 4;
}

/** The main content scroller: the largest scrollable area outside the Veda panel. */
export function findPageScroller(): HTMLElement | null {
  const main = document.querySelector("main");
  const candidates: HTMLElement[] = [];
  if (main && isScrollable(main)) candidates.push(main as HTMLElement);
  const scope = main || document.body;
  scope.querySelectorAll<HTMLElement>("div, section").forEach((el) => {
    if (el.closest('[data-veda-panel="true"]')) return;
    if (isScrollable(el)) candidates.push(el);
  });
  candidates.sort((a, b) => b.clientHeight - a.clientHeight);
  return candidates[0] || null;
}

export function scrollVedaPage(direction: VedaScrollDirection): void {
  const scroller = findPageScroller();
  const target: HTMLElement | Window = scroller || window;
  const height = scroller ? scroller.clientHeight : window.innerHeight;
  const step = Math.max(300, Math.round(height * 0.8));
  if (direction === "top") target.scrollTo({ top: 0, behavior: "smooth" });
  else if (direction === "bottom") target.scrollTo({ top: 1e7, behavior: "smooth" });
  else target.scrollBy({ top: direction === "up" ? -step : step, behavior: "smooth" });
}

/** Bring a button into view and focus it (e.g. "Upload Photograph"), so the user can tap it. */
export function revealButton(textRe: RegExp): boolean {
  const btn = Array.from(document.querySelectorAll<HTMLElement>("button, label, [role=button]"))
    .find((b) => !b.closest('[data-veda-panel="true"]') && textRe.test(b.textContent || ""));
  if (!btn) return false;
  btn.scrollIntoView({ behavior: "smooth", block: "center" });
  try { btn.focus({ preventScroll: true }); } catch { /* ignore */ }
  return true;
}
