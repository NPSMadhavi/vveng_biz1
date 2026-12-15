/**
 * App addresses stay inside tool calls (navigateTo); the user hears and reads page names.
 * A reply that lists "Employees – /employees/new" or "Vendors (/vendors?vedaNew=1)" is shown as
 * "Employees" and "Vendors"; a bare address in a sentence ("I opened /assets/new") becomes the
 * page's name. Web links (https://…), dates (12/10) and "and/or" are left alone.
 * The same rule runs in the app before a reply is shown or spoken (po-app/src/lib/ai-agent-hide-paths.ts).
 */

/** An app address: "/employees/new", "/projects/organizations-sites?vedaNew=1", "/payroll/12/edit". */
const ROUTE = String.raw`\/[a-z][\w-]*(?:\/[\w:-]+)*\/?(?:\?[\w=&%-]+)?`;
/** Not part of a web link, an email, a file name or a word ("and/or", "km/h", "https://x.sg/a"). */
const STANDS_ALONE = String.raw`(?<![\w.:/@~<>\\])`;

const IN_PARENS = new RegExp(String.raw`[ \t]*\(\s*(?:at\s+|path:?\s*)?${STANDS_ALONE}${ROUTE}\s*\)`, "gi");
const AFTER_NAME = new RegExp(String.raw`(?:[ \t]+[-–—][ \t]*|[ \t]*(?:[–—:→]|->)[ \t]*)${STANDS_ALONE}${ROUTE}`, "gi");
const BARE = new RegExp(String.raw`${STANDS_ALONE}${ROUTE}`, "gi");
const FLAG = /[?&]veda[A-Z]\w*=1\b/g;

/** "/employees/new" → "Employees", "/accounting/income-expenses" → "Income Expenses". */
export function nameFromPath(path: string): string {
  const segs = String(path || "").split("?")[0].split("/")
    .filter((s) => s && !/^(?:new|edit|\d+|:\w+)$/i.test(s));
  const last = segs[segs.length - 1] || "";
  return last.split(/[-_]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ") || "that page";
}

/** True when the text still holds an app address or a ?vedaNew=1 style flag. */
export function hasAppPath(text: string): boolean {
  FLAG.lastIndex = 0;
  return new RegExp(`${STANDS_ALONE}${ROUTE}`, "i").test(String(text ?? "")) || FLAG.test(String(text ?? ""));
}

/**
 * The reply with every app address taken out. `nameOf` gives a page's name from the app's own
 * page list (the sidebar label); without it the name is made from the address.
 */
export function hideAppPaths(text: string, nameOf?: (path: string) => string | undefined): string {
  const raw = String(text ?? "");
  if (!raw.includes("/") && !raw.includes("veda")) return raw;
  const name = (p: string) => (nameOf?.(p.split("?")[0]) || "").trim() || nameFromPath(p);
  return raw
    .replace(IN_PARENS, "")
    .replace(AFTER_NAME, "")
    .replace(BARE, (p) => name(p))
    .replace(FLAG, "")
    .replace(/\(\s*\)/g, "")
    .replace(/[ \t]+([,.;!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ");
}

/** A name lookup from the page list the app sent this turn: list paths and their New forms. */
export function pageNameLookup(pages: Array<{ path: string; label: string; newPath?: string }>) {
  const byPath = new Map<string, string>();
  for (const p of pages) {
    if (p.newPath) byPath.set(p.newPath.split("?")[0], p.label);
    byPath.set(p.path, p.label);
  }
  return (path: string) => byPath.get(path.replace(/\/+$/, "") || "/");
}
