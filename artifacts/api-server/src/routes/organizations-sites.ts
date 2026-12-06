import { Router, type IRouter, type Request, type Response } from "express";
import { pool } from "@workspace/db";

const router: IRouter = Router();

function requireAuth(req: Request, res: Response): boolean {
  if (!req.session?.userId) {
    res.status(401).json({ error: "Not authenticated" });
    return false;
  }
  return true;
}

function requireCompany(req: Request, res: Response): number | null {
  const companyId = req.session?.companyId;
  if (!companyId) {
    res.status(400).json({ error: "No company selected" });
    return null;
  }
  return Number(companyId);
}

export async function ensureOrganizationsSitesSchema(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS asset_organizations (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      customer_id INTEGER,
      name TEXT NOT NULL,
      code TEXT,
      contact_email TEXT,
      contact_name TEXT,
      contact_phone TEXT,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS asset_sites (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      organization_id INTEGER NOT NULL REFERENCES asset_organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      address TEXT,
      contact_name TEXT,
      contact_phone TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS asset_site_levels (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      site_id INTEGER NOT NULL REFERENCES asset_sites(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

// ── Organizations ─────────────────────────────────────────────────────────────

router.get("/organizations", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureOrganizationsSitesSchema();
  const result = await pool.query(
    `SELECT o.id, o.name, o.code, o.customer_id AS "customerId",
            c.name AS "customerName",
            o.contact_email AS "contactEmail",
            o.contact_name AS "contactName",
            o.contact_phone AS "contactPhone",
            o.notes,
            (SELECT COUNT(*) FROM asset_sites s WHERE s.organization_id = o.id AND s.company_id = o.company_id)::int AS "siteCount",
            o.created_at AS "createdAt"
     FROM asset_organizations o
     LEFT JOIN customers c ON c.id = o.customer_id AND c.company_id = o.company_id
     WHERE o.company_id = $1
     ORDER BY o.name ASC`,
    [companyId],
  );
  res.json(result.rows);
});

router.post("/organizations", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureOrganizationsSitesSchema();
  const { name, code, customerId, contactEmail, contactName, contactPhone, notes } = req.body ?? {};
  if (!name?.trim()) {
    res.status(400).json({ error: "Name is required" });
    return;
  }

  // If a customer is linked and no name override, fill from customer
  let orgName = name.trim();
  let resolvedCustomerId: number | null = customerId ? Number(customerId) : null;
  if (resolvedCustomerId && !orgName) {
    const cust = await pool.query(
      `SELECT name FROM customers WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [resolvedCustomerId, companyId],
    );
    if (cust.rows[0]) orgName = cust.rows[0].name;
  }

  const result = await pool.query(
    `INSERT INTO asset_organizations (company_id, name, code, customer_id, contact_email, contact_name, contact_phone, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, name, code, customer_id AS "customerId", contact_email AS "contactEmail",
               contact_name AS "contactName", contact_phone AS "contactPhone", notes`,
    [companyId, orgName, code?.trim() || null, resolvedCustomerId, contactEmail?.trim() || null,
     contactName?.trim() || null, contactPhone?.trim() || null, notes?.trim() || null],
  );
  res.status(201).json(result.rows[0]);
});

router.put("/organizations/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureOrganizationsSitesSchema();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const { name, code, customerId, contactEmail, contactName, contactPhone, notes } = req.body ?? {};
  if (!name?.trim()) { res.status(400).json({ error: "Name is required" }); return; }
  const result = await pool.query(
    `UPDATE asset_organizations
     SET name = $1, code = $2, customer_id = $3, contact_email = $4,
         contact_name = $5, contact_phone = $6, notes = $7, updated_at = NOW()
     WHERE id = $8 AND company_id = $9
     RETURNING id, name, code, customer_id AS "customerId"`,
    [name.trim(), code?.trim() || null, customerId ? Number(customerId) : null,
     contactEmail?.trim() || null, contactName?.trim() || null, contactPhone?.trim() || null,
     notes?.trim() || null, id, companyId],
  );
  if (!result.rows[0]) { res.status(404).json({ error: "Organization not found" }); return; }
  res.json(result.rows[0]);
});

router.delete("/organizations/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureOrganizationsSitesSchema();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  await pool.query(`DELETE FROM asset_organizations WHERE id = $1 AND company_id = $2`, [id, companyId]);
  res.json({ ok: true });
});

// ── Sites ─────────────────────────────────────────────────────────────────────

router.get("/organizations/:orgId/sites", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureOrganizationsSitesSchema();
  const orgId = Number(req.params.orgId);
  const result = await pool.query(
    `SELECT s.id, s.name, s.address, s.contact_name AS "contactName", s.contact_phone AS "contactPhone",
            (SELECT COUNT(*) FROM asset_site_levels l WHERE l.site_id = s.id AND l.company_id = s.company_id)::int AS "levelCount",
            s.created_at AS "createdAt"
     FROM asset_sites s
     WHERE s.organization_id = $1 AND s.company_id = $2
     ORDER BY s.name ASC`,
    [orgId, companyId],
  );
  res.json(result.rows);
});

// All sites for a company (used by employee assignment)
router.get("/sites", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureOrganizationsSitesSchema();
  const { customerId } = req.query;
  let query = `
    SELECT s.id, s.name, s.address, s.contact_name AS "contactName", s.contact_phone AS "contactPhone",
           o.id AS "organizationId", o.name AS "organizationName", o.customer_id AS "customerId"
    FROM asset_sites s
    JOIN asset_organizations o ON o.id = s.organization_id AND o.company_id = s.company_id
    WHERE s.company_id = $1
  `;
  const params: any[] = [companyId];
  if (customerId) {
    query += ` AND o.customer_id = $2`;
    params.push(Number(customerId));
  }
  query += ` ORDER BY o.name ASC, s.name ASC`;
  const result = await pool.query(query, params);
  res.json(result.rows);
});

router.post("/organizations/:orgId/sites", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureOrganizationsSitesSchema();
  const orgId = Number(req.params.orgId);
  const { name, address, contactName, contactPhone } = req.body ?? {};
  if (!name?.trim()) { res.status(400).json({ error: "Name is required" }); return; }
  const result = await pool.query(
    `INSERT INTO asset_sites (company_id, organization_id, name, address, contact_name, contact_phone)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, name, address, contact_name AS "contactName", contact_phone AS "contactPhone"`,
    [companyId, orgId, name.trim(), address?.trim() || null, contactName?.trim() || null, contactPhone?.trim() || null],
  );
  res.status(201).json(result.rows[0]);
});

router.put("/organizations/:orgId/sites/:siteId", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureOrganizationsSitesSchema();
  const siteId = Number(req.params.siteId);
  const { name, address, contactName, contactPhone } = req.body ?? {};
  if (!name?.trim()) { res.status(400).json({ error: "Name is required" }); return; }
  const result = await pool.query(
    `UPDATE asset_sites
     SET name = $1, address = $2, contact_name = $3, contact_phone = $4, updated_at = NOW()
     WHERE id = $5 AND company_id = $6
     RETURNING id, name, address`,
    [name.trim(), address?.trim() || null, contactName?.trim() || null, contactPhone?.trim() || null, siteId, companyId],
  );
  if (!result.rows[0]) { res.status(404).json({ error: "Site not found" }); return; }
  res.json(result.rows[0]);
});

router.delete("/organizations/:orgId/sites/:siteId", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureOrganizationsSitesSchema();
  const siteId = Number(req.params.siteId);
  await pool.query(`DELETE FROM asset_sites WHERE id = $1 AND company_id = $2`, [siteId, companyId]);
  res.json({ ok: true });
});

// ── Levels ────────────────────────────────────────────────────────────────────

router.get("/sites/:siteId/levels", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureOrganizationsSitesSchema();
  const siteId = Number(req.params.siteId);
  const result = await pool.query(
    `SELECT id, name, created_at AS "createdAt"
     FROM asset_site_levels
     WHERE site_id = $1 AND company_id = $2
     ORDER BY name ASC`,
    [siteId, companyId],
  );
  res.json(result.rows);
});

router.post("/sites/:siteId/levels", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureOrganizationsSitesSchema();
  const siteId = Number(req.params.siteId);
  const { name } = req.body ?? {};
  if (!name?.trim()) { res.status(400).json({ error: "Name is required" }); return; }
  const result = await pool.query(
    `INSERT INTO asset_site_levels (company_id, site_id, name) VALUES ($1, $2, $3)
     RETURNING id, name`,
    [companyId, siteId, name.trim()],
  );
  res.status(201).json(result.rows[0]);
});

router.put("/sites/:siteId/levels/:levelId", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureOrganizationsSitesSchema();
  const levelId = Number(req.params.levelId);
  const { name } = req.body ?? {};
  if (!name?.trim()) { res.status(400).json({ error: "Name is required" }); return; }
  const result = await pool.query(
    `UPDATE asset_site_levels SET name = $1, updated_at = NOW()
     WHERE id = $2 AND company_id = $3
     RETURNING id, name`,
    [name.trim(), levelId, companyId],
  );
  if (!result.rows[0]) { res.status(404).json({ error: "Level not found" }); return; }
  res.json(result.rows[0]);
});

router.delete("/sites/:siteId/levels/:levelId", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureOrganizationsSitesSchema();
  const levelId = Number(req.params.levelId);
  await pool.query(`DELETE FROM asset_site_levels WHERE id = $1 AND company_id = $2`, [levelId, companyId]);
  res.json({ ok: true });
});

export default router;
