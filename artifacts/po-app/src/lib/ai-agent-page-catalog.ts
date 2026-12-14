/**
 * Every page of the app, read at build time from the sidebar (shell.tsx) and the router (App.tsx)
 * by scripts/ai-agent-page-catalog.mjs. A page added to the sidebar or the router later shows up here
 * on the next build (or instantly in dev), so Veda knows it without anyone editing her code.
 */
import catalog from "virtual:ai-agent-page-catalog";

export interface CatalogPage {
  path: string;
  label: string;
  groupId: string | null;
  groupLabel: string | null;
  branch: string | null;
  /** Wrapped in `{false && …}` in the sidebar: the app hides it on purpose. */
  hidden: boolean;
}
export interface CatalogGroup { id: string; label: string; hidden: boolean }
export interface CatalogRoute { path: string; module: string | null }

const data = catalog as { groups: CatalogGroup[]; pages: CatalogPage[]; routes: CatalogRoute[] };

export const CATALOG_GROUPS: CatalogGroup[] = data.groups || [];
export const CATALOG_PAGES: CatalogPage[] = data.pages || [];
export const CATALOG_ROUTES: CatalogRoute[] = data.routes || [];

const routeSet = new Set(CATALOG_ROUTES.map((r) => r.path));

export function routeExists(path: string): boolean {
  return routeSet.has(String(path || "").split("?")[0].replace(/\/+$/, "") || "/");
}

export function matchesAppRoute(path: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//")) return false;
  if (routeExists(path)) return true;
  const parts = path.split(/[?#]/)[0].replace(/\/+$/, "").split("/");
  return CATALOG_ROUTES.some((route) => {
    const pattern = route.path.split("/");
    return pattern.length === parts.length && pattern.every((part, index) =>
      part.startsWith(":") ? Boolean(parts[index]) : part === parts[index]);
  });
}

export function moduleForPath(path: string): string | null {
  const clean = String(path || "").split("?")[0].replace(/\/+$/, "") || "/";
  return CATALOG_ROUTES.find((r) => r.path === clean)?.module || null;
}

/** "Employer's (IR8A)" → "Employers (IR8A)"; "GoodsReceipt Note" → "Goods Receipt Note". */
export function speakableLabel(label: string): string {
  return String(label || "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/['’]s\b/g, "s")
    .replace(/\s+/g, " ")
    .trim();
}

/** "/accounting/income-expenses" → "Income Expenses" (pages that only exist in the router). */
export function labelFromPath(path: string): string {
  const segs = String(path || "").split("?")[0].split("/").filter((s) => s && !s.startsWith(":"));
  // "/multi-price-level/reports" → "Multi Price Level Reports", not a bare "Reports".
  const generic = /^(?:reports?|settings|overview|list|summary|history|config|view)$/i;
  const last = segs.length > 1 && generic.test(segs[segs.length - 1]) ? segs.slice(-2).join("-") : segs[segs.length - 1] || "";
  return last.split(/[-_]+/).filter(Boolean).map((w) => (w.length <= 3 && /\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}

/** Pages the user can see right now: sidebar links in the DOM (respects RBAC and country/mode). */
export function visibleSidebarPaths(): Set<string> | null {
  if (typeof document === "undefined") return null;
  const hrefs = new Set<string>();
  const known = new Set(CATALOG_PAGES.map((p) => p.path));
  document.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((a) => {
    const href = a.getAttribute("href") || "";
    if (known.has(href)) hrefs.add(href);
  });
  // A collapsed sidebar only renders group icons; then we cannot tell, so say "unknown".
  return hrefs.size >= 3 ? hrefs : null;
}

/** Visible pages of one sidebar group (or sub-branch), in sidebar order. */
export function pagesInGroup(groupId: string, branch?: string | null): CatalogPage[] {
  const visible = visibleSidebarPaths();
  return CATALOG_PAGES.filter((p) =>
    p.groupId === groupId
    && !p.hidden
    && (!branch || (p.branch || "").toLowerCase().replace(/\s+/g, "") === branch.toLowerCase().replace(/\s+/g, ""))
    && (!visible || visible.has(p.path)));
}

/** Compact list sent to the server so the language model knows every page, including new ones. */
export function pageCatalogForServer(): Array<{ path: string; label: string; group?: string }> {
  return catalogForServer(CATALOG_PAGES, visibleSidebarPaths());
}

/**
 * The pages to tell the server about. A collapsed sidebar group (Business Entities, Transactions,
 * Inventory…) does not render its child links, so filtering by the links on screen dropped every page
 * in it and "open business entities" got "I can't find that page". A group with none of its links on
 * screen is collapsed: all its pages are kept (the server still checks access before opening one).
 */
export function catalogForServer(pages: CatalogPage[], visible: Set<string> | null): Array<{ path: string; label: string; group?: string }> {
  const groupShown = new Set(pages.filter((p) => visible?.has(p.path)).map((p) => p.groupId || ""));
  return pages
    .filter((p) => !p.hidden && (!visible || visible.has(p.path) || !groupShown.has(p.groupId || "")))
    .map((p) => ({
      path: p.path,
      label: speakableLabel(p.label),
      ...(p.groupLabel ? { group: [p.groupLabel, p.branch].filter(Boolean).join(" / ") } : {}),
    }));
}
