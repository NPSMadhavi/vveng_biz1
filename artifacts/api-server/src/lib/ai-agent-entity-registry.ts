/**
 * Veda entity registry (Part B · B1 read paths).
 * Source of truth for entity keys, aliases, modules, mode-aware routes, and openRecord paths.
 * Create/write formFields are stubs for later steps — not used by B1 tools.
 */

import { getProductShellVisibility, getProductTxnMode } from "./product-txn-mode.js";

export type TxnMode = "general" | "manpower";

export type EntitySidebarGroup =
  | "directory"
  | "transactions"
  | "inventory"
  | "payroll"
  | "fixed_assets"
  | "projects"
  | "other";

export type EntityRegistryEntry = {
  key: string;
  label: string;
  aliases: string[];
  module: string;
  /** Routes vary by company transaction mode for document entities. */
  routes: {
    general?: { list: string; new?: string; edit?: string; view?: string };
    manpower?: { list: string; new?: string; edit?: string; view?: string };
    /** Mode-agnostic (directory, stock, employees). */
    default?: { list: string; new?: string | "inline"; edit?: string; view?: string };
  };
  viewAction: "route" | "dialog";
  table: string;
  searchFields: string[];
  nameCol: string;
  numberCol?: string;
  amountCol?: string;
  statusCol?: string;
  softDelete?: boolean;
  /** When true, count/list filter by manpower_details null vs object. */
  manpowerScoped?: boolean;
  countFilters?: string[];
  defaultSort: { field: string; dir: "asc" | "desc" };
  sidebarGroup: EntitySidebarGroup;
  /** B1 = read tools only. */
  b1Read: boolean;
  formFields?: Array<{
    name: string;
    label: string;
    type: string;
    required?: boolean;
    options?: { value: string; label: string }[];
  }>;
  metrics?: string[];
};

/**
 * Shell today: General txn branch is `{false && …}`, Manpower is visible.
 * Inventory group is `visible={false}`. Override via explicitMode when product adds a company setting.
 */
export function resolveTransactionMode(opts?: {
  explicitMode?: TxnMode | null;
  /** Mirror shell: false = General compiled/hidden (current product). */
  generalSidebarEnabled?: boolean;
  businessType?: string | null;
}): TxnMode {
  if (opts?.explicitMode === "general" || opts?.explicitMode === "manpower") return opts.explicitMode;
  if (opts?.generalSidebarEnabled === true) return "general";
  if (opts?.generalSidebarEnabled === false) return "manpower";
  return getProductTxnMode();
}

export const ENTITY_REGISTRY: Record<string, EntityRegistryEntry> = {
  employees: {
    key: "employees",
    label: "Employees",
    aliases: ["employee", "employees", "staff", "hr", "worker", "workers", "empolyee", "emplyee", "employe"],
    module: "employees",
    routes: { default: { list: "/employees", new: "/employees/new", edit: "/employees/:id/edit", view: "/employees" } },
    viewAction: "dialog",
    table: "employees",
    searchFields: ["name", "employee_id", "email", "department", "designation"],
    nameCol: "name",
    numberCol: "employee_id",
    statusCol: "status",
    softDelete: true,
    countFilters: ["status=active", "status=inactive"],
    defaultSort: { field: "name", dir: "asc" },
    sidebarGroup: "payroll",
    b1Read: true,
    metrics: ["payroll_total"],
  },
  payroll: {
    key: "payroll",
    label: "Payroll",
    aliases: ["payroll", "payrolls", "salary", "payslip", "payslips", "cpf"],
    module: "payroll",
    routes: { default: { list: "/payroll", new: "/payroll", edit: "/payroll", view: "/payroll" } },
    viewAction: "dialog",
    table: "employees",
    searchFields: ["name", "employee_id", "department", "designation"],
    nameCol: "name",
    numberCol: "employee_id",
    statusCol: "status",
    softDelete: true,
    countFilters: ["status=active", "status=inactive"],
    defaultSort: { field: "name", dir: "asc" },
    sidebarGroup: "payroll",
    b1Read: false,
    metrics: ["payroll_total"],
  },
  customers: {
    key: "customers",
    label: "Customers",
    aliases: ["customer", "customers", "client", "clients", "custmer", "costumer"],
    module: "customers",
    routes: { default: { list: "/customers", new: "inline", edit: "/customers", view: "/customers" } },
    viewAction: "dialog",
    table: "customers",
    searchFields: ["name", "email", "phone"],
    nameCol: "name",
    softDelete: false,
    defaultSort: { field: "name", dir: "asc" },
    sidebarGroup: "directory",
    b1Read: true,
  },
  vendors: {
    key: "vendors",
    label: "Vendors",
    aliases: ["vendor", "vendors", "supplier", "suppliers", "vender", "venders"],
    module: "vendors",
    routes: { default: { list: "/vendors", new: "inline", edit: "/vendors", view: "/vendors" } },
    viewAction: "dialog",
    table: "vendors",
    searchFields: ["name", "email", "phone"],
    nameCol: "name",
    softDelete: false,
    defaultSort: { field: "name", dir: "asc" },
    sidebarGroup: "directory",
    b1Read: true,
  },
  sales_persons: {
    key: "sales_persons",
    label: "Sales Persons",
    aliases: ["sales person", "sales persons", "salesperson", "salespeople", "sales perosn", "sales perosns"],
    module: "customers",
    routes: { default: { list: "/sales-persons", new: "inline", edit: "/sales-persons", view: "/sales-persons" } },
    viewAction: "dialog",
    table: "sales_persons",
    searchFields: ["name", "employment_code", "department", "phone"],
    nameCol: "name",
    numberCol: "employment_code",
    softDelete: true,
    defaultSort: { field: "name", dir: "asc" },
    sidebarGroup: "directory",
    b1Read: true,
  },
  address_book: {
    key: "address_book",
    label: "Address Book",
    aliases: ["address book", "contacts", "contact book", "email contacts", "adress book"],
    module: "address_book",
    routes: { default: { list: "/address-book", view: "/address-book" } },
    viewAction: "dialog",
    table: "email_contacts",
    searchFields: ["name", "email"],
    nameCol: "name",
    softDelete: true,
    defaultSort: { field: "name", dir: "asc" },
    sidebarGroup: "directory",
    b1Read: true,
  },
  invoices: {
    key: "invoices",
    label: "Invoices",
    aliases: ["invoice", "invoices", "tax invoice", "tax invoices", "inv", "in voice"],
    module: "invoices",
    routes: {
      general: { list: "/invoices", new: "/invoices/new", edit: "/invoices/:id/edit", view: "/invoices/:id" },
      manpower: {
        list: "/manpower/customers/tax-invoices",
        new: "/manpower/customers/tax-invoices/new",
        edit: "/manpower/customers/tax-invoices/:id/edit",
        view: "/manpower/customers/tax-invoices/:id",
      },
    },
    viewAction: "route",
    table: "invoices",
    searchFields: ["inv_number", "customer_name", "status"],
    nameCol: "customer_name",
    numberCol: "inv_number",
    amountCol: "total_amount",
    statusCol: "status",
    manpowerScoped: true,
    countFilters: ["status=unpaid", "status=paid", "overdue"],
    defaultSort: { field: "inv_number", dir: "desc" },
    sidebarGroup: "transactions",
    b1Read: true,
    metrics: ["overdue_invoices", "receivables_outstanding", "total_income"],
  },
  quotations: {
    key: "quotations",
    label: "Quotations",
    aliases: ["quotation", "quotations", "quote", "quotes", "qt"],
    module: "quotations",
    routes: {
      general: { list: "/quotations", new: "/quotations/new", edit: "/quotations/:id/edit", view: "/quotations/:id" },
      manpower: {
        list: "/manpower/customers/quotations",
        new: "/manpower/customers/quotations/new",
        edit: "/manpower/customers/quotations/:id/edit",
        view: "/manpower/customers/quotations/:id",
      },
    },
    viewAction: "route",
    table: "quotations",
    searchFields: ["qt_number", "customer_name", "status"],
    nameCol: "customer_name",
    numberCol: "qt_number",
    amountCol: "total_amount",
    statusCol: "status",
    manpowerScoped: true,
    defaultSort: { field: "qt_number", dir: "desc" },
    sidebarGroup: "transactions",
    b1Read: true,
  },
  sales_orders: {
    key: "sales_orders",
    label: "Sales Orders",
    aliases: ["sales order", "sales orders", "so", "sale order", "salesorder"],
    module: "sales_orders",
    routes: {
      general: { list: "/sales-orders", new: "/sales-orders/new", edit: "/sales-orders/:id/edit", view: "/sales-orders/:id" },
      manpower: {
        list: "/manpower/customers/sales-orders",
        new: "/manpower/customers/sales-orders/new",
        edit: "/manpower/customers/sales-orders/:id/edit",
        view: "/manpower/customers/sales-orders/:id",
      },
    },
    viewAction: "route",
    table: "sales_orders",
    searchFields: ["so_number", "customer_name", "status"],
    nameCol: "customer_name",
    numberCol: "so_number",
    amountCol: "total_amount",
    statusCol: "status",
    manpowerScoped: true,
    defaultSort: { field: "so_number", dir: "desc" },
    sidebarGroup: "transactions",
    b1Read: true,
  },
  purchase_orders: {
    key: "purchase_orders",
    label: "Purchase Orders",
    aliases: ["purchase order", "purchase orders", "po", "p o", "purchaseorder"],
    module: "purchase_orders",
    routes: {
      general: { list: "/purchase-orders", new: "/purchase-orders/new", edit: "/purchase-orders/:id/edit", view: "/purchase-orders/:id" },
      manpower: {
        list: "/manpower/suppliers/purchase-orders",
        new: "/manpower/suppliers/purchase-orders/new",
        edit: "/manpower/suppliers/purchase-orders/:id/edit",
        view: "/manpower/suppliers/purchase-orders/:id",
      },
    },
    viewAction: "route",
    table: "purchase_orders",
    searchFields: ["po_number", "vendor_name", "status"],
    nameCol: "vendor_name",
    numberCol: "po_number",
    amountCol: "total_amount",
    statusCol: "status",
    manpowerScoped: true,
    defaultSort: { field: "po_number", dir: "desc" },
    sidebarGroup: "transactions",
    b1Read: true,
  },
  // Supplier bills. Count, list and read them like purchase orders: without this, "pending vendor
  // invoices" failed on countRecords/listRecords and she searched a dozen times or opened Purchase Orders.
  vendor_invoices: {
    key: "vendor_invoices",
    label: "Vendor Invoices",
    aliases: ["vendor invoice", "vendor invoices", "supplier invoice", "supplier invoices", "supplier bill", "supplier bills", "purchase invoice", "purchase invoices", "pi"],
    module: "vendor_invoices",
    routes: {
      general: { list: "/vendor-invoices", new: "/vendor-invoices/new", edit: "/vendor-invoices/:id/edit", view: "/vendor-invoices/:id" },
      manpower: {
        list: "/manpower/suppliers/vendor-invoices",
        new: "/manpower/suppliers/vendor-invoices/new",
        edit: "/manpower/suppliers/vendor-invoices/:id/edit",
        view: "/manpower/suppliers/vendor-invoices/:id",
      },
    },
    viewAction: "route",
    table: "vendor_invoices",
    searchFields: ["pi_number", "vendor_name", "status"],
    nameCol: "vendor_name",
    numberCol: "pi_number",
    amountCol: "total_amount",
    statusCol: "status",
    softDelete: true,
    manpowerScoped: true,
    defaultSort: { field: "pi_number", dir: "desc" },
    sidebarGroup: "transactions",
    b1Read: true,
  },
  purchase_quotations: {
    key: "purchase_quotations",
    label: "Purchase Quotations",
    aliases: ["purchase quotation", "purchase quotations", "supplier quotation", "supplier quotations", "pq"],
    module: "purchase_quotations",
    routes: {
      general: { list: "/purchase-quotations", new: "/purchase-quotations/new", edit: "/purchase-quotations/:id/edit", view: "/purchase-quotations/:id" },
      manpower: {
        list: "/manpower/suppliers/quotations",
        new: "/manpower/suppliers/quotations/new",
        edit: "/manpower/suppliers/quotations/:id/edit",
        view: "/manpower/suppliers/quotations/:id",
      },
    },
    viewAction: "route",
    table: "purchase_quotations",
    searchFields: ["pq_number", "vendor_name", "status"],
    nameCol: "vendor_name",
    numberCol: "pq_number",
    amountCol: "total_amount",
    statusCol: "status",
    softDelete: true,
    manpowerScoped: true,
    defaultSort: { field: "pq_number", dir: "desc" },
    sidebarGroup: "transactions",
    b1Read: true,
  },
  credit_notes: {
    key: "credit_notes",
    label: "Credit Notes",
    aliases: ["credit note", "credit notes", "cn"],
    module: "credit_notes",
    routes: {
      general: { list: "/credit-notes", new: "/credit-notes/new", edit: "/credit-notes/:id/edit", view: "/credit-notes/:id" },
      manpower: {
        list: "/manpower/customers/credit-notes",
        new: "/manpower/customers/credit-notes/new",
        edit: "/manpower/customers/credit-notes/:id/edit",
        view: "/manpower/customers/credit-notes/:id",
      },
    },
    viewAction: "route",
    table: "credit_notes",
    searchFields: ["cn_number", "customer_name", "status"],
    nameCol: "customer_name",
    numberCol: "cn_number",
    amountCol: "total_amount",
    statusCol: "status",
    softDelete: true,
    manpowerScoped: true,
    defaultSort: { field: "cn_number", dir: "desc" },
    sidebarGroup: "transactions",
    b1Read: true,
  },
  projects: {
    key: "projects",
    label: "Projects",
    aliases: ["project", "projects", "organization", "organizations", "site", "sites"],
    module: "projects",
    // The sidebar's Projects page lists organizations; ?vedaOrg=<id> selects one (its details and sites
    // are edited there), ?vedaNew=1 opens the New Organization dialog.
    routes: { default: { list: "/projects/organizations-sites", new: "/projects/organizations-sites?vedaNew=1", edit: "/projects/organizations-sites?vedaOrg=:id", view: "/projects/organizations-sites?vedaOrg=:id" } },
    viewAction: "route",
    table: "asset_organizations",
    searchFields: ["name", "code", "contact_name"],
    numberCol: "code",
    nameCol: "name",
    softDelete: false,
    defaultSort: { field: "name", dir: "asc" },
    sidebarGroup: "projects",
    b1Read: false,
  },
  delivery_orders: {
    key: "delivery_orders",
    label: "Delivery Orders",
    aliases: ["delivery order", "delivery orders", "do", "delivary order", "delivary orders"],
    module: "delivery_orders",
    routes: {
      // DO has no manpower mirror in sidebar today — general routes are fallback only when mode=general
      general: { list: "/delivery-orders", new: "/delivery-orders/new", edit: "/delivery-orders/:id/edit", view: "/delivery-orders/:id" },
      default: { list: "/delivery-orders", new: "/delivery-orders/new", edit: "/delivery-orders/:id/edit", view: "/delivery-orders/:id" },
    },
    viewAction: "route",
    table: "delivery_orders",
    searchFields: ["do_number", "customer_name", "status"],
    nameCol: "customer_name",
    numberCol: "do_number",
    statusCol: "status",
    manpowerScoped: true,
    defaultSort: { field: "do_number", dir: "desc" },
    sidebarGroup: "transactions",
    b1Read: true,
  },
  stock_items: {
    key: "stock_items",
    label: "Stock Items",
    aliases: ["stock", "stock item", "stock items", "item", "items", "product", "products", "catalogue", "catalog", "item master"],
    module: "stock_items",
    routes: {
      default: { list: "/stock", new: "/stock/new", edit: "/stock/:id/edit", view: "/stock/:id/edit" },
    },
    viewAction: "route",
    table: "stock_items",
    searchFields: ["name", "code", "barcode"],
    nameCol: "name",
    numberCol: "code",
    softDelete: false,
    defaultSort: { field: "name", dir: "asc" },
    sidebarGroup: "inventory",
    b1Read: true,
  },
  assets: {
    key: "assets",
    label: "Assets",
    aliases: ["asset", "assets", "fixed asset", "fixed assets", "asset register", "assest", "assests"],
    module: "assets",
    routes: {
      default: { list: "/assets/register", new: "/assets/register/new", edit: "/assets/register/:id/edit", view: "/assets/register/:id/edit" },
    },
    viewAction: "route",
    table: "assets",
    // "type" is the Asset Name on the form; tag is the Asset Tag (FA1, FA2…).
    searchFields: ["type", "tag", "serial", "category", "model"],
    nameCol: "type",
    numberCol: "tag",
    amountCol: "cost",
    statusCol: "status",
    softDelete: true,
    defaultSort: { field: "created_at", dir: "desc" },
    sidebarGroup: "fixed_assets",
    b1Read: true,
  },
  licenses: {
    key: "licenses",
    label: "Licenses",
    aliases: ["license", "licenses", "licence", "licences"],
    module: "licenses",
    routes: {
      default: { list: "/licenses", new: "/licenses/new", edit: "/licenses/:id/edit" },
    },
    viewAction: "route",
    table: "licenses",
    searchFields: ["name", "type"],
    nameCol: "name",
    statusCol: "status",
    defaultSort: { field: "created_at", dir: "desc" },
    sidebarGroup: "fixed_assets",
    b1Read: true,
  },
  employers: {
    key: "employers",
    label: "Employers",
    aliases: ["employer", "employers", "employer's", "ir8a employer", "ir8a employers", "employers ir8a", "emplyer", "employar"],
    module: "payroll",
    // One page; a record opens in that page's view / edit dialog.
    routes: { default: { list: "/payroll/ir8a/employers", new: "/payroll/ir8a/employers", edit: "/payroll/ir8a/employers", view: "/payroll/ir8a/employers" } },
    viewAction: "dialog",
    table: "ir8a_employers",
    searchFields: ["employer_name", "uen", "signatory_name", "designation"],
    nameCol: "employer_name",
    numberCol: "uen",
    softDelete: false,
    defaultSort: { field: "created_at", dir: "desc" },
    sidebarGroup: "payroll",
    b1Read: true,
  },
};

/** Shell visibility — same source as getProductTxnMode() / shell.tsx. */
export const SHELL_VISIBILITY = getProductShellVisibility();

export function getEntity(key: string): EntityRegistryEntry | null {
  const k = normalizeEntityKey(key);
  return ENTITY_REGISTRY[k] || null;
}

export function normalizeEntityKey(raw: string): string {
  const k = String(raw || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  for (const [key, entry] of Object.entries(ENTITY_REGISTRY)) {
    if (key === k) return key;
    if (entry.aliases.some((a) => a.replace(/[\s-]+/g, "_") === k || a === String(raw || "").trim().toLowerCase())) {
      return key;
    }
  }
  const aliases: Record<string, string> = {
    employee: "employees", staff: "employees",
    customer: "customers", client: "customers", clients: "customers",
    vendor: "vendors", supplier: "vendors", suppliers: "vendors",
    invoice: "invoices",
    quotation: "quotations", quote: "quotations", quotes: "quotations",
    sales_order: "sales_orders",
    purchase_order: "purchase_orders",
    delivery_order: "delivery_orders",
    stock: "stock_items", stock_item: "stock_items", product: "stock_items", products: "stock_items",
    sales_person: "sales_persons", salesperson: "sales_persons",
    addressbook: "address_book", contacts: "address_book",
  };
  return aliases[k] || k;
}

export function b1EntityKeys(): string[] {
  return Object.keys(ENTITY_REGISTRY).filter((k) => ENTITY_REGISTRY[k].b1Read);
}

export function resolveEntityRoutes(
  entry: EntityRegistryEntry,
  mode: TxnMode,
): { list: string; new?: string; edit?: string; view?: string } {
  if (entry.routes.default) return entry.routes.default;
  if (mode === "manpower" && entry.routes.manpower) return entry.routes.manpower;
  if (mode === "general" && entry.routes.general) return entry.routes.general;
  // Fallback: opposite mode, then any available
  return entry.routes.general || entry.routes.manpower || entry.routes.default || { list: "/" };
}

export function fillRouteId(pattern: string | undefined, id: number | string): string | null {
  if (!pattern) return null;
  return pattern.replace(":id", String(id));
}

/**
 * Navigate only if module access AND the target is visible for the current shell/mode.
 * Inventory is shell-hidden today — stock still allowed when module access exists (B1 core entity).
 */
export function canNavigateEntity(
  entry: EntityRegistryEntry,
  hasModule: (m: string) => boolean,
  mode: TxnMode,
  shell = SHELL_VISIBILITY,
): { allowed: boolean; reason?: string } {
  if (!hasModule(entry.module)) {
    return { allowed: false, reason: `no_module:${entry.module}` };
  }
  if (entry.sidebarGroup === "transactions") {
    if (mode === "general" && !shell.generalTransactions) {
      return { allowed: false, reason: "general_transactions_hidden" };
    }
    if (mode === "manpower" && !shell.manpowerTransactions) {
      return { allowed: false, reason: "manpower_transactions_hidden" };
    }
    // Prefer mode routes; if entity has no route for this mode (e.g. DO under manpower), allow default/general fallback only when general is visible
    if (mode === "manpower" && !entry.routes.manpower && entry.routes.general && !shell.generalTransactions) {
      // DO etc.: still allow default list if present
      if (!entry.routes.default) {
        return { allowed: false, reason: "no_manpower_route_and_general_hidden" };
      }
    }
  }
  // Inventory group is shell-hidden — never navigate (count/list/get still allowed via tools)
  if (entry.sidebarGroup === "inventory" && !shell.inventory) {
    return { allowed: false, reason: "inventory_hidden" };
  }
  return { allowed: true };
}

/** Map a canonical / entity list path onto the route for the active txn mode. */
export function rewritePathForMode(path: string, mode: TxnMode): string {
  const [pathname, ...rest] = path.split("?");
  const query = rest.length ? `?${rest.join("?")}` : "";
  const clean = (pathname || "/").replace(/\/+$/, "") || "/";

  const rewrites: Array<{ entity: string; generalPrefix: string }> = [
    { entity: "invoices", generalPrefix: "/invoices" },
    { entity: "quotations", generalPrefix: "/quotations" },
    { entity: "sales_orders", generalPrefix: "/sales-orders" },
    { entity: "purchase_orders", generalPrefix: "/purchase-orders" },
    { entity: "vendor_invoices", generalPrefix: "/vendor-invoices" },
    { entity: "purchase_quotations", generalPrefix: "/purchase-quotations" },
    { entity: "credit_notes", generalPrefix: "/credit-notes" },
    { entity: "delivery_orders", generalPrefix: "/delivery-orders" },
  ];

  for (const { entity, generalPrefix } of rewrites) {
    if (clean === generalPrefix || clean.startsWith(`${generalPrefix}/`)) {
      const entry = ENTITY_REGISTRY[entity];
      if (!entry) continue;
      const routes = resolveEntityRoutes(entry, mode);
      const suffix = clean.slice(generalPrefix.length); // "" | "/new" | "/:id" | "/:id/edit"
      if (!suffix) return routes.list + query;
      if (suffix === "/new" && routes.new) return routes.new + query;
      const idMatch = suffix.match(/^\/(\d+)(\/edit)?$/);
      if (idMatch) {
        const id = idMatch[1];
        const isEdit = Boolean(idMatch[2]);
        const pattern = isEdit ? (routes.edit || routes.view) : (routes.view || routes.edit);
        if (pattern) return fillRouteId(pattern, id)! + query;
      }
      // Unknown suffix — keep list as safe landing
      return routes.list + query;
    }
  }
  return path;
}

/** Resolve NAV key → list path using registry when available. */
export function listPathForKey(key: string, mode: TxnMode): string | null {
  const entry = getEntity(key) || ENTITY_REGISTRY[key];
  if (!entry) return null;
  return resolveEntityRoutes(entry, mode).list;
}

export type AccessFailReason = "hidden" | "permission" | "unknown_entity";

export function accessErrorMessage(label: string, reason: AccessFailReason): string {
  if (reason === "hidden") return `${label} isn't enabled for this company's setup`;
  if (reason === "permission") return `You don't have access to ${label}`;
  return `I don't recognize "${label}" as a module I can use.`;
}

export function openRecordPath(
  entityKey: string,
  id: number,
  mode: TxnMode,
  recordMode: "view" | "edit" = "view",
): string | null {
  const entry = getEntity(entityKey);
  if (!entry) return null;
  const routes = resolveEntityRoutes(entry, mode);
  const pattern = recordMode === "edit" ? (routes.edit || routes.view) : (routes.view || routes.edit);
  if (entry.key === "stock_items") {
    return fillRouteId(routes.edit || "/stock/:id/edit", id);
  }
  return fillRouteId(pattern, id) || routes.list;
}

/**
 * Scope an entity key to the active module route when the caller is already on a supplier/credit-note page
 * and passed an ambiguous customer/generic entity key (e.g. "invoices" on /vendor-invoices).
 */
export function scopeEntityToCurrentPath(rawEntity: string, currentPath?: string): string {
  const norm = normalizeEntityKey(rawEntity);
  const cleanPath = String(currentPath || "").split("?")[0].toLowerCase();
  if (!cleanPath) return norm;
  if (cleanPath.startsWith("/manpower/suppliers/vendor-invoices") || cleanPath.startsWith("/vendor-invoices")) {
    if (!norm || norm === "invoices") return "vendor_invoices";
  }
  if (cleanPath.startsWith("/manpower/suppliers/quotations") || cleanPath.startsWith("/purchase-quotations")) {
    if (!norm || norm === "quotations") return "purchase_quotations";
  }
  if (cleanPath.startsWith("/manpower/customers/credit-notes") || cleanPath.startsWith("/credit-notes")) {
    if (!norm || norm === "invoices") return "credit_notes";
  }
  return norm;
}
