/**
 * Veda tools for Projects > Organizations & Sites (organizations, their sites, and site levels).
 *
 * Same rules as the page's own routes (routes/organizations-sites.ts): every query is scoped to
 * the signed-in user's company. Updates change only the fields the user asked to change; the
 * page's PUT routes replace every column, so here the current row is read first and merged.
 * Access is checked before these run (agent-rbac: module "projects", view to read, edit to change).
 * Delete is not offered: the bin icon on the page stays the only way to delete.
 */

import { pool } from "@workspace/db";
import { ensureOrganizationsSitesSchema } from "../routes/organizations-sites.js";
import { openRecordPath, resolveTransactionMode } from "./ai-agent-entity-registry.js";
export { ORGANIZATION_TOOLS, isOrganizationTool } from "./ai-agent-organization-catalog.js";

type Query = (text: string, params: unknown[]) => Promise<{ rows: any[] }>;

export function organizationView(id: unknown, name: string) {
  const key = Number(id);
  if (!Number.isSafeInteger(key) || key <= 0) return null;
  const path = openRecordPath("projects", key, resolveTransactionMode());
  return path ? { _navigate: true, path, prefill: null, reason: `Opening ${name}` } : null;
}

/** Text field from the model: undefined = keep what is there; "" = clear it (only where clearing is allowed). */
function given(args: Record<string, any>, key: string): string | undefined {
  if (!(key in args) || args[key] === null || args[key] === undefined) return undefined;
  return String(args[key]).trim();
}

function idArg(args: Record<string, any>, key: string): number | null {
  const n = Number(args[key]);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Runs one organization tool for the signed-in user's company. `query` is injectable for tests. */
export async function runOrganizationTool(
  name: string,
  args: Record<string, any>,
  companyId: number,
  query: Query = (text, params) => pool.query(text, params as any[]),
  ensureSchema: () => Promise<void> = ensureOrganizationsSitesSchema,
): Promise<any> {
  if (!companyId) return { error: "No company selected." };
  await ensureSchema();
  args = args || {};

  switch (name) {
    case "openOrganization": {
      const id = idArg(args, "id");
      const wanted = organizationNameFromSpeech(given(args, "name") || "");
      if (!id && !wanted) return { error: "Say which organization to open (its name)." };
      const { rows } = await query(
        id ? "SELECT id, name FROM asset_organizations WHERE company_id = $1 AND id = $2"
           : "SELECT id, name FROM asset_organizations WHERE company_id = $1 ORDER BY name ASC LIMIT 500",
        id ? [companyId, id] : [companyId],
      );
      const hit = id ? rows.find((r: any) => Number(r.id) === id) : pickOrganization(rows, wanted);
      if (!hit || Array.isArray(hit)) {
        if (Array.isArray(hit)) return { ambiguous: true, matches: hit.map((r: any) => r.name), note: "Several organizations match: ask the user which one." };
        return {
          notFound: true,
          error: `I couldn't find an organization named ${wanted || id}.`,
          note: "Tell the user exactly that and ask whether they want to create one. Do not open a New Organization form unless they say yes.",
        };
      }
      return {
        ...organizationView(hit.id, hit.name),
        organization: { id: hit.id, name: hit.name },
      };
    }

    case "findOrganizations": {
      const q = given(args, "query") || "";
      const numeric = /^(?:(?:id\s*[:#]?|#)\s*)?(\d+)$/i.exec(q);
      const id = Number(args.id ?? numeric?.[1]);
      const params: unknown[] = [companyId];
      let where = "o.company_id = $1";
      if (args.id != null || numeric) {
        if (!Number.isSafeInteger(id) || id < 1) return { error: "Use a positive organization ID." };
        params.push(id);
        where += " AND o.id = $2";
      } else if (q) {
        params.push(`%${q}%`);
        where += ` AND (o.name ILIKE $2 OR o.code ILIKE $2 OR o.contact_name ILIKE $2 OR o.contact_email ILIKE $2)`;
      }
      const { rows } = await query(
        `SELECT o.id, o.name, o.code, c.name AS "customerName",
                o.contact_name AS "contactName", o.contact_email AS "contactEmail",
                o.contact_phone AS "contactPhone", o.notes,
                (SELECT COUNT(*) FROM asset_sites s WHERE s.organization_id = o.id AND s.company_id = o.company_id)::int AS "siteCount"
         FROM asset_organizations o
         LEFT JOIN customers c ON c.id = o.customer_id AND c.company_id = o.company_id
         WHERE ${where}
         ORDER BY o.name ASC
         LIMIT 25`,
        params,
      );
      if (rows.length) return rows;
      if (args.id != null || numeric) return { notFound: true, message: `No organization with ID ${id} in this company.` };
      return { message: q ? `No organization matches "${q}".` : "There are no organizations yet." };
    }

    case "listOrganizationSites": {
      const orgId = idArg(args, "organizationId");
      if (!orgId) return { error: "organizationId must be an organization id from findOrganizations." };
      const { rows } = await query(
        `SELECT s.id, s.name, s.address, s.contact_name AS "contactName", s.contact_phone AS "contactPhone",
                (SELECT COUNT(*) FROM asset_site_levels l WHERE l.site_id = s.id AND l.company_id = s.company_id)::int AS "levelCount"
         FROM asset_sites s
         WHERE s.organization_id = $1 AND s.company_id = $2
         ORDER BY s.name ASC`,
        [orgId, companyId],
      );
      return rows.length ? rows : { message: "This organization has no sites." };
    }

    case "listSiteLevels": {
      const siteId = idArg(args, "siteId");
      if (!siteId) return { error: "siteId must be a site id from listOrganizationSites." };
      const { rows } = await query(
        `SELECT id, name FROM asset_site_levels WHERE site_id = $1 AND company_id = $2 ORDER BY name ASC`,
        [siteId, companyId],
      );
      return rows.length ? rows : { message: "This site has no levels." };
    }

    case "updateOrganization": {
      const id = idArg(args, "id");
      if (!id) return { error: "id must be an organization id from findOrganizations." };
      const { rows: found } = await query(
        `SELECT id, name, code, customer_id, contact_email, contact_name, contact_phone, notes
         FROM asset_organizations WHERE id = $1 AND company_id = $2`,
        [id, companyId],
      );
      const cur = found[0];
      if (!cur) return { error: "Organization not found." };
      const name = given(args, "name") ?? cur.name;
      if (!name) return { error: "The name cannot be empty." };
      if (typeof args.expectedName === "string") {
        const { rows } = await query(
          `UPDATE asset_organizations SET name = $1, updated_at = NOW()
           WHERE id = $2 AND company_id = $3 AND lower(name) = lower($4)
           RETURNING id, name, code`,
          [name, id, companyId, args.expectedName],
        );
        if (!rows[0]) return { error: "Organization changed since confirmation." };
        return { updated: true, previousName: cur.name, organization: rows[0] };
      }
      const pick = (key: string, col: string) => {
        const v = given(args, key);
        return v === undefined ? cur[col] : (v || null);
      };
      const { rows } = await query(
        `UPDATE asset_organizations
         SET name = $1, code = $2, contact_email = $3, contact_name = $4, contact_phone = $5, notes = $6, updated_at = NOW()
         WHERE id = $7 AND company_id = $8
         RETURNING id, name, code, contact_name AS "contactName", contact_email AS "contactEmail",
                   contact_phone AS "contactPhone", notes`,
        [name, pick("code", "code"), pick("contactEmail", "contact_email"), pick("contactName", "contact_name"),
         pick("contactPhone", "contact_phone"), pick("notes", "notes"), id, companyId],
      );
      if (!rows[0]) return { error: "Organization not found." };
      return { updated: true, previousName: cur.name, organization: rows[0] };
    }

    case "updateSite": {
      const siteId = idArg(args, "siteId");
      if (!siteId) return { error: "siteId must be a site id from listOrganizationSites." };
      const { rows: found } = await query(
        `SELECT id, name, address, contact_name, contact_phone FROM asset_sites WHERE id = $1 AND company_id = $2`,
        [siteId, companyId],
      );
      const cur = found[0];
      if (!cur) return { error: "Site not found." };
      const name = given(args, "name") ?? cur.name;
      if (!name) return { error: "The name cannot be empty." };
      const pick = (key: string, col: string) => {
        const v = given(args, key);
        return v === undefined ? cur[col] : (v || null);
      };
      const { rows } = await query(
        `UPDATE asset_sites SET name = $1, address = $2, contact_name = $3, contact_phone = $4, updated_at = NOW()
         WHERE id = $5 AND company_id = $6
         RETURNING id, name, address, contact_name AS "contactName", contact_phone AS "contactPhone"`,
        [name, pick("address", "address"), pick("contactName", "contact_name"), pick("contactPhone", "contact_phone"), siteId, companyId],
      );
      if (!rows[0]) return { error: "Site not found." };
      return { updated: true, previousName: cur.name, site: rows[0] };
    }

    case "updateSiteLevel": {
      const levelId = idArg(args, "levelId");
      if (!levelId) return { error: "levelId must be a level id from listSiteLevels." };
      const name = given(args, "name");
      if (!name) return { error: "The new name cannot be empty." };
      const { rows: found } = await query(
        `SELECT name FROM asset_site_levels WHERE id = $1 AND company_id = $2`,
        [levelId, companyId],
      );
      if (!found[0]) return { error: "Level not found." };
      const { rows } = await query(
        `UPDATE asset_site_levels SET name = $1, updated_at = NOW() WHERE id = $2 AND company_id = $3 RETURNING id, name`,
        [name, levelId, companyId],
      );
      if (!rows[0]) return { error: "Level not found." };
      return { updated: true, previousName: found[0].name, level: rows[0] };
    }

    default:
      return { error: `Unknown organization tool: ${name}` };
  }
}

const ORG_WORD = /^(?:org|orgs|organi[sz]ations?|organi[sz]ation|orgaization|orgnization|organzation|oraganization|organisaton)$/i;
const FILLER = /^(?:open|show|the|a|an|go|to|named|called|please|uh|um|record|page|company|project|projects)$/i;

/** "open prem orgaization" -> "prem": the name without the word organization (as misheard) or fillers. */
export function organizationNameFromSpeech(raw: string): string {
  return String(raw || "").replace(/[.,!?"']/g, " ").split(/\s+/)
    .filter((w) => w && !ORG_WORD.test(w) && !FILLER.test(w) && !(w.length >= 7 && /^or[a-z]*a[a-z]*n/i.test(w) && /i[sz]?at|zat|tion|aiz/i.test(w)))
    .join(" ").trim();
}

function closeness(a: string, b: string): number {
  a = a.toLowerCase(); b = b.toLowerCase();
  if (!a || !b) return 0;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    // Two letters swapped ("premeir") is one slip, not two.
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length);
}

/**
 * The organization a spoken name means: exact name, then a name that contains it ("Prem" ->
 * "Prem Industries"), then a close spelling (speech errors). Several equally good: the list.
 */
export function pickOrganization<T extends { name: string }>(rows: T[], wanted: string): T | T[] | null {
  const w = wanted.trim().toLowerCase();
  if (!w) return null;
  const exact = rows.filter((r) => r.name.trim().toLowerCase() === w);
  if (exact.length) return exact.length === 1 ? exact[0] : exact;
  const word = new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
  const contains = rows.filter((r) => word.test(r.name));
  if (contains.length) return contains.length === 1 ? contains[0] : contains;
  const scored = rows.map((r) => ({ r, s: Math.max(closeness(r.name, w), ...r.name.split(/\s+/).map((part) => closeness(part, w))) }))
    .filter((x) => x.s >= 0.75).sort((a, b) => b.s - a.s);
  if (!scored.length) return null;
  const top = scored.filter((x) => x.s === scored[0].s).map((x) => x.r);
  return top.length === 1 ? top[0] : top;
}
