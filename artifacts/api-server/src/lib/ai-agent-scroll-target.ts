/**
 * Which part of the screen scrollPage scrolls: the page, the left sidebar menu, or an open dialog.
 * The model's target wins; when it gave none, the user's own words decide
 * ("scroll up from the sidebar" → sidebar), else the page.
 */
export type ScrollTarget = "main" | "sidebar" | "modal";

export function scrollTargetFor(argTarget: unknown, userText: string): ScrollTarget {
  const a = String(argTarget || "").toLowerCase();
  const t = String(userText || "").toLowerCase();
  const saysSidebar = /\b(?:side ?bar|side menu|left menu|left panel|menu|navigation|nav bar|nav)\b/.test(t);
  const saysModal = /\b(?:dialog|popup|pop-up|modal|drawer|picker)\b/.test(t);
  if (a === "sidebar" || a === "modal") return a;
  // "main" (or nothing) while the user plainly named the sidebar: the sidebar.
  if (saysSidebar) return "sidebar";
  if (saysModal) return "modal";
  return "main";
}

/** What the browser reported, cleaned for the model. */
export function sanitizeScrollDetail(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  return {
    target: String(r.target || "").slice(0, 10),
    direction: String(r.direction || "").slice(0, 10),
    moved: Boolean(r.moved),
    atTop: Boolean(r.atTop),
    atBottom: Boolean(r.atBottom),
    note: String(r.note || "").slice(0, 200),
  };
}
