/**
 * The page list the app sends with each chat turn (built from its sidebar, see
 * po-app/src/lib/ai-agent-page-catalog.ts). Pages added to the app later arrive here automatically,
 * so the language model can open them without a server change.
 */

export interface ClientPage { path: string; label: string; group?: string }

const SAFE_PATH = /^\/[A-Za-z0-9/_-]{0,120}$/;
const clean = (s: unknown, max: number) =>
  String(s ?? "").replace(/[\r\n\t`"<>{}]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** Keep only well-formed entries: a plain app path and a short label (the text goes into a prompt). */
export function sanitizePageCatalog(raw: unknown): ClientPage[] {
  if (!Array.isArray(raw)) return [];
  const out: ClientPage[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, 300)) {
    const path = String((item as any)?.path ?? "").trim();
    const label = clean((item as any)?.label, 60);
    if (!SAFE_PATH.test(path) || !label || seen.has(path)) continue;
    seen.add(path);
    const group = clean((item as any)?.group, 60);
    out.push(group ? { path, label, group } : { path, label });
  }
  return out;
}

/** Prompt lines for pages the built-in route list does not cover yet. */
export function extraPagePromptLines(pages: ClientPage[], knownPaths: Iterable<string>): string {
  const known = new Set(knownPaths);
  const extra = pages.filter((p) => !known.has(p.path));
  if (!extra.length) return "";
  return extra.map((p) => `  - ${p.group ? `${p.group} › ` : ""}${p.label}: ${p.path}`).join("\n");
}
