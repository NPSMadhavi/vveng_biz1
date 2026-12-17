// Veda's page catalog, built from the app's own source so that pages added later are known to
// Veda without anyone editing her code. It reads:
//   src/components/layout/shell.tsx: the sidebar (menu groups, sub-branches, page labels)
//   src/App.tsx: every <Route path=...> (pages not in the sidebar, "/new" forms, modules)
// The Vite plugin serves the result as `virtual:ai-agent-page-catalog` and rebuilds it when either
// file changes.
import fs from "node:fs";
import path from "node:path";

/** Index just after the tag that starts at `start` ("<Name ...>"), skipping {...} and quotes. */
function tagEnd(src, start) {
  let depth = 0;
  let quote = "";
  for (let i = start + 1; i < src.length; i++) {
    const c = src[i];
    if (quote) { if (c === quote && src[i - 1] !== "\\") quote = ""; continue; }
    if (c === '"' || c === "'" || c === "`") { if (depth > 0 || c === '"') quote = c; continue; }
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return i + 1;
  }
  return src.length;
}

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|\\{\\s*"([^"]*)"\\s*\\})`));
  return m ? (m[1] ?? m[2]) : undefined;
}

/** Ranges of `{false && ...(...)}` blocks: sidebar entries the app hides on purpose. */
function hiddenRanges(src) {
  const out = [];
  const re = /\{\s*false\s*&&/g;
  let m;
  while ((m = re.exec(src))) {
    // The bracket that holds the JSX: `&& (` followed by a tag, not `hasModuleAccess(`.
    const jsx = /&&\s*\(\s*</g;
    jsx.lastIndex = m.index;
    const j = jsx.exec(src);
    if (!j) break;
    const open = src.indexOf("(", j.index);
    let depth = 0;
    let end = open;
    for (; end < src.length; end++) {
      if (src[end] === "(") depth++;
      else if (src[end] === ")" && --depth === 0) break;
    }
    out.push([m.index, end]);
  }
  return out;
}

function cleanLabel(s) {
  return String(s || "")
    .replace(/\{[^{}]*\}/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&apos;|&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseSidebar(src) {
  const start = src.indexOf("const navItems");
  const body = start >= 0 ? src.slice(start) : src;
  const hidden = hiddenRanges(body);
  const isHidden = (i) => hidden.some(([a, b]) => i >= a && i <= b);
  const groups = [];
  const pages = [];
  const stack = []; // { kind: "group" | "branch", id?, label }
  const re = /<(\/?)(NavGroup|TxnBranch|NavItem|span)\b/g;
  let m;
  while ((m = re.exec(body))) {
    const [, closing, name] = m;
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].name === name) { stack.length = i; break; }
      }
      continue;
    }
    if (name === "span" && closing) continue;
    const end = tagEnd(body, m.index);
    const tag = body.slice(m.index, end);
    const selfClosing = /\/>$/.test(tag);
    // A small upper-case heading inside a branch ("Vendors", "Customer" under Man power supply):
    // the pages after it belong to it, so two pages both called "Quotation" can be told apart.
    if (name === "span") {
      const branchNow = [...stack].reverse().find((s) => s.name === "TxnBranch");
      if (branchNow && /\buppercase\b/.test(attr(tag, "className") || "") && !selfClosing) {
        const close = body.indexOf("</span>", end);
        const text = cleanLabel(body.slice(end, close < 0 ? end : close));
        if (text) branchNow.sub = text;
      }
      continue;
    }
    if (name === "NavGroup") {
      const g = { name, id: attr(tag, "id"), label: attr(tag, "label"), hidden: isHidden(m.index) };
      if (!selfClosing) stack.push(g);
      if (g.id && !groups.some((x) => x.id === g.id)) groups.push({ id: g.id, label: g.label || g.id, hidden: g.hidden });
      continue;
    }
    if (name === "TxnBranch") {
      if (!selfClosing) stack.push({ name, label: attr(tag, "label"), hidden: isHidden(m.index) });
      continue;
    }
    // NavItem
    const href = attr(tag, "href");
    let label = "";
    if (!selfClosing) {
      const close = body.indexOf("</NavItem>", end);
      label = cleanLabel(body.slice(end, close < 0 ? end : close));
      re.lastIndex = close < 0 ? end : close + "</NavItem>".length;
    }
    if (!href || !label) continue;
    const group = [...stack].reverse().find((s) => s.name === "NavGroup");
    const branch = [...stack].reverse().find((s) => s.name === "TxnBranch");
    const hiddenItem = isHidden(m.index) || stack.some((s) => s.hidden);
    pages.push({
      path: href,
      label,
      groupId: group?.id || null,
      groupLabel: group?.label || null,
      branch: [branch?.label, branch?.sub].filter(Boolean).join(" / ") || null,
      hidden: hiddenItem,
    });
  }
  return { groups, pages };
}

export function parseRoutes(src) {
  const out = [];
  const re = /<Route\s+path="([^"]+)"([^\n]*)/g;
  let m;
  while ((m = re.exec(src))) {
    const p = m[1].replace(/\/+$/, "") || "/";
    if (out.some((r) => r.path === p)) continue;
    const mod = m[2].match(/module="([^"]+)"/);
    const comp = m[2].match(/component=\{(\w+)\}/);
    out.push({ path: p, module: mod ? mod[1] : null, component: comp ? comp[1] : null });
  }
  return out;
}

/** Component name -> its source file ("@/pages/customers" -> "src/pages/customers"), from App.tsx imports. */
export function parseComponentFiles(src) {
  const out = new Map();
  const re = /(?:import\s+(\w+)\s+from\s+"@\/([^"]+)"|const\s+(\w+)\s*=\s*lazy\(\s*\(\)\s*=>\s*import\(\s*"@\/([^"]+)"\s*\))/g;
  let m;
  while ((m = re.exec(src))) out.set(m[1] || m[3], `src/${m[2] || m[4]}`);
  return out;
}

/**
 * The address flags a page's own code reads (`params.get("vedaNew")`): what the assistant can ask the
 * page for by URL. Read from each page's source, so a page that adds one is known without a list.
 */
export function pageFlags(source) {
  return [...new Set([...String(source || "").matchAll(/\.get\(\s*["'](veda[A-Z]\w*)["']\s*\)/g)].map((x) => x[1]))];
}

export function buildPageCatalog(root) {
  const read = (rel) => { try { return fs.readFileSync(path.join(root, rel), "utf8"); } catch { return ""; } };
  const { groups, pages } = parseSidebar(read("src/components/layout/shell.tsx"));
  const app = read("src/App.tsx");
  const files = parseComponentFiles(app);
  const sourceOf = (rel) => {
    for (const ext of [".tsx", ".ts", "/index.tsx", "/index.ts"]) {
      const text = read(rel + ext);
      if (text) return text;
    }
    return "";
  };
  const routes = parseRoutes(app).map(({ component, ...r }) => {
    const file = component ? files.get(component) : null;
    const flags = file ? pageFlags(sourceOf(file)) : [];
    return flags.length ? { ...r, flags } : r;
  });
  return { groups, pages, routes };
}

const VIRTUAL_ID = "virtual:ai-agent-page-catalog";
const RESOLVED_ID = "\0" + VIRTUAL_ID;

/** Vite plugin: `import catalog from "virtual:ai-agent-page-catalog"`. */
export function vedaPageCatalog(root) {
  const watched = ["src/components/layout/shell.tsx", "src/App.tsx"].map((f) => path.join(root, f));
  return {
    name: "veda-page-catalog",
    enforce: "pre",
    resolveId(id) { return id === VIRTUAL_ID ? RESOLVED_ID : null; },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      for (const f of watched) this.addWatchFile(f);
      return `export default ${JSON.stringify(buildPageCatalog(root))};`;
    },
    handleHotUpdate(ctx) {
      if (!watched.some((f) => path.resolve(f) === path.resolve(ctx.file))) return;
      const mod = ctx.server.moduleGraph.getModuleById(RESOLVED_ID);
      if (mod) ctx.server.moduleGraph.invalidateModule(mod);
    },
  };
}
