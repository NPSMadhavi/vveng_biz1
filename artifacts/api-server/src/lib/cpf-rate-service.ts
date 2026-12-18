/**
 * CPF Rate Management — DB persistence, seeding, effective-date lookup, audit.
 */
import { pool } from "@workspace/db";
import {
  BUILTIN_RATE_TABLE_2026,
  BUILTIN_RATE_TABLE_2027,
  DEFAULT_FULL_RATES_2026,
  DEFAULT_FULL_RATES_2027,
  DEFAULT_PR_YEAR1,
  DEFAULT_PR_YEAR2,
  calculateCPF,
  datesOverlap,
  getBuiltinRateTableForDate,
  type CalculateCpfResult,
  type CpfAgeGroupRate,
  type CpfCitizenship,
  type CpfPrYear,
  type CpfRateTable,
} from "./cpf-engine.js";

let schemaReady: Promise<void> | null = null;

export async function ensureCpfSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const stmts = [
        `CREATE TABLE IF NOT EXISTS cpf_configurations (
          id serial PRIMARY KEY,
          company_id integer NOT NULL,
          name text NOT NULL,
          effective_from date NOT NULL,
          effective_to date,
          citizenship_status text NOT NULL DEFAULT 'citizen',
          pr_year integer,
          contribution_type text NOT NULL DEFAULT 'full',
          ordinary_wage_ceiling numeric(12,2) NOT NULL DEFAULT 8000,
          additional_wage_ceiling numeric(12,2) NOT NULL DEFAULT 102000,
          monthly_wage_threshold numeric(12,2) NOT NULL DEFAULT 50,
          max_contribution numeric(12,2),
          currency text NOT NULL DEFAULT 'SGD',
          status text NOT NULL DEFAULT 'draft',
          version integer NOT NULL DEFAULT 1,
          remarks text,
          created_by integer,
          updated_by integer,
          created_at timestamptz NOT NULL DEFAULT NOW(),
          updated_at timestamptz NOT NULL DEFAULT NOW()
        )`,
        `CREATE TABLE IF NOT EXISTS cpf_age_group_rates (
          id serial PRIMARY KEY,
          configuration_id integer NOT NULL REFERENCES cpf_configurations(id) ON DELETE CASCADE,
          age_group_key text NOT NULL,
          age_group_label text NOT NULL,
          age_min integer NOT NULL,
          age_max integer,
          employer_percent numeric(6,3) NOT NULL,
          employee_percent numeric(6,3) NOT NULL,
          sort_order integer NOT NULL DEFAULT 0,
          created_at timestamptz NOT NULL DEFAULT NOW(),
          updated_at timestamptz NOT NULL DEFAULT NOW()
        )`,
        `CREATE TABLE IF NOT EXISTS cpf_wage_bands (
          id serial PRIMARY KEY,
          configuration_id integer NOT NULL REFERENCES cpf_configurations(id) ON DELETE CASCADE,
          band_key text NOT NULL,
          band_label text NOT NULL,
          wage_type text NOT NULL DEFAULT 'OW',
          min_wage numeric(12,2) NOT NULL DEFAULT 0,
          max_wage numeric(12,2),
          employer_percent numeric(6,3),
          employee_percent numeric(6,3),
          notes text,
          sort_order integer NOT NULL DEFAULT 0,
          created_at timestamptz NOT NULL DEFAULT NOW(),
          updated_at timestamptz NOT NULL DEFAULT NOW()
        )`,
        `CREATE TABLE IF NOT EXISTS cpf_audit_logs (
          id serial PRIMARY KEY,
          company_id integer NOT NULL,
          configuration_id integer,
          admin_user_id integer,
          admin_name text,
          action_type text NOT NULL,
          previous_values jsonb,
          new_values jsonb,
          effective_from date,
          effective_to date,
          change_reason text,
          configuration_version integer,
          success integer NOT NULL DEFAULT 1,
          created_at timestamptz NOT NULL DEFAULT NOW()
        )`,
        `CREATE INDEX IF NOT EXISTS cpf_cfg_company_idx ON cpf_configurations(company_id)`,
        `CREATE INDEX IF NOT EXISTS cpf_cfg_effective_idx ON cpf_configurations(company_id, effective_from, effective_to)`,
        `CREATE INDEX IF NOT EXISTS cpf_age_cfg_idx ON cpf_age_group_rates(configuration_id)`,
        `CREATE INDEX IF NOT EXISTS cpf_wage_cfg_idx ON cpf_wage_bands(configuration_id)`,
        `CREATE INDEX IF NOT EXISTS cpf_audit_company_idx ON cpf_audit_logs(company_id)`,
        `ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS cpf_snapshot jsonb`,
        `ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS cpf_employee_rate numeric(6,3)`,
        `ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS cpf_employer_rate numeric(6,3)`,
        `ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS cpf_configuration_id integer`,
        `ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS cpf_configuration_version integer`,
      ];
      for (const sql of stmts) {
        await pool.query(sql);
      }
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  await schemaReady;
}

export type CpfConfigRow = {
  id: number;
  company_id: number;
  name: string;
  effective_from: string;
  effective_to: string | null;
  citizenship_status: string;
  pr_year: number | null;
  contribution_type: string;
  ordinary_wage_ceiling: string;
  additional_wage_ceiling: string;
  monthly_wage_threshold: string;
  max_contribution: string | null;
  currency: string;
  status: string;
  version: number;
  remarks: string | null;
  created_by: number | null;
  updated_by: number | null;
  created_at: string;
  updated_at: string;
};

export type CpfAgeRow = {
  id: number;
  configuration_id: number;
  age_group_key: string;
  age_group_label: string;
  age_min: number;
  age_max: number | null;
  employer_percent: string;
  employee_percent: string;
  sort_order: number;
};

export type CpfWageRow = {
  id: number;
  configuration_id: number;
  band_key: string;
  band_label: string;
  wage_type: string;
  min_wage: string;
  max_wage: string | null;
  employer_percent: string | null;
  employee_percent: string | null;
  notes: string | null;
  sort_order: number;
};

function toIsoDate(d: Date | string): string {
  if (typeof d === "string") return d.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function ageRowsToTable(
  cfg: CpfConfigRow,
  ages: CpfAgeRow[],
  wages?: CpfWageRow[],
): CpfRateTable {
  const ageGroups: CpfAgeGroupRate[] = ages.map((a) => ({
    ageGroupKey: a.age_group_key,
    ageGroupLabel: a.age_group_label,
    ageMin: a.age_min,
    ageMax: a.age_max,
    employerPercent: Number(a.employer_percent),
    employeePercent: Number(a.employee_percent),
    sortOrder: a.sort_order,
  }));
  return {
    ordinaryWageCeiling: Number(cfg.ordinary_wage_ceiling) || 8000,
    additionalWageCeiling: Number(cfg.additional_wage_ceiling) || 102000,
    monthlyWageThreshold: Number(cfg.monthly_wage_threshold) || 50,
    ageGroups: ageGroups.length ? ageGroups : DEFAULT_FULL_RATES_2026,
    prYear1: DEFAULT_PR_YEAR1,
    prYear2: DEFAULT_PR_YEAR2,
  };
}

async function insertAgeGroups(configurationId: number, groups: CpfAgeGroupRate[]): Promise<void> {
  for (const g of groups) {
    await pool.query(
      `INSERT INTO cpf_age_group_rates
        (configuration_id, age_group_key, age_group_label, age_min, age_max, employer_percent, employee_percent, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        configurationId,
        g.ageGroupKey,
        g.ageGroupLabel,
        g.ageMin,
        g.ageMax,
        g.employerPercent,
        g.employeePercent,
        g.sortOrder ?? 0,
      ],
    );
  }
}

async function insertDefaultWageBands(configurationId: number): Promise<void> {
  const bands = [
    { key: "ow", label: "Ordinary Wages", type: "OW", min: 0, max: 8000, notes: "Monthly OW subject to OW ceiling" },
    { key: "aw", label: "Additional Wages", type: "AW", min: 0, max: 102000, notes: "Annual AW subject to AW ceiling" },
    { key: "tw", label: "Total Wages", type: "TW", min: 0, max: null, notes: "OW + AW for contribution base" },
  ];
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    await pool.query(
      `INSERT INTO cpf_wage_bands
        (configuration_id, band_key, band_label, wage_type, min_wage, max_wage, notes, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [configurationId, b.key, b.label, b.type, b.min, b.max, b.notes, i + 1],
    );
  }
}

// The settings page loads summary, configurations and history concurrently.
const pendingSeeds = new Map<number, Promise<void>>();

export async function seedDefaultConfigurations(companyId: number, userId?: number | null): Promise<void> {
  let pending = pendingSeeds.get(companyId);
  if (!pending) {
    pending = seedCompanyDefaults(companyId, userId).finally(() => pendingSeeds.delete(companyId));
    pendingSeeds.set(companyId, pending);
  }
  return pending;
}

async function seedCompanyDefaults(companyId: number, userId?: number | null): Promise<void> {
  await ensureCpfSchema();
  const existing = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM cpf_configurations WHERE company_id = $1`,
    [companyId],
  );
  if (Number(existing.rows[0]?.count || 0) > 0) return;

  const insertCfg = async (
    name: string,
    from: string,
    to: string | null,
    groups: CpfAgeGroupRate[],
    status: string,
  ) => {
    const r = await pool.query<{ id: number }>(
      `INSERT INTO cpf_configurations
        (company_id, name, effective_from, effective_to, citizenship_status, contribution_type,
         ordinary_wage_ceiling, additional_wage_ceiling, monthly_wage_threshold, currency, status, version, remarks, created_by, updated_by)
       VALUES ($1,$2,$3,$4,'citizen','full',8000,102000,50,'SGD',$5,1,$6,$7,$7)
       RETURNING id`,
      [
        companyId,
        name,
        from,
        to,
        status,
        "Seeded from official CPF contribution rates",
        userId ?? null,
      ],
    );
    const id = r.rows[0].id;
    await insertAgeGroups(id, groups);
    await insertDefaultWageBands(id);
    return id;
  };

  await insertCfg("CPF Full Rates 2026", "2026-01-01", "2026-12-31", DEFAULT_FULL_RATES_2026, "active");
  await insertCfg("CPF Full Rates 2027", "2027-01-01", null, DEFAULT_FULL_RATES_2027, "active");
}

export async function listConfigurations(companyId: number): Promise<
  Array<CpfConfigRow & { ageGroups: CpfAgeRow[]; wageBands: CpfWageRow[] }>
> {
  await ensureCpfSchema();
  await seedDefaultConfigurations(companyId);
  const cfgs = await pool.query<CpfConfigRow>(
    `SELECT * FROM cpf_configurations WHERE company_id = $1 ORDER BY effective_from DESC, id DESC`,
    [companyId],
  );
  const result = [];
  for (const cfg of cfgs.rows) {
    const ages = await pool.query<CpfAgeRow>(
      `SELECT * FROM cpf_age_group_rates WHERE configuration_id = $1 ORDER BY sort_order, age_min`,
      [cfg.id],
    );
    const wages = await pool.query<CpfWageRow>(
      `SELECT * FROM cpf_wage_bands WHERE configuration_id = $1 ORDER BY sort_order, id`,
      [cfg.id],
    );
    result.push({ ...cfg, ageGroups: ages.rows, wageBands: wages.rows });
  }
  return result;
}

export async function getConfigurationById(
  companyId: number,
  id: number,
): Promise<(CpfConfigRow & { ageGroups: CpfAgeRow[]; wageBands: CpfWageRow[] }) | null> {
  await ensureCpfSchema();
  const r = await pool.query<CpfConfigRow>(
    `SELECT * FROM cpf_configurations WHERE id = $1 AND company_id = $2`,
    [id, companyId],
  );
  const cfg = r.rows[0];
  if (!cfg) return null;
  const ages = await pool.query<CpfAgeRow>(
    `SELECT * FROM cpf_age_group_rates WHERE configuration_id = $1 ORDER BY sort_order, age_min`,
    [cfg.id],
  );
  const wages = await pool.query<CpfWageRow>(
    `SELECT * FROM cpf_wage_bands WHERE configuration_id = $1 ORDER BY sort_order, id`,
    [cfg.id],
  );
  return { ...cfg, ageGroups: ages.rows, wageBands: wages.rows };
}

function matchesCategory(
  cfg: CpfConfigRow,
  citizenship: CpfCitizenship,
  sprYear?: CpfPrYear | null,
): boolean {
  const status = (cfg.citizenship_status || "citizen").toLowerCase();
  if (status === "all" || status === "full") return citizenship !== "foreigner";
  if (citizenship === "citizen") return status === "citizen";
  if (citizenship === "pr") {
    if (status === "pr" || status === "spr") {
      if (cfg.pr_year == null) return true;
      return Number(cfg.pr_year) === Number(sprYear ?? 3);
    }
    // Full-rate citizen configs also apply to PR 3rd year onwards
    if (status === "citizen" && (sprYear == null || sprYear === 3)) return true;
  }
  return false;
}

export async function getEffectiveConfiguration(
  companyId: number,
  payrollYear: number,
  payrollMonth: number,
  citizenship: CpfCitizenship = "citizen",
  sprYear?: CpfPrYear | null,
): Promise<{
  config: CpfConfigRow | null;
  ageGroups: CpfAgeRow[];
  wageBands: CpfWageRow[];
  rateTable: CpfRateTable;
}> {
  await ensureCpfSchema();
  await seedDefaultConfigurations(companyId);

  const payrollDate = `${payrollYear}-${String(payrollMonth).padStart(2, "0")}-01`;
  const r = await pool.query<CpfConfigRow>(
    `SELECT * FROM cpf_configurations
     WHERE company_id = $1
       AND status IN ('active', 'expired')
       AND effective_from <= $2::date
       AND (effective_to IS NULL OR effective_to >= $2::date)
     ORDER BY
       CASE WHEN citizenship_status = $3 THEN 0 ELSE 1 END,
       effective_from DESC,
       id DESC`,
    [companyId, payrollDate, citizenship === "pr" ? "pr" : "citizen"],
  );

  const candidates = r.rows.filter((c) => matchesCategory(c, citizenship, sprYear));
  const cfg = candidates[0] ?? null;

  if (!cfg) {
    return {
      config: null,
      ageGroups: [],
      wageBands: [],
      rateTable: getBuiltinRateTableForDate(payrollYear, payrollMonth),
    };
  }

  const ages = await pool.query<CpfAgeRow>(
    `SELECT * FROM cpf_age_group_rates WHERE configuration_id = $1 ORDER BY sort_order, age_min`,
    [cfg.id],
  );
  const wages = await pool.query<CpfWageRow>(
    `SELECT * FROM cpf_wage_bands WHERE configuration_id = $1 ORDER BY sort_order, id`,
    [cfg.id],
  );

  return {
    config: cfg,
    ageGroups: ages.rows,
    wageBands: wages.rows,
    rateTable: ageRowsToTable(cfg, ages.rows, wages.rows),
  };
}

export async function calculateCpfForCompany(
  companyId: number,
  params: {
    dateOfBirth?: string | Date | null;
    payrollYear: number;
    payrollMonth: number;
    ordinaryWages: number;
    additionalWages?: number;
    citizenshipStatus: CpfCitizenship;
    sprYear?: CpfPrYear | null;
  },
): Promise<CalculateCpfResult> {
  const { config, rateTable } = await getEffectiveConfiguration(
    companyId,
    params.payrollYear,
    params.payrollMonth,
    params.citizenshipStatus,
    params.sprYear,
  );
  return calculateCPF({
    ...params,
    rateTable,
    configurationId: config?.id ?? null,
    configurationName: config?.name ?? null,
    configurationVersion: config?.version ?? null,
    effectiveFrom: config?.effective_from ? toIsoDate(config.effective_from) : null,
    effectiveTo: config?.effective_to ? toIsoDate(config.effective_to) : null,
  });
}

export type SaveConfigPayload = {
  name: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  citizenshipStatus?: string;
  prYear?: number | null;
  contributionType?: string;
  ordinaryWageCeiling?: number;
  additionalWageCeiling?: number;
  monthlyWageThreshold?: number;
  maxContribution?: number | null;
  currency?: string;
  status?: string;
  remarks?: string | null;
  ageGroups: Array<{
    ageGroupKey: string;
    ageGroupLabel: string;
    ageMin: number;
    ageMax: number | null;
    employerPercent: number;
    employeePercent: number;
    sortOrder?: number;
  }>;
  wageBands?: Array<{
    bandKey: string;
    bandLabel: string;
    wageType?: string;
    minWage?: number;
    maxWage?: number | null;
    employerPercent?: number | null;
    employeePercent?: number | null;
    notes?: string | null;
    sortOrder?: number;
  }>;
  changeReason?: string;
};

async function assertNoOverlap(
  companyId: number,
  citizenshipStatus: string,
  prYear: number | null | undefined,
  effectiveFrom: string,
  effectiveTo: string | null | undefined,
  excludeId?: number,
): Promise<void> {
  const r = await pool.query<CpfConfigRow>(
    `SELECT * FROM cpf_configurations
     WHERE company_id = $1
       AND status IN ('active', 'draft')
       AND citizenship_status = $2
       AND ($3::int IS NULL OR pr_year IS NULL OR pr_year = $3)`,
    [companyId, citizenshipStatus, prYear ?? null],
  );
  for (const row of r.rows) {
    if (excludeId && row.id === excludeId) continue;
    if (datesOverlap(effectiveFrom, effectiveTo, toIsoDate(row.effective_from), row.effective_to ? toIsoDate(row.effective_to) : null)) {
      throw Object.assign(
        new Error(
          `Overlapping effective dates with configuration "${row.name}" (${toIsoDate(row.effective_from)} – ${row.effective_to ? toIsoDate(row.effective_to) : "open"}).`,
        ),
        { status: 422 },
      );
    }
  }
}

function validateAgeGroups(ageGroups: SaveConfigPayload["ageGroups"]): void {
  if (!ageGroups?.length) {
    throw Object.assign(new Error("At least one age group is required."), { status: 422 });
  }
  for (const g of ageGroups) {
    if (g.employerPercent < 0 || g.employeePercent < 0) {
      throw Object.assign(new Error("Percentages cannot be negative."), { status: 422 });
    }
    if (g.employerPercent > 100 || g.employeePercent > 100) {
      throw Object.assign(new Error("Percentages cannot exceed 100."), { status: 422 });
    }
  }
}

export async function createConfiguration(
  companyId: number,
  payload: SaveConfigPayload,
  admin: { userId: number; name: string },
): Promise<CpfConfigRow & { ageGroups: CpfAgeRow[]; wageBands: CpfWageRow[] }> {
  await ensureCpfSchema();
  validateAgeGroups(payload.ageGroups);
  const citizenshipStatus = payload.citizenshipStatus || "citizen";
  const status = payload.status || "draft";
  if (status === "active") {
    await assertNoOverlap(
      companyId,
      citizenshipStatus,
      payload.prYear,
      payload.effectiveFrom,
      payload.effectiveTo,
    );
  }

  const r = await pool.query<CpfConfigRow>(
    `INSERT INTO cpf_configurations
      (company_id, name, effective_from, effective_to, citizenship_status, pr_year, contribution_type,
       ordinary_wage_ceiling, additional_wage_ceiling, monthly_wage_threshold, max_contribution,
       currency, status, version, remarks, created_by, updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,1,$14,$15,$15)
     RETURNING *`,
    [
      companyId,
      payload.name,
      payload.effectiveFrom,
      payload.effectiveTo || null,
      citizenshipStatus,
      payload.prYear ?? null,
      payload.contributionType || "full",
      payload.ordinaryWageCeiling ?? 8000,
      payload.additionalWageCeiling ?? 102000,
      payload.monthlyWageThreshold ?? 50,
      payload.maxContribution ?? null,
      payload.currency || "SGD",
      status,
      payload.remarks ?? null,
      admin.userId,
    ],
  );
  const cfg = r.rows[0];
  await insertAgeGroups(
    cfg.id,
    payload.ageGroups.map((g, i) => ({
      ageGroupKey: g.ageGroupKey,
      ageGroupLabel: g.ageGroupLabel,
      ageMin: g.ageMin,
      ageMax: g.ageMax,
      employerPercent: g.employerPercent,
      employeePercent: g.employeePercent,
      sortOrder: g.sortOrder ?? i + 1,
    })),
  );
  if (payload.wageBands?.length) {
    for (let i = 0; i < payload.wageBands.length; i++) {
      const b = payload.wageBands[i];
      await pool.query(
        `INSERT INTO cpf_wage_bands
          (configuration_id, band_key, band_label, wage_type, min_wage, max_wage, employer_percent, employee_percent, notes, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          cfg.id,
          b.bandKey,
          b.bandLabel,
          b.wageType || "OW",
          b.minWage ?? 0,
          b.maxWage ?? null,
          b.employerPercent ?? null,
          b.employeePercent ?? null,
          b.notes ?? null,
          b.sortOrder ?? i + 1,
        ],
      );
    }
  } else {
    await insertDefaultWageBands(cfg.id);
  }

  await writeAudit({
    companyId,
    configurationId: cfg.id,
    admin,
    actionType: "create",
    previousValues: null,
    newValues: payload,
    effectiveFrom: payload.effectiveFrom,
    effectiveTo: payload.effectiveTo,
    changeReason: payload.changeReason,
    configurationVersion: 1,
    success: true,
  });

  return (await getConfigurationById(companyId, cfg.id))!;
}

export async function updateConfiguration(
  companyId: number,
  id: number,
  payload: SaveConfigPayload,
  admin: { userId: number; name: string },
): Promise<CpfConfigRow & { ageGroups: CpfAgeRow[]; wageBands: CpfWageRow[] }> {
  await ensureCpfSchema();
  const existing = await getConfigurationById(companyId, id);
  if (!existing) {
    throw Object.assign(new Error("Configuration not found."), { status: 404 });
  }

  // If used by finalized payroll, force a new version instead of destructive edit
  const used = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM payroll_records
     WHERE company_id = $1 AND cpf_configuration_id = $2`,
    [companyId, id],
  );
  if (Number(used.rows[0]?.count || 0) > 0 && payload.status === "active") {
    // Close existing and create new version
    await pool.query(
      `UPDATE cpf_configurations SET status = 'expired', updated_at = NOW(), updated_by = $2 WHERE id = $1`,
      [id, admin.userId],
    );
    const created = await createConfiguration(
      companyId,
      {
        ...payload,
        name: payload.name || `${existing.name} (v${existing.version + 1})`,
      },
      admin,
    );
    await writeAudit({
      companyId,
      configurationId: created.id,
      admin,
      actionType: "version_replace",
      previousValues: existing,
      newValues: created,
      effectiveFrom: payload.effectiveFrom,
      effectiveTo: payload.effectiveTo,
      changeReason: payload.changeReason || "Configuration was used in payroll; created new version",
      configurationVersion: created.version,
      success: true,
    });
    return created;
  }

  validateAgeGroups(payload.ageGroups);
  const citizenshipStatus = payload.citizenshipStatus || existing.citizenship_status;
  const status = payload.status || existing.status;
  if (status === "active") {
    await assertNoOverlap(
      companyId,
      citizenshipStatus,
      payload.prYear ?? existing.pr_year,
      payload.effectiveFrom,
      payload.effectiveTo,
      id,
    );
  }

  const newVersion = existing.version + 1;
  await pool.query(
    `UPDATE cpf_configurations SET
      name = $2,
      effective_from = $3,
      effective_to = $4,
      citizenship_status = $5,
      pr_year = $6,
      contribution_type = $7,
      ordinary_wage_ceiling = $8,
      additional_wage_ceiling = $9,
      monthly_wage_threshold = $10,
      max_contribution = $11,
      currency = $12,
      status = $13,
      version = $14,
      remarks = $15,
      updated_by = $16,
      updated_at = NOW()
     WHERE id = $1 AND company_id = $17`,
    [
      id,
      payload.name,
      payload.effectiveFrom,
      payload.effectiveTo || null,
      citizenshipStatus,
      payload.prYear ?? null,
      payload.contributionType || existing.contribution_type,
      payload.ordinaryWageCeiling ?? Number(existing.ordinary_wage_ceiling),
      payload.additionalWageCeiling ?? Number(existing.additional_wage_ceiling),
      payload.monthlyWageThreshold ?? Number(existing.monthly_wage_threshold),
      payload.maxContribution ?? null,
      payload.currency || existing.currency,
      status,
      newVersion,
      payload.remarks ?? existing.remarks,
      admin.userId,
      companyId,
    ],
  );

  await pool.query(`DELETE FROM cpf_age_group_rates WHERE configuration_id = $1`, [id]);
  await insertAgeGroups(
    id,
    payload.ageGroups.map((g, i) => ({
      ageGroupKey: g.ageGroupKey,
      ageGroupLabel: g.ageGroupLabel,
      ageMin: g.ageMin,
      ageMax: g.ageMax,
      employerPercent: g.employerPercent,
      employeePercent: g.employeePercent,
      sortOrder: g.sortOrder ?? i + 1,
    })),
  );

  if (payload.wageBands) {
    await pool.query(`DELETE FROM cpf_wage_bands WHERE configuration_id = $1`, [id]);
    for (let i = 0; i < payload.wageBands.length; i++) {
      const b = payload.wageBands[i];
      await pool.query(
        `INSERT INTO cpf_wage_bands
          (configuration_id, band_key, band_label, wage_type, min_wage, max_wage, employer_percent, employee_percent, notes, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          id,
          b.bandKey,
          b.bandLabel,
          b.wageType || "OW",
          b.minWage ?? 0,
          b.maxWage ?? null,
          b.employerPercent ?? null,
          b.employeePercent ?? null,
          b.notes ?? null,
          b.sortOrder ?? i + 1,
        ],
      );
    }
  }

  await writeAudit({
    companyId,
    configurationId: id,
    admin,
    actionType: "update",
    previousValues: existing,
    newValues: payload,
    effectiveFrom: payload.effectiveFrom,
    effectiveTo: payload.effectiveTo,
    changeReason: payload.changeReason,
    configurationVersion: newVersion,
    success: true,
  });

  return (await getConfigurationById(companyId, id))!;
}

export async function duplicateConfiguration(
  companyId: number,
  id: number,
  admin: { userId: number; name: string },
): Promise<CpfConfigRow & { ageGroups: CpfAgeRow[]; wageBands: CpfWageRow[] }> {
  const existing = await getConfigurationById(companyId, id);
  if (!existing) {
    throw Object.assign(new Error("Configuration not found."), { status: 404 });
  }
  return createConfiguration(
    companyId,
    {
      name: `${existing.name} (Copy)`,
      effectiveFrom: toIsoDate(existing.effective_from),
      effectiveTo: existing.effective_to ? toIsoDate(existing.effective_to) : null,
      citizenshipStatus: existing.citizenship_status,
      prYear: existing.pr_year,
      contributionType: existing.contribution_type,
      ordinaryWageCeiling: Number(existing.ordinary_wage_ceiling),
      additionalWageCeiling: Number(existing.additional_wage_ceiling),
      monthlyWageThreshold: Number(existing.monthly_wage_threshold),
      maxContribution: existing.max_contribution != null ? Number(existing.max_contribution) : null,
      currency: existing.currency,
      status: "draft",
      remarks: existing.remarks,
      ageGroups: existing.ageGroups.map((g) => ({
        ageGroupKey: g.age_group_key,
        ageGroupLabel: g.age_group_label,
        ageMin: g.age_min,
        ageMax: g.age_max,
        employerPercent: Number(g.employer_percent),
        employeePercent: Number(g.employee_percent),
        sortOrder: g.sort_order,
      })),
      wageBands: existing.wageBands.map((b) => ({
        bandKey: b.band_key,
        bandLabel: b.band_label,
        wageType: b.wage_type,
        minWage: Number(b.min_wage),
        maxWage: b.max_wage != null ? Number(b.max_wage) : null,
        employerPercent: b.employer_percent != null ? Number(b.employer_percent) : null,
        employeePercent: b.employee_percent != null ? Number(b.employee_percent) : null,
        notes: b.notes,
        sortOrder: b.sort_order,
      })),
      changeReason: `Duplicated from configuration #${id}`,
    },
    admin,
  );
}

export async function writeAudit(params: {
  companyId: number;
  configurationId?: number | null;
  admin: { userId: number; name: string };
  actionType: string;
  previousValues: unknown;
  newValues: unknown;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  changeReason?: string | null;
  configurationVersion?: number | null;
  success: boolean;
}): Promise<void> {
  await ensureCpfSchema();
  await pool.query(
    `INSERT INTO cpf_audit_logs
      (company_id, configuration_id, admin_user_id, admin_name, action_type,
       previous_values, new_values, effective_from, effective_to, change_reason,
       configuration_version, success)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10,$11,$12)`,
    [
      params.companyId,
      params.configurationId ?? null,
      params.admin.userId,
      params.admin.name,
      params.actionType,
      JSON.stringify(params.previousValues ?? null),
      // Never persist passwords
      JSON.stringify(sanitizeAuditPayload(params.newValues)),
      params.effectiveFrom ?? null,
      params.effectiveTo ?? null,
      params.changeReason ?? null,
      params.configurationVersion ?? null,
      params.success ? 1 : 0,
    ],
  );
}

function sanitizeAuditPayload(value: unknown): unknown {
  if (value == null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(sanitizeAuditPayload);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (/password/i.test(k)) continue;
    out[k] = sanitizeAuditPayload(v);
  }
  return out;
}

export async function listAuditHistory(companyId: number, limit = 100) {
  await ensureCpfSchema();
  const r = await pool.query(
    `SELECT * FROM cpf_audit_logs WHERE company_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [companyId, limit],
  );
  return r.rows;
}

export async function getSummary(companyId: number) {
  await ensureCpfSchema();
  await seedDefaultConfigurations(companyId);
  const today = toIsoDate(new Date());
  const active = await pool.query<CpfConfigRow>(
    `SELECT * FROM cpf_configurations
     WHERE company_id = $1 AND status = 'active'
       AND effective_from <= $2::date
       AND (effective_to IS NULL OR effective_to >= $2::date)
     ORDER BY effective_from DESC LIMIT 1`,
    [companyId, today],
  );
  const upcoming = await pool.query<CpfConfigRow>(
    `SELECT * FROM cpf_configurations
     WHERE company_id = $1 AND status IN ('active','draft')
       AND effective_from > $2::date
     ORDER BY effective_from ASC LIMIT 5`,
    [companyId, today],
  );
  let ageGroupCount = 0;
  if (active.rows[0]) {
    const ages = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM cpf_age_group_rates WHERE configuration_id = $1`,
      [active.rows[0].id],
    );
    ageGroupCount = Number(ages.rows[0]?.count || 0);
  }
  return {
    activeConfiguration: active.rows[0] || null,
    currentEffectiveDate: active.rows[0]?.effective_from || null,
    totalAgeGroups: ageGroupCount,
    upcomingRateChanges: upcoming.rows,
  };
}

export { BUILTIN_RATE_TABLE_2026, BUILTIN_RATE_TABLE_2027 };
