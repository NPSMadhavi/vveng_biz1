import { CATALOG_GROUPS, CATALOG_PAGES, CATALOG_ROUTES, labelFromPath, moduleForPath, routeExists, speakableLabel } from "./ai-agent-page-catalog";

export type AppModule = string;

export interface NavRouteEntry {
  key: string;
  label: string;
  path: string;
  newPath?: string;
  aliases: string[];
  module?: AppModule;
  group?: string;
  modalCreateType?: "customer" | "vendor" | "sales_person";
  /** Found only in the router: matched by its exact name, never by a fuzzy guess. */
  exactOnly?: boolean;
}

export interface NavGroupEntry {
  key: string;
  sidebarId: string;
  label: string;
  aliases: string[];
  children: string[];
}

export const NAV_ROUTES: NavRouteEntry[] = [
  { key: "dashboard", label: "Dashboard", path: "/dashboard", aliases: ["dashboard", "home", "overview", "main"] , module: "dashboard" },

  // Transactions
  { key: "invoices", label: "Invoices", path: "/invoices", newPath: "/invoices/new", aliases: ["invoice", "invoices", "tax invoice", "tax invoices", "inv"], module: "invoices", group: "transactions" },
  { key: "quotations", label: "Quotations", path: "/quotations", newPath: "/quotations/new", aliases: ["quotation", "quotations", "quote", "quotes", "qt"], module: "quotations", group: "transactions" },
  { key: "sales_orders", label: "Sales Orders", path: "/sales-orders", newPath: "/sales-orders/new", aliases: ["sales order", "sales orders", "so"], module: "sales_orders", group: "transactions" },
  { key: "proforma_invoices", label: "Proforma Invoices", path: "/proforma-invoices", newPath: "/proforma-invoices/new", aliases: ["proforma invoice", "proforma invoices", "proforma", "pi"], module: "proforma_invoices", group: "transactions" },
  { key: "credit_notes", label: "Credit Notes", path: "/credit-notes", newPath: "/credit-notes/new", aliases: ["credit note", "credit notes", "cn"], module: "credit_notes", group: "transactions" },
  { key: "debit_notes", label: "Debit Notes", path: "/debit-notes", newPath: "/debit-notes/new", aliases: ["debit note", "debit notes", "dn"], module: "debit_notes", group: "transactions" },
  { key: "delivery_orders", label: "Delivery Orders", path: "/delivery-orders", newPath: "/delivery-orders/new", aliases: ["delivery order", "delivery orders", "delivary order", "delivary orders", "do"], module: "delivery_orders", group: "transactions" },
  { key: "purchase_quotations", label: "Purchase Quotations", path: "/purchase-quotations", newPath: "/purchase-quotations/new", aliases: ["purchase quotation", "purchase quotations", "purchase quote", "purchase quotes", "pq"], module: "purchase_quotations", group: "transactions" },
  { key: "purchase_orders", label: "Purchase Orders", path: "/purchase-orders", newPath: "/purchase-orders/new", aliases: ["purchase order", "purchase orders", "po"], module: "purchase_orders", group: "transactions" },
  { key: "vendor_invoices", label: "Vendor Invoices", path: "/vendor-invoices", newPath: "/vendor-invoices/new", aliases: ["vendor invoice", "vendor invoices", "supplier invoice", "supplier invoices", "bills", "bill"], module: "vendor_invoices", group: "transactions" },
  { key: "vendor_proforma_invoices", label: "Vendor Proforma Invoices", path: "/vendor-proforma-invoices", newPath: "/vendor-proforma-invoices/new", aliases: ["vendor proforma invoice", "vendor proforma invoices", "vpi"], module: "vendor_proforma_invoices", group: "transactions" },
  { key: "grn", label: "Goods Receipt Notes", path: "/grn", newPath: "/grn/new", aliases: ["grn", "goods receipt", "goods receipt note", "goods receipt notes", "goods received"], module: "grn", group: "transactions" },

  // Projects / POS / BOM
  { key: "projects", label: "Projects", path: "/projects/organizations-sites", newPath: "/projects/new", aliases: ["project", "projects", "organizations", "sites"], module: "projects" },
  { key: "point_of_sale", label: "Point of Sale", path: "/point-of-sale", aliases: ["point of sale", "pos"], module: "point_of_sale" },
  { key: "pos_reports", label: "POS Reports", path: "/point-of-sale/reports", aliases: ["pos report", "pos reports"], module: "pos_reports" },
  { key: "bill_of_materials", label: "Bill of Materials", path: "/bill-of-materials", aliases: ["bill of materials", "bom"], module: "bill_of_materials" },
  { key: "multi_price_level", label: "Multi Price Level", path: "/multi-price-level", newPath: "/multi-price-level/new", aliases: ["multi price level", "price level", "price levels"], module: "multi_price_level" },

  // Inventory
  { key: "stock", label: "Item Master", path: "/stock", newPath: "/stock/new", aliases: ["stock", "stock item", "stock items", "item master", "product", "products", "catalogue", "catalog"], module: "stock_items", group: "inventory" },
  { key: "warehouses", label: "Warehouses", path: "/inventory/warehouses", aliases: ["warehouse", "warehouses"], module: "warehouses", group: "inventory" },
  { key: "stock_transfer", label: "Stock Transfer", path: "/inventory/stock-transfer", aliases: ["stock transfer", "stock transfers"], module: "stock_transfer", group: "inventory" },
  { key: "stock_reports", label: "Stock Reports", path: "/inventory/reports", aliases: ["stock report", "stock reports", "inventory report", "inventory reports"], module: "inventory_reports", group: "inventory" },
  { key: "sales_person_wise_report", label: "Sales Person Wise Report", path: "/inventory/sales-person-wise-report", aliases: ["sales person wise report", "salesperson report"], module: "sales_person_wise_report", group: "inventory" },
  { key: "batch_expiry", label: "Batch & Expiry", path: "/inventory/batch-expiry", aliases: ["batch expiry", "batch and expiry"], module: "batch_expiry", group: "inventory" },

  // Directory
  { key: "vendors", label: "Vendors", path: "/vendors", aliases: ["vendor", "vendors", "supplier", "suppliers"], module: "vendors", group: "directory", modalCreateType: "vendor" },
  { key: "customers", label: "Customers", path: "/customers", aliases: ["customer", "customers", "client", "clients"], module: "customers", group: "directory", modalCreateType: "customer" },
  { key: "sales_persons", label: "Sales Persons", path: "/sales-persons", aliases: ["sales person", "sales persons", "salesperson", "salespeople"], module: "customers", group: "directory", modalCreateType: "sales_person" },
  { key: "address_book", label: "Address Book", path: "/address-book", aliases: ["address book", "contacts", "contact book"], module: "address_book", group: "directory" },

  // Fixed Assets & Licenses
  { key: "assets", label: "Assets", path: "/assets", newPath: "/assets/new", aliases: ["asset", "assets", "add asset", "add assets"], module: "assets", group: "fixed_assets" },
  { key: "asset_register", label: "Asset Register", path: "/assets/register", aliases: ["asset register"], module: "assets", group: "fixed_assets" },
  { key: "asset_depreciation", label: "Depreciation Schedule", path: "/assets/depreciation", aliases: ["depreciation", "depreciation schedule"], module: "assets", group: "fixed_assets" },
  { key: "asset_disposal", label: "Asset Disposal", path: "/assets/disposal", aliases: ["asset disposal", "disposal", "disposals"], module: "assets", group: "fixed_assets" },
  { key: "licenses", label: "Licenses", path: "/licenses", newPath: "/licenses/new", aliases: ["license", "licenses", "licence", "licences"], module: "licenses" },

  // Payroll & Employees
  { key: "employees", label: "Employees", path: "/employees", newPath: "/employees/new", aliases: ["employee", "employees", "staff", "hr"], module: "employees", group: "payroll" },
  { key: "payroll", label: "Payroll", path: "/payroll", aliases: ["payroll", "payroll runs", "salary"], module: "payroll", group: "payroll" },
  { key: "payroll_process", label: "Process Payroll", path: "/payroll/process", aliases: ["process payroll", "run payroll"], module: "payroll", group: "payroll" },
  { key: "payroll_ir8a", label: "IR8A", path: "/payroll/ir8a", aliases: ["ir8a", "ir8a ais"], module: "payroll", group: "payroll" },
  { key: "payroll_ais", label: "AIS Submission", path: "/payroll/ir8a/ais", aliases: ["ais", "ais submission"], module: "payroll", group: "payroll" },
  { key: "payroll_employers", label: "Employers (IR8A)", path: "/payroll/ir8a/employers", aliases: ["employers", "ir8a employers"], module: "payroll", group: "payroll" },

  // Accounting
  { key: "accounting_coa", label: "Chart of Accounts", path: "/accounting/chart-of-accounts", aliases: ["chart of accounts", "coa"], module: "accounting_coa", group: "accounting" },
  { key: "accounting_je", label: "Journal Entries", path: "/accounting/journal-entries", newPath: "/accounting/journal-entries/new", aliases: ["journal entry", "journal entries", "journals", "je"], module: "accounting_je", group: "accounting" },
  { key: "accounting_gl", label: "General Ledger", path: "/accounting/general-ledger", aliases: ["general ledger", "gl", "ledger"], module: "accounting_gl", group: "accounting" },
  { key: "accounting_tb", label: "Trial Balance", path: "/accounting/trial-balance", aliases: ["trial balance", "trail balance", "tb"], module: "accounting_tb", group: "accounting" },
  { key: "accounting_bs", label: "Balance Sheet", path: "/accounting/balance-sheet", aliases: ["balance sheet", "bs"], module: "accounting_bs", group: "accounting" },
  { key: "accounting_pl", label: "Profit and Loss", path: "/accounting/profit-loss", aliases: ["profit and loss", "profit loss", "p and l", "pl", "income statement"], module: "accounting_pl", group: "accounting" },
  { key: "accounting_cf", label: "Cash Flow", path: "/accounting/cash-flow", aliases: ["cash flow", "cf"], module: "accounting_cf", group: "accounting" },
  { key: "accounting_expenses", label: "Expenses", path: "/accounting/expenses", newPath: "/accounting/expenses/new", aliases: ["expense", "expenses"], module: "accounting_expenses", group: "accounting" },
  { key: "accounting_income", label: "Income", path: "/accounting/income", newPath: "/accounting/income/new", aliases: ["income", "income records"], module: "accounting_income", group: "accounting" },
  { key: "accounting_bank_recon", label: "Bank Reconciliation", path: "/accounting/bank-reconciliation", aliases: ["bank reconciliation", "bank recon", "reconcile bank"], module: "accounting_bank_recon", group: "accounting" },
  { key: "accounting_ar", label: "AR Collections", path: "/accounting/ar", aliases: ["ar collections", "ar", "receivables", "accounts receivable"], module: "accounting_ar", group: "accounting" },
  { key: "accounting_ar_aging", label: "AR Aging", path: "/accounting/ar-aging", aliases: ["ar aging", "receivables aging"], module: "accounting_ar_aging", group: "accounting" },
  { key: "accounting_ap", label: "AP Payments", path: "/accounting/ap", aliases: ["ap payments", "ap", "payables", "accounts payable"], module: "accounting_ap", group: "accounting" },
  { key: "accounting_ap_aging", label: "AP Aging", path: "/accounting/ap-aging", aliases: ["ap aging", "payables aging"], module: "accounting_ap_aging", group: "accounting" },
  { key: "accounting_cust_stmt", label: "Customer Statement", path: "/accounting/customer-statement", aliases: ["customer statement", "customer statements"], module: "accounting_cust_stmt", group: "accounting" },
  { key: "accounting_vendor_stmt", label: "Vendor Statement", path: "/accounting/vendor-statement", aliases: ["vendor statement", "vendor statements"], module: "accounting_vendor_stmt", group: "accounting" },
  { key: "accounting_gst_f5", label: "GST F5", path: "/accounting/gst-f5", aliases: ["gst f5", "f5"], module: "accounting_gst_f5", group: "accounting" },
  { key: "accounting_gst_f7", label: "GST F7", path: "/accounting/gst-f7", aliases: ["gst f7", "f7"], module: "accounting_gst_f7", group: "accounting" },
  { key: "accounting_gst_io", label: "GST IO", path: "/accounting/gst-io", aliases: ["gst io", "gst listing"], module: "accounting_gst_io", group: "accounting" },
  { key: "accounting_wht", label: "Withholding Tax", path: "/accounting/wht", aliases: ["withholding tax", "wht"], module: "accounting_wht", group: "accounting" },
  { key: "accounting_eci", label: "ECI", path: "/accounting/eci", aliases: ["eci"], module: "accounting_eci", group: "accounting" },
  { key: "accounting_form_cs", label: "Form CS", path: "/accounting/form-cs", aliases: ["form cs", "form c s"], module: "accounting_formcs", group: "accounting" },
  { key: "accounting_iaf", label: "IRAS Audit File", path: "/accounting/iaf", aliases: ["iras audit file", "iaf"], module: "accounting_iaf", group: "accounting" },

  // System
  { key: "admin", label: "User Management", path: "/admin", aliases: ["admin", "user management", "users"], module: "user_management", group: "system" },
  { key: "settings", label: "Settings", path: "/settings", aliases: ["settings", "company settings"], module: "settings", group: "system" },
  { key: "backups", label: "Backups", path: "/settings/backups", aliases: ["backup", "backups", "accounting backups"], module: "settings", group: "system" },
  { key: "year_end", label: "Year End", path: "/settings/year-end", aliases: ["year end", "year end process"], module: "settings", group: "system" },
  { key: "audit_log", label: "Audit Log", path: "/audit-log", aliases: ["audit log", "audit logs"], module: "audit_log", group: "system" },
  { key: "report_templates", label: "Report Templates", path: "/report-templates", aliases: ["report templates", "report designer"], module: "report_templates", group: "system" },

  // Manpower
  { key: "manpower_cust_quotations", label: "Manpower Customer Quotations", path: "/manpower/customers/quotations", aliases: ["manpower customer quotations"], group: "manpower" },
  { key: "manpower_cust_so", label: "Manpower Customer Sales Orders", path: "/manpower/customers/sales-orders", aliases: ["manpower customer sales orders"], group: "manpower" },
  { key: "manpower_cust_timesheets", label: "Manpower Customer Timesheets", path: "/manpower/customers/timesheets", aliases: ["manpower customer timesheets"], group: "manpower" },
  { key: "manpower_cust_ts_report", label: "Manpower Customer Timesheet Report", path: "/manpower/customers/timesheets/report", aliases: ["manpower customer timesheet report"], group: "manpower" },
  { key: "manpower_cust_tax_invoices", label: "Manpower Customer Tax Invoices", path: "/manpower/customers/tax-invoices", aliases: ["manpower customer tax invoices"], group: "manpower" },
  { key: "manpower_supp_quotations", label: "Manpower Supplier Quotations", path: "/manpower/suppliers/quotations", aliases: ["manpower supplier quotations"], group: "manpower" },
  { key: "manpower_supp_po", label: "Manpower Supplier Purchase Orders", path: "/manpower/suppliers/purchase-orders", aliases: ["manpower supplier purchase orders"], group: "manpower" },
  { key: "manpower_supp_timesheets", label: "Manpower Supplier Timesheets", path: "/manpower/suppliers/timesheets", aliases: ["manpower supplier timesheets", "timesheets"], group: "manpower" },
  { key: "manpower_supp_ts_report", label: "Manpower Supplier Timesheet Report", path: "/manpower/suppliers/timesheets/report", aliases: ["manpower supplier timesheet report", "timesheet report"], group: "manpower" },
  { key: "manpower_supp_vendor_invoices", label: "Manpower Supplier Vendor Invoices", path: "/manpower/suppliers/vendor-invoices", aliases: ["manpower supplier vendor invoices"], group: "manpower" },
];

export const NAV_GROUPS: NavGroupEntry[] = [
  {
    key: "transactions",
    sidebarId: "documents",
    label: "Transactions",
    aliases: ["transaction", "transactions", "documents", "sales and purchases"],
    children: [
      "invoices", "quotations", "sales_orders", "delivery_orders",
      "proforma_invoices", "credit_notes", "debit_notes",
      "purchase_quotations", "purchase_orders", "grn",
      "vendor_invoices", "vendor_proforma_invoices",
    ],
  },
  {
    key: "directory",
    sidebarId: "directory",
    label: "Directory",
    aliases: ["directory", "contacts directory"],
    children: ["vendors", "customers", "sales_persons", "address_book"],
  },
  {
    key: "accounting",
    sidebarId: "accounting",
    label: "Accounting",
    aliases: ["accounting", "accounts", "books"],
    children: [
      "accounting_coa", "accounting_je", "accounting_gl", "accounting_tb",
      "accounting_bs", "accounting_pl", "accounting_cf", "accounting_expenses",
      "accounting_income", "accounting_bank_recon", "accounting_ar",
      "accounting_ar_aging", "accounting_ap", "accounting_ap_aging",
      "accounting_cust_stmt", "accounting_vendor_stmt", "accounting_gst_f5",
      "accounting_gst_f7", "accounting_gst_io", "accounting_wht",
      "accounting_eci", "accounting_form_cs", "accounting_iaf",
    ],
  },
  {
    key: "payroll",
    sidebarId: "payroll",
    label: "Payroll",
    aliases: ["payroll menu", "hr and payroll"],
    children: ["employees", "payroll", "payroll_process", "payroll_ir8a", "payroll_ais", "payroll_employers"],
  },
  {
    key: "fixed_assets",
    sidebarId: "fixed_assets",
    label: "Fixed Assets",
    aliases: ["fixed asset", "fixed assets"],
    children: ["assets", "asset_register", "asset_depreciation", "asset_disposal"],
  },
  {
    key: "inventory",
    sidebarId: "inventory",
    label: "Inventory",
    aliases: ["inventory", "inventory menu"],
    children: ["stock", "warehouses", "stock_transfer", "stock_reports", "sales_person_wise_report", "batch_expiry"],
  },
  {
    key: "manpower",
    sidebarId: "documents",
    label: "Manpower",
    aliases: ["manpower", "manpower supply"],
    children: [
      "manpower_cust_quotations", "manpower_cust_so", "manpower_cust_timesheets",
      "manpower_cust_ts_report", "manpower_cust_tax_invoices",
      "manpower_supp_quotations", "manpower_supp_po", "manpower_supp_timesheets",
      "manpower_supp_ts_report", "manpower_supp_vendor_invoices",
    ],
  },
  {
    key: "system",
    sidebarId: "system",
    label: "System",
    aliases: ["system", "administration"],
    children: ["admin", "settings", "backups", "year_end", "audit_log", "report_templates"],
  },
];

// ── Pages discovered from the sidebar and router (see ai-agent-page-catalog.ts) ─────────────────
// The hand-written entries above keep their keys, aliases and modules. Every other page in the
// sidebar or router is added here, so a page added later is known without editing this file.
{
  const norm = (s: string) =>
    String(s || "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^\w\s]/g, " ")
      .replace(/\b(a|an|the)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const byPath = new Map(NAV_ROUTES.map((r) => [r.path, r]));
  const claimed = new Set<string>();
  for (const r of NAV_ROUTES) { claimed.add(r.label.toLowerCase()); r.aliases.forEach((a) => claimed.add(a)); }
  const pathWords = (p: string) => norm(p.replace(/[/_-]+/g, " "));
  const addAlias = (entry: NavRouteEntry, alias: string) => {
    const a = norm(alias);
    if (!a || entry.aliases.includes(a)) return;
    // A bare word another page already owns ("quotation") must not steal that page.
    if (claimed.has(a) && entry.label.toLowerCase() !== a) return;
    entry.aliases.push(a);
    claimed.add(a);
  };
  const groupKeyFor = (sidebarId: string | null, branch: string | null): string | undefined => {
    if (!sidebarId) return undefined;
    if (sidebarId === "documents") return /man\s*power/i.test(branch || "") ? "manpower" : "transactions";
    return NAV_GROUPS.find((g) => g.sidebarId === sidebarId)?.key || sidebarId;
  };

  const labelCount = new Map<string, number>();
  for (const p of CATALOG_PAGES) labelCount.set(p.label.toLowerCase(), (labelCount.get(p.label.toLowerCase()) || 0) + 1);
  const generic = /^(?:reports?|settings|overview|list|summary|dashboard|home)$/i;

  for (const page of CATALOG_PAGES) {
    let label = speakableLabel(page.label);
    // "Reports" alone is not a name: say whose reports ("Income & Expenses Reports").
    if (page.groupLabel && (generic.test(label) || (labelCount.get(page.label.toLowerCase()) || 0) > 1) && !page.branch) {
      label = `${page.groupLabel} ${label}`;
    }
    const qualifier = /man\s*power/i.test(page.branch || "")
      ? `manpower ${/\/suppliers\//.test(page.path) ? "supplier" : /\/customers\//.test(page.path) ? "customer" : ""}`.trim()
      : "";
    let entry = byPath.get(page.path);
    if (!entry) {
      if (page.hidden) continue; // hidden on purpose in the sidebar
      entry = {
        key: `page${page.path.replace(/[^a-z0-9]+/gi, "_")}`,
        label: qualifier ? `${qualifier.replace(/\b\w/g, (c) => c.toUpperCase())} ${label}` : label,
        path: page.path,
        aliases: [],
        module: moduleForPath(page.path) || undefined,
        group: groupKeyFor(page.groupId, page.branch),
      };
      if (routeExists(`${page.path}/new`)) entry.newPath = `${page.path}/new`;
      NAV_ROUTES.push(entry);
      byPath.set(page.path, entry);
    }
    // The name the sidebar shows is always a way to reach the page.
    if (qualifier) addAlias(entry, `${qualifier} ${label}`);
    else addAlias(entry, label);
    if (page.groupLabel) addAlias(entry, `${page.groupLabel} ${label}`);
    addAlias(entry, pathWords(page.path));
    // Put the page in its menu so "what's in <menu>" includes it.
    if (page.hidden) continue;
    const gk = groupKeyFor(page.groupId, page.branch);
    let group = gk ? NAV_GROUPS.find((g) => g.key === gk) : undefined;
    if (!group && gk && page.groupId) {
      const g = CATALOG_GROUPS.find((x) => x.id === page.groupId);
      group = { key: gk, sidebarId: page.groupId, label: g?.label || gk, aliases: [norm(g?.label || gk)], children: [] };
      NAV_GROUPS.push(group);
    }
    if (group && !group.children.includes(entry.key)) group.children.push(entry.key);
  }

  // Pages that exist only in the router (no sidebar link): reachable by their exact name.
  const skip = /^\/(?:$|login|register|select-company|superadmin|ai-agent-preview)/;
  for (const r of CATALOG_ROUTES) {
    if (r.path.includes(":") || r.path.includes("*") || skip.test(r.path) || /\/(?:new|edit)$/.test(r.path)) continue;
    if (byPath.has(r.path)) continue;
    const entry: NavRouteEntry = {
      key: `page${r.path.replace(/[^a-z0-9]+/gi, "_")}`,
      label: labelFromPath(r.path),
      path: r.path,
      aliases: [],
      module: r.module || undefined,
      exactOnly: true,
    };
    if (routeExists(`${r.path}/new`)) entry.newPath = `${r.path}/new`;
    addAlias(entry, pathWords(r.path));
    addAlias(entry, entry.label);
    NAV_ROUTES.push(entry);
    byPath.set(r.path, entry);
  }
}

export function findNavByKey(key: string): NavRouteEntry | undefined {
  return NAV_ROUTES.find((r) => r.key === key);
}

/** Resolve the parent list route for a form page (/invoices/new, /accounting/expenses/new, /invoices/12/edit, /customers?vedaNew=1). */
export function getParentListRoute(currentPath: string): string | null {
  const clean = String(currentPath || "").split("?")[0].replace(/\/+$/, "") || "/";
  const directNew = NAV_ROUTES.find((r) => r.newPath === clean);
  if (directNew) return directNew.path;

  const stripped = clean
    .replace(/\/new$/i, "")
    .replace(/\/\d+(?:\/edit)?$/i, "");
  if (stripped && stripped !== clean) {
    const matched = NAV_ROUTES.find((r) => r.path === stripped);
    return matched ? matched.path : stripped;
  }

  if (String(currentPath || "").includes("vedaNew=1")) {
    const matched = NAV_ROUTES.find((r) => r.path === clean);
    return matched ? matched.path : clean;
  }
  return null;
}
