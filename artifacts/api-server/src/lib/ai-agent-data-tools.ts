import { pool } from "@workspace/db";
import { dashboardTotals, metricScope, metricFunctions, type Scope } from "../services/metrics.js";
import { accessDenied, hasModuleAccess, type AgentAuthContext } from "./agent-rbac.js";
import { fuzzyRankRecords, stripNameQueryFiller } from "./ai-agent-name-search.js";
import { canAccessEntity, loadCompanyTxnMode } from "./ai-agent-access.js";
import {
  ENTITY_REGISTRY,
  getEntity,
  normalizeEntityKey as registryNormalizeEntityKey,
  openRecordPath,
  type TxnMode,
} from "./ai-agent-entity-registry.js";

function openPathFor(entity: string, id: number, mode: TxnMode, recordMode: "view" | "edit") {
  return openRecordPath(entity, id, mode, recordMode);
}

export interface DataEntityConfig {
  table: string;
  module: string;
  label: string;
  singular: string;
  nameCol: string;
  numberCol?: string;
  amountCol?: string;
  statusCol?: string;
  softDelete?: boolean;
  manpowerScoped?: boolean;
}

function fromRegistry(key: string): DataEntityConfig | null {
  const e = ENTITY_REGISTRY[key];
  if (!e) return null;
  return {
    table: e.table,
    module: e.module,
    label: e.label.toLowerCase(),
    singular: e.label.replace(/s$/i, "").toLowerCase(),
    nameCol: e.nameCol,
    numberCol: e.numberCol,
    amountCol: e.amountCol,
    statusCol: e.statusCol,
    softDelete: e.softDelete,
    manpowerScoped: e.manpowerScoped,
  };
}

export const DATA_ENTITIES: Record<string, DataEntityConfig> = {
  employees: fromRegistry("employees")!,
  customers: fromRegistry("customers")!,
  vendors: fromRegistry("vendors")!,
  sales_persons: fromRegistry("sales_persons")!,
  address_book: fromRegistry("address_book")!,
  invoices: fromRegistry("invoices")!,
  quotations: fromRegistry("quotations")!,
  sales_orders: fromRegistry("sales_orders")!,
  purchase_orders: fromRegistry("purchase_orders")!,
  vendor_invoices: fromRegistry("vendor_invoices")!,
  purchase_quotations: fromRegistry("purchase_quotations")!,
  credit_notes: fromRegistry("credit_notes")!,
  payroll: fromRegistry("payroll")!,
  delivery_orders: fromRegistry("delivery_orders")!,
  stock_items: fromRegistry("stock_items")!,
  employers: fromRegistry("employers")!,
  // Projects in the sidebar are the organizations on Projects > Organizations & Sites.
  projects: fromRegistry("projects")!,
  assets: fromRegistry("assets")!,
  licenses: fromRegistry("licenses")!,
  payroll_records: {
    table: "payroll_records",
    module: "payroll",
    label: "payroll records",
    singular: "payroll record",
    nameCol: "id",
    amountCol: "gross_pay",
    statusCol: "status",
    softDelete: true,
  },
};

export interface DataMetricConfig {
  module: string;
  label: string;
  unit: string;
}

export const DATA_METRICS: Record<string, DataMetricConfig> = {
  total_income: { module: "accounting_income", label: "total income", unit: "SGD" },
  total_expenses: { module: "accounting_expenses", label: "total expenses", unit: "SGD" },
  profit_loss: { module: "accounting_pl", label: "net profit/loss", unit: "SGD" },
  receivables_outstanding: { module: "accounting_ar", label: "outstanding receivables", unit: "SGD" },
  payables_outstanding: { module: "accounting_ap", label: "outstanding payables", unit: "SGD" },
  overdue_invoices: { module: "invoices", label: "overdue invoices", unit: "SGD" },
  gst_payable: { module: "accounting_gst_f5", label: "net GST", unit: "SGD" },
  cash_balance: { module: "accounting_bank_recon", label: "cash balance", unit: "SGD" },
  payroll_total: { module: "payroll", label: "payroll total", unit: "SGD" },
};

function resolvePeriodRange(period?: string, custom?: { from?: string; to?: string }): { start: Date | null; end: Date | null; label: string } {
  const now = new Date();
  const p = String(period || "this_month").toLowerCase().replace(/-/g, "_");
  if (p === "custom" && (custom?.from || custom?.to)) {
    const start = custom.from ? new Date(custom.from) : null;
    const end = custom.to ? new Date(custom.to) : null;
    return {
      start: start && !Number.isNaN(start.getTime()) ? start : null,
      end: end && !Number.isNaN(end.getTime()) ? end : null,
      label: `${custom.from || ""} to ${custom.to || ""}`.trim(),
    };
  }
  if (p === "all_time" || p === "all") {
    return { start: null, end: null, label: "all time" };
  }
  if (p === "last_month") {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 1);
    return { start, end, label: "last month" };
  }
  if (p === "this_quarter") {
    const q = Math.floor(now.getMonth() / 3);
    const start = new Date(now.getFullYear(), q * 3, 1);
    return { start, end: null, label: "this quarter" };
  }
  if (p === "this_fy" || p === "this_year" || p === "fy") {
    const start = new Date(now.getFullYear(), 0, 1);
    return { start, end: null, label: "this financial year" };
  }
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  return { start, end: null, label: "this month" };
}

function normalizeEntityKey(raw: string): string {
  const fromReg = registryNormalizeEntityKey(raw);
  if (DATA_ENTITIES[fromReg]) return fromReg;
  const k = String(raw || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const aliases: Record<string, string> = {
    project: "projects",
    asset: "assets",
    license: "licenses", licence: "licenses", licences: "licenses",
    payroll_record: "payroll_records",
    payslip: "payroll", payslips: "payroll",
  };
  return aliases[k] || k;
}

function manpowerScopeSql(cfg: DataEntityConfig, mode: TxnMode | undefined, where: string[]): void {
  if (!cfg.manpowerScoped || !mode) return;
  if (mode === "manpower") {
    where.push("manpower_details IS NOT NULL");
  } else {
    where.push("manpower_details IS NULL");
  }
}

/** txnMode is always loaded from the company row — never from the client. opts.txnMode is ignored if passed. */
export type DataToolOpts = { txnMode?: TxnMode };

export async function executeCountRecords(
  rawEntity: string,
  filters: Record<string, any> | undefined,
  companyId: number,
  auth: AgentAuthContext,
  _opts?: DataToolOpts,
) {
  const entity = normalizeEntityKey(rawEntity);
  const cfg = DATA_ENTITIES[entity];
  if (!cfg) {
    return {
      error: `I can't count "${rawEntity}". I can count: ${Object.keys(DATA_ENTITIES).join(", ")}.`,
      supportedEntities: Object.keys(DATA_ENTITIES),
    };
  }
  if (companyId !== auth.companyId) throw Error("Company mismatch");
  const { txnMode } = await loadCompanyTxnMode(companyId);
  const access = canAccessEntity(auth, entity, txnMode, undefined, { forNavigate: false });
  if (!access.allowed) {
    return { error: access.error, denied: true, reason: access.reason, txnMode };
  }

  const where: string[] = ["company_id = $1"];
  const params: any[] = [companyId];
  if (cfg.softDelete) where.push("COALESCE(is_deleted, 0) = 0");
  manpowerScopeSql(cfg, txnMode, where);

  if (filters?.status && cfg.statusCol) {
    params.push(String(filters.status).toLowerCase());
    where.push(`LOWER(${cfg.statusCol}) = $${params.length}`);
  }
  if (filters?.overdue && entity === "invoices") {
    where.push(`status NOT IN ('paid', 'void') AND due_date IS NOT NULL AND due_date < CURRENT_DATE`);
  }

  const sql = `SELECT COUNT(*)::int AS cnt FROM ${cfg.table} WHERE ${where.join(" AND ")}`;
  const res = await pool.query(sql, params);
  const count = Number(res.rows[0]?.cnt ?? 0);

  let breakdown: Record<string, number> | undefined;
  if (cfg.statusCol && !filters?.status) {
    const baseWhere = ["company_id = $1", ...(cfg.softDelete ? ["COALESCE(is_deleted, 0) = 0"] : [])];
    manpowerScopeSql(cfg, txnMode, baseWhere);
    const bRes = await pool.query(
      `SELECT LOWER(COALESCE(${cfg.statusCol}, 'unknown')) AS status, COUNT(*)::int AS cnt FROM ${cfg.table} WHERE ${baseWhere.join(" AND ")} GROUP BY 1`,
      [companyId],
    );
    breakdown = {};
    for (const r of bRes.rows) {
      breakdown[String(r.status)] = Number(r.cnt ?? 0);
    }
  }

  // Spoken scope: "21 employees, 19 active"
  let spoken = `${count} ${cfg.label}`;
  if (breakdown && typeof breakdown.active === "number") {
    spoken = `${count} ${cfg.label}, ${breakdown.active} active`;
  } else if (filters?.status) {
    spoken = `${count} ${String(filters.status).toLowerCase()} ${cfg.label}`;
  } else if (filters?.overdue) {
    spoken = `${count} overdue ${cfg.label}`;
  }

  return {
    entity,
    label: cfg.label,
    count,
    value: count,
    unit: "records",
    spoken,
    txnMode,
    filtersApplied: {
      companyId,
      status: filters?.status || "all",
      fy: filters?.fy || "all",
      txnMode,
    },
    ...(breakdown ? { breakdown } : {}),
    asOf: new Date().toISOString(),
  };
}

/** The calendar months from `from` to `to` (YYYY-MM-DD), each clipped to the range. */
export function monthsBetween(from: string, to: string): { month: string; from: string; to: string }[] {
  const out: { month: string; from: string; to: string }[] = [];
  let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
  for (let guard = 0; guard < 120; guard++) {
    const mm = String(m).padStart(2, "0");
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const start = `${y}-${mm}-01`, end = `${y}-${mm}-${String(last).padStart(2, "0")}`;
    if (start > to) break;
    out.push({ month: `${y}-${mm}`, from: start < from ? from : start, to: end > to ? to : end });
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

export async function executeQueryMetric(
  rawMetric: string,
  period: string | undefined,
  filters: Record<string, any> | undefined,
  companyId: number,
  auth: AgentAuthContext,
) {
  const metric = String(rawMetric || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const cfg = DATA_METRICS[metric];
  if (!cfg) {
    return {
      error: `I can't calculate "${rawMetric}" via queryMetric. Supported metrics: ${Object.keys(DATA_METRICS).join(", ")}. If this figure or table (such as Trial Balance or Chart of Accounts) is on the current page, call getScreenState to read the visible numbers directly.`,
      supportedMetrics: Object.keys(DATA_METRICS),
    };
  }
  if (!hasModuleAccess(auth, cfg.module)) {
    return accessDenied(cfg.module, true);
  }

  if (companyId !== auth.companyId) throw Error("Company mismatch");
  if (Object.hasOwn(metricFunctions, metric)) {
    const scope = await metricScope(companyId, period || "this_month", filters?.custom);
    const compute = (s: Scope) => {
      if (metric === "total_income" || metric === "total_expenses" || metric === "profit_loss") {
        return dashboardTotals(s).then(totals => totals[metric]);
      }
      return metricFunctions[metric as keyof typeof metricFunctions](s);
    };
    if (filters?.byMonth === true) {
      // Every month of the period in one call: one tool round instead of one per month (twelve
      // rounds ran past the engine's time limit and the turn was lost).
      const months = await Promise.all(monthsBetween(scope.from, scope.to).map(async (m) => {
        const r = await compute({...scope, from:m.from, to:m.to, viewer:auth});
        return {month:m.month, from:r.from, to:r.to, value:r.value};
      }));
      const total = Math.round(months.reduce((a,m)=>a+(Number(m.value)||0),0)*100)/100;
      return {metric,label:cfg.label,currency:scope.currency,unit:scope.currency,from:scope.from,to:scope.to,
        period:scope.from+" to "+scope.to,months,total};
    }
    const result = await compute({...scope, viewer:auth});
    return {metric,label:cfg.label,...result,unit:result.currency,period:result.from+" to "+result.to};
  }
  return { error: `Metric "${metric}" is not implemented.` };
}

/** An amount column as a number, also when it is stored as text ("$1,200.50"); NULL when it is not a number. */
export function amountSql(col: string): string {
  const digits = `regexp_replace(${col}::text, '[^0-9.-]', '', 'g')`;
  return `(CASE WHEN ${digits} ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN ${digits}::numeric END)`;
}

/** A filter amount from the model ("500", "$1,200", 500); undefined when missing or not a number. */
export function parseAmountFilter(v: unknown): number | undefined {
  if (v === undefined || v === null || v === "" || typeof v === "boolean") return undefined;
  const text = String(v);
  if (!/[0-9]/.test(text)) return undefined;
  const n = Number(text.replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : undefined;
}

export async function executeListRecords(
  rawEntity: string,
  filters: Record<string, any> | undefined,
  sort: string | undefined,
  limit: number | undefined,
  companyId: number,
  auth: AgentAuthContext,
  _opts?: DataToolOpts,
) {
  const entity = normalizeEntityKey(rawEntity);
  const cfg = DATA_ENTITIES[entity];
  if (!cfg) {
    return { error: `I can't list "${rawEntity}". Supported entities: ${Object.keys(DATA_ENTITIES).join(", ")}.` };
  }
  if (companyId !== auth.companyId) throw Error("Company mismatch");
  const { txnMode } = await loadCompanyTxnMode(companyId);
  const access = canAccessEntity(auth, entity, txnMode, undefined, { forNavigate: false });
  if (!access.allowed) {
    return { error: access.error, denied: true, reason: access.reason, txnMode };
  }
  const lim = Math.min(Math.max(Number(limit || 10), 1), 50);
  const asOf = new Date().toISOString();

  // Top customers by sales
  if (entity === "customers" && (sort === "sales" || filters?.by === "sales")) {
    const invAccess = canAccessEntity(auth, "invoices", txnMode);
    if (!invAccess.allowed) return { error: invAccess.error, denied: true, reason: invAccess.reason, txnMode };
    const range = resolvePeriodRange(filters?.period || "this_fy");
    const params: any[] = [companyId];
    let dateSql = "";
    if (range.start) {
      params.push(range.start);
      dateSql += ` AND created_at >= $${params.length}`;
    }
    if (range.end) {
      params.push(range.end);
      dateSql += ` AND created_at < $${params.length}`;
    }
    params.push(lim);
    const q = await pool.query(
      `SELECT customer_name AS name, COALESCE(SUM(total_amount::numeric), 0)::float AS total_sales, COUNT(*)::int AS invoice_count
       FROM invoices
       WHERE company_id = $1 AND status != 'void'${dateSql}
       GROUP BY customer_name
       ORDER BY total_sales DESC
       LIMIT $${params.length}`,
      params,
    );
    return { entity, label: "top customers by sales", period: range.label, unit: "SGD", count: q.rows.length, rows: q.rows, asOf, txnMode };
  }

  const where: string[] = ["company_id = $1"];
  const params: any[] = [companyId];
  if (cfg.softDelete) where.push("COALESCE(is_deleted, 0) = 0");
  manpowerScopeSql(cfg, txnMode, where);
  if (filters?.status && cfg.statusCol) {
    params.push(String(filters.status).toLowerCase());
    where.push(`LOWER(${cfg.statusCol}) = $${params.length}`);
  }
  if (filters?.overdue && entity === "invoices") {
    where.push(`status NOT IN ('paid', 'void') AND due_date IS NOT NULL AND due_date < CURRENT_DATE`);
  }
  // "assets with cost below 500", "invoices above 10,000": compare the amount as a number.
  const amount = cfg.amountCol ? amountSql(cfg.amountCol) : "";
  for (const [key, op] of [["amountBelow", "<"], ["amountAbove", ">"], ["maxAmount", "<="], ["minAmount", ">="]] as const) {
    const value = parseAmountFilter(filters?.[key]);
    if (value === undefined) continue;
    if (!amount) return { error: `I can't filter ${cfg.label} by amount.` };
    params.push(value);
    where.push(`${amount} ${op} $${params.length}`);
  }
  params.push(lim);
  const nameSelect = cfg.nameCol === "name"
    ? (entity === "address_book" ? "COALESCE(name, email) AS name" : "name")
    : `${cfg.nameCol} AS name`;
  const cols = ["id", nameSelect, cfg.numberCol, cfg.amountCol, cfg.statusCol, "created_at"]
    .filter(Boolean)
    .filter((v, i, a) => a.indexOf(v) === i)
    .join(", ");

  const orderBy = sort === "amount" && amount ? `${amount} DESC NULLS LAST` : "id DESC";
  const [q, total] = await Promise.all([
    pool.query(
      `SELECT ${cols} FROM ${cfg.table} WHERE ${where.join(" AND ")} ORDER BY ${orderBy} LIMIT $${params.length}`,
      params,
    ),
    pool.query(`SELECT COUNT(*)::int AS n FROM ${cfg.table} WHERE ${where.join(" AND ")}`, params.slice(0, -1)),
  ]);
  const rows = entity === "assets"
    ? q.rows.map((r: any) => ({
        ...r,
        name: [r.tag || r[cfg.numberCol!], r.name || r.type].filter(Boolean).join(" — ") || String(r.name || ""),
      }))
    : q.rows;
  return { entity, label: cfg.label, count: total.rows[0].n, showing: rows.length, rows, asOf, txnMode };
}

function maskIdValue(v: unknown): string | undefined {
  const s = String(v || "").trim();
  if (!s) return undefined;
  if (s.length <= 4) return "****";
  return `${"*".repeat(s.length - 4)}${s.slice(-4)}`;
}

function sanitizeRecordRow(entity: string, row: any, auth: AgentAuthContext, includeSensitive = false): Record<string, unknown> {
  if (!row) return {};
  if (entity === "licenses") {
    const { license_key: _key, ...details } = row;
    return details;
  }
  if (entity === "employees") {
    const out: Record<string, unknown> = {
      id: row.id,
      employeeId: row.employee_id,
      name: row.name,
      department: row.department,
      designation: row.designation,
      joiningDate: row.join_date ? String(row.join_date).slice(0, 10) : undefined,
      nationality: row.nationality,
      status: row.status,
      email: row.email,
      phone: row.phone,
      editPath: `/employees/${row.id}/edit`,
    };
    if (includeSensitive && hasModuleAccess(auth, "payroll")) {
      out.salary = row.salary;
      out.bankName = row.bank_name;
      if (row.nric_number) out.nricNumber = maskIdValue(row.nric_number);
      if (row.passport_number) out.passportNumber = maskIdValue(row.passport_number);
    }
    return out;
  }
  if (entity === "employers") {
    // The signature is an image: no use read aloud and too big for the model.
    const { signature: _signature, ...rest } = row;
    return { ...rest, name: row.employer_name, hasSignature: Boolean(_signature) };
  }
  return row;
}

export async function executeGetRecord(
  rawEntity: string,
  idOrName: string | number,
  companyId: number,
  auth: AgentAuthContext,
  includeSensitive = false,
  _opts?: DataToolOpts,
) {
  const entity = normalizeEntityKey(rawEntity);
  const cfg = DATA_ENTITIES[entity];
  if (!cfg) {
    return { error: `Unknown entity "${rawEntity}".` };
  }
  if (companyId !== auth.companyId) throw Error("Company mismatch");
  const { txnMode } = await loadCompanyTxnMode(companyId);
  const access = canAccessEntity(auth, entity, txnMode, undefined, { forNavigate: false });
  if (!access.allowed) {
    return { error: access.error, denied: true, reason: access.reason, txnMode };
  }
  const scopeParts: string[] = [];
  manpowerScopeSql(cfg, txnMode, scopeParts);
  const scope = scopeParts.length ? ` AND ${scopeParts.join(" AND ")}` : "";
  const soft = cfg.softDelete ? " AND COALESCE(is_deleted, 0) = 0" : "";
  const numId = Number(idOrName);
  if (Number.isInteger(numId) && numId > 0) {
    const q = await pool.query(`SELECT * FROM ${cfg.table} WHERE id = $1 AND company_id = $2${soft}${scope} LIMIT 1`, [numId, companyId]);
    const clean = q.rows[0] ? sanitizeRecordRow(entity, q.rows[0], auth, includeSensitive) : null;
    if (clean && getEntity(entity)) {
      const edit = openPathFor(entity, numId, txnMode, "edit");
      if (edit) (clean as any).editPath = edit;
    }
    return clean
      ? { entity, query: String(idOrName), normalizedQuery: String(idOrName), totalMatches: 1, matches: [{ ...clean, score: 1, matchType: "exact" }], record: clean, txnMode }
      : { entity, query: String(idOrName), normalizedQuery: String(idOrName), totalMatches: 0, matches: [], txnMode };
  }

  const rawQuery = String(idOrName || "");
  const normalizedQuery = stripNameQueryFiller(rawQuery);
  const allQ = await pool.query(
    `SELECT * FROM ${cfg.table} WHERE company_id = $1${soft}${scope}
     ORDER BY ${cfg.numberCol ? `CASE WHEN LOWER(${cfg.numberCol}::text) = LOWER($2) THEN 0 ELSE 1 END,` : ""} id DESC LIMIT 500`,
    cfg.numberCol ? [companyId, normalizedQuery || rawQuery] : [companyId],
  );
  const ranked = fuzzyRankRecords(
    normalizedQuery || rawQuery,
    allQ.rows,
    (row: any) => ({
      name: String(row[cfg.nameCol] || ""),
      extra: [
        cfg.numberCol ? row[cfg.numberCol] : null,
        row.email,
        row.phone,
        row.department,
        row.designation,
      ],
    }),
    5,
  );
  const matches = ranked.matches.map((m) => ({
    ...sanitizeRecordRow(entity, m.row, auth, includeSensitive),
    score: m.score,
    matchType: m.matchType,
  }));
  return {
    entity,
    query: rawQuery,
    normalizedQuery: ranked.normalizedQuery,
    totalMatches: ranked.totalMatches,
    matches,
    record: matches.length === 1 ? matches[0] : undefined,
    searchedFields: [cfg.nameCol, cfg.numberCol, "email", "phone", "department", "designation"].filter(Boolean),
    filtersApplied: { companyId, softDelete: Boolean(cfg.softDelete), txnMode },
    txnMode,
  };
}

export async function executeSearchRecords(
  query: string,
  rawEntity: string | undefined,
  companyId: number,
  auth: AgentAuthContext,
  _opts?: DataToolOpts,
) {
  const rawQuery = String(query || "").trim();
  const normalizedQuery = stripNameQueryFiller(rawQuery);
  if (!normalizedQuery) return { query: rawQuery, normalizedQuery: "", totalMatches: 0, matches: [], results: {} };
  if (companyId !== auth.companyId) throw Error("Company mismatch");

  const { txnMode } = await loadCompanyTxnMode(companyId);
  const targets = rawEntity
    ? [normalizeEntityKey(rawEntity)]
    : Object.keys(DATA_ENTITIES);

  const results: Record<string, any[]> = {};
  const allMatches: any[] = [];
  for (const ent of targets) {
    const cfg = DATA_ENTITIES[ent];
    if (!cfg) continue;
    const access = canAccessEntity(auth, ent, txnMode, undefined, { forNavigate: false });
    if (!access.allowed) {
      if (rawEntity) return { error: access.error, denied: true, reason: access.reason, txnMode };
      continue;
    }
    const soft = cfg.softDelete ? " AND COALESCE(is_deleted, 0) = 0" : "";
    const scopeParts: string[] = [];
    manpowerScopeSql(cfg, txnMode, scopeParts);
    const scope = scopeParts.length ? ` AND ${scopeParts.join(" AND ")}` : "";
    const numberMatch = cfg.numberCol ? `LOWER(${cfg.numberCol}::text) = LOWER($2)` : "FALSE";
    // Prefer pg_trgm when available; fall back to in-memory fuzzyRankRecords
    let rows: any[] = [];
    try {
      const trgm = await pool.query(
        `SELECT *, similarity(LOWER(COALESCE(${cfg.nameCol}::text, '')), LOWER($2)) AS trgm_score
         FROM ${cfg.table}
         WHERE company_id = $1${soft}${scope}
           AND (
             LOWER(COALESCE(${cfg.nameCol}::text, '')) LIKE '%' || LOWER($2) || '%'
             OR ${numberMatch}
             OR similarity(LOWER(COALESCE(${cfg.nameCol}::text, '')), LOWER($2)) >= 0.3
           )
         ORDER BY
           CASE WHEN ${numberMatch} THEN -1
                WHEN LOWER(COALESCE(${cfg.nameCol}::text, '')) = LOWER($2) THEN 0
                WHEN LOWER(COALESCE(${cfg.nameCol}::text, '')) LIKE LOWER($2) || '%' THEN 1
                WHEN LOWER(COALESCE(${cfg.nameCol}::text, '')) LIKE '%' || LOWER($2) || '%' THEN 2
                ELSE 3 END,
           similarity(LOWER(COALESCE(${cfg.nameCol}::text, '')), LOWER($2)) DESC
         LIMIT 50`,
        [companyId, normalizedQuery],
      );
      rows = trgm.rows;
    } catch {
      const res = await pool.query(
        `SELECT * FROM ${cfg.table} WHERE company_id = $1${soft}${scope}
         ORDER BY ${cfg.numberCol ? `CASE WHEN ${numberMatch} THEN 0 ELSE 1 END,` : ""} id DESC LIMIT 500`,
        cfg.numberCol ? [companyId, normalizedQuery] : [companyId],
      );
      rows = res.rows;
    }
    const ranked = fuzzyRankRecords(
      normalizedQuery,
      rows,
      (row: any) => ({
        name: String(row[cfg.nameCol] || ""),
        extra: [
          cfg.numberCol ? row[cfg.numberCol] : null,
          row.email,
          row.phone,
          row.department,
          row.designation,
        ],
      }),
      5,
    );
    if (ranked.matches.length > 0) {
      const mapped = ranked.matches.map((m) => ({
        id: m.row.id,
        entity: ent,
        name: m.row[cfg.nameCol],
        employeeId: m.row.employee_id ?? undefined,
        number: cfg.numberCol ? m.row[cfg.numberCol] : undefined,
        department: m.row.department ?? undefined,
        designation: m.row.designation ?? undefined,
        status: m.row.status ?? undefined,
        joinDate: m.row.join_date ?? undefined,
        email: m.row.email ?? undefined,
        phone: m.row.phone ?? undefined,
        score: m.score,
        matchType: m.matchType,
      }));
      results[ent] = mapped;
      allMatches.push(...mapped);
    }
  }
  allMatches.sort((a, b) => b.score - a.score);
  return {
    query: rawQuery,
    normalizedQuery,
    totalMatches: allMatches.length,
    matches: allMatches.slice(0, 5),
    results,
    searchedFields: ["name", "employee_id", "email", "phone", "department", "designation"],
    filtersApplied: { companyId },
  };
}
