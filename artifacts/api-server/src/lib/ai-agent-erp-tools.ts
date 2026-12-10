/**
 * Extended BizOne ERP CRUD tools & UI interaction tool schemas.
 * Keeps routes/agent.ts modular while using authoritative company defaults,
 * validated application schemas, RBAC, and tenant isolation.
 */
import crypto from "node:crypto";
import {
  db,
  masterDb,
  pool,
  companiesTable,
  settingsTable,
  financialYearsTable,
  salesOrdersTable,
  expensesTable,
  incomeRecordsTable,
  projectsTable,
  journalEntriesTable,
  journalLinesTable,
  accountsTable,
} from "@workspace/db";
import { and, desc, eq, sql } from "drizzle-orm";
import { accessDenied, hasPermission, type AgentAuthContext } from "./agent-rbac.js";
import { resolveCompanyCurrency } from "./ai-agent-customer-ar.js";
import { getEntity, normalizeEntityKey } from "./ai-agent-entity-registry.js";
import { canAccessEntity, loadCompanyTxnMode } from "./ai-agent-access.js";
import { nextDocNumber } from "./running-numbers.js";
import { softDeleteById } from "./soft-delete.js";
import { isAccountingSupportedCountry, isIndiaCountry, isSingaporeCountry } from "./singapore.js";
import { getSessionTaskState, setTaskPendingAction, updateSessionTaskState } from "./ai-agent-session-task.js";

export interface AuthoritativeCompanyDefaults {
  companyId: number;
  name: string | null;
  country: string | null;
  currency: string | null;
  gstRegistered: boolean;
  gstRate: number | null;
  defaultUom: string | null;
  financialYear: {
    id: number;
    label: string;
    startDate: string;
    endDate: string;
  } | null;
}

const _defaultsCache = new Map<number, { value: AuthoritativeCompanyDefaults; at: number }>();
const DEFAULTS_CACHE_TTL_MS = 30_000;

export async function resolveAuthoritativeDefaults(companyId: number): Promise<AuthoritativeCompanyDefaults> {
  const cached = _defaultsCache.get(companyId);
  if (cached && Date.now() - cached.at < DEFAULTS_CACHE_TTL_MS) {
    return cached.value;
  }
  const [[company], [settings], [activeFy], currency] = await Promise.all([
    masterDb
      .select({
        name: companiesTable.name,
        country: companiesTable.country,
        gstRegistered: companiesTable.gstRegistered,
      })
      .from(companiesTable)
      .where(eq(companiesTable.id, companyId))
      .limit(1)
      .catch(() => []),
    db
      .select({
        gstRate: settingsTable.gstRate,
        defaultUom: settingsTable.defaultUom,
      })
      .from(settingsTable)
      .where(eq(settingsTable.companyId, companyId))
      .limit(1)
      .catch(() => []),
    db
      .select({
        id: financialYearsTable.id,
        label: financialYearsTable.label,
        startDate: financialYearsTable.startDate,
        endDate: financialYearsTable.endDate,
      })
      .from(financialYearsTable)
      .where(and(eq(financialYearsTable.companyId, companyId), eq(financialYearsTable.status, "active")))
      .orderBy(desc(financialYearsTable.startDate))
      .limit(1)
      .catch(() => []),
    resolveCompanyCurrency(companyId),
  ]);

  const gstParsed = settings?.gstRate != null ? Number(settings.gstRate) : NaN;
  const value: AuthoritativeCompanyDefaults = {
    companyId,
    name: company?.name || null,
    country: company?.country || null,
    currency: currency || null,
    gstRegistered: Boolean(company?.gstRegistered),
    gstRate: Number.isFinite(gstParsed) ? gstParsed : null,
    defaultUom: settings?.defaultUom || null,
    financialYear: activeFy
      ? {
          id: activeFy.id,
          label: activeFy.label,
          startDate: activeFy.startDate,
          endDate: activeFy.endDate,
        }
      : null,
  };
  _defaultsCache.set(companyId, { value, at: Date.now() });
  return value;
}

export const EXTRA_ERP_AND_UI_TOOLS = [
  {
    type: "function",
    function: {
      name: "getCompanyDefaults",
      description: "Get the active company's authoritative defaults: currency, country, GST rate, default UOM, and active financial year bounds.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "getTimesheets",
      description: "Retrieve employee attendance / timesheet logs for the active company, optionally filtered by employee name, approval status, or date range.",
      parameters: {
        type: "object",
        properties: {
          employeeName: { type: "string", description: "Optional employee name filter" },
          status: { type: "string", enum: ["PENDING", "APPROVED", "REJECTED", "ALL"], description: "Optional approval status" },
          fromDate: { type: "string", description: "Optional YYYY-MM-DD start date" },
          toDate: { type: "string", description: "Optional YYYY-MM-DD end date" },
          limit: { type: "integer", description: "Max rows to return (default 20, max 50)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "selectTab",
      description: "Select a visible tab on the active screen by its label.",
      parameters: {
        type: "object",
        properties: {
          label: { type: "string", description: "Visible tab text/label" },
        },
        required: ["label"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "applyFilter",
      description: "Apply or clear a search/filter value on the currently open screen.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Text query to enter in the visible search/filter input, or empty string to clear" },
          status: { type: "string", description: "Optional status query parameter to filter the active list route" },
          clear: { type: "boolean", description: "Set true to clear active filters" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "selectDropdownValue",
      description: "Select an option inside a visible dropdown/select control on the current screen.",
      parameters: {
        type: "object",
        properties: {
          field: { type: "string", description: "Field name or label of the dropdown/select" },
          value: { type: "string", description: "Option text or value to choose" },
        },
        required: ["field", "value"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "refreshData",
      description: "Refresh visible data queries on the active screen.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "addFormLineItem",
      description: "Add a line item row to the active document form (invoice, quotation, PO, sales order, DO).",
      parameters: {
        type: "object",
        properties: {
          description: { type: "string" },
          qty: { type: "number" },
          unitPrice: { type: "number" },
          uom: { type: "string" },
          discount: { type: "number" },
        },
        required: ["description"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "removeFormLineItem",
      description: "Remove a line item row by 1-based row number or description from the active document form.",
      parameters: {
        type: "object",
        properties: {
          index: { type: "integer", description: "1-based row index to remove" },
          description: { type: "string", description: "Line item description text to match and remove" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createSalesOrder",
      description: "Create a new Sales Order in draft status (requires explicit user approval via pending action).",
      parameters: {
        type: "object",
        properties: {
          customerName: { type: "string" },
          customerAddress: { type: "string" },
          customerContact: { type: "string" },
          customerContactEmail: { type: "string" },
          currency: { type: "string" },
          paymentTerms: { type: "string" },
          deliveryDate: { type: "string", description: "YYYY-MM-DD" },
          issueDate: { type: "string", description: "YYYY-MM-DD" },
          gstRate: { type: "number" },
          discountAmount: { type: "number" },
          notes: { type: "string" },
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                description: { type: "string" },
                qty: { type: "number" },
                uom: { type: "string" },
                unitPrice: { type: "number" },
                amount: { type: "number" },
              },
              required: ["description", "qty", "unitPrice"],
            },
          },
        },
        required: ["customerName", "items"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createExpense",
      description: "Record a new business expense entry (requires explicit user approval via pending action).",
      parameters: {
        type: "object",
        properties: {
          expenseDate: { type: "string", description: "YYYY-MM-DD" },
          vendorName: { type: "string" },
          description: { type: "string" },
          category: { type: "string" },
          amount: { type: "number" },
          gstAmount: { type: "number" },
          currency: { type: "string" },
          paymentMethod: { type: "string" },
          notes: { type: "string" },
        },
        required: ["vendorName", "description", "category", "amount"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createIncome",
      description: "Record a new income entry (requires explicit user approval via pending action).",
      parameters: {
        type: "object",
        properties: {
          incomeDate: { type: "string", description: "YYYY-MM-DD" },
          payerName: { type: "string" },
          description: { type: "string" },
          category: { type: "string" },
          amount: { type: "number" },
          gstAmount: { type: "number" },
          currency: { type: "string" },
          paymentMethod: { type: "string" },
          reference: { type: "string" },
          notes: { type: "string" },
        },
        required: ["payerName", "description", "category", "amount"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createProject",
      description: "Create a new project record (requires explicit user approval via pending action).",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          code: { type: "string" },
          description: { type: "string" },
          budget: { type: "number" },
          startDate: { type: "string", description: "YYYY-MM-DD" },
          endDate: { type: "string", description: "YYYY-MM-DD" },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createJournalEntry",
      description: "Create a balanced manual journal entry (debits must equal credits; requires explicit user approval via pending action).",
      parameters: {
        type: "object",
        properties: {
          entryDate: { type: "string", description: "YYYY-MM-DD" },
          description: { type: "string" },
          lines: {
            type: "array",
            items: {
              type: "object",
              properties: {
                accountCode: { type: "string", description: "Chart of Accounts code" },
                accountName: { type: "string", description: "Chart of Accounts name if code not supplied" },
                debit: { type: "number" },
                credit: { type: "number" },
                description: { type: "string" },
              },
            },
          },
        },
        required: ["description", "lines"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getAssetPayments",
      description: "Retrieve an asset's purchase cost, vendor, invoice reference, linked vendor invoices/payments, expenses, vouchers, and journal entries from any page.",
      parameters: {
        type: "object",
        properties: {
          assetId: { type: "integer", description: "Numeric asset ID (e.g. 11)" },
          tag: { type: "string", description: "Asset tag/code (e.g. FA-0011)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getEmployee",
      description: "Look up an employee record (and payroll configuration if available) by numeric id, employee code (e.g. EMP001), or name from any page.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "integer", description: "Numeric employee database ID" },
          employeeId: { type: "string", description: "Alphanumeric employee ID/code" },
          name: { type: "string", description: "Employee full or partial name" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "searchProjects",
      description: "Search projects by name, project code, or status from any page.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Project name or code filter (optional)" },
          status: { type: "string", description: "Optional status filter (e.g. active, completed, on_hold)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "updateTaskState",
      description: "Persist task tracking context (goal, target_entity, target_id, target_name, report_period {from, to}, status, or propose a pending_action awaiting user confirmation in the next turn) across conversation turns.",
      parameters: {
        type: "object",
        properties: {
          goal: { type: "string" },
          target_entity: { type: "string" },
          target_id: { description: "Numeric or string target record ID" },
          target_name: { type: "string" },
          report_period: {
            type: "object",
            properties: {
              from: { type: "string", description: "YYYY-MM-DD" },
              to: { type: "string", description: "YYYY-MM-DD" },
              label: { type: "string" },
            },
          },
          pending_action: {
            type: ["object", "null"],
            description: "Optional action awaiting explicit user confirmation in the NEXT turn (pass null to clear).",
            properties: {
              tool: { type: "string" },
              args: { type: "object", additionalProperties: true },
              summary: { type: "string" },
            },
            required: ["tool", "args"],
          },
          status: { type: "string", enum: ["planning", "awaiting_user", "executing", "done", "failed"] },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "confirmPendingAction",
      description: "Execute the single currently stored pending_action ONLY when the user explicitly confirms in a subsequent turn. Requires exact actionId from TaskState.pending_action.",
      parameters: {
        type: "object",
        properties: {
          actionId: { type: "string", description: "Exact pending_action id from TaskState" },
        },
        required: ["actionId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "deleteRecord",
      description: "Soft-delete an authorized record by entity and numeric ID. Requires module delete permission AND explicit authenticated user approval.",
      parameters: {
        type: "object",
        properties: {
          entity: {
            type: "string",
            description: "Entity key such as customer, vendor, invoice, quotation, sales_order, purchase_order, delivery_order, project, stock_item, expense, income_record, employee, asset, license",
          },
          id: { type: "integer", description: "Numeric ID of the record to delete" },
          reason: { type: "string", description: "Optional audit reason for deletion" },
        },
        required: ["entity", "id"],
      },
    },
  },
] as const;

export async function executeExtendedErpTool(
  name: string,
  args: Record<string, any>,
  companyId: number,
  userId: number,
  auth: AgentAuthContext,
  sessionId?: string,
  turnId?: string,
): Promise<any | undefined> {
  switch (name) {
    case "getAssetPayments": {
      if (!hasPermission(auth, "assets", "view")) return accessDenied("assets");
      const rawId = args.assetId ?? args.id;
      const numId = rawId != null && /^\d+$/.test(String(rawId).trim()) ? Number(rawId) : null;
      const tag = args.tag ? String(args.tag).trim() : null;
      if (!numId && !tag) {
        return { error: "Provide assetId or asset tag." };
      }
      const assetRes = numId
        ? await pool.query(`SELECT * FROM assets WHERE id = $1 AND company_id = $2 LIMIT 1`, [numId, companyId])
        : await pool.query(`SELECT * FROM assets WHERE LOWER(tag) = LOWER($1) AND company_id = $2 LIMIT 1`, [tag, companyId]);
      const asset = assetRes.rows[0];
      if (!asset) {
        return { ok: false, error: `Asset ${numId ?? tag} not found.` };
      }

      const vendorInvoicesRes = asset.invoice_number || asset.vendor_id
        ? await pool.query(
            `SELECT id, vi_number, vendor_name, total_amount, paid_amount, balance_due, status, issue_date, due_date, currency
             FROM vendor_invoices
             WHERE company_id = $1 AND COALESCE(is_deleted, 0) = 0
               AND ($2::text IS NOT NULL AND LOWER(vi_number) = LOWER($2::text)
                 OR $3::integer IS NOT NULL AND vendor_id = $3::integer)
             ORDER BY id DESC LIMIT 10`,
            [companyId, asset.invoice_number || null, asset.vendor_id || null],
          ).catch(() => ({ rows: [] as any[] }))
        : { rows: [] as any[] };

      const paymentsRes = asset.vendor_id || asset.vendor || asset.invoice_number
        ? await pool.query(
            `SELECT vp.id, vp.payment_number, vp.payment_date, vp.amount, vp.payment_method, vp.reference_no, vp.notes
             FROM vendor_payments vp
             WHERE vp.company_id = $1 AND COALESCE(vp.is_deleted, 0) = 0
               AND ($2::integer IS NOT NULL AND vp.vendor_id = $2::integer
                 OR $3::text IS NOT NULL AND vp.notes ILIKE $3::text)
             ORDER BY vp.id DESC LIMIT 10`,
            [companyId, asset.vendor_id || null, asset.tag ? `%${asset.tag}%` : null],
          ).catch(() => ({ rows: [] as any[] }))
        : { rows: [] as any[] };

      const expensesRes = await pool.query(
        `SELECT id, expense_date, vendor_name, category, amount, payment_method, status, description
         FROM expenses
         WHERE company_id = $1 AND COALESCE(is_deleted, 0) = 0
           AND ($2::text IS NOT NULL AND description ILIKE $2::text
             OR $3::text IS NOT NULL AND vendor_name ILIKE $3::text AND amount::numeric = COALESCE($4::numeric, -1))
         ORDER BY id DESC LIMIT 10`,
        [
          companyId,
          asset.tag ? `%${asset.tag}%` : `%#${asset.id}%`,
          asset.vendor || null,
          asset.cost != null ? Number(asset.cost) : null,
        ],
      ).catch(() => ({ rows: [] as any[] }));

      const journalsRes = await pool.query(
        `SELECT id, entry_date, ref_type, ref_number, description, status
         FROM journal_entries
         WHERE company_id = $1
           AND (ref_id = $2 OR ($3::text IS NOT NULL AND ref_number ILIKE $3::text))
         ORDER BY id DESC LIMIT 10`,
        [companyId, asset.id, asset.tag ? `%${asset.tag}%` : null],
      ).catch(() => ({ rows: [] as any[] }));

      return {
        ok: true,
        entity: "assets",
        asset: {
          id: asset.id,
          tag: asset.tag,
          type: asset.type,
          category: asset.category,
          vendor: asset.vendor,
          vendorId: asset.vendor_id,
          invoiceNumber: asset.invoice_number,
          purchaseDate: asset.purchase_date,
          cost: asset.cost,
          status: asset.status,
        },
        vendorInvoices: vendorInvoicesRes.rows,
        payments: paymentsRes.rows,
        expenses: expensesRes.rows,
        journalEntries: journalsRes.rows,
      };
    }

    case "getEmployee": {
      if (!hasPermission(auth, "employees", "view")) return accessDenied("employees");
      const rawId = args.id;
      const numId = rawId != null && /^\d+$/.test(String(rawId).trim()) ? Number(rawId) : null;
      const empCode = args.employeeId ? String(args.employeeId).trim() : null;
      const name = args.name ? String(args.name).trim() : null;
      let res;
      if (numId) {
        res = await pool.query(
          `SELECT id, employee_id, name, email, phone, gender, address, department, designation, status, join_date, date_of_birth, nationality, salary, annual_salary
           FROM employees WHERE id = $1 AND company_id = $2 AND COALESCE(is_deleted, 0) = 0 LIMIT 1`,
          [numId, companyId],
        );
      } else if (empCode) {
        res = await pool.query(
          `SELECT id, employee_id, name, email, phone, gender, address, department, designation, status, join_date, date_of_birth, nationality, salary, annual_salary
           FROM employees WHERE LOWER(employee_id) = LOWER($1) AND company_id = $2 AND COALESCE(is_deleted, 0) = 0 LIMIT 1`,
          [empCode, companyId],
        );
      } else if (name) {
        res = await pool.query(
          `SELECT id, employee_id, name, email, phone, gender, address, department, designation, status, join_date, date_of_birth, nationality, salary, annual_salary
           FROM employees WHERE LOWER(name) LIKE LOWER($1) AND company_id = $2 AND COALESCE(is_deleted, 0) = 0 ORDER BY id ASC LIMIT 5`,
          [`%${name}%`, companyId],
        );
      } else {
        return { error: "Provide id, employeeId, or name." };
      }
      if (!res.rows.length) return { ok: false, error: "Employee not found." };
      if (res.rows.length > 1) return { ok: true, count: res.rows.length, matches: res.rows };
      const emp = res.rows[0];
      const payrollCfg = await pool.query(
        `SELECT id, base_salary, allowances, deductions, bank_name, bank_account, is_active
         FROM payroll_configs WHERE employee_id = $1 AND company_id = $2 ORDER BY id DESC LIMIT 1`,
        [emp.id, companyId],
      ).catch(() => ({ rows: [] as any[] }));
      return { ok: true, entity: "employees", employee: emp, payrollConfig: payrollCfg.rows[0] || null };
    }

    case "searchProjects": {
      if (!hasPermission(auth, "projects", "view")) return accessDenied("projects");
      const q = String(args.query || "").trim();
      const status = args.status ? String(args.status).trim() : null;
      const params: any[] = [companyId];
      const clauses = ["company_id = $1", "COALESCE(is_deleted, 0) = 0"];
      if (q) {
        params.push(`%${q}%`);
        clauses.push(`(name ILIKE $${params.length} OR COALESCE(code, '') ILIKE $${params.length} OR COALESCE(description, '') ILIKE $${params.length})`);
      }
      if (status) {
        params.push(status.toLowerCase());
        clauses.push(`LOWER(status) = $${params.length}`);
      }
      const res = await pool.query(
        `SELECT id, name, code, description, status, budget, start_date, end_date
         FROM projects WHERE ${clauses.join(" AND ")} ORDER BY id DESC LIMIT 20`,
        params,
      );
      return { ok: true, entity: "projects", count: res.rows.length, projects: res.rows };
    }

    case "updateTaskState": {
      const sid = sessionId || "anon";
      const updated = updateSessionTaskState(companyId, userId, sid, {
        ...(args.goal !== undefined ? { goal: args.goal } : {}),
        ...(args.target_entity !== undefined ? { target_entity: args.target_entity } : {}),
        ...(args.target_id !== undefined ? { target_id: args.target_id } : {}),
        ...(args.target_name !== undefined ? { target_name: args.target_name } : {}),
        ...(args.report_period !== undefined ? { report_period: args.report_period } : {}),
        ...(args.status !== undefined ? { status: args.status } : {}),
      });
      if (args.pending_action === null) {
        setTaskPendingAction(companyId, userId, sid, null);
      } else if (args.pending_action && typeof args.pending_action === "object" && args.pending_action.tool) {
        const pendingId = `act_${crypto.randomBytes(8).toString("hex")}`;
        setTaskPendingAction(companyId, userId, sid, {
          id: pendingId,
          tool: String(args.pending_action.tool),
          args: (args.pending_action.args && typeof args.pending_action.args === "object") ? args.pending_action.args : {},
          summary: args.pending_action.summary ? String(args.pending_action.summary) : undefined,
          createdInTurnId: turnId || `turn:${Date.now()}`,
          createdAt: Date.now(),
        });
      }
      return { ok: true, taskState: getSessionTaskState(companyId, userId, updated.sessionId) };
    }

    case "getCompanyDefaults": {
      return await resolveAuthoritativeDefaults(companyId);
    }

    case "getTimesheets": {
      if (!hasPermission(auth, "employees", "view")) {
        return accessDenied("employees");
      }
      const lim = Math.min(Math.max(Number(args.limit || 20), 1), 50);
      const params: any[] = [companyId];
      let filters = "";
      if (args.employeeName) {
        params.push(`%${String(args.employeeName).trim()}%`);
        filters += ` AND e.name ILIKE $${params.length}`;
      }
      if (args.status && String(args.status).toUpperCase() !== "ALL") {
        params.push(String(args.status).toUpperCase());
        filters += ` AND UPPER(COALESCE(ea.approval_status, 'PENDING')) = $${params.length}`;
      }
      if (args.fromDate) {
        params.push(String(args.fromDate).slice(0, 10));
        filters += ` AND ea.attendance_date >= $${params.length}::date`;
      }
      if (args.toDate) {
        params.push(String(args.toDate).slice(0, 10));
        filters += ` AND ea.attendance_date <= $${params.length}::date`;
      }
      params.push(lim);
      try {
        const res = await pool.query(
          `SELECT ea.id, ea.attendance_date, ea.clock_in_time, ea.clock_out_time,
                  COALESCE(ea.normal_hours, 0)::float AS normal_hours,
                  COALESCE(ea.overtime_hours, 0)::float AS overtime_hours,
                  COALESCE(ea.approval_status, 'PENDING') AS approval_status,
                  COALESCE(ea.worksite_name, ea.worksite, '') AS worksite,
                  e.id AS employee_id, e.name AS employee_name, e.employee_id AS employee_code
           FROM employee_attendance ea
           INNER JOIN employees e
             ON e.id = ea.employee_id AND e.company_id = ea.company_id AND COALESCE(e.is_deleted, 0) = 0
           WHERE ea.company_id = $1${filters}
           ORDER BY ea.attendance_date DESC, ea.id DESC
           LIMIT $${params.length}`,
          params,
        );
        return {
          entity: "timesheets",
          companyId,
          count: res.rows.length,
          rows: res.rows,
        };
      } catch (err: any) {
        return {
          entity: "timesheets",
          companyId,
          unavailable: true,
          error: String(err?.message || "Timesheet records table is unavailable on this tenant database."),
        };
      }
    }

    case "selectTab": {
      return { _selectTab: true, label: String(args.label || "").trim() };
    }

    case "applyFilter": {
      return {
        _applyFilter: true,
        query: args.clear ? "" : String(args.query ?? ""),
        status: args.status ? String(args.status) : undefined,
        clear: Boolean(args.clear),
      };
    }

    case "selectDropdownValue": {
      return {
        _selectDropdownValue: true,
        field: String(args.field || "").trim(),
        value: String(args.value || "").trim(),
      };
    }

    case "refreshData": {
      return { _refreshData: true };
    }

    case "addFormLineItem": {
      return {
        _addFormLineItem: true,
        item: {
          description: String(args.description || ""),
          qty: Number(args.qty ?? 1),
          unitPrice: Number(args.unitPrice ?? 0),
          uom: args.uom ? String(args.uom) : undefined,
          discount: args.discount != null ? Number(args.discount) : undefined,
        },
      };
    }

    case "removeFormLineItem": {
      return {
        _removeFormLineItem: true,
        index: args.index != null ? Number(args.index) : undefined,
        description: args.description ? String(args.description) : undefined,
      };
    }

    case "createSalesOrder": {
      if (!hasPermission(auth, "sales_orders", "create")) return accessDenied("sales_orders");
      const defaults = await resolveAuthoritativeDefaults(companyId);
      const rawItems = Array.isArray(args.items) ? args.items : [];
      if (!rawItems.length) return { error: "At least one line item is required for a sales order." };
      const items = rawItems.map((it: any) => {
        const qty = Number(it.qty ?? 1);
        const unitPrice = Number(it.unitPrice ?? 0);
        const amount = it.amount != null ? Number(it.amount) : qty * unitPrice;
        return { ...it, qty, unitPrice, amount, uom: it.uom || defaults.defaultUom || "Pcs" };
      });
      const subtotal = items.reduce((s: number, i: any) => s + Number(i.amount || 0), 0);
      const discAmt = Number(args.discountAmount ?? 0);
      const gstRate = args.gstRate != null ? Number(args.gstRate) : (defaults.gstRate ?? 0);
      const taxAmount = (subtotal - discAmt) * (gstRate / 100);
      const totalAmount = subtotal - discAmt + taxAmount;
      const today = new Date().toISOString().split("T")[0];
      const soNumber = await nextDocNumber("so", companyId);
      const [so] = await db.insert(salesOrdersTable).values({
        companyId,
        soNumber,
        customerName: String(args.customerName),
        customerAddress: args.customerAddress || null,
        customerContact: args.customerContact || null,
        customerContactEmail: args.customerContactEmail || null,
        currency: args.currency || defaults.currency || undefined,
        paymentTerms: args.paymentTerms || undefined,
        deliveryDate: args.deliveryDate || null,
        issueDate: args.issueDate || today,
        notes: args.notes || null,
        status: "draft",
        createdBy: userId,
        items: items as any,
        subtotal: subtotal.toFixed(2),
        discountAmount: discAmt.toFixed(2),
        tax: taxAmount.toFixed(2),
        totalAmount: totalAmount.toFixed(2),
      }).returning();
      return {
        success: true,
        _navigate: true,
        path: `/sales-orders/${so.id}`,
        reason: `Created ${so.soNumber}`,
        salesOrder: {
          id: so.id,
          soNumber: so.soNumber,
          customerName: so.customerName,
          totalAmount: so.totalAmount,
          currency: so.currency,
          status: so.status,
        },
      };
    }

    case "createExpense": {
      if (!hasPermission(auth, "accounting_expenses", "create")) return accessDenied("accounting_expenses");
      const defaults = await resolveAuthoritativeDefaults(companyId);
      if (!isSingaporeCountry(defaults.country)) {
        return { error: "Expenses module is only enabled for Singapore companies.", denied: true };
      }
      const today = new Date().toISOString().split("T")[0];
      const [exp] = await db.insert(expensesTable).values({
        companyId,
        expenseDate: args.expenseDate || today,
        vendorName: String(args.vendorName),
        description: String(args.description),
        category: String(args.category),
        amount: Number(args.amount).toFixed(2),
        gstAmount: Number(args.gstAmount ?? 0).toFixed(2),
        currency: String(args.currency || defaults.currency || ""),
        paymentMethod: args.paymentMethod || "bank_transfer",
        notes: args.notes || null,
        status: "draft",
        createdBy: userId,
      }).returning();
      return {
        success: true,
        expense: { id: exp.id, vendorName: exp.vendorName, amount: exp.amount, currency: exp.currency, status: exp.status },
      };
    }

    case "createIncome": {
      if (!hasPermission(auth, "accounting_income", "create")) return accessDenied("accounting_income");
      const defaults = await resolveAuthoritativeDefaults(companyId);
      if (!isSingaporeCountry(defaults.country)) {
        return { error: "Income module is only enabled for Singapore companies.", denied: true };
      }
      const today = new Date().toISOString().split("T")[0];
      const [inc] = await db.insert(incomeRecordsTable).values({
        companyId,
        incomeDate: args.incomeDate || today,
        payerName: String(args.payerName),
        description: String(args.description),
        category: String(args.category),
        amount: Number(args.amount).toFixed(2),
        gstAmount: Number(args.gstAmount ?? 0).toFixed(2),
        currency: String(args.currency || defaults.currency || ""),
        paymentMethod: args.paymentMethod || "bank_transfer",
        reference: args.reference || null,
        notes: args.notes || null,
        status: "draft",
        createdBy: userId,
      }).returning();
      return {
        success: true,
        income: { id: inc.id, payerName: inc.payerName, amount: inc.amount, currency: inc.currency, status: inc.status },
      };
    }

    case "createProject": {
      if (!hasPermission(auth, "projects", "create")) return accessDenied("projects");
      const [proj] = await db.insert(projectsTable).values({
        companyId,
        name: String(args.name),
        code: args.code || null,
        description: args.description || null,
        budget: args.budget != null ? Number(args.budget).toFixed(2) : null,
        startDate: args.startDate || null,
        endDate: args.endDate || null,
        status: "active",
        createdBy: userId,
      }).returning();
      return {
        success: true,
        _navigate: true,
        path: `/projects/${proj.id}`,
        project: { id: proj.id, name: proj.name, code: proj.code, status: proj.status },
      };
    }

    case "createJournalEntry": {
      if (!hasPermission(auth, "accounting_je", "create")) return accessDenied("accounting_je");
      const defaults = await resolveAuthoritativeDefaults(companyId);
      if (!isAccountingSupportedCountry(defaults.country)) {
        return { error: "Accounting is only enabled for supported countries (Singapore/India).", denied: true };
      }
      const rawLines = Array.isArray(args.lines) ? args.lines : [];
      if (rawLines.length < 2) {
        return { error: "A journal entry requires at least two lines." };
      }
      let totalDebit = 0;
      let totalCredit = 0;
      const coaRows = await db.select().from(accountsTable).where(eq(accountsTable.companyId, companyId));
      const resolvedLines: Array<{ accountId: number; accountCode: string; accountName: string; debit: string; credit: string; description: string | null }> = [];
      for (const l of rawLines) {
        const d = Number(l.debit ?? 0);
        const c = Number(l.credit ?? 0);
        if (!Number.isFinite(d) || !Number.isFinite(c) || d < 0 || c < 0 || (d === 0 && c === 0)) {
          return { error: "Each journal line must have a positive debit or credit amount." };
        }
        totalDebit += d;
        totalCredit += c;
        const codeWanted = String(l.accountCode || "").trim().toLowerCase();
        const nameWanted = String(l.accountName || "").trim().toLowerCase();
        const acct = coaRows.find((a: any) =>
          (codeWanted && String(a.code || "").toLowerCase() === codeWanted) ||
          (nameWanted && String(a.name || "").toLowerCase() === nameWanted),
        );
        if (!acct) {
          return { error: `Chart of Accounts entry not found for line (${l.accountCode || l.accountName || "unknown"}).` };
        }
        resolvedLines.push({
          accountId: acct.id,
          accountCode: acct.code,
          accountName: acct.name,
          debit: d.toFixed(2),
          credit: c.toFixed(2),
          description: l.description ? String(l.description) : null,
        });
      }
      if (Math.abs(totalDebit - totalCredit) > 0.01) {
        return { error: `Journal entry is unbalanced (debit ${totalDebit.toFixed(2)} != credit ${totalCredit.toFixed(2)}).` };
      }
      const today = new Date().toISOString().split("T")[0];
      const je = await db.transaction(async (tx) => {
        const [entry] = await tx.insert(journalEntriesTable).values({
          companyId,
          entryDate: args.entryDate || today,
          description: String(args.description),
          refType: "manual",
          status: "posted",
          createdBy: userId,
        }).returning();
        for (const rl of resolvedLines) {
          await tx.insert(journalLinesTable).values({
            journalEntryId: entry.id,
            accountId: rl.accountId,
            debit: rl.debit,
            credit: rl.credit,
            description: rl.description,
          });
        }
        return entry;
      });
      return {
        success: true,
        journalEntry: {
          id: je.id,
          entryDate: je.entryDate,
          description: je.description,
          totalDebit: totalDebit.toFixed(2),
          totalCredit: totalCredit.toFixed(2),
        },
      };
    }

    case "deleteRecord": {
      const entity = normalizeEntityKey(String(args.entity || ""));
      const meta = getEntity(entity);
      const id = Number(args.id);
      if (!meta || !Number.isInteger(id) || id <= 0) {
        return { error: "Valid entity key and numeric id are required for deletion." };
      }
      const { txnMode } = await loadCompanyTxnMode(companyId);
      const access = canAccessEntity(auth, entity, txnMode, undefined, { forNavigate: false });
      if (!access.allowed) {
        return { error: access.error, denied: true, reason: access.reason };
      }
      if (!hasPermission(auth, meta.module, "delete")) {
        return accessDenied(meta.module);
      }
      const deleted = await softDeleteById(pool, meta.table, { id, companyId });
      if (!deleted) {
        return { error: `${meta.label} #${id} not found or already deleted.` };
      }
      return {
        success: true,
        entity,
        id,
        softDeleted: true,
        reason: args.reason ? String(args.reason) : undefined,
      };
    }

    default:
      return undefined;
  }
}

export function normalizeCompanyCountryFallback(defaults: AuthoritativeCompanyDefaults): string | null {
  if (defaults.country) return defaults.country;
  if (isIndiaCountry(defaults.country)) return "India";
  return null;
}
