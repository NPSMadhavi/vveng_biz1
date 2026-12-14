/**
 * Sandbox preview writer. Writes one draft component under po-app and never
 * touches theme files, routes, or other production pages.
 */
import { existsSync, readFileSync } from "node:fs";
import { appendFile, copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  isUiApplyToApp,
  isUiDesignRequest,
  isUiPreviewApply,
  isUiThemeRequest,
  proposeUiDesign,
  uiDraftKind,
  uiDraftTitle,
  type UiDraftKind,
} from "./ai-agent-ui-intent.js";

const DRAFT_SUFFIX = path.join("po-app", "src", "ai-agent-preview", "CurrentDraft.tsx");
const APPLY_ALLOWLIST = [
  path.join("po-app", "src", "pages", "ai-agent-generated"),
];

type Pending = { text: string; at: number };
const pending = new Map<string, Pending>();
const PENDING_MS = 30 * 60 * 1000;

export function uiSessionKey(companyId: number | string, userId: number | string): string {
  return `${companyId}:${userId}`;
}

export function rememberUiRequest(key: string, text: string): void {
  pending.set(key, { text: text.split("\n")[0].trim(), at: Date.now() });
}

export function peekUiRequest(key: string): string | null {
  const row = pending.get(key);
  if (!row) return null;
  if (Date.now() - row.at > PENDING_MS) {
    pending.delete(key);
    return null;
  }
  return row.text;
}

function apiServerRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    const pkgPath = path.join(dir, "package.json");
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { name?: string };
        if (pkg.name === "@workspace/api-server") return dir;
      } catch { /* keep walking */ }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(process.cwd());
}

export function resolvePreviewDraftPath(): string {
  const rel = path.join("src", "ai-agent-preview", "CurrentDraft.tsx");
  const seeds = [process.cwd(), path.dirname(fileURLToPath(import.meta.url)), apiServerRoot()];
  const seen = new Set<string>();
  for (const seed of seeds) {
    let dir = seed;
    for (let i = 0; i < 8; i++) {
      const candidates = [
        path.join(dir, "artifacts", "po-app", rel),
        path.join(dir, "po-app", rel),
      ];
      for (const candidate of candidates) {
        const norm = path.normalize(candidate);
        if (seen.has(norm)) continue;
        seen.add(norm);
        if (existsSync(candidate) && norm.replace(/\\/g, "/").endsWith(DRAFT_SUFFIX.replace(/\\/g, "/"))) {
          return candidate;
        }
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  throw new Error("AI assistant preview draft path is not available");
}

export function validatePreviewSource(source: string): string | null {
  const text = String(source || "");
  if (!text.includes("export default function VedaPreviewDraft")) return "missing preview component";
  if (/#[0-9a-fA-F]{3,8}\b/.test(text)) return "color literals are not allowed";
  if (/\b(?:eval|Function|process\.env|child_process|dangerouslySetInnerHTML|document\.cookie|localStorage)\b/.test(text)) {
    return "unsafe API";
  }
  if (/\bfetch\s*\(/.test(text)) return "network calls are not allowed";
  const imports = text.match(/from\s+["'][^"']+["']/g) || [];
  for (const spec of imports) {
    const mod = spec.replace(/^from\s+["']|["']$/g, "");
    if (mod === "react") continue;
    if (mod.startsWith("@/components/ui/")) continue;
    return `import not allowed: ${mod}`;
  }
  return null;
}

function cards(labels: string[]): string {
  const items = labels.map((label) => `        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">${label}</CardTitle></CardHeader>
          <CardContent className="text-2xl font-semibold">—</CardContent>
        </Card>`).join("\n");
  return `      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">\n${items}\n      </div>`;
}

function dataTable(): string {
  return `      <Card>
        <CardHeader><CardTitle className="text-base">Preview rows</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>Preview row</TableCell>
                <TableCell className="text-muted-foreground">Sample</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>`;
}

function searchField(): string {
  return `      <Input placeholder="Search" aria-label="Search" />`;
}

function formBlock(): string {
  return `      <Card>
        <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="veda-preview-name">Name</label>
            <Input id="veda-preview-name" placeholder="Name" />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="veda-preview-email">Email</label>
            <Input id="veda-preview-email" type="email" placeholder="Email" />
          </div>
          <Button type="button" variant="outline">Review</Button>
          <p className="text-xs text-muted-foreground">This preview does not save records.</p>
        </CardContent>
      </Card>`;
}

export function buildPreviewSource(request: string): string {
  const kind: UiDraftKind = uiDraftKind(request);
  const title = JSON.stringify(uiDraftTitle(request));
  const note = JSON.stringify(String(request || "").split("\n")[0].trim().slice(0, 180));
  const body = [
    kind === "search" || kind === "dashboard" ? searchField() : "",
    kind === "dashboard" || kind === "layout" ? cards(kind === "dashboard" ? ["On hand", "Reserved", "To reorder"] : ["Section", "Summary", "Notes"]) : "",
    kind === "form" ? formBlock() : dataTable(),
  ].filter(Boolean).join("\n");
  const imports = [
    kind === "form" ? `import { Button } from "@/components/ui/button";` : "",
    `import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";`,
    kind === "form" || kind === "search" || kind === "dashboard" ? `import { Input } from "@/components/ui/input";` : "",
    kind === "form" ? "" : `import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";`,
  ].filter(Boolean).join("\n");
  return `${imports}

const title = ${title};
const note = ${note};

export default function VedaPreviewDraft() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6">
      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">AI assistant preview. Live pages are unchanged.</p>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
${body}
    </div>
  );
}
`;
}

async function audit(entry: Record<string, unknown>): Promise<void> {
  const file = path.join(apiServerRoot(), "data", "veda-ui-audit.log");
  await mkdir(path.dirname(file), { recursive: true });
  await appendFile(file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`, "utf8");
}

export async function writePreviewDraft(request: string, meta: { companyId: number | string; userId: number | string }): Promise<void> {
  if (isUiThemeRequest(request)) throw new Error("theme changes are not written");
  const source = buildPreviewSource(request);
  const problem = validatePreviewSource(source);
  if (problem) throw new Error(problem);
  const draft = resolvePreviewDraftPath();
  const backup = draft.replace(/CurrentDraft\.tsx$/, "CurrentDraft.backup.tsx");
  if (existsSync(draft)) await copyFile(draft, backup);
  await writeFile(draft, source, "utf8");
  await audit({
    action: "preview_write",
    companyId: meta.companyId,
    userId: meta.userId,
    request: request.slice(0, 240),
    file: "po-app/src/ai-agent-preview/CurrentDraft.tsx",
  });
}

const INSPECT_ALLOW_PREFIXES = [
  path.join("po-app", "src", "pages"),
  path.join("po-app", "src", "components"),
  path.join("po-app", "src", "ai-agent-preview"),
];

/** Read an allowlisted frontend source file for sandbox inspect (never theme tokens). */
export function inspectAllowlistedUiFile(relPath: string): { ok: boolean; path?: string; content?: string; error?: string } {
  const cleaned = String(relPath || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (!cleaned || cleaned.includes("..") || /theme|globals\.css|index\.css/i.test(cleaned)) {
    return { ok: false, error: "path not allowlisted" };
  }
  let poAppRoot: string;
  try {
    const draft = resolvePreviewDraftPath();
    poAppRoot = path.dirname(path.resolve(path.dirname(draft), "..")); // .../po-app
  } catch {
    return { ok: false, error: "po-app path unavailable" };
  }
  const abs = path.normalize(path.join(poAppRoot, cleaned.startsWith("src/") ? cleaned : path.join("src", cleaned)));
  const norm = abs.replace(/\\/g, "/");
  if (!INSPECT_ALLOW_PREFIXES.some((p) => norm.includes(p.replace(/\\/g, "/")))) {
    return { ok: false, error: "path not allowlisted" };
  }
  if (!existsSync(abs)) return { ok: false, error: "file not found" };
  const content = readFileSync(abs, "utf8");
  if (/--primary|brand.?color|theme/i.test(content) && /color/i.test(cleaned)) {
    return { ok: false, error: "theme/color files are not editable by the AI assistant" };
  }
  return { ok: true, path: abs, content: content.slice(0, 20_000) };
}

function resolveGeneratedPagePath(slug: string): string {
  const safe = String(slug || "draft").replace(/[^a-z0-9-]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "draft";
  const draft = resolvePreviewDraftPath();
  const poAppSrc = path.resolve(path.dirname(draft), "..");
  const outDir = path.join(poAppSrc, "pages", "ai-agent-generated");
  const outFile = path.join(outDir, `${safe}.tsx`);
  const norm = outFile.replace(/\\/g, "/");
  if (!APPLY_ALLOWLIST.some((a) => norm.includes(a.replace(/\\/g, "/")))) {
    throw new Error("apply path not allowlisted");
  }
  return outFile;
}

/** Copy current preview draft into allowlisted pages/ai-agent-generated (never theme files). */
export async function applyPreviewToApp(meta: {
  companyId: number | string;
  userId: number | string;
  slug?: string;
}): Promise<{ path: string }> {
  const draft = resolvePreviewDraftPath();
  if (!existsSync(draft)) throw new Error("no preview draft");
  const source = readFileSync(draft, "utf8");
  const problem = validatePreviewSource(source);
  if (problem) throw new Error(problem);
  const target = resolveGeneratedPagePath(meta.slug || "current-draft");
  await mkdir(path.dirname(target), { recursive: true });
  if (existsSync(target)) await copyFile(target, `${target}.backup`);
  // Keep preview component name unique for the applied page.
  const applied = source.replace(
    /export default function VedaPreviewDraft/,
    "export default function VedaGeneratedPage",
  );
  await writeFile(target, applied, "utf8");
  await audit({
    action: "preview_apply_to_app",
    companyId: meta.companyId,
    userId: meta.userId,
    file: target.replace(/\\/g, "/").split("/po-app/").pop() || target,
  });
  return { path: target };
}

export async function handleUiDesignTurn(input: {
  text: string;
  companyId: number | string;
  userId: number | string;
}): Promise<{ handled: boolean; spoken: string; navigatePath?: string }> {
  const key = uiSessionKey(input.companyId, input.userId);
  const text = String(input.text || "");
  if (isUiApplyToApp(text)) {
    try {
      const applied = await applyPreviewToApp({ companyId: input.companyId, userId: input.userId });
      return {
        handled: true,
        spoken: `Applied the preview to ${applied.path.split(/[/\\]/).slice(-2).join("/")}. Theme colors were not changed. Reload to review the generated page file.`,
      };
    } catch (err) {
      await audit({
        action: "preview_apply_failed",
        companyId: input.companyId,
        userId: input.userId,
        error: err instanceof Error ? err.message : "apply failed",
      });
      return { handled: true, spoken: "I couldn't apply the preview. Open a preview first, then say apply to app." };
    }
  }
  if (isUiPreviewApply(text)) {
    const request = peekUiRequest(key);
    if (!request) return { handled: false, spoken: "" };
    try {
      await writePreviewDraft(request, { companyId: input.companyId, userId: input.userId });
      pending.delete(key);
      return {
        handled: true,
        spoken: "Preview is open. Theme colors were not changed, and the live pages were not changed. Say apply to app when you want it copied into the generated pages folder.",
        navigatePath: "/ai-agent-preview",
      };
    } catch (err) {
      await audit({
        action: "preview_write_failed",
        companyId: input.companyId,
        userId: input.userId,
        error: err instanceof Error ? err.message : "write failed",
      });
      return { handled: true, spoken: "I couldn't build that preview. Please say the page request again." };
    }
  }
  if (!isUiDesignRequest(text)) return { handled: false, spoken: "" };
  const proposal = proposeUiDesign(text);
  if (proposal.store && !isUiThemeRequest(text)) rememberUiRequest(key, text);
  await audit({
    action: proposal.store ? "preview_proposed" : "theme_refused",
    companyId: input.companyId,
    userId: input.userId,
    request: text.split("\n")[0].slice(0, 240),
  });
  return { handled: true, spoken: proposal.spoken };
}
