/**
 * navigateTo can be given both a page key ("employees") and a path. Decides which one to follow,
 * so a more specific path the model asked for is not silently dropped.
 *
 *   key list /employees + path /employees/new  → follow the path (/employees/new)
 *   key list /employees + path "new"           → follow the path under the key (/employees/new)
 *   key list /employees + path /new            → /employees/new when the app has that page,
 *                                                otherwise /new is reported as not used
 */
export function resolveKeyedNavPath(
  listPath: string,
  givenPath: unknown,
  /** The app's real pages (page keys and form routes), without query strings. */
  knownPaths?: ReadonlySet<string>,
): { path: string; followPath: boolean; ignoredPath?: string } {
  const raw = typeof givenPath === "string" ? givenPath.trim() : "";
  if (!raw) return { path: listPath, followPath: false };
  const base = listPath.replace(/\/+$/, "");
  const abs = raw.startsWith("/") ? raw : `/${raw}`;
  const clean = abs.split("?")[0].replace(/\/+$/, "") || "/";
  if (clean === base) return { path: listPath, followPath: false };
  // A fuller path under the key's page.
  if (clean.startsWith(`${base}/`)) return { path: abs, followPath: true };
  // A relative path ("new", no leading slash) is under the key's page.
  if (!raw.startsWith("/")) return { path: `${base}${abs}`, followPath: true };
  // "/new" with key "invoices": follow it when the app really has that page (/invoices/new).
  const under = `${base}${clean}`;
  if (knownPaths?.has(under.toLowerCase())) return { path: `${base}${abs}`, followPath: true };
  // Anything else ("/new" could also be a page of its own): open the key's page and say the path
  // was not used, so the model can call again with the full path instead of assuming.
  return { path: listPath, followPath: false, ignoredPath: abs };
}
