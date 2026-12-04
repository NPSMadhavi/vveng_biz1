import { db, auditLogsTable } from "@workspace/db";

export interface AuditOptions {
  req: any;
  action: string;
  entityType: string;
  entityId?: string | number;
  entityLabel?: string;
  details?: any;
}

export function logAudit(opts: AuditOptions): void {
  if (opts.req) opts.req._auditLogged = true;
  db.insert(auditLogsTable).values({
    companyId: opts.req.session?.companyId ?? null,
    userId: opts.req.session?.userId ?? null,
    username: opts.req.session?.username ?? null,
    action: opts.action,
    entityType: opts.entityType,
    entityId: opts.entityId != null ? String(opts.entityId) : null,
    entityLabel: opts.entityLabel ?? null,
    details: opts.details ?? null,
    ipAddress: (opts.req.headers?.["x-forwarded-for"] as string)?.split(",")[0]?.trim() ?? opts.req.ip ?? null,
  }).catch(() => {});
}

const SKIP_AUDIT_PATHS = /^\/(agent|ai\/|audit-logs|health|auth\/me)/i;

function inferEntityType(path: string): string {
  const seg = path.replace(/^\/+/, "").split("/")[0] || "system";
  const map: Record<string, string> = {
    employees: "employee",
    customers: "customer",
    vendors: "vendor",
    quotations: "quotation",
    "purchase-quotations": "purchase_quotation",
    "purchase-orders": "purchase_order",
    "sales-orders": "sales_order",
    invoices: "invoice",
    "vendor-invoices": "vendor_invoice",
    "delivery-orders": "delivery_order",
    "credit-notes": "credit_note",
    "debit-notes": "debit_note",
    "proforma-invoices": "proforma_invoice",
    "vendor-proforma-invoices": "vendor_proforma_invoice",
    timesheets: "timesheet",
    payroll: "payroll",
    assets: "fixed_asset",
    settings: "settings",
    users: "user",
    roles: "role",
    companies: "company",
    expenses: "expense",
    income: "income",
    projects: "project",
    "stock-items": "stock_item",
    grn: "grn",
    accounting: "accounting",
  };
  return map[seg] || seg.replace(/-/g, "_");
}

export function autoAuditMiddleware(req: any, res: any, next: any): void {
  const method = String(req.method || "").toUpperCase();
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    next();
    return;
  }
  if (SKIP_AUDIT_PATHS.test(req.path || "")) {
    next();
    return;
  }

  res.on("finish", () => {
    if (req._auditLogged) return;
    if (res.statusCode < 200 || res.statusCode >= 400) return;
    if (!req.session?.userId) return;

    const action =
      method === "POST"
        ? "create"
        : method === "DELETE"
        ? "delete"
        : "update";
    const entityType = inferEntityType(req.path || "");
    const parts = String(req.path || "").replace(/^\/+/, "").split("/");
    const entityId = parts[1] && /^\d+$/.test(parts[1]) ? parts[1] : (req.body?.id ?? undefined);
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const entityLabel =
      body.name ||
      body.employeeId ||
      body.qtNumber ||
      body.poNumber ||
      body.soNumber ||
      body.invNumber ||
      body.timesheetNo ||
      body.code ||
      body.title ||
      (entityId ? `#${entityId}` : req.path);

    logAudit({
      req,
      action,
      entityType,
      entityId,
      entityLabel: String(entityLabel),
      details: { method, path: req.path },
    });
  });

  next();
}
