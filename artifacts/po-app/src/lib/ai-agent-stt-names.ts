export type CachedEntityKind = "employees" | "customers" | "vendors";

const _nameCache = new Map<CachedEntityKind, { names: string[]; at: number }>();
const _inflight = new Map<CachedEntityKind, Promise<string[]>>();
const CACHE_TTL_MS = 120_000;

export function inferEntityFromPath(path: string): CachedEntityKind | null {
  const p = String(path || "").toLowerCase();
  if (p.startsWith("/employees")) return "employees";
  if (p.startsWith("/customers")) return "customers";
  if (p.startsWith("/vendors")) return "vendors";
  return null;
}

export async function preloadEntityNames(entity: CachedEntityKind): Promise<string[]> {
  const cached = _nameCache.get(entity);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.names;
  }
  const existing = _inflight.get(entity);
  if (existing) return existing;

  const endpoint =
    entity === "employees" ? "/api/employees"
      : entity === "customers" ? "/api/customers"
        : "/api/vendors";

  const req = fetch(endpoint, { credentials: "include" })
    .then((r) => (r.ok ? r.json() : []))
    .then((data) => {
      const list = Array.isArray(data) ? data : Array.isArray(data?.rows) ? data.rows : [];
      const names = list
        .map((r: any) => String(r?.name || "").trim())
        .filter((n: string) => n.length >= 2);
      _nameCache.set(entity, { names, at: Date.now() });
      return names;
    })
    .catch(() => cached?.names || [])
    .finally(() => {
      _inflight.delete(entity);
    });

  _inflight.set(entity, req);
  return req;
}

function lev(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const tmp = dp[i];
      dp[i] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[i], dp[i - 1]);
      prev = tmp;
    }
  }
  return dp[a.length];
}

function sim(a: string, b: string): number {
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  const maxLen = Math.max(la.length, lb.length);
  return maxLen > 0 ? 1 - lev(la, lb) / maxLen : 0;
}

/**
 * Fuzzy-match candidate name tokens in an STT transcript against cached entity names.
 * High confidence (>= 0.80) returns corrected transcript; borderline (0.60-0.79) returns candidate for confirmation.
 */
export function correctSttNameTokens(
  transcript: string,
  entity: CachedEntityKind | null,
): { text: string; suggestion?: string; confidence: number } {
  const raw = String(transcript || "").trim();
  if (!raw || !entity) return { text: raw, confidence: 1 };
  const names = _nameCache.get(entity)?.names;
  if (!names || names.length === 0) return { text: raw, confidence: 1 };

  const cleaned = raw
    .replace(/^(?:can\s+you\s+|please\s+|see\s+|find\s+|who\s+is\s+|is\s+|edit\s+|open\s+|the\s+)+/i, "")
    .replace(/\s+(?:here|there|please)[?!.]*$/i, "")
    .replace(/[?!.]+$/g, "")
    .trim();
  if (!cleaned || cleaned.length < 3) return { text: raw, confidence: 1 };

  let bestName = "";
  let bestScore = 0;
  for (const name of names) {
    const s = sim(cleaned, name);
    if (s > bestScore) {
      bestScore = s;
      bestName = name;
    }
  }

  if (bestScore >= 0.8 && bestName.toLowerCase() !== cleaned.toLowerCase()) {
    const replaced = raw.replace(new RegExp(cleaned.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), bestName);
    return { text: replaced, suggestion: bestName, confidence: bestScore };
  }
  if (bestScore >= 0.6 && bestScore < 0.8) {
    return { text: raw, suggestion: bestName, confidence: bestScore };
  }
  return { text: raw, confidence: 1 };
}

/** Collect visible table rows & active search/filter text inside <main> for UI screen context. */
export function collectVisibleScreenContext(currentPath: string): {
  entity?: string;
  activeFilter?: string;
  /** The table's column headings, so each cell can be named ("read all the fields" on a list). */
  columns?: string[];
  visibleRows: string[];
  /** Everything else the page shows as text (cards, details, summaries, chart labels), so any page can be read. */
  visibleText?: string;
} | null {
  if (typeof document === "undefined") return null;
  const main = document.querySelector("main");
  if (!main) return null;

  const rows = Array.from(main.querySelectorAll<HTMLTableRowElement>("table tbody tr, table tfoot tr"))
    .slice(0, 50)
    .map((tr) =>
      Array.from(tr.querySelectorAll("td"))
        .map((td) => (td.innerText || "").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .slice(0, 12)
        .map((cell) => cell.slice(0, 80))
        .join(" · "),
    )
    .filter(Boolean);

  const filterEl = main.querySelector<HTMLInputElement>('input[placeholder*="Search" i], input[type="search"]');
  const activeFilter = filterEl?.value?.trim() || undefined;
  const entity = inferEntityFromPath(currentPath) || currentPath.split("?")[0].split("/").filter(Boolean)[0] || undefined;

  const columns = Array.from(main.querySelectorAll<HTMLElement>("table thead th"))
    .map((th) => (th.innerText || "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 12);

  // The page as the user reads it. A page with a table already sends its rows, so less is kept.
  const visibleText = (main.innerText || "")
    .replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim()
    .slice(0, rows.length ? 1500 : 4000);

  if (rows.length === 0 && !activeFilter && !visibleText) return null;
  return { entity, activeFilter, ...(columns.length ? { columns } : {}), visibleRows: rows, ...(visibleText ? { visibleText } : {}) };
}
