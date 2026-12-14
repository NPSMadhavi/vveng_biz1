/**
 * The assistant's scrollPage: scroll the part of the screen the user means (the page, the left
 * menu, or an open dialog) and say what really happened — moved, or already at the top / bottom.
 * The shell marks its real scroll areas with data-veda-scroll="main" | "sidebar"
 * (<main> itself never scrolls; a div inside it does).
 */

export type ScrollTarget = "main" | "sidebar" | "modal";
export type ScrollDirection = "up" | "down" | "top" | "bottom";

export type ScrollPlan = { to: number; moved: boolean; atTop: boolean; atBottom: boolean };

/** Where a scroll lands, from the container's numbers alone. step: one "up"/"down" (most of a screen). */
export function planScroll(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
  direction: ScrollDirection,
  step = Math.max(120, Math.round(clientHeight * 0.8)),
): ScrollPlan {
  const max = Math.max(0, scrollHeight - clientHeight);
  const from = Math.min(Math.max(0, scrollTop), max);
  const raw = direction === "top" ? 0
    : direction === "bottom" ? max
      : direction === "up" ? from - step
        : from + step;
  const to = Math.min(Math.max(0, Math.round(raw)), max);
  return { to, moved: Math.abs(to - from) >= 1, atTop: to <= 0, atBottom: to >= max };
}

/** "scroll up from the sidebar", "scroll the menu" → sidebar; "in the popup" → modal. */
export function scrollTargetFromText(text: string): ScrollTarget | null {
  const t = String(text || "").toLowerCase();
  if (/\b(?:side ?bar|side menu|left menu|left panel|menu|navigation|nav bar|nav)\b/.test(t)) return "sidebar";
  if (/\b(?:dialog|popup|pop-up|modal|drawer|picker)\b/.test(t)) return "modal";
  return null;
}

function visible(el: Element): boolean {
  const r = (el as HTMLElement).getClientRects?.();
  return Boolean(r && r.length) && (el as HTMLElement).offsetParent !== null;
}

function scrollable(el: Element): boolean {
  const h = el as HTMLElement;
  if (h.scrollHeight <= h.clientHeight + 1) return false;
  const oy = typeof getComputedStyle === "function" ? getComputedStyle(h).overflowY : "auto";
  return oy === "auto" || oy === "scroll" || oy === "overlay";
}

/** The element itself if it scrolls, else its largest scrolling descendant. */
function scrollerIn(root: Element | null): HTMLElement | null {
  if (!root) return null;
  if (scrollable(root)) return root as HTMLElement;
  let best: HTMLElement | null = null;
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
    if (!scrollable(el) || !visible(el)) continue;
    if (!best || el.clientHeight > best.clientHeight) best = el;
  }
  return best;
}

export function findScrollContainer(target: ScrollTarget, doc: Document = document): HTMLElement | null {
  const marked = (name: string) =>
    Array.from(doc.querySelectorAll<HTMLElement>(`[data-veda-scroll="${name}"]`)).find(visible) || null;
  if (target === "sidebar") {
    // The app's left menu, never the assistant's own panel.
    const menu = marked("sidebar")
      || Array.from(doc.querySelectorAll("aside, nav")).find((el) => visible(el) && !el.closest("[data-veda-panel]")) || null;
    return menu ? (scrollable(menu) ? (menu as HTMLElement) : scrollerIn(menu)) : null;
  }
  if (target === "modal") {
    const dialogs = Array.from(doc.querySelectorAll("[role='dialog'], [role='alertdialog']")).filter(visible);
    return scrollerIn(dialogs[dialogs.length - 1] || null);
  }
  return marked("main") || scrollerIn(doc.querySelector("main")) || (doc.scrollingElement as HTMLElement | null);
}

export type ScrollResult = {
  ok: boolean;
  target: ScrollTarget;
  direction: ScrollDirection;
  moved: boolean;
  atTop: boolean;
  atBottom: boolean;
  note: string;
};

const PLACE: Record<ScrollTarget, string> = { main: "page", sidebar: "sidebar menu", modal: "dialog" };

export function runScroll(target: ScrollTarget, direction: ScrollDirection, doc: Document = document): ScrollResult {
  const el = findScrollContainer(target, doc);
  const where = PLACE[target];
  if (!el) {
    return { ok: false, target, direction, moved: false, atTop: true, atBottom: true, note: `The ${where} has nothing to scroll.` };
  }
  const plan = planScroll(el.scrollTop, el.scrollHeight, el.clientHeight, direction);
  if (plan.moved) {
    try { el.scrollTo({ top: plan.to, behavior: "smooth" }); } catch { el.scrollTop = plan.to; }
  }
  const edge = plan.atTop ? " It is at the top now." : plan.atBottom ? " It is at the bottom now." : "";
  const note = plan.moved
    ? `Scrolled the ${where} ${direction === "top" || direction === "bottom" ? `to the ${direction}` : direction}.${edge}`
    : `The ${where} is already at the ${direction === "up" || direction === "top" ? "top" : "bottom"}.`;
  return { ok: true, target, direction, ...plan, note };
}
