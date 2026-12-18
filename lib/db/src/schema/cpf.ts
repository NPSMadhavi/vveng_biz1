import {
  pgTable,
  serial,
  integer,
  text,
  numeric,
  timestamp,
  date,
  jsonb,
  index,
} from "drizzle-orm/pg-core";

/** Company-scoped CPF rate configuration with effective dates. */
export const cpfConfigurationsTable = pgTable(
  "cpf_configurations",
  {
    id: serial("id").primaryKey(),
    companyId: integer("company_id").notNull(),
    name: text("name").notNull(),
    effectiveFrom: date("effective_from").notNull(),
    effectiveTo: date("effective_to"),
    citizenshipStatus: text("citizenship_status").notNull().default("citizen"),
    /** null | 1 | 2 | 3 — PR year when citizenship_status = pr */
    prYear: integer("pr_year"),
    contributionType: text("contribution_type").notNull().default("full"),
    ordinaryWageCeiling: numeric("ordinary_wage_ceiling", { precision: 12, scale: 2 }).notNull().default("8000"),
    additionalWageCeiling: numeric("additional_wage_ceiling", { precision: 12, scale: 2 }).notNull().default("102000"),
    monthlyWageThreshold: numeric("monthly_wage_threshold", { precision: 12, scale: 2 }).notNull().default("50"),
    maxContribution: numeric("max_contribution", { precision: 12, scale: 2 }),
    currency: text("currency").notNull().default("SGD"),
    status: text("status").notNull().default("draft"),
    version: integer("version").notNull().default(1),
    remarks: text("remarks"),
    createdBy: integer("created_by"),
    updatedBy: integer("updated_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("cpf_cfg_company_idx").on(t.companyId),
    index("cpf_cfg_effective_idx").on(t.companyId, t.effectiveFrom, t.effectiveTo),
    index("cpf_cfg_status_idx").on(t.companyId, t.status),
  ],
);

export const cpfAgeGroupRatesTable = pgTable(
  "cpf_age_group_rates",
  {
    id: serial("id").primaryKey(),
    configurationId: integer("configuration_id").notNull(),
    ageGroupKey: text("age_group_key").notNull(),
    ageGroupLabel: text("age_group_label").notNull(),
    ageMin: integer("age_min").notNull(),
    /** Inclusive upper bound; null = no upper limit */
    ageMax: integer("age_max"),
    employerPercent: numeric("employer_percent", { precision: 6, scale: 3 }).notNull(),
    employeePercent: numeric("employee_percent", { precision: 6, scale: 3 }).notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("cpf_age_cfg_idx").on(t.configurationId),
  ],
);

export const cpfWageBandsTable = pgTable(
  "cpf_wage_bands",
  {
    id: serial("id").primaryKey(),
    configurationId: integer("configuration_id").notNull(),
    bandKey: text("band_key").notNull(),
    bandLabel: text("band_label").notNull(),
    wageType: text("wage_type").notNull().default("OW"),
    minWage: numeric("min_wage", { precision: 12, scale: 2 }).notNull().default("0"),
    maxWage: numeric("max_wage", { precision: 12, scale: 2 }),
    employerPercent: numeric("employer_percent", { precision: 6, scale: 3 }),
    employeePercent: numeric("employee_percent", { precision: 6, scale: 3 }),
    notes: text("notes"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("cpf_wage_cfg_idx").on(t.configurationId),
  ],
);

export const cpfAuditLogsTable = pgTable(
  "cpf_audit_logs",
  {
    id: serial("id").primaryKey(),
    companyId: integer("company_id").notNull(),
    configurationId: integer("configuration_id"),
    adminUserId: integer("admin_user_id"),
    adminName: text("admin_name"),
    actionType: text("action_type").notNull(),
    previousValues: jsonb("previous_values"),
    newValues: jsonb("new_values"),
    effectiveFrom: date("effective_from"),
    effectiveTo: date("effective_to"),
    changeReason: text("change_reason"),
    configurationVersion: integer("configuration_version"),
    success: integer("success").notNull().default(1),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("cpf_audit_company_idx").on(t.companyId),
    index("cpf_audit_created_idx").on(t.companyId, t.createdAt),
  ],
);

export type CpfConfigurationRecord = typeof cpfConfigurationsTable.$inferSelect;
export type CpfAgeGroupRateRecord = typeof cpfAgeGroupRatesTable.$inferSelect;
export type CpfWageBandRecord = typeof cpfWageBandsTable.$inferSelect;
export type CpfAuditLogRecord = typeof cpfAuditLogsTable.$inferSelect;
