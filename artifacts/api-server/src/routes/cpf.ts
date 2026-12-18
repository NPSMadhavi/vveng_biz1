import { Router } from "express";
import { loginPasswordMatches } from "../lib/login-password.js";
import {
  calculateCpfForCompany,
  createConfiguration,
  duplicateConfiguration,
  getConfigurationById,
  getEffectiveConfiguration,
  getSummary,
  listAuditHistory,
  listConfigurations,
  updateConfiguration,
  writeAudit,
  type SaveConfigPayload,
} from "../lib/cpf-rate-service.js";
import type { CpfCitizenship, CpfPrYear } from "../lib/cpf-engine.js";

const router = Router();

/** Simple in-memory rate limit for failed password attempts (per user). */
const failedPasswordAttempts = new Map<number, { count: number; resetAt: number }>();
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60 * 1000;

function checkPasswordRateLimit(userId: number): string | null {
  const entry = failedPasswordAttempts.get(userId);
  if (!entry) return null;
  if (Date.now() > entry.resetAt) {
    failedPasswordAttempts.delete(userId);
    return null;
  }
  if (entry.count >= MAX_FAILED) {
    return "Too many failed password attempts. Try again later.";
  }
  return null;
}

function recordPasswordFailure(userId: number): void {
  const now = Date.now();
  const entry = failedPasswordAttempts.get(userId);
  if (!entry || now > entry.resetAt) {
    failedPasswordAttempts.set(userId, { count: 1, resetAt: now + LOCK_MS });
  } else {
    entry.count += 1;
  }
}

function clearPasswordFailures(userId: number): void {
  failedPasswordAttempts.delete(userId);
}

function requireAuth(req: any, res: any): boolean {
  if (!req.session?.userId) {
    res.status(401).json({ error: "Unauthorized" });
    return false;
  }
  return true;
}

function requireAdmin(req: any, res: any): boolean {
  if (!requireAuth(req, res)) return false;
  const role = String(req.session.userRole || req.session.role || "").toLowerCase();
  const isAdmin =
    req.session.isAdmin === true ||
    role === "admin" ||
    role === "administrator" ||
    role === "super_admin" ||
    role === "superadmin";
  if (!isAdmin) {
    res.status(403).json({ error: "Only administrators can manage CPF rates." });
    return false;
  }
  return true;
}

function companyIdOf(req: any): number | null {
  const id = Number(req.session?.companyId);
  return Number.isFinite(id) && id > 0 ? id : null;
}

async function verifyAdminPassword(req: any, res: any): Promise<boolean> {
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!password) {
    res.status(422).json({ error: "Administrator password is required." });
    return false;
  }
  const userId = req.session.userId as number;
  const locked = checkPasswordRateLimit(userId);
  if (locked) {
    res.status(429).json({ error: locked });
    return false;
  }
  const ok = await loginPasswordMatches(userId, password);
  if (!ok) {
    recordPasswordFailure(userId);
    const companyId = companyIdOf(req);
    if (companyId) {
      await writeAudit({
        companyId,
        admin: { userId, name: req.session.username || req.session.name || "Admin" },
        actionType: "password_verification_failed",
        previousValues: null,
        newValues: { action: req.body?.action || "save" },
        success: false,
      }).catch(() => undefined);
    }
    res.status(401).json({ error: "Incorrect administrator password. Please try again." });
    return false;
  }
  clearPasswordFailures(userId);
  return true;
}

function adminOf(req: any) {
  return {
    userId: req.session.userId as number,
    name: String(req.session.username || req.session.name || "Admin"),
  };
}

function mapPayload(body: any): SaveConfigPayload {
  return {
    name: String(body.name || "").trim(),
    effectiveFrom: String(body.effectiveFrom || body.effective_from || "").slice(0, 10),
    effectiveTo: body.effectiveTo ?? body.effective_to ?? null,
    citizenshipStatus: body.citizenshipStatus || body.citizenship_status || "citizen",
    prYear: body.prYear ?? body.pr_year ?? null,
    contributionType: body.contributionType || body.contribution_type || "full",
    ordinaryWageCeiling: Number(body.ordinaryWageCeiling ?? body.ordinary_wage_ceiling ?? 8000),
    additionalWageCeiling: Number(body.additionalWageCeiling ?? body.additional_wage_ceiling ?? 102000),
    monthlyWageThreshold: Number(body.monthlyWageThreshold ?? body.monthly_wage_threshold ?? 50),
    maxContribution: body.maxContribution ?? body.max_contribution ?? null,
    currency: body.currency || "SGD",
    status: body.status || "draft",
    remarks: body.remarks ?? null,
    ageGroups: (body.ageGroups || body.age_groups || []).map((g: any, i: number) => ({
      ageGroupKey: g.ageGroupKey || g.age_group_key || `group_${i}`,
      ageGroupLabel: g.ageGroupLabel || g.age_group_label || `Group ${i + 1}`,
      ageMin: Number(g.ageMin ?? g.age_min ?? 0),
      ageMax: g.ageMax == null && g.age_max == null ? null : Number(g.ageMax ?? g.age_max),
      employerPercent: Number(g.employerPercent ?? g.employer_percent ?? 0),
      employeePercent: Number(g.employeePercent ?? g.employee_percent ?? 0),
      sortOrder: Number(g.sortOrder ?? g.sort_order ?? i + 1),
    })),
    wageBands: body.wageBands || body.wage_bands
      ? (body.wageBands || body.wage_bands).map((b: any, i: number) => ({
          bandKey: b.bandKey || b.band_key || `band_${i}`,
          bandLabel: b.bandLabel || b.band_label || `Band ${i + 1}`,
          wageType: b.wageType || b.wage_type || "OW",
          minWage: Number(b.minWage ?? b.min_wage ?? 0),
          maxWage: b.maxWage == null && b.max_wage == null ? null : Number(b.maxWage ?? b.max_wage),
          employerPercent: b.employerPercent ?? b.employer_percent ?? null,
          employeePercent: b.employeePercent ?? b.employee_percent ?? null,
          notes: b.notes ?? null,
          sortOrder: Number(b.sortOrder ?? b.sort_order ?? i + 1),
        }))
      : undefined,
    changeReason: body.changeReason || body.change_reason || null,
  };
}

router.get("/cpf/summary", async (req, res) => {
  if (!requireAuth(req, res)) return;
  const companyId = companyIdOf(req);
  if (!companyId) return void res.status(400).json({ error: "Company required" });
  try {
    const summary = await getSummary(companyId);
    res.json(summary);
  } catch (e: any) {
    res.status(500).json({ error: e.message || "Failed to load CPF summary" });
  }
});

router.get("/cpf/configurations", async (req, res) => {
  if (!requireAuth(req, res)) return;
  const companyId = companyIdOf(req);
  if (!companyId) return void res.status(400).json({ error: "Company required" });
  try {
    const list = await listConfigurations(companyId);
    res.json(list);
  } catch (e: any) {
    res.status(500).json({ error: e.message || "Failed to list configurations" });
  }
});

router.get("/cpf/configurations/upcoming", async (req, res) => {
  if (!requireAuth(req, res)) return;
  const companyId = companyIdOf(req);
  if (!companyId) return void res.status(400).json({ error: "Company required" });
  try {
    const summary = await getSummary(companyId);
    res.json(summary.upcomingRateChanges);
  } catch (e: any) {
    res.status(500).json({ error: e.message || "Failed to load upcoming rates" });
  }
});

router.get("/cpf/configurations/history", async (req, res) => {
  if (!requireAuth(req, res)) return;
  const companyId = companyIdOf(req);
  if (!companyId) return void res.status(400).json({ error: "Company required" });
  try {
    const list = await listConfigurations(companyId);
    const year = req.query.year ? Number(req.query.year) : null;
    const status = req.query.status ? String(req.query.status) : null;
    const ageGroup = req.query.ageGroup ? String(req.query.ageGroup) : null;
    const category = req.query.category ? String(req.query.category) : null;

    const filtered = list.filter((c) => {
      if (year && !String(c.effective_from).startsWith(String(year)) && !(c.effective_to && String(c.effective_to).startsWith(String(year)))) {
        return false;
      }
      if (status && c.status !== status) return false;
      if (category && c.citizenship_status !== category) return false;
      if (ageGroup && !c.ageGroups.some((g) => g.age_group_key === ageGroup || g.age_group_label === ageGroup)) {
        return false;
      }
      return true;
    });

    const flat = filtered.flatMap((c) =>
      c.ageGroups.map((g) => ({
        configurationId: c.id,
        configurationName: c.name,
        effectiveFrom: c.effective_from,
        effectiveTo: c.effective_to,
        ageGroup: g.age_group_label,
        ageGroupKey: g.age_group_key,
        employerPercent: Number(g.employer_percent),
        employeePercent: Number(g.employee_percent),
        totalPercent: Number(g.employer_percent) + Number(g.employee_percent),
        status: c.status,
        version: c.version,
        createdBy: c.created_by,
        createdAt: c.created_at,
        citizenshipStatus: c.citizenship_status,
      })),
    );
    res.json(flat);
  } catch (e: any) {
    res.status(500).json({ error: e.message || "Failed to load history" });
  }
});

router.get("/cpf/configurations/:id", async (req, res) => {
  if (!requireAuth(req, res)) return;
  const companyId = companyIdOf(req);
  if (!companyId) return void res.status(400).json({ error: "Company required" });
  try {
    const cfg = await getConfigurationById(companyId, Number(req.params.id));
    if (!cfg) return void res.status(404).json({ error: "Not found" });
    res.json(cfg);
  } catch (e: any) {
    res.status(500).json({ error: e.message || "Failed to load configuration" });
  }
});

router.get("/cpf/rates/effective", async (req, res) => {
  if (!requireAuth(req, res)) return;
  const companyId = companyIdOf(req);
  if (!companyId) return void res.status(400).json({ error: "Company required" });
  try {
    const year = Number(req.query.year || new Date().getFullYear());
    const month = Number(req.query.month || new Date().getMonth() + 1);
    const citizenship = String(req.query.citizenship || "citizen") as CpfCitizenship;
    const sprYear = req.query.sprYear != null ? (Number(req.query.sprYear) as CpfPrYear) : null;
    const result = await getEffectiveConfiguration(companyId, year, month, citizenship, sprYear);
    res.json(result);
  } catch (e: any) {
    res.status(500).json({ error: e.message || "Failed to load effective rates" });
  }
});

router.post("/cpf/calculate", async (req, res) => {
  if (!requireAuth(req, res)) return;
  const companyId = companyIdOf(req);
  if (!companyId) return void res.status(400).json({ error: "Company required" });
  try {
    const body = req.body || {};
    const payrollMonth = String(body.payrollMonth || "");
    let year = Number(body.payrollYear);
    let month = Number(body.month || body.payrollMonthNum);
    if (payrollMonth.includes("-")) {
      const [y, m] = payrollMonth.split("-").map(Number);
      year = y;
      month = m;
    }
    if (!year || !month) {
      return void res.status(422).json({ error: "payrollMonth (YYYY-MM) is required" });
    }
    const result = await calculateCpfForCompany(companyId, {
      dateOfBirth: body.dateOfBirth || body.dob,
      payrollYear: year,
      payrollMonth: month,
      ordinaryWages: Number(body.ordinaryWages ?? body.monthlyBasicSalary ?? 0),
      additionalWages: Number(body.additionalWages ?? 0),
      citizenshipStatus: (body.citizenshipStatus || "citizen") as CpfCitizenship,
      sprYear: body.sprYear != null ? (Number(body.sprYear) as CpfPrYear) : body.prYear != null ? (Number(body.prYear) as CpfPrYear) : null,
    });
    res.json(result);
  } catch (e: any) {
    res.status(500).json({ error: e.message || "CPF calculation failed" });
  }
});

router.get("/cpf/audit-history", async (req, res) => {
  if (!requireAuth(req, res)) return;
  const companyId = companyIdOf(req);
  if (!companyId) return void res.status(400).json({ error: "Company required" });
  try {
    const rows = await listAuditHistory(companyId, Number(req.query.limit) || 100);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message || "Failed to load audit history" });
  }
});

router.post("/cpf/configurations", async (req, res) => {
  if (!requireAdmin(req, res)) return;
  const companyId = companyIdOf(req);
  if (!companyId) return void res.status(400).json({ error: "Company required" });
  if (!(await verifyAdminPassword(req, res))) return;
  try {
    const payload = mapPayload(req.body);
    if (!payload.name || !payload.effectiveFrom) {
      return void res.status(422).json({ error: "Name and Effective From are required." });
    }
    const created = await createConfiguration(companyId, payload, adminOf(req));
    res.status(201).json({ message: "CPF configuration updated successfully.", configuration: created });
  } catch (e: any) {
    res.status(e.status || 500).json({ error: e.message || "Failed to create configuration" });
  }
});

router.put("/cpf/configurations/:id", async (req, res) => {
  if (!requireAdmin(req, res)) return;
  const companyId = companyIdOf(req);
  if (!companyId) return void res.status(400).json({ error: "Company required" });
  if (!(await verifyAdminPassword(req, res))) return;
  try {
    const payload = mapPayload(req.body);
    if (!payload.name || !payload.effectiveFrom) {
      return void res.status(422).json({ error: "Name and Effective From are required." });
    }
    const updated = await updateConfiguration(companyId, Number(req.params.id), payload, adminOf(req));
    res.json({ message: "CPF configuration updated successfully.", configuration: updated });
  } catch (e: any) {
    res.status(e.status || 500).json({ error: e.message || "Failed to update configuration" });
  }
});

router.post("/cpf/configurations/:id/duplicate", async (req, res) => {
  if (!requireAdmin(req, res)) return;
  const companyId = companyIdOf(req);
  if (!companyId) return void res.status(400).json({ error: "Company required" });
  if (!(await verifyAdminPassword(req, res))) return;
  try {
    const created = await duplicateConfiguration(companyId, Number(req.params.id), adminOf(req));
    res.status(201).json({ message: "CPF configuration updated successfully.", configuration: created });
  } catch (e: any) {
    res.status(e.status || 500).json({ error: e.message || "Failed to duplicate configuration" });
  }
});

export default router;
