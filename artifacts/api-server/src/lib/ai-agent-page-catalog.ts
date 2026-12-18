/**
 * The page list the app sends with each chat turn (built from its sidebar, see
 * po-app/src/lib/ai-agent-page-catalog.ts). Pages added to the app later arrive here automatically,
 * so the language model can open them without a server change.
 */

/** A page as the app reports it: its path, sidebar label and section, its New form and address options. */
export interface ClientPage { path: string; label: string; group?: string; newPath?: string; flags?: string[] }

/** A router path the app has (":id" style params), with the module that guards it. */
export interface ClientRoute { path: string; module?: string }

const SAFE_PATH = /^\/[A-Za-z0-9/_-]{0,120}$/;
const SAFE_NEW_PATH = /^\/[A-Za-z0-9/_-]{0,120}(?:\?veda[A-Z]\w{0,30}=1)?$/;
const SAFE_ROUTE = /^\/[A-Za-z0-9/_:-]{0,120}$/;
const SAFE_FLAG = /^veda[A-Z]\w{0,30}$/;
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
    const newPath = String((item as any)?.newPath ?? "").trim();
    const flags = Array.isArray((item as any)?.flags)
      ? (item as any).flags.map((x: unknown) => String(x ?? "")).filter((x: string) => SAFE_FLAG.test(x)).slice(0, 6)
      : [];
    out.push({
      path,
      label,
      ...(group ? { group } : {}),
      ...(SAFE_NEW_PATH.test(newPath) ? { newPath } : {}),
      ...(flags.length ? { flags } : {}),
    });
  }
  return out;
}

/**
 * The user's sidebar, section by section, for the agent engine's context. Chat of 2026-12-11: without
 * it Veda said "I can't read the sidebar", found no "Transactions", and spent three minutes opening
 * pages to answer "what pages are there in Core Accounting?".
 */
export function sidebarPromptLine(pages: ClientPage[], maxChars = 3000): string {
  if (!pages.length) return "";
  const sections = new Map<string, string[]>();
  for (const p of pages) {
    const key = (p.group || "Other").split("/").map((s) => s.trim()).filter(Boolean).join(" › ") || "Other";
    if (!sections.has(key)) sections.set(key, []);
    sections.get(key)!.push(p.label);
  }
  const head = "Sidebar menu (section › its pages, in menu order). Answer \"what pages are in X\" or \"read the sidebar\" from this list without opening anything; \"open <section>\" opens its first page:";
  let out = head;
  for (const [section, labels] of sections) {
    const line = `\n- ${section}: ${labels.join(", ")}`;
    if (out.length + line.length > maxChars) break;
    out += line;
  }
  return out === head ? "" : out;
}

/** The router's paths as the app sent them (validated; the text never reaches a prompt unchecked). */
export function sanitizeAppRoutes(raw: unknown): ClientRoute[] {
  if (!Array.isArray(raw)) return [];
  const out: ClientRoute[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, 600)) {
    const path = String((item as any)?.path ?? "").trim().replace(/\/+$/, "") || "/";
    if (!SAFE_ROUTE.test(path) || seen.has(path)) continue;
    seen.add(path);
    const module = clean((item as any)?.module, 40);
    out.push(module ? { path, module } : { path });
  }
  return out;
}

const bare = (p: string) => (String(p || "").split("?")[0].replace(/\/+$/, "") || "/").toLowerCase();

/** The route a concrete path belongs to ("/invoices/42" -> "/invoices/:id"), or null if the app has none. */
export function matchAppRoute(path: string, routes: ClientRoute[], pages: ClientPage[] = []): ClientRoute | null {
  const segs = bare(path).split("/");
  for (const p of pages) if (bare(p.path) === bare(path) || (p.newPath && bare(p.newPath) === bare(path))) return { path: bare(path) };
  let best: ClientRoute | null = null;
  let bestStatic = -1;
  for (const r of routes) {
    const rs = r.path.toLowerCase().split("/");
    if (rs.length !== segs.length) continue;
    let statics = 0;
    let ok = true;
    for (let i = 0; i < rs.length; i++) {
      if (rs[i].startsWith(":")) { if (!segs[i]) { ok = false; break; } continue; }
      if (rs[i] !== segs[i]) { ok = false; break; }
      statics++;
    }
    if (ok && statics > bestStatic) { best = r; bestStatic = statics; }
  }
  return best;
}

/** A New-form address the app reported for one of its pages ("/invoices/new", "/customers?vedaNew=1"). */
export function findCreateForm(path: string, pages: ClientPage[]): ClientPage | null {
  const want = String(path || "").trim().toLowerCase().replace(/\/+$/, "");
  return pages.find((p) => p.newPath && (p.newPath.toLowerCase() === want || bare(p.path) === bare(want))) ?? null;
}

/**
 * Every page the user's sidebar offers, for the model: label, path, its New form and the address
 * options its page reads. The model picks a path from this list; nothing here guesses for it.
 */
export function appPagesPromptBlock(pages: ClientPage[], maxChars = 6000): string {
  if (!pages.length) return "";
  const head = "App pages (label: path [New form] {address options}). navigateTo takes one of these paths (or a record page under it, e.g. <path>/<id>); openForm takes a New form path:";
  let out = head;
  for (const p of pages) {
    const extra = [p.newPath ? ` [New: ${p.newPath}]` : "", p.flags?.length ? ` {${p.flags.map((f) => `?${f}=…`).join(" ")}}` : ""].join("");
    const line = `\n- ${p.label}: ${p.path}${extra}`;
    if (out.length + line.length > maxChars) break;
    out += line;
  }
  return out;
}

export type ScreenControls = { tabs: string[]; buttons: string[] };

function controlLabels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw.slice(0, 80)) {
    const label = clean(item, 40);
    if (label) out.add(label);
  }
  return [...out];
}

/** The tabs and buttons the panel saw on screen when the message was sent. */
export function sanitizeScreenControls(raw: unknown): ScreenControls {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { tabs: controlLabels(r.tabs), buttons: controlLabels(r.buttons) };
}

/**
 * For the model: what is on screen by name. "Open AI Assistant" on Settings is the AI Assistant tab
 * (clickUiControl), not the assistant itself.
 */
export function screenControlsPromptLine(c: ScreenControls): string {
  if (!c.tabs.length && !c.buttons.length) return "";
  return [
    c.tabs.length ? `Tabs on screen: ${c.tabs.join(" | ")}` : "",
    c.buttons.length ? `Buttons on screen: ${c.buttons.join(" | ")}` : "",
    "A name the user says that matches one of these means that tab or button (open it with clickUiControl), even when it sounds like you (\"AI Assistant\").",
  ].filter(Boolean).join("\n");
}

/** Keep the stable route list together before the changing screen. Each label
 * appears once, alongside its path and create target, in sidebar order. */
export function enginePagesPrompt(pages: ClientPage[]): string {
  if (!pages.length) return "";
  const lines = ["App pages in sidebar order by section. Read menu questions from here. For a section open its first page. navigateTo uses listed paths, openForm uses New paths. Never guess a URL."];
  let previous = "";
  for (const p of pages) {
    const group = p.group || "Other";
    if (previous !== group) lines.push("## " + group);
    previous = group;
    lines.push(p.label + ": " + p.path + (p.newPath ? " New: " + p.newPath : "") +
      (p.flags?.length ? " " + p.flags.map(flag => "?" + flag + "=?").join(" ") : ""));
  }
  const joined = lines.join("\n");
  // Keep the original maximum budget for exceptionally large catalogs.
  return joined.length <= 9000 ? joined : sidebarPromptLine(pages) + "\n" + appPagesPromptBlock(pages);
}
