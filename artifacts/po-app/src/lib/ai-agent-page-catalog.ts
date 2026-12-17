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
/** A router path; `flags` are the address options its page reads itself (e.g. "vedaNew"). */
export interface CatalogRoute { path: string; module: string | null; flags?: string[] }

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

/**
 * A page's New form, from the app itself: its "<path>/new" route, or "?vedaNew=1" when the page's own
 * code opens its New dialog from that flag. Null when the page has no New form.
 */
export function createFormFor(path: string, routes: CatalogRoute[] = CATALOG_ROUTES): string | null {
  const clean = String(path || "").split("?")[0].replace(/\/+$/, "") || "/";
  if (routes.some((r) => r.path === `${clean}/new`)) return `${clean}/new`;
  if (routes.find((r) => r.path === clean)?.flags?.includes("vedaNew")) return `${clean}?vedaNew=1`;
  return null;
}

/** Address options a page reads itself, other than vedaNew (e.g. vedaOrg, vedaCreate). */
export function pageFlagsFor(path: string, routes: CatalogRoute[] = CATALOG_ROUTES): string[] {
  const clean = String(path || "").split("?")[0].replace(/\/+$/, "") || "/";
  return (routes.find((r) => r.path === clean)?.flags || []).filter((f) => f !== "vedaNew");
}

/** Every router path (with :params), so the server can check a path the model picked is a real page. */
export function appRoutesForServer(): Array<{ path: string; module?: string }> {
  return CATALOG_ROUTES
    .filter((r) => r.path !== "*" && !/^\/(?:login|register|select-company|superadmin)\b/.test(r.path))
    .map((r) => (r.module ? { path: r.path, module: r.module } : { path: r.path }));
}

/** The router entry for a path: exact, else the pattern it fits (/invoices/12 → /invoices/:id). */
export function routeForPath(path: string, routes: CatalogRoute[] = CATALOG_ROUTES): CatalogRoute | null {
  const clean = String(path || "").split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  const exact = routes.find((r) => r.path === clean);
  if (exact) return exact;
  const parts = clean.split("/");
  return routes.find((route) => {
    const pattern = route.path.split("/");
    return pattern.length === parts.length && pattern.every((part, i) => (part.startsWith(":") ? Boolean(parts[i]) : part === parts[i]));
  }) || null;
}

/** The module the router gates this page by (its <ProtectedRoute module=…>), or null. */
export function moduleForPath(path: string): string | null {
  return routeForPath(path)?.module || null;
}

/** The sidebar's name for a page, else one made from its address. */
export function pageLabelFor(path: string): string {
  const clean = String(path || "").split("?")[0].replace(/\/+$/, "") || "/";
  const page = CATALOG_PAGES.find((p) => p.path === clean);
  return page ? speakableLabel(page.label) : labelFromPath(clean);
}

/**
 * The list page a form belongs to (/invoices/new, /invoices/12/edit, /customers?vedaNew=1 → its list),
 * from the router: the address with its form part taken off, when that is a page.
 */
export function parentListFor(currentPath: string): string | null {
  const raw = String(currentPath || "");
  const clean = raw.split("?")[0].replace(/\/+$/, "") || "/";
  if (/[?&]veda(?:New|Create)=1\b/.test(raw) && routeForPath(clean)) return clean;
  // Walk up the address to the nearest real page: /projects/12/vouchers/new → /projects/12/vouchers → …
  let up = clean.replace(/\/new$/i, "").replace(/\/edit$/i, "").replace(/\/\d+$/, "");
  if (up === clean) return null;
  while (up && up !== "/") {
    if (routeForPath(up)) return up;
    up = up.replace(/\/[^/]+$/, "");
  }
  return null;
}

/** May the assistant open this page? Only a page the router gates by a module the user lacks is refused. */
export function navPathAccess(path: string, hasModuleAccess: (m: any) => boolean): { allowed: boolean; label?: string } {
  const mod = moduleForPath(path);
  if (mod && !hasModuleAccess(mod)) return { allowed: false, label: pageLabelFor(path) };
  return { allowed: true };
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

/** "Man power supply / Vendors" is in the branch "Man power supply" and in "Man power supply / Vendors". */
function inBranch(pageBranch: string | null, want: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");
  const have = norm(pageBranch || "");
  const w = norm(want);
  return have === w || have.startsWith(`${w}/`);
}

/** Visible pages of one sidebar group (or sub-branch), in sidebar order. */
export function pagesInGroup(groupId: string, branch?: string | null): CatalogPage[] {
  const visible = visibleSidebarPaths();
  return CATALOG_PAGES.filter((p) =>
    p.groupId === groupId
    && !p.hidden
    && (!branch || inBranch(p.branch, branch))
    && (!visible || visible.has(p.path)));
}

/** Compact list sent to the server so the language model knows every page, including new ones. */
export type ServerPage = { path: string; label: string; group?: string; newPath?: string; flags?: string[] };

export function pageCatalogForServer(): ServerPage[] {
  return catalogForServer(CATALOG_PAGES, visibleSidebarPaths());
}

/**
 * The pages to tell the server about. A collapsed sidebar group (Business Entities, Transactions,
 * Inventory…) does not render its child links, so filtering by the links on screen dropped every page
 * in it and "open business entities" got "I can't find that page". A group with none of its links on
 * screen is collapsed: all its pages are kept (the server still checks access before opening one).
 */
export function catalogForServer(pages: CatalogPage[], visible: Set<string> | null, routes: CatalogRoute[] = CATALOG_ROUTES): ServerPage[] {
  const groupShown = new Set(pages.filter((p) => visible?.has(p.path)).map((p) => p.groupId || ""));
  return pages
    .filter((p) => !p.hidden && (!visible || visible.has(p.path) || !groupShown.has(p.groupId || "")))
    .map((p) => {
      const newPath = createFormFor(p.path, routes);
      const flags = pageFlagsFor(p.path, routes);
      return {
        path: p.path,
        label: speakableLabel(p.label),
        ...(p.groupLabel ? { group: [p.groupLabel, p.branch].filter(Boolean).join(" / ") } : {}),
        ...(newPath ? { newPath } : {}),
        ...(flags.length ? { flags } : {}),
      };
    });
}
