import { Router } from "express";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { db, masterDb, customersTable, settingsTable, companiesTable, pool } from "@workspace/db";
import { eq, and, desc, sql } from "drizzle-orm";
import { softDeleteById } from "../lib/soft-delete.js";
import { ensureWorksitesSchema } from "./worksites.js";
import { resolveSmtpSettings, createMailTransporter } from "../lib/smtp.js";

const router = Router();

function pgDetail(err: unknown): string {
  const e = err as { cause?: { detail?: string; message?: string; code?: string }; detail?: string; message?: string };
  return String(e?.cause?.detail || e?.detail || e?.cause?.message || e?.message || "");
}

type AssignedEmployee = { id: number; employeeId: string; name: string };
type CustomerSupervisor = {
  id?: number;
  name: string;
  mobile: string;
  email: string;
  worksite?: string;
  worksiteId?: number | null;
  siteAddress?: string;
  latitude?: number | null;
  longitude?: number | null;
  radius?: number;
  profilePhoto?: string | null;
  username?: string | null;
  password?: string | null;
  hasPassword?: boolean;
};
type GeneratedSupervisorCredential = {
  id: number;
  name: string;
  username: string;
  temporaryPassword: string;
};

async function ensureCustomerSupervisorsTable(): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS customer_supervisors (
    id SERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL,
    customer_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    mobile TEXT,
    email TEXT,
    username TEXT,
    password_hash TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await pool.query(`ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS username TEXT`);
  await pool.query(`ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS password TEXT`);
  await pool.query(`ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS password_hash TEXT`);
  await pool.query(`ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS worksite TEXT`);
  await pool.query(`ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS worksite_address TEXT`);
  await pool.query(`ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION`);
  await pool.query(`ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION`);
  await pool.query(`ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS allowed_radius DOUBLE PRECISION DEFAULT 200`);
  await pool.query(`ALTER TABLE customer_supervisors ADD COLUMN IF NOT EXISTS profile_photo TEXT`);
  await pool.query(
    `CREATE INDEX IF NOT EXISTS customer_supervisors_company_customer_idx
     ON customer_supervisors (company_id, customer_id)`,
  );
  await pool.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS customer_supervisors_company_username_idx
     ON customer_supervisors (company_id, username) WHERE username IS NOT NULL`,
  );
}

function generateSecureSupervisorPassword(length = 10): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%";
  let out = "";
  for (let i = 0; i < length; i++) {
    out += chars.charAt(crypto.randomInt(0, chars.length));
  }
  return out;
}

async function generateUniqueSupervisorUsername(companyId: number, name: string): Promise<string> {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20) || "supervisor";
  const base = `sup_${slug}`;
  let candidate = base;
  let counter = 1;
  while (true) {
    const existing = await pool.query(
      `SELECT 1 FROM customer_supervisors WHERE company_id = $1 AND username = $2 LIMIT 1`,
      [companyId, candidate],
    );
    if (existing.rows.length === 0) return candidate;
    candidate = `${base}_${counter}`;
    counter += 1;
  }
}

function parseCoordinate(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseSupervisors(value: unknown): CustomerSupervisor[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .map((item: any) => ({
      id: item?.id != null && Number.isFinite(Number(item.id)) ? Number(item.id) : undefined,
      name: String(item?.name ?? "").trim(),
      mobile: String(item?.mobile ?? "").trim(),
      email: String(item?.email ?? "").trim(),
      worksite: String(item?.worksite ?? "").trim(),
      worksiteId: item?.worksiteId ? Number(item.worksiteId) : null,
      siteAddress: String(item?.siteAddress ?? "").trim(),
      latitude: parseCoordinate(item?.latitude),
      longitude: parseCoordinate(item?.longitude),
      radius: Math.max(10, Number(item?.radius) || 100),
      profilePhoto: item?.profilePhoto ? String(item.profilePhoto) : null,
    }))
    .filter((s) => s.name.length > 0);
}

async function loadCustomerSupervisors(companyId: number): Promise<Map<number, CustomerSupervisor[]>> {
  const grouped = new Map<number, CustomerSupervisor[]>();
  try {
    await ensureCustomerSupervisorsTable();
  await ensureWorksitesSchema();
    const result = await pool.query(
      `SELECT cs.id, cs.customer_id, cs.name, cs.mobile, cs.email, cs.worksite, cs.worksite_id, cs.profile_photo, cs.username, cs.password, (cs.password_hash IS NOT NULL) AS has_password,
              COALESCE(w.address, cs.worksite_address) AS site_address,
              COALESCE(w.latitude, cs.latitude) AS latitude,
              COALESCE(w.longitude, cs.longitude) AS longitude,
              COALESCE(w.radius, cs.allowed_radius) AS radius
       FROM customer_supervisors cs
       LEFT JOIN worksites w ON w.id = cs.worksite_id AND w.company_id = cs.company_id
       WHERE cs.company_id = $1
       ORDER BY cs.id ASC`,
      [companyId],
    );
    for (const row of result.rows) {
      const customerId = Number(row.customer_id);
      const list = grouped.get(customerId) ?? [];
      list.push({
        id: Number(row.id),
        name: String(row.name ?? ""),
        mobile: row.mobile == null ? "" : String(row.mobile),
        email: row.email == null ? "" : String(row.email),
        worksite: row.worksite == null ? "" : String(row.worksite),
      worksiteId: row.worksite_id == null ? null : Number(row.worksite_id),
      siteAddress: row.site_address == null ? "" : String(row.site_address),
      latitude: row.latitude == null ? null : Number(row.latitude),
      longitude: row.longitude == null ? null : Number(row.longitude),
      radius: row.radius == null ? 100 : Number(row.radius),
        profilePhoto: row.profile_photo == null ? null : String(row.profile_photo),
        username: row.username == null ? null : String(row.username),
        password: row.password == null ? null : String(row.password),
        hasPassword: Boolean(row.has_password),
      });
      grouped.set(customerId, list);
    }
  } catch (err) {
    console.error("[customers] load supervisors failed:", err);
  }
  return grouped;
}

async function sendSupervisorCredentialsEmail(opts: {
  companyId: number;
  customerName?: string;
  supervisorName: string;
  toEmail: string;
  username: string;
  password: string;
}): Promise<{ sent: boolean; reason?: string }> {
  if (!opts.toEmail || !opts.toEmail.includes("@")) {
    return { sent: false, reason: "No valid email address on supervisor record" };
  }
  try {
    const [settingsRow] = await db.select().from(settingsTable).where(eq(settingsTable.companyId, opts.companyId)).limit(1);
    const settings = resolveSmtpSettings(settingsRow);
    if (!settings) {
      return { sent: false, reason: "Company SMTP settings not configured" };
    }
    let companyName = "BizOne Singapore";
    try {
      const [comp] = await masterDb.select().from(companiesTable).where(eq(companiesTable.id, opts.companyId)).limit(1);
      if (comp?.name) companyName = comp.name;
    } catch { /* fallback */ }

    const transporter = createMailTransporter(settings);
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const htmlBody = `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1e293b;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
    <div style="background:linear-gradient(135deg,#d97706 0%,#b45309 100%);padding:24px 28px;color:#fff;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#fde68a;margin-bottom:4px;">${esc(companyName)} • SUPERVISOR PORTAL</div>
      <h1 style="margin:0;font-size:20px;font-weight:700;">Supervisor Login Credentials</h1>
    </div>
    <div style="padding:28px;">
      <p style="margin:0 0 14px;font-size:14px;">Dear <strong>${esc(opts.supervisorName)}</strong>,</p>
      <p style="margin:0 0 18px;font-size:13px;color:#475569;line-height:1.6;">
        Your supervisor account${opts.customerName ? ` for <strong>${esc(opts.customerName)}</strong>` : ""} has been set up in <strong>${esc(companyName)}</strong>.
      </p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px 20px;margin:18px 0;">
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
          <tr>
            <td style="padding:6px 0;color:#64748b;width:38%;">Username:</td>
            <td style="padding:6px 0;font-family:monospace;font-weight:700;color:#1d4ed8;">${esc(opts.username)}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;color:#64748b;">Password:</td>
            <td style="padding:6px 0;font-family:monospace;font-weight:700;color:#0f172a;">${esc(opts.password)}</td>
          </tr>
        </table>
      </div>
      <p style="margin:16px 0 0;font-size:12px;color:#64748b;">Best regards,<br/><strong>${esc(companyName)}</strong></p>
    </div>
  </div>
</body>
</html>`;

    await transporter.sendMail({
      from: `"${companyName}" <${settings.smtpFrom || settings.smtpUser}>`,
      to: opts.toEmail,
      subject: `[${companyName}] Your Supervisor Login Credentials`,
      html: htmlBody,
    });
    return { sent: true };
  } catch (err: any) {
    console.error("[supervisor-email] Error sending credentials email:", err?.message || err);
    return { sent: false, reason: err?.message || "Failed to send email" };
  }
}

async function replaceCustomerSupervisors(
  companyId: number,
  customerId: number,
  supervisors: CustomerSupervisor[],
  customerName?: string,
): Promise<GeneratedSupervisorCredential[]> {
  await ensureCustomerSupervisorsTable();
  await ensureWorksitesSchema();
  const existingRes = await pool.query(
    `SELECT id, username, password_hash, worksite_id FROM customer_supervisors WHERE company_id = $1 AND customer_id = $2`,
    [companyId, customerId],
  );
  const existingById = new Map<number, { username: string | null; password_hash: string | null; worksite_id: number | null }>();
  for (const r of existingRes.rows) {
    existingById.set(Number(r.id), {
      username: r.username ?? null,
      password_hash: r.password_hash ?? null,
      worksite_id: r.worksite_id ?? null,
    });
  }

  const keepIds = supervisors.map((s) => s.id).filter((id): id is number => id != null && existingById.has(id));
  if (keepIds.length > 0) {
    await pool.query(
      `DELETE FROM customer_supervisors WHERE company_id = $1 AND customer_id = $2 AND id <> ALL($3::int[])`,
      [companyId, customerId, keepIds],
    );
  } else {
    await pool.query(
      `DELETE FROM customer_supervisors WHERE company_id = $1 AND customer_id = $2`,
      [companyId, customerId],
    );
  }

  const generatedCredentials: GeneratedSupervisorCredential[] = [];

  for (const sup of supervisors) {
    let resolvedWorksiteId: number | null = (sup as any).worksiteId ?? null;
    const prevRow = sup.id != null ? existingById.get(sup.id) : undefined;
    if (!resolvedWorksiteId && prevRow && (prevRow as any).worksite_id != null) {
      resolvedWorksiteId = Number((prevRow as any).worksite_id);
    }
    const siteAddress = (sup as any).siteAddress ?? null;
    const latitude = (sup as any).latitude != null ? Number((sup as any).latitude) : null;
    const longitude = (sup as any).longitude != null ? Number((sup as any).longitude) : null;
    const radius = (sup as any).radius != null ? Number((sup as any).radius) : 100;
    const hasWorksiteData = Boolean(siteAddress || latitude != null || longitude != null || sup.worksite);

    if (hasWorksiteData) {
      const wsName = (sup.worksite || siteAddress || "Worksite").trim();
      if (resolvedWorksiteId) {
        await pool.query(
          `UPDATE worksites
           SET name = $1, address = COALESCE($2, address), latitude = COALESCE($3, latitude), longitude = COALESCE($4, longitude), radius = COALESCE($5, radius), customer_id = $6, updated_at = NOW()
           WHERE id = $7 AND company_id = $8`,
          [wsName, siteAddress, latitude, longitude, radius, customerId, resolvedWorksiteId, companyId],
        );
      } else {
        const wsIns = await pool.query(
          `INSERT INTO worksites (company_id, customer_id, name, address, latitude, longitude, radius)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id`,
          [companyId, customerId, wsName, siteAddress ?? "", latitude, longitude, radius],
        );
        resolvedWorksiteId = Number(wsIns.rows[0].id);
      }
    }

    if (sup.id != null && existingById.has(sup.id)) {
      const prev = existingById.get(sup.id)!;
      if (!prev.username || !prev.password_hash) {
        const username = prev.username || (await generateUniqueSupervisorUsername(companyId, sup.name));
        const tempPassword = generateSecureSupervisorPassword();
        const hash = await bcrypt.hash(tempPassword, 10);
        await pool.query(
          `UPDATE customer_supervisors
           SET name = $1, mobile = $2, email = $3, worksite = $4, worksite_id = $5, profile_photo = $6, username = $7, password = $8, password_hash = $9,
               worksite_address = COALESCE($10, worksite_address), latitude = COALESCE($11, latitude), longitude = COALESCE($12, longitude), allowed_radius = COALESCE($13, allowed_radius)
           WHERE id = $14 AND company_id = $15 AND customer_id = $16`,
          [sup.name, sup.mobile || null, sup.email || null, sup.worksite || null, resolvedWorksiteId, sup.profilePhoto || null, username, tempPassword, hash, siteAddress, latitude, longitude, radius, sup.id, companyId, customerId],
        );
        generatedCredentials.push({ id: sup.id, name: sup.name, username, temporaryPassword: tempPassword });
        if (sup.email && sup.email.includes("@")) {
          await sendSupervisorCredentialsEmail({
            companyId,
            customerName,
            supervisorName: sup.name,
            toEmail: sup.email,
            username,
            password: tempPassword,
          });
        }
      } else {
        await pool.query(
          `UPDATE customer_supervisors
           SET name = $1, mobile = $2, email = $3, worksite = $4, worksite_id = $5, profile_photo = $6,
               worksite_address = COALESCE($7, worksite_address), latitude = COALESCE($8, latitude), longitude = COALESCE($9, longitude), allowed_radius = COALESCE($10, allowed_radius)
           WHERE id = $11 AND company_id = $12 AND customer_id = $13`,
          [sup.name, sup.mobile || null, sup.email || null, sup.worksite || null, resolvedWorksiteId, sup.profilePhoto || null, siteAddress, latitude, longitude, radius, sup.id, companyId, customerId],
        );
      }
    } else {
      const username = await generateUniqueSupervisorUsername(companyId, sup.name);
      const tempPassword = generateSecureSupervisorPassword();
      const hash = await bcrypt.hash(tempPassword, 10);
      const inserted = await pool.query(
        `INSERT INTO customer_supervisors (company_id, customer_id, name, mobile, email, worksite, worksite_id, profile_photo, username, password, password_hash, worksite_address, latitude, longitude, allowed_radius)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         RETURNING id`,
        [companyId, customerId, sup.name, sup.mobile || null, sup.email || null, sup.worksite || null, resolvedWorksiteId, sup.profilePhoto || null, username, tempPassword, hash, siteAddress, latitude, longitude, radius],
      );
      generatedCredentials.push({
        id: Number(inserted.rows[0].id),
        name: sup.name,
        username,
        temporaryPassword: tempPassword,
      });
      if (sup.email && sup.email.includes("@")) {
        await sendSupervisorCredentialsEmail({
          companyId,
          customerName,
          supervisorName: sup.name,
          toEmail: sup.email,
          username,
          password: tempPassword,
        });
      }
    }
  }

  return generatedCredentials;
}

async function ensureCustomerEmployeesTable(): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS customer_employees (
    id SERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL,
    customer_id INTEGER NOT NULL,
    employee_id INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await pool.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS customer_employees_company_customer_employee_idx
     ON customer_employees (company_id, customer_id, employee_id)`,
  );
}

async function ensureUsageType(): Promise<void> {
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS usage_type text NOT NULL DEFAULT 'general'`);
}

function parseUsageType(value: unknown): "general" | "manpower" {
  return value === "manpower" ? "manpower" : "general";
}

function parsePerHourAmount(value: unknown): string | null {
  if (value == null || value === "") return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return amount.toFixed(2);
}

function parseEmployeeIds(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids = value
    .map((id) => Number(id))
    .filter((id) => Number.isInteger(id) && id > 0);
  return [...new Set(ids)];
}

async function loadAssignedEmployees(companyId: number): Promise<Map<number, AssignedEmployee[]>> {
  const grouped = new Map<number, AssignedEmployee[]>();
  try {
    await ensureCustomerEmployeesTable();
    const result = await pool.query(
      `SELECT ce.customer_id, e.id, e.employee_id, e.name
       FROM customer_employees ce
       JOIN employees e ON e.id = ce.employee_id AND e.company_id = ce.company_id
       WHERE ce.company_id = $1
         AND COALESCE(e.is_deleted, 0) = 0
       ORDER BY e.name ASC, e.id ASC`,
      [companyId],
    );
    for (const row of result.rows) {
      const customerId = Number(row.customer_id);
      const list = grouped.get(customerId) ?? [];
      list.push({
        id: Number(row.id),
        employeeId: row.employee_id == null ? "" : String(row.employee_id),
        name: String(row.name ?? ""),
      });
      grouped.set(customerId, list);
    }
  } catch (err) {
    console.error("[customers] load assigned employees failed:", err);
  }
  return grouped;
}

async function replaceCustomerEmployees(companyId: number, customerId: number, employeeIds: number[]): Promise<void> {
  await ensureCustomerEmployeesTable();
  await pool.query(
    `DELETE FROM customer_employees WHERE company_id = $1 AND customer_id = $2`,
    [companyId, customerId],
  );
  if (employeeIds.length === 0) return;
  await pool.query(
    `INSERT INTO customer_employees (company_id, customer_id, employee_id)
     SELECT $1, $2, e.id
     FROM employees e
     WHERE e.company_id = $1 AND e.id = ANY($3::int[])`,
    [companyId, customerId, employeeIds],
  );
}

async function ensureCompanyStub(companyId: number): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO companies (id, name, country)
       VALUES ($1, $2, $3)
       ON CONFLICT (id) DO NOTHING`,
      [companyId, `Company ${companyId}`, "Singapore"],
    );
  } catch {
    // Older schemas / missing table — ignore; insert will surface the real error.
  }
}

router.get("/customers", async (req, res) => {
  const companyId = (req.session as any).companyId;
  if (!companyId) return res.status(400).json({ error: "No company selected" });
  try {
    await ensureUsageType();
    const customers = await db.select().from(customersTable)
      .where(and(
        eq(customersTable.companyId, companyId),
        sql`COALESCE(${customersTable.isDeleted}, 0) = 0`,
      ))
      .orderBy(desc(customersTable.createdAt), desc(customersTable.id));
    const assigned = await loadAssignedEmployees(companyId);
    const supervisorsMap = await loadCustomerSupervisors(companyId);
    return res.json(customers.map((customer) => ({
      ...customer,
      assignedEmployees: assigned.get(customer.id) ?? [],
      supervisors: supervisorsMap.get(customer.id) ?? [],
    })));
  } catch (e: any) {
    console.error("[customers] list failed:", e?.message || e);
    return res.status(500).json({ error: "Failed to fetch customers" });
  }
});

router.post("/customers", async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: "Unauthorized" });
  const companyId = (req.session as any).companyId;
  if (!companyId) return res.status(400).json({ error: "No company selected" });

  const { name, address, postalCode, country, contactPerson, contactEmail, phone, gstRegistered, gstNo, currency, shipToAddress, quotationTerms, invoiceTerms, creditLimitEnabled, creditLimit } = req.body;
  if (!name) return res.status(400).json({ error: "Name is required" });

  const limitEnabled = creditLimitEnabled === true || creditLimitEnabled === "true" || creditLimitEnabled === 1 || creditLimitEnabled === "1";
  const gstOn = gstRegistered === true || gstRegistered === "true" || gstRegistered === 1 || gstRegistered === "1";
  const parsedLimit = limitEnabled && creditLimit != null && creditLimit !== ""
    ? Number(creditLimit)
    : null;
  const creditLimitValue = parsedLimit != null && Number.isFinite(parsedLimit) && parsedLimit >= 0
    ? String(parsedLimit)
    : null;

  const values = {
    companyId,
    name: String(name).trim(),
    address: address ? String(address).trim() || null : null,
    postalCode: postalCode ? String(postalCode).trim() || null : null,
    country: country ? String(country).trim() || null : null,
    contactPerson: contactPerson ? String(contactPerson).trim() || null : null,
    contactEmail: contactEmail ? String(contactEmail).trim() || null : null,
    phone: phone ? String(phone).trim() || null : null,
    currency: currency ? String(currency).trim() || null : null,
    gstRegistered: gstOn,
    gstNo: gstOn && gstNo && String(gstNo).trim() ? String(gstNo).trim() : null,
    isActive: req.body.isActive !== false,
    creditLimitEnabled: limitEnabled,
    creditLimit: creditLimitValue,
    shipToAddress: shipToAddress ? String(shipToAddress).trim() || null : null,
    quotationTerms: quotationTerms ? String(quotationTerms).trim() || null : null,
    invoiceTerms: invoiceTerms ? String(invoiceTerms).trim() || null : null,
    perHourAmount: parsePerHourAmount(req.body.perHourAmount),
    usageType: parseUsageType(req.body.usageType),
  };

  let customer: typeof customersTable.$inferSelect | undefined;
  try {
    await ensureUsageType();
    const inserted = await db.insert(customersTable).values(values).returning();
    customer = inserted[0];
    const employeeIds = parseEmployeeIds(req.body.employeeIds);
    if (employeeIds) await replaceCustomerEmployees(companyId, customer.id, employeeIds);
    const supervisors = parseSupervisors(req.body.supervisors);
    const generatedSupervisorCredentials = supervisors
      ? await replaceCustomerSupervisors(companyId, customer.id, supervisors, customer.name)
      : [];
    const assigned = employeeIds ? (await loadAssignedEmployees(companyId)).get(customer.id) ?? [] : [];
    const savedSupervisors = supervisors ? (await loadCustomerSupervisors(companyId)).get(customer.id) ?? [] : [];
    return res.status(201).json({
      ...customer,
      assignedEmployees: assigned,
      supervisors: savedSupervisors,
      generatedSupervisorCredentials,
    });
  } catch (e: any) {
    if (customer) {
      console.error("[customers] assign employees failed:", e?.message || e);
      return res.status(500).json({
        error: "Customer was created, but the selected employees could not be assigned. Open the customer and assign them again.",
      });
    }
    const detail = pgDetail(e);
    const msg = String(e?.message || "Failed to create customer");
    console.error("[customers] create failed:", msg, detail);

    // Missing company stub / FK — heal once and retry.
    if (/foreign key|company_id|23503/i.test(`${msg} ${detail}`)) {
      try {
        await ensureCompanyStub(companyId);
        const [customer] = await db.insert(customersTable).values(values).returning();
        const employeeIds = parseEmployeeIds(req.body.employeeIds);
        if (employeeIds) await replaceCustomerEmployees(companyId, customer.id, employeeIds);
        const assigned = employeeIds ? (await loadAssignedEmployees(companyId)).get(customer.id) ?? [] : [];
        return res.status(201).json({ ...customer, assignedEmployees: assigned });
      } catch (retryErr: any) {
        console.error("[customers] create retry failed:", retryErr?.message || retryErr, pgDetail(retryErr));
        return res.status(500).json({
          error: "Company database is out of sync. Log out, sign in again, then retry creating the customer.",
        });
      }
    }

    if (/credit_limit|invalid input syntax|22P02/i.test(`${msg} ${detail}`)) {
      return res.status(400).json({ error: "Invalid credit limit value." });
    }
    if (/does not exist|42703/i.test(`${msg} ${detail}`)) {
      return res.status(500).json({
        error: "Customer table is missing columns. Restart the API server so company database schema can heal, then retry.",
      });
    }

    // Prefer Postgres detail over raw "Failed query: ..." dump
    const friendly = detail && !/^Failed query:/i.test(detail) ? detail : msg;
    return res.status(500).json({
      error: /^Failed query:/i.test(friendly)
        ? "Failed to create customer. Check company database and try again."
        : friendly,
    });
  }
});

router.put("/customers/:id", async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: "Unauthorized" });
  const companyId = (req.session as any).companyId;
  if (!companyId) return res.status(400).json({ error: "No company selected" });

  const id = parseInt(req.params.id);
  const { name, address, postalCode, country, contactPerson, contactEmail, phone, gstRegistered, gstNo, isActive, currency, shipToAddress, quotationTerms, invoiceTerms, creditLimitEnabled, creditLimit } = req.body;

  const limitEnabled = creditLimitEnabled === true || creditLimitEnabled === "true" || creditLimitEnabled === 1 || creditLimitEnabled === "1";
  const gstOn = gstRegistered === true || gstRegistered === "true" || gstRegistered === 1 || gstRegistered === "1";
  const parsedLimit = limitEnabled && creditLimit != null && creditLimit !== ""
    ? Number(creditLimit)
    : null;
  const creditLimitValue = parsedLimit != null && Number.isFinite(parsedLimit) && parsedLimit >= 0
    ? String(parsedLimit)
    : null;

  try {
    await ensureUsageType();
    const [customer] = await db.update(customersTable).set({
      name,
      address: address || null,
      postalCode: postalCode || null,
      country: country || null,
      contactPerson: contactPerson || null,
      contactEmail: contactEmail || null,
      phone: phone || null,
      currency: currency || null,
      gstRegistered: gstOn,
      gstNo: gstOn && gstNo ? String(gstNo) : null,
      creditLimitEnabled: limitEnabled,
      creditLimit: creditLimitValue,
      shipToAddress: shipToAddress || null,
      quotationTerms: quotationTerms !== undefined ? (quotationTerms || null) : undefined,
      invoiceTerms: invoiceTerms !== undefined ? (invoiceTerms || null) : undefined,
      perHourAmount: parsePerHourAmount(req.body.perHourAmount),
      usageType: req.body.usageType === undefined ? undefined : parseUsageType(req.body.usageType),
      isActive: isActive !== undefined ? Boolean(isActive) : undefined,
    }).where(and(eq(customersTable.id, id), eq(customersTable.companyId, companyId))).returning();

    if (!customer) return res.status(404).json({ error: "Customer not found" });
    const employeeIds = parseEmployeeIds(req.body.employeeIds);
    if (employeeIds) await replaceCustomerEmployees(companyId, customer.id, employeeIds);
    const supervisors = parseSupervisors(req.body.supervisors);
    const generatedSupervisorCredentials =
      supervisors !== undefined
        ? await replaceCustomerSupervisors(companyId, customer.id, supervisors, customer.name)
        : [];
    const assigned = (await loadAssignedEmployees(companyId)).get(customer.id) ?? [];
    const savedSupervisors = (await loadCustomerSupervisors(companyId)).get(customer.id) ?? [];
    return res.json({
      ...customer,
      assignedEmployees: assigned,
      supervisors: savedSupervisors,
      generatedSupervisorCredentials,
    });
  } catch (e: any) {
    console.error("[customers] update failed:", e?.message || e);
    return res.status(500).json({ error: e?.message || "Failed to update customer" });
  }
});

router.post("/customers/:customerId/supervisors/:supervisorId/reset-password", async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: "Unauthorized" });
  const companyId = (req.session as any).companyId;
  if (!companyId) return res.status(400).json({ error: "No company selected" });

  const customerId = parseInt(req.params.customerId, 10);
  const supervisorId = parseInt(req.params.supervisorId, 10);
  if (!Number.isFinite(customerId) || !Number.isFinite(supervisorId)) {
    return res.status(400).json({ error: "Invalid customer or supervisor ID" });
  }

  try {
    await ensureCustomerSupervisorsTable();
  await ensureWorksitesSchema();
    const existing = await pool.query(
      `SELECT id, name, username FROM customer_supervisors WHERE id = $1 AND customer_id = $2 AND company_id = $3 LIMIT 1`,
      [supervisorId, customerId, companyId],
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Supervisor not found" });
    }
    const row = existing.rows[0];
    const username = row.username || (await generateUniqueSupervisorUsername(companyId, String(row.name || "supervisor")));
    const tempPassword = generateSecureSupervisorPassword();
    const hash = await bcrypt.hash(tempPassword, 10);

    await pool.query(
      `UPDATE customer_supervisors SET username = $1, password = $2, password_hash = $3 WHERE id = $4 AND company_id = $5`,
      [username, tempPassword, hash, supervisorId, companyId],
    );

    return res.json({
      id: Number(row.id),
      name: String(row.name),
      username,
      temporaryPassword: tempPassword,
    });
  } catch (e: any) {
    console.error("[customers] reset supervisor password failed:", e?.message || e);
    return res.status(500).json({ error: "Failed to reset supervisor password" });
  }
});

router.put("/customers/:customerId/supervisors/:supervisorId/credentials", async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: "Unauthorized" });
  const companyId = (req.session as any).companyId;
  if (!companyId) return res.status(400).json({ error: "No company selected" });

  const customerId = parseInt(req.params.customerId, 10);
  const supervisorId = parseInt(req.params.supervisorId, 10);
  if (!Number.isFinite(customerId) || !Number.isFinite(supervisorId)) {
    return res.status(400).json({ error: "Invalid customer or supervisor ID" });
  }

  const username = String(req.body?.username ?? "").trim();
  const password = String(req.body?.password ?? "").trim();
  if (!username) return res.status(400).json({ error: "Username is required" });
  if (!password) return res.status(400).json({ error: "Password is required" });

  try {
    await ensureCustomerSupervisorsTable();
  await ensureWorksitesSchema();
    const existing = await pool.query(
      `SELECT id FROM customer_supervisors WHERE id = $1 AND customer_id = $2 AND company_id = $3 LIMIT 1`,
      [supervisorId, customerId, companyId],
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Supervisor not found" });
    }

    const dup = await pool.query(
      `SELECT id FROM customer_supervisors WHERE company_id = $1 AND username = $2 AND id <> $3 LIMIT 1`,
      [companyId, username, supervisorId],
    );
    if (dup.rows.length > 0) {
      return res.status(409).json({ error: "Username is already in use by another supervisor" });
    }

    const hash = await bcrypt.hash(password, 10);
    const supRes = await pool.query(
      `UPDATE customer_supervisors SET username = $1, password = $2, password_hash = $3 WHERE id = $4 AND company_id = $5 RETURNING name, email`,
      [username, password, hash, supervisorId, companyId],
    );

    let emailSent = false;
    if (req.body?.sendEmail && supRes.rows[0]?.email) {
      const custRes = await pool.query(`SELECT name FROM customers WHERE id = $1 AND company_id = $2 LIMIT 1`, [customerId, companyId]);
      const emailRes = await sendSupervisorCredentialsEmail({
        companyId,
        customerName: custRes.rows[0]?.name,
        supervisorName: String(supRes.rows[0].name || ""),
        toEmail: String(supRes.rows[0].email).trim(),
        username,
        password,
      });
      emailSent = emailRes.sent;
    }

    return res.json({ id: supervisorId, username, password, emailSent });
  } catch (e: any) {
    console.error("[customers] update supervisor credentials failed:", e?.message || e);
    return res.status(500).json({ error: "Failed to update supervisor credentials" });
  }
});

router.post("/customers/:customerId/supervisors/:supervisorId/send-email", async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: "Unauthorized" });
  const companyId = (req.session as any).companyId;
  if (!companyId) return res.status(400).json({ error: "No company selected" });

  const customerId = parseInt(req.params.customerId, 10);
  const supervisorId = parseInt(req.params.supervisorId, 10);
  if (!Number.isFinite(customerId) || !Number.isFinite(supervisorId)) {
    return res.status(400).json({ error: "Invalid customer or supervisor ID" });
  }

  try {
    await ensureCustomerSupervisorsTable();
  await ensureWorksitesSchema();
    const existing = await pool.query(
      `SELECT id, name, email, username, password FROM customer_supervisors WHERE id = $1 AND customer_id = $2 AND company_id = $3 LIMIT 1`,
      [supervisorId, customerId, companyId],
    );
    if (existing.rows.length === 0) return res.status(404).json({ error: "Supervisor not found" });
    const sup = existing.rows[0];
    if (!sup.email || !String(sup.email).includes("@")) {
      return res.status(400).json({ error: "Supervisor does not have a valid email address" });
    }
    if (!sup.username || !sup.password) {
      return res.status(400).json({ error: "Credentials not yet generated. Click Save & Send Email first." });
    }
    const custRes = await pool.query(`SELECT name FROM customers WHERE id = $1 AND company_id = $2 LIMIT 1`, [customerId, companyId]);
    const emailRes = await sendSupervisorCredentialsEmail({
      companyId,
      customerName: custRes.rows[0]?.name,
      supervisorName: String(sup.name || ""),
      toEmail: String(sup.email).trim(),
      username: String(sup.username),
      password: String(sup.password),
    });
    if (!emailRes.sent) {
      return res.status(500).json({ error: emailRes.reason || "Failed to send email" });
    }
    return res.json({ success: true, message: `Credentials emailed to ${sup.email}` });
  } catch (e: any) {
    console.error("[customers] send supervisor email failed:", e?.message || e);
    return res.status(500).json({ error: "Failed to send email" });
  }
});

router.put("/customers/:id/employees", async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: "Unauthorized" });
  const companyId = (req.session as any).companyId;
  if (!companyId) return res.status(400).json({ error: "No company selected" });

  const id = parseInt(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid customer" });
  const employeeIds = parseEmployeeIds(req.body.employeeIds) ?? [];

  try {
    const existing = await db.select({ id: customersTable.id }).from(customersTable)
      .where(and(eq(customersTable.id, id), eq(customersTable.companyId, companyId)));
    if (!existing[0]) return res.status(404).json({ error: "Customer not found" });
    await replaceCustomerEmployees(companyId, id, employeeIds);
    const assigned = (await loadAssignedEmployees(companyId)).get(id) ?? [];
    return res.json({ assignedEmployees: assigned });
  } catch (e: any) {
    console.error("[customers] assign employees failed:", e?.message || e);
    return res.status(500).json({ error: "Failed to assign employees" });
  }
});

router.delete("/customers/:id", async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: "Unauthorized" });
  const companyId = (req.session as any).companyId;
  if (!companyId) return res.status(400).json({ error: "No company selected" });

  const id = parseInt(req.params.id);
  try {
    const ok = await softDeleteById(pool, "customers", { id, companyId });
    if (!ok) return res.status(404).json({ error: "Customer not found" });
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ error: "Failed to delete customer" });
  }
});

export default router;
