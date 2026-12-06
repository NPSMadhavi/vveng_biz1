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

export async function ensureWorksitesSchema(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS worksites (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      customer_id INTEGER,
      name TEXT NOT NULL,
      address TEXT,
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      radius INTEGER NOT NULL DEFAULT 100,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS worksite_id INTEGER`).catch(() => undefined);
  await pool.query(`ALTER TABLE employees ADD COLUMN IF NOT EXISTS supervisor_id INTEGER`).catch(() => undefined);
  await pool.query(`ALTER TABLE employees ADD COLUMN IF NOT EXISTS worksite_id INTEGER`).catch(() => undefined);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS employee_customer_assignments (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      employee_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      supervisor_id INTEGER,
      worksite_id INTEGER,
      site_location TEXT,
      from_date DATE NOT NULL,
      to_date DATE NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      closed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `).catch(() => undefined);
}

router.get("/worksites", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureWorksitesSchema();
  const result = await pool.query(
    `SELECT id, company_id AS "companyId", customer_id AS "customerId", name, address, latitude, longitude, radius, is_active AS "isActive", created_at AS "createdAt", updated_at AS "updatedAt"
     FROM worksites WHERE company_id = $1 ORDER BY id DESC`,
    [companyId],
  );
  res.json(result.rows.map((row: any) => ({
    ...row,
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    radius: row.radius == null ? 100 : Number(row.radius),
  })));
});

router.get("/supervisors/worksites", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureWorksitesSchema();
  const result = await pool.query(
    `SELECT
       cs.id AS "supervisorId",
       cs.name AS "supervisorName",
       cs.mobile AS "supervisorMobile",
       cs.email AS "supervisorEmail",
       cs.customer_id AS "customerId",
       COALESCE(w.id, cs.worksite_id) AS "worksiteId",
       COALESCE(NULLIF(w.name, ''), NULLIF(cs.worksite, ''), '') AS "worksiteName",
       w.address AS "siteAddress",
       w.latitude,
       w.longitude,
       COALESCE(w.radius, 100) AS radius
     FROM customer_supervisors cs
     LEFT JOIN worksites w ON w.id = cs.worksite_id AND w.company_id = cs.company_id
     WHERE cs.company_id = $1
     ORDER BY cs.name ASC`,
    [companyId],
  );
  res.json(result.rows.map((row: any) => ({
    ...row,
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    radius: row.radius == null ? 100 : Number(row.radius),
  })));
});

router.get("/worksites/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureWorksitesSchema();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const result = await pool.query(
    `SELECT id, company_id AS "companyId", customer_id AS "customerId", name, address, latitude, longitude, radius, is_active AS "isActive", created_at AS "createdAt", updated_at AS "updatedAt"
     FROM worksites WHERE id = $1 AND company_id = $2 LIMIT 1`,
    [id, companyId],
  );
  if (!result.rows[0]) { res.status(404).json({ error: "Worksite not found" }); return; }
  res.json(result.rows[0]);
});

router.put("/worksites/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureWorksitesSchema();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const { name, address, latitude, longitude, radius, isActive } = req.body || {};
  const result = await pool.query(
    `UPDATE worksites
     SET name = COALESCE($1, name),
         address = COALESCE($2, address),
         latitude = COALESCE($3, latitude),
         longitude = COALESCE($4, longitude),
         radius = COALESCE($5, radius),
         is_active = COALESCE($6, is_active),
         updated_at = NOW()
     WHERE id = $7 AND company_id = $8
     RETURNING id, company_id AS "companyId", customer_id AS "customerId", name, address, latitude, longitude, radius, is_active AS "isActive"`,
    [name ?? null, address ?? null, latitude ?? null, longitude ?? null, radius ?? null, isActive ?? null, id, companyId],
  );
  if (!result.rows[0]) { res.status(404).json({ error: "Worksite not found" }); return; }
  res.json(result.rows[0]);
});

router.get("/supervisors/:supervisorId/worksite", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureWorksitesSchema();
  const supervisorId = Number(req.params.supervisorId);
  if (!Number.isInteger(supervisorId)) { res.status(400).json({ error: "Invalid supervisor ID" }); return; }
  const result = await pool.query(
    `SELECT cs.id AS "supervisorId", cs.name AS "supervisorName", cs.worksite_id AS "worksiteId",
            COALESCE(w.name, cs.worksite, '') AS name, w.address, w.latitude, w.longitude, COALESCE(w.radius, 100) AS radius
     FROM customer_supervisors cs
     LEFT JOIN worksites w ON w.id = cs.worksite_id AND w.company_id = cs.company_id
     WHERE cs.id = $1 AND cs.company_id = $2 LIMIT 1`,
    [supervisorId, companyId],
  );
  if (!result.rows[0]) { res.status(404).json({ error: "Supervisor not found" }); return; }
  res.json(result.rows[0]);
});

router.put("/supervisors/:supervisorId/worksite", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureWorksitesSchema();
  const supervisorId = Number(req.params.supervisorId);
  if (!Number.isInteger(supervisorId)) { res.status(400).json({ error: "Invalid supervisor ID" }); return; }

  const { name, address, latitude, longitude, radius } = req.body || {};
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const supRes = await client.query(
      `SELECT id, customer_id, worksite_id FROM customer_supervisors WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [supervisorId, companyId],
    );
    if (!supRes.rows[0]) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Supervisor not found" });
      return;
    }
    const sup = supRes.rows[0];
    let worksiteId = sup.worksite_id ? Number(sup.worksite_id) : null;
    if (worksiteId) {
      await client.query(
        `UPDATE worksites SET name = COALESCE($1, name), address = $2, latitude = $3, longitude = $4, radius = COALESCE($5, radius), updated_at = NOW()
         WHERE id = $6 AND company_id = $7`,
        [name || null, address || null, latitude ?? null, longitude ?? null, radius ?? 100, worksiteId, companyId],
      );
    } else {
      const ins = await client.query(
        `INSERT INTO worksites (company_id, customer_id, name, address, latitude, longitude, radius)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [companyId, sup.customer_id, name || address || "Worksite", address || null, latitude ?? null, longitude ?? null, radius ?? 100],
      );
      worksiteId = Number(ins.rows[0].id);
    }
    await client.query(
      `UPDATE customer_supervisors SET worksite = COALESCE($1, worksite), worksite_id = $2 WHERE id = $3 AND company_id = $4`,
      [name || null, worksiteId, supervisorId, companyId],
    );
    await client.query("COMMIT");
    res.json({ ok: true, supervisorId, worksiteId });
  } catch (err: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(500).json({ error: err?.message || "Failed to update supervisor worksite" });
  } finally {
    client.release();
  }
});

router.post("/employees/:id/assign-supervisor", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureWorksitesSchema();
  const employeeId = Number(req.params.id);
  const supervisorId = req.body?.supervisorId ? Number(req.body.supervisorId) : null;
  if (!Number.isInteger(employeeId)) { res.status(400).json({ error: "Invalid employee ID" }); return; }

  let worksiteId: number | null = null;
  if (supervisorId) {
    const supRes = await pool.query(
      `SELECT worksite_id FROM customer_supervisors WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [supervisorId, companyId],
    );
    if (!supRes.rows[0]) { res.status(404).json({ error: "Supervisor not found" }); return; }
    worksiteId = supRes.rows[0].worksite_id ? Number(supRes.rows[0].worksite_id) : null;
  }

  await pool.query(
    `UPDATE employees SET supervisor_id = $1, worksite_id = $2 WHERE id = $3 AND company_id = $4`,
    [supervisorId, worksiteId, employeeId, companyId],
  );
  res.json({ ok: true, employeeId, supervisorId, worksiteId });
});

router.get("/employees/:id/worksite", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  await ensureWorksitesSchema();
  const employeeId = Number(req.params.id);
  if (!Number.isInteger(employeeId)) { res.status(400).json({ error: "Invalid employee ID" }); return; }
  const result = await pool.query(
    `SELECT e.id AS "employeeId", e.supervisor_id AS "supervisorId", cs.name AS "supervisorName",
            COALESCE(w.id, cs.worksite_id, e.worksite_id) AS "worksiteId",
            COALESCE(w.name, cs.worksite, '') AS "worksiteName",
            w.address AS "siteAddress", w.latitude, w.longitude, COALESCE(w.radius, 100) AS radius
     FROM employees e
     LEFT JOIN customer_supervisors cs ON cs.id = e.supervisor_id AND cs.company_id = e.company_id
     LEFT JOIN worksites w ON w.id = COALESCE(cs.worksite_id, e.worksite_id) AND w.company_id = e.company_id
     WHERE e.id = $1 AND e.company_id = $2 LIMIT 1`,
    [employeeId, companyId],
  );
  if (!result.rows[0]) { res.status(404).json({ error: "Employee not found" }); return; }
  res.json(result.rows[0]);
});

router.get("/employees/:id/customer-assignments", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  await ensureWorksitesSchema();
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  const employeeId = Number(req.params.id);
  const result = await pool.query(
    `SELECT a.id, a.employee_id AS "employeeId", a.customer_id AS "customerId",
            c.name AS "customerName", a.supervisor_id AS "supervisorId",
            cs.name AS "supervisorName", a.worksite_id AS "worksiteId",
            COALESCE(w.name, cs.worksite, '') AS "worksiteName",
            COALESCE(a.site_location, w.address, '') AS "siteLocation",
            TO_CHAR(a.from_date, 'YYYY-MM-DD') AS "fromDate",
            TO_CHAR(a.to_date, 'YYYY-MM-DD') AS "toDate",
            a.status, a.closed_at AS "closedAt"
     FROM employee_customer_assignments a
     LEFT JOIN customers c ON c.id = a.customer_id AND c.company_id = a.company_id
     LEFT JOIN customer_supervisors cs ON cs.id = a.supervisor_id AND cs.company_id = a.company_id
     LEFT JOIN worksites w ON w.id = a.worksite_id AND w.company_id = a.company_id
     WHERE a.employee_id = $1 AND a.company_id = $2
     ORDER BY a.id DESC`,
    [employeeId, companyId],
  );
  res.json(result.rows);
});

router.post("/employees/:id/customer-assignments", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  await ensureWorksitesSchema();
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  const employeeId = Number(req.params.id);
  const { customerId, supervisorId, worksiteId, siteLocation, fromDate, toDate } = req.body ?? {};
  if (!customerId || !fromDate || !toDate) {
    res.status(400).json({ error: "Customer, From Date, and To Date are required" });
    return;
  }
  const activeCheck = await pool.query(
    `SELECT id FROM employee_customer_assignments WHERE employee_id = $1 AND company_id = $2 AND status = 'active' LIMIT 1`,
    [employeeId, companyId],
  );
  if (activeCheck.rows[0]) {
    res.status(400).json({ error: "Employee already has an active customer assignment. Please close it first." });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const ins = await client.query(
      `INSERT INTO employee_customer_assignments (company_id, employee_id, customer_id, supervisor_id, worksite_id, site_location, from_date, to_date, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active')
       RETURNING id`,
      [companyId, employeeId, Number(customerId), supervisorId ? Number(supervisorId) : null, worksiteId ? Number(worksiteId) : null, siteLocation ?? null, fromDate, toDate],
    );
    await client.query(
      `UPDATE employees SET supervisor_id = $1, worksite_id = $2 WHERE id = $3 AND company_id = $4`,
      [supervisorId ? Number(supervisorId) : null, worksiteId ? Number(worksiteId) : null, employeeId, companyId],
    );
    await client.query("COMMIT");
    res.json({ id: Number(ins.rows[0].id), status: "active" });
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
});

router.put("/employees/:id/customer-assignments/:assignmentId/close", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  await ensureWorksitesSchema();
  const companyId = requireCompany(req, res);
  if (!companyId) return;
  const employeeId = Number(req.params.id);
  const assignmentId = Number(req.params.assignmentId);
  const { toDate } = req.body ?? {};
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const upd = await client.query(
      `UPDATE employee_customer_assignments
       SET status = 'closed',
           closed_at = COALESCE($1::timestamptz, NOW()),
           updated_at = NOW()
       WHERE id = $2 AND employee_id = $3 AND company_id = $4
       RETURNING id`,
      [toDate ?? null, assignmentId, employeeId, companyId],
    );
    if (!upd.rows[0]) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Assignment not found" });
      return;
    }
    await client.query(
      `UPDATE employees SET supervisor_id = NULL, worksite_id = NULL WHERE id = $1 AND company_id = $2`,
      [employeeId, companyId],
    );
    await client.query("COMMIT");
    res.json({ id: assignmentId, status: "closed" });
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
});

export default router;
