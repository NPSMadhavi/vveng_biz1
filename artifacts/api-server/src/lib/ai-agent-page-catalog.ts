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

/** Prompt lines for pages the built-in route list does not cover yet. */
export function extraPagePromptLines(pages: ClientPage[], knownPaths: Iterable<string>): string {
  const known = new Set(knownPaths);
  const extra = pages.filter((p) => !known.has(p.path));
  if (!extra.length) return "";
  return extra.map((p) => `  - ${p.group ? `${p.group} › ` : ""}${p.label}: ${p.path}`).join("\n");
}

export type ScreenControls = { tabs: string[]; buttons: string[] };

function controlLabels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw.slice(0, 40)) {
    const label = clean(item, 40);
    if (label) out.add(label);
  }
  return [...out].slice(0, 30);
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
