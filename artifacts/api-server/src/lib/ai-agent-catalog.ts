/** Central Veda catalog: navigation map and tool schemas (data, not route logic). */
import { ORGANIZATION_TOOLS } from "./ai-agent-organization-catalog.js";
import { OPEN_FORM_KEYS } from "./ai-agent-form-targets.js";

export const NAV_KEY_TO_PATH: Record<string, string> = {
  dashboard: "/dashboard",
  invoices: "/invoices",
  quotations: "/quotations",
  sales_orders: "/sales-orders",
  proforma_invoices: "/proforma-invoices",
  credit_notes: "/credit-notes",
  debit_notes: "/debit-notes",
  delivery_orders: "/delivery-orders",
  purchase_quotations: "/purchase-quotations",
  purchase_orders: "/purchase-orders",
  vendor_invoices: "/vendor-invoices",
  vendor_proforma_invoices: "/vendor-proforma-invoices",
  grn: "/grn",
  // Sidebar "Projects" = Organizations & Sites; the project expense list has its own key.
  projects: "/projects/organizations-sites",
  project_vouchers: "/projects",
  point_of_sale: "/point-of-sale",
  pos_reports: "/point-of-sale/reports",
  bill_of_materials: "/bill-of-materials",
  multi_price_level: "/multi-price-level",
  stock: "/stock",
  warehouses: "/inventory/warehouses",
  stock_transfer: "/inventory/stock-transfer",
  stock_reports: "/inventory/reports",
  sales_person_wise_report: "/inventory/sales-person-wise-report",
  batch_expiry: "/inventory/batch-expiry",
  vendors: "/vendors",
  customers: "/customers",
  sales_persons: "/sales-persons",
  address_book: "/address-book",
  assets: "/assets",
  asset_register: "/assets/register",
  asset_depreciation: "/assets/depreciation",
  asset_disposal: "/assets/disposal",
  licenses: "/licenses",
  employees: "/employees",
  payroll: "/payroll",
  payroll_process: "/payroll/process",
  payroll_ir8a: "/payroll/ir8a",
  payroll_ais: "/payroll/ir8a/ais",
  payroll_employers: "/payroll/ir8a/employers",
  accounting_coa: "/accounting/chart-of-accounts",
  accounting_je: "/accounting/journal-entries",
  accounting_gl: "/accounting/general-ledger",
  accounting_tb: "/accounting/trial-balance",
  accounting_bs: "/accounting/balance-sheet",
  accounting_pl: "/accounting/profit-loss",
  accounting_income_expenses: "/accounting/income-expenses",
  accounting_cf: "/accounting/cash-flow",
  accounting_expenses: "/accounting/expenses",
  accounting_income: "/accounting/income",
  accounting_bank_recon: "/accounting/bank-reconciliation",
  accounting_ar: "/accounting/ar",
  accounting_ar_aging: "/accounting/ar-aging",
  accounting_ap: "/accounting/ap",
  accounting_ap_aging: "/accounting/ap-aging",
  accounting_cust_stmt: "/accounting/customer-statement",
  accounting_vendor_stmt: "/accounting/vendor-statement",
  accounting_gst_f5: "/accounting/gst-f5",
  accounting_gst_f7: "/accounting/gst-f7",
  accounting_gst_io: "/accounting/gst-io",
  accounting_wht: "/accounting/wht",
  accounting_eci: "/accounting/eci",
  accounting_form_cs: "/accounting/form-cs",
  accounting_iaf: "/accounting/iaf",
  admin: "/admin",
  settings: "/settings",
  backups: "/settings/backups",
  year_end: "/settings/year-end",
  audit_log: "/audit-log",
  report_templates: "/report-templates",
  manpower_cust_quotations: "/manpower/customers/quotations",
  manpower_cust_so: "/manpower/customers/sales-orders",
  manpower_cust_timesheets: "/manpower/customers/timesheets",
  manpower_cust_ts_report: "/manpower/customers/timesheets/report",
  manpower_cust_tax_invoices: "/manpower/customers/tax-invoices",
  manpower_supp_quotations: "/manpower/suppliers/quotations",
  manpower_supp_po: "/manpower/suppliers/purchase-orders",
  manpower_supp_timesheets: "/manpower/suppliers/timesheets",
  manpower_supp_ts_report: "/manpower/suppliers/timesheets/report",
  manpower_supp_vendor_invoices: "/manpower/suppliers/vendor-invoices",
};

export const NAV_ROUTE_KEYS = Object.keys(NAV_KEY_TO_PATH);

export const AGENT_TOOLS = [
  {
    type: "function",
    function: {
      name: "countRecords",
      description: "READ-ONLY: Count records for an entity (e.g. 'how many employees', 'number of customers', 'how many overdue invoices'). ALWAYS use this for 'how many / count / number of' questions. Never use clickUiControl or navigateTo for counting.",
      parameters: {
        type: "object",
        properties: {
          entity: {
            type: "string",
            enum: ["employees", "customers", "vendors", "sales_persons", "address_book", "invoices", "quotations", "sales_orders", "purchase_orders", "delivery_orders", "projects", "assets", "licenses", "stock_items", "payroll_records", "employers"],
            description: "Entity to count.",
          },
          filters: {
            type: "object",
            description: "Optional filters: { status?: string, overdue?: boolean }.",
          },
        },
        required: ["entity"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "queryMetric",
      description: "READ-ONLY: Query financial/business totals and metrics in SGD (total_income, total_expenses, profit_loss, receivables_outstanding, payables_outstanding, overdue_invoices, gst_payable, cash_balance, payroll_total). Uses the same metrics module as the dashboard cards for the same company and period.",
      parameters: {
        type: "object",
        properties: {
          metric: {
            type: "string",
            enum: ["total_income", "total_expenses", "profit_loss", "receivables_outstanding", "payables_outstanding", "overdue_invoices", "gst_payable", "cash_balance", "payroll_total"],
          },
          period: {
            type: "string",
            enum: ["this_month", "last_month", "this_quarter", "this_fy", "all_time", "custom"],
            description: "Time period (defaults to this_month).",
          },
          filters: { type: "object", description: "Optional { custom?: { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' } }." },
        },
        required: ["metric"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getCustomerReceivables",
      description: "READ-ONLY: Customer-level AR — 'what does X owe?'. Uses the same aging rules as the AR aging report.",
      parameters: {
        type: "object",
        properties: {
          customerName: { type: "string", description: "Customer name to look up." },
          asOf: { type: "string", description: "Optional as-of date YYYY-MM-DD." },
        },
        required: ["customerName"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "listRecords",
      description: "READ-ONLY: List records or rankings (e.g. 'top 5 customers by sales this year', 'recent invoices', 'overdue invoices').",
      parameters: {
        type: "object",
        properties: {
          entity: {
            type: "string",
            enum: ["employees", "customers", "vendors", "sales_persons", "address_book", "invoices", "quotations", "sales_orders", "purchase_orders", "delivery_orders", "projects", "assets", "licenses", "stock_items", "payroll_records", "employers"],
          },
          filters: { type: "object", description: "Optional filters: { status?: string, overdue?: boolean, period?: string, by?: 'sales', amountBelow?: number, amountAbove?: number, minAmount?: number, maxAmount?: number }. Amount = document total (invoices, quotations, orders), asset cost, payroll gross pay; e.g. assets with cost below 500 → { amountBelow: 500 }." },
          sort: { type: "string", enum: ["recent", "amount", "sales"] },
          limit: { type: "integer", description: "Max rows to return (default 10, max 50)." },
        },
        required: ["entity"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getRecord",
      description: "READ-ONLY: Fetch a single record by ID or name/number.",
      parameters: {
        type: "object",
        properties: {
          entity: {
            type: "string",
            enum: ["employees", "customers", "vendors", "sales_persons", "address_book", "invoices", "quotations", "sales_orders", "purchase_orders", "delivery_orders", "projects", "assets", "licenses", "stock_items", "payroll_records", "employers"],
          },
          idOrName: { type: "string", description: "Record ID, number, or name." },
        },
        required: ["entity", "idOrName"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "searchRecords",
      description: "READ-ONLY: Search across records by text query.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          entity: {
            type: "string",
            enum: [
              "employees", "customers", "vendors", "sales_persons", "address_book",
              "invoices", "quotations", "sales_orders", "purchase_orders", "delivery_orders",
              "projects", "assets", "licenses", "stock_items", "payroll_records", "employers",
            ],
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "openRecord",
      description: "Open a specific record's view modal/drawer, payroll details modal, edit form, credentials modal, or document/payslip modal on screen (e.g. open Madhavi's details, open Amirti Tanuja's payroll, edit her profile, open asset FA12, or open the employer Netopsys). Get the id first with searchRecords/getRecord.",
      parameters: {
        type: "object",
        properties: {
          entity: {
            type: "string",
            enum: [
              "employees", "payroll", "customers", "vendors", "sales_persons", "address_book",
              "invoices", "quotations", "sales_orders", "purchase_orders", "delivery_orders", "stock_items",
              "assets", "employers",
            ],
          },
          id: { type: "integer", description: "Numeric record id from search/getRecord/focusRecord." },
          mode: { type: "string", enum: ["view", "edit", "payslip", "credentials"], description: "Defaults to 'view'." },
          name: { type: "string", description: "Display name of the record." },
        },
        required: ["entity", "id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "searchCustomers",
      description: "Search the customer directory by name (partial or full — pass all words the user says). Returns address and contact details.",
      parameters: { type: "object", properties: { query: { type: "string", description: "Name or partial name. Pass the FULL name as spoken, including spaces." } }, required: ["query"] },
    },
  },
  {
    type: "function",
    function: {
      name: "searchVendors",
      description: "Search the vendor/supplier directory by name (partial or full). Returns address, contact, GST info.",
      parameters: { type: "object", properties: { query: { type: "string", description: "Name or partial name. Pass the FULL name as spoken." } }, required: ["query"] },
    },
  },
  {
    type: "function",
    function: {
      name: "searchQuotations",
      description: "Search or list quotations by QT number, customer name, and/or status. For 'show confirmed quotations' use status=confirmed and omit query. Do NOT put status words in query.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Optional QT number or customer name. Omit when listing by status only." },
          status: {
            type: "string",
            enum: ["draft", "confirmed", "sent", "cancelled", "converted_to_so"],
            description: "Optional status filter",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getQuotation",
      description: "Get full details of a specific quotation including all line items, pricing, and terms.",
      parameters: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
    },
  },
  {
    type: "function",
    function: {
      name: "searchStockItems",
      description: "Search or list the product/service catalogue by name or part code. Leave query empty or pass '' to list recent items.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Name, part code, or keyword to match. Leave empty to list items." },
          type: { type: "string", enum: ["stock_item", "service_item", "product", "service"], description: "Optional filter by type" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getStockItem",
      description: "Get full details of a specific stock item / product by its id or code. Also opens the item on screen in edit mode.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "integer", description: "Database ID of the stock item" },
          code: { type: "string", description: "Or stock item code/part number" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createStockItem",
      description: "Create a new stock item / product in the inventory catalogue. You can set name, code, price, cost, uom, category, brand, opening quantity, barcode, etc. Always use this tool when the user asks to create, add, or make a new stock item or product.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Item name (required)" },
          code: { type: "string", description: "Item code / part number. If omitted, will be auto-generated from sequence." },
          description: { type: "string", description: "Item description" },
          uom: { type: "string", description: "Unit of measure (e.g. 'Pcs', 'Kg', 'Box', 'Set', default 'Pcs')" },
          type: { type: "string", enum: ["stock_item", "service_item", "product", "service"], description: "Type: product/stock_item or service/service_item (default stock_item)" },
          category: { type: "string", description: "Category name" },
          brand: { type: "string", description: "Brand name" },
          barcode: { type: "string", description: "Barcode. If omitted, will be auto-generated." },
          salesPerson: { type: "string", description: "Sales person" },
          purchasePrice: { type: "number", description: "Cost / purchase price (default 0)" },
          unitPrice: { type: "number", description: "Selling / unit price (default 0)" },
          mrpPrice: { type: "number", description: "MRP price (default 0)" },
          stockQty: { type: "number", description: "Opening stock quantity (default 0)" },
          minStockLevel: { type: "number", description: "Minimum stock level" },
          reorderLevel: { type: "number", description: "Reorder level" },
          maxStockLevel: { type: "number", description: "Maximum stock level" },
          batchNo: { type: "string", description: "Batch number" },
          alternateUom: { type: "string", description: "Alternate UOM" },
          alternateQty: { type: "number", description: "Alternate quantity" },
          mainQty: { type: "number", description: "Main quantity conversion" },
          trackInventory: { type: "boolean", description: "Track inventory (default true)" },
          showInPos: { type: "boolean", description: "Show in POS (default true)" },
          isWeightBased: { type: "boolean", description: "Weight based (default false)" },
          pricingMethod: { type: "string", description: "Pricing method (default fixed)" },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "updateStockItem",
      description: "Update an existing stock item / product in the inventory catalogue by id or code.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "integer", description: "Stock item database ID (provide id or code)" },
          code: { type: "string", description: "Stock item code (used if id is omitted)" },
          fields: {
            type: "object",
            description: "Fields to update: name, code, description, uom, type, category, brand, barcode, salesPerson, purchasePrice, unitPrice, mrpPrice, stockQty, minStockLevel, reorderLevel, maxStockLevel, batchNo, alternateUom, alternateQty, mainQty, trackInventory, showInPos, isWeightBased, pricingMethod, isActive.",
            additionalProperties: true,
          },
          summary: { type: "string", description: "One-line summary of what changed" },
        },
        required: ["fields"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "searchPurchaseOrders",
      description: "Search or list purchase orders. Filter by PO number, vendor name, and/or status. For 'show confirmed POs' / 'all confirmed' / 'latest confirmed PO', pass status=confirmed and omit query (or leave query empty). Do NOT put the word confirmed/draft/sent into query — use the status parameter.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Optional PO number or vendor name. Omit when listing by status only." },
          status: {
            type: "string",
            enum: ["draft", "confirmed", "sent", "cancelled"],
            description: "Optional status filter. Use for requests like 'confirmed POs' or 'draft purchase orders'.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getPurchaseOrder",
      description: "Get full details of a specific purchase order. Use after searchPurchaseOrders.",
      parameters: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
    },
  },
  {
    type: "function",
    function: {
      name: "searchInvoices",
      description: "Search or list invoices by invoice number, customer name, and/or status. For 'show confirmed/paid invoices' use the status parameter — do not put status words in query.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Optional invoice number or customer name" },
          status: {
            type: "string",
            enum: ["draft", "confirmed", "sent", "paid", "partial", "void", "cancelled"],
            description: "Optional status filter",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getInvoice",
      description: "Get full details of a specific invoice including all line items, pricing, and status.",
      parameters: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
    },
  },
  {
    type: "function",
    function: {
      name: "searchDeliveryOrders",
      description: "Search or list delivery orders by DO number, customer name, and/or status. For 'show confirmed DOs' use status=confirmed and omit query.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Optional DO number or customer name. Omit when listing by status only." },
          status: {
            type: "string",
            enum: ["draft", "confirmed", "sent", "cancelled"],
            description: "Optional status filter",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getDeliveryOrder",
      description: "Get full details of a specific delivery order.",
      parameters: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
    },
  },
  {
    type: "function",
    function: {
      name: "searchVendorInvoices",
      description: "Search vendor/supplier invoices (AP) by PI number or vendor name (partial ok).",
      parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
    },
  },
  {
    type: "function",
    function: {
      name: "searchGRN",
      description: "Search Goods Received Notes by GRN number, PO number, or vendor name.",
      parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
    },
  },
  {
    type: "function",
    function: {
      name: "getCompanySettings",
      description: "Get the current company GST/tax rate.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "getFinancialStats",
      description: "Get financial analytics for a period (and all-time totals): total income (invoices + income records + POS sales), expenses, vendor bills, net profit, paid/pending amounts, PO count, top customers. Always call this immediately when user asks about income, revenue, expenses, profit, stats, figures, or performance.",
      parameters: {
        type: "object",
        properties: {
          period: {
            type: "string",
            enum: ["this-week", "this-month", "last-month", "this-quarter", "last-quarter", "this-year", "all-time"],
          },
        },
        required: ["period"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fillCurrentForm",
      description: "INSTANTLY update fields on ANY open form or modal dialog (document, employee, customer, vendor, income, expense, project, asset, license, warehouse, voucher, etc.). Works on all visible inputs/selects/textareas just like human entry. During guided create: call this FIRST in the same turn after every user answer — before any text reply. Do NOT navigateTo.",
      parameters: {
        type: "object",
        properties: {
          fields: {
            type: "object",
            description: "Fields to update. Document keys: customerName, customerAddress, customerContact, customerContactEmail, paymentTerms, deliveryDate (YYYY-MM-DD), currency, notes, shipToAddress, tax, poRefNo, discountAmount; PO: vendorName, vendorAddress, vendorContact, vendorContactEmail, deliveryAddress. Employee keys: name, email, phone, address, department, designation, joinDate (YYYY-MM-DD), dateOfBirth, status (active/resigned/on_hold/terminated), salary, annualSalary, nationality (Singapore/PR/Foreigner), prStatus, passportNumber, passportExpiry, visaNumber, visaExpiry, visaType, nricNumber, nricExpiry, employeeId. Customer/vendor keys: name, address, postalCode, country, contactPerson, contactEmail, phone, currency, gstRegistered, gstNo, shipToAddress, quotationTerms, isActive.",
            additionalProperties: true,
          },
          summary: { type: "string", description: "Optional short label of what changed, e.g. 'Set employee name to Priya'" },
        },
        required: ["fields"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "submitCurrentForm",
      description: "Save/submit the form currently open (invoice/quotation/PO/DO/employee, or customer/vendor dialog). Use when the user asks to save or submit. Call fillCurrentForm first if fields still need changing. Clicks Save on the open form.",
      parameters: {
        type: "object",
        properties: {
          summary: { type: "string", description: "Optional one-line summary, e.g. 'Saving employee Priya'" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "previewCurrentDocument",
      description: "Open the PDF preview for the invoice/document currently on screen (edit, new, or view page). On edit/new forms this saves first then opens preview. Use when the user asks to preview, show PDF, or open preview.",
      parameters: {
        type: "object",
        properties: {
          summary: { type: "string", description: "Optional one-line summary, e.g. 'Opening invoice PDF preview'" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "downloadCurrentDocument",
      description: "Download the PDF for the invoice/document currently on screen. On a view page this downloads immediately. On edit/new it saves then opens the preview so the user can download. Use when the user asks to download, export PDF, or get the PDF file.",
      parameters: {
        type: "object",
        properties: {
          summary: { type: "string", description: "Optional one-line summary, e.g. 'Downloading invoice PDF'" },
        },
        required: [],
      },
    },
  },

  {
    type: "function",
    function: {
      name: "setSaveAccess",
      description: "Turn asking before saving off or on, when the user says so: allow=true for \"don't ask me, just save\", \"save without asking\", \"I give you access\"; allow=false for \"ask me before saving again\". While it is on, save, create and post without asking (void, send and delete are not covered).",
      parameters: {
        type: "object",
        properties: { allow: { type: "boolean", description: "true: save without asking. false: ask again." } },
        required: ["allow"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fillAllPagesWithDummyData",
      description: "Create one record with made-up test data on EVERY create page of the app (customers, vendors, employees, items, invoices, quotations, orders, payroll …), one page after another: the app opens each form, has you fill it and saves it, then reports how many pages were saved. Use it when the user asks for dummy / sample / test data on all pages, all modules or every form. resume=true when they ask about or for the remaining pages of an earlier run that stopped partway (the context says \"Unfinished task\"). Not for one form: for the form on screen use fillCurrentForm. Only when THIS message asks for it: never for a complaint or question about data made earlier (\"why did you create duplicates?\").",
      parameters: {
        type: "object",
        properties: {
          resume: { type: "boolean", description: "true: carry on with the pages not saved yet. false: start again from the first page." },
        },
        required: ["resume"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "pageAction",
      description: "Use the CURRENT page's own Export, Import or Print feature, on any page (lists, Item Master, Multi Price Level, Bank Reconciliation, Employees, Fixed Assets, Payroll, and the Import buttons on invoice / quotation / order / note forms): 'export this list to Excel', 'download as CSV', 'print this page', 'import items from a file'. \"Import\" or \"export\" without another page named means this page: check getScreenState's actions first and do not open another page. Presses the page's button (and the format, when a menu offers several). When the page has several Import buttons ('Import Customer PO', 'Import from PDF/Excel') give label, else the result lists them so you can ask which. confirm_import: when an import window already shows rows ready, presses its 'Import (N)' / 'Confirm Import' button and reports what the screen showed ('click Import', 'import them', 'confirm import'). Import opens the page's import window; the person then picks the file themselves. With source 'sample' ('import sample employees', 'use the sample CSV') the page's built-in sample file is loaded into the import preview instead, with no file window (the Employees page has one); then pageAction confirm_import adds the rows (ask first unless save access is on). If the page has no such button, the result says so and lists the buttons it has: open the right page first when needed. Not for deleting anything.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["export", "import", "print", "confirm_import"] },
          label: { type: "string", description: "Which button when the page has several, as the user named it, e.g. 'Import from PO', 'Customer PO', 'Excel / PDF'." },
          format: { type: "string", enum: ["excel", "csv", "pdf"], description: "For export: the file type asked for, if any." },
          source: { type: "string", enum: ["file", "sample"], description: "For import: \"sample\" loads the page's built-in sample file (when the user asks for sample / demo / test data); otherwise the person picks a file." },
          summary: { type: "string", description: "Optional one-line summary, e.g. 'Exporting stock items to Excel'" },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "clickUiControl",
      description: "ONLY for explicit UI click commands (e.g. 'click Browse Folder', 'press Create Backup Now'). NEVER use for questions about numbers, counts, totals, or records — use countRecords/queryMetric/listRecords instead.",
      parameters: {
        type: "object",
        properties: {
          label: {
            type: "string",
            description: "Visible control text, e.g. 'Browse Folder', 'Create Backup Now', 'Create & Download Backup', 'Save', 'New Invoice'",
          },
          summary: { type: "string", description: "Optional one-line summary, e.g. 'Clicking Browse Folder'" },
        },
        required: ["label"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "clickControl",
      description: "Click a visible UI control by accessible name (e.g. 'Pick from Customers', 'Save', 'Add Item').",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Visible control name" },
          summary: { type: "string", description: "Short confirmation summary" },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "updateDocumentFields",
      description: "Update and SAVE header fields on an existing document in the database (invoice, quotation, purchase order, or delivery order). Use when the user asks to change vendor/customer name (or other header fields) and save — especially from a list or view page. Do NOT refuse just because searchVendors/searchCustomers returned no directory match — free-text party names on documents are allowed. After success, navigateTo the document view path, then downloadCurrentDocument or previewCurrentDocument if the user asked.",
      parameters: {
        type: "object",
        properties: {
          docType: { type: "string", enum: ["inv", "qt", "po", "do"], description: "Document type" },
          id: { type: "integer", description: "Document database ID" },
          fields: {
            type: "object",
            description: "Fields to update. Allowed keys depend on doc type. PO: vendorName, vendorAddress, vendorContact, vendorContactEmail, paymentTerms, deliveryDate, currency, notes, deliveryAddress, quoteRefNo. Invoice/QT/DO: customerName, customerAddress, customerContact, customerContactEmail, paymentTerms, deliveryDate, currency, notes.",
            additionalProperties: true,
          },
          summary: { type: "string", description: "Optional one-line summary of the change" },
        },
        required: ["docType", "id", "fields"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "openForm",
      description: "Open a New <entity> creation form. Use whenever the user wants to create or add a record ('create a customer', 'add a vendor', 'new invoice').",
      parameters: {
        type: "object",
        properties: {
          entity: { type: "string", enum: OPEN_FORM_KEYS, description: "Which New form to open. Pick the key that matches what the user wants to create (\"add a supplier\" is vendor, \"new bill\" is vendor_invoice)." },
        },
        required: ["entity"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getScreenState",
      description: "Read what is on the user's screen right now: page path and title, any open dialog, the open form's fields (key, label, type, current value, options for dropdowns, required) and visible buttons, plus any errors the form shows. The screen at the start of the turn is already in your context; call this after you acted (navigated, filled, clicked, saved) to see the result before you tell the user. Never guess the page or a field's value.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "goBack",
      description: "Navigate back to the previous page in browser history (e.g. when user says 'go back', 'back', 'previous page'). Never use closeDialog, cancelForm, or closePanel for 'go back'.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "scrollPage",
      description: "Scroll up, down, to the top or to the bottom. target: \"main\" = the page (default), \"sidebar\" = the left navigation menu (\"scroll the sidebar / menu\", to reach modules such as Projects or Payroll above Fixed Assets), \"modal\" = the open dialog or picker. The result says whether it moved or was already at the top / bottom.",
      parameters: {
        type: "object",
        properties: {
          direction: { type: "string", enum: ["up", "down", "top", "bottom"] },
          target: { type: "string", enum: ["main", "sidebar", "modal"] },
        },
        required: ["direction"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "closeDialog",
      description: "Close ONLY the top-most open dialog, popup, picker, or drawer (e.g. customer picker). Do NOT leave the form page and do NOT close the assistant panel.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "cancelForm",
      description: "Leave/cancel the current form page and return to its parent list page (e.g. /invoices/new -> /invoices). Pass confirmedDiscard=true only after the user confirms discarding unsaved changes. NEVER use for 'go back' and NEVER close the assistant panel.",
      parameters: {
        type: "object",
        properties: {
          confirmedDiscard: { type: "boolean", description: "True only when the user explicitly confirmed discarding unsaved changes." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "closePanel",
      description: "Close ONLY the assistant side panel. Use ONLY when the user explicitly names the assistant (by its configured name), the panel, or the chat (e.g. 'close <assistant name>', 'close the panel', 'close chat', 'hide assistant'). NEVER use for 'close the form' or 'cancel'.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "navigateTo",
      description: "Navigate the application to any page, module, document, or form. Prefer passing `key` for standard pages (never invent paths for sidebar groups like Transactions/Directory/Accounting/System). Use `path` for specific document IDs (/invoices/123) or /new forms.",
      parameters: {
        type: "object",
        properties: {
          key: {
            type: "string",
            enum: NAV_ROUTE_KEYS,
            description: "Registry route key for standard pages (e.g. dashboard, invoices, quotations, sales_orders, proforma_invoices, credit_notes, debit_notes, delivery_orders, purchase_quotations, purchase_orders, vendor_invoices, grn, customers, vendors, sales_persons, address_book, stock, warehouses, projects (Organizations & Sites), project_vouchers (project expense list), assets, licenses, employees, payroll, accounting_coa, accounting_je, accounting_gl, accounting_tb, accounting_bs, accounting_pl, accounting_cf, accounting_expenses, accounting_income, accounting_bank_recon, accounting_ar, accounting_ap, settings, backups, admin, audit_log, etc.).",
          },
          path: {
            type: "string",
            description: "Optional explicit route path for dynamic document views (/invoices/:id), /new forms (/invoices/new, /employees/new), or modal query flags (/customers?vedaNew=1).",
          },
          prefill: {
            type: "object",
            description: "Form pre-fill for /new pages. Documents: { customerName, ... }. Employees: { name, email, phone, department, designation, ... }.",
          },
          reason: { type: "string", description: "Brief description, e.g. 'Opening new employee form for Priya'" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "openDirectoryForm",
      description: "Open the New/Edit Customer or Vendor dialog. Prefer navigateTo /customers?vedaNew=1 or /vendors?vedaNew=1 first. For employees use navigateTo /employees/new.",
      parameters: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["customer", "vendor"] },
          mode: { type: "string", enum: ["new", "edit"] },
          id: { type: "integer", description: "Required when mode=edit" },
          reason: { type: "string" },
        },
        required: ["type"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "searchEmployees",
      description: "Search employees by name, employee ID, email, or department.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Name, EMP code, email, or department — pass FULL name as spoken" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createEmployee",
      description: "Create an employee via API (fast path). Prefer guided form on /employees/new with fillCurrentForm + submitCurrentForm when collecting fields with the user.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          email: { type: "string" },
          phone: { type: "string" },
          address: { type: "string" },
          department: { type: "string" },
          designation: { type: "string" },
          joinDate: { type: "string", description: "YYYY-MM-DD" },
          dateOfBirth: { type: "string" },
          status: { type: "string", enum: ["active", "resigned", "on_hold", "terminated"] },
          salary: { type: "string" },
          annualSalary: { type: "string" },
          nationality: { type: "string", enum: ["Singapore", "PR", "Foreigner"] },
          prStatus: { type: "string" },
          employeeId: { type: "string" },
          passportNumber: { type: "string" },
          visaNumber: { type: "string" },
          nricNumber: { type: "string" },
          visaType: { type: "string" },
        },
        required: ["name", "email", "phone", "address", "department", "designation", "salary", "nationality"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "updateEmployee",
      description: "Update an existing employee by numeric database id OR alphanumeric employeeId code (e.g. 'EMP3vveng') OR current name. Prefer /employees/:id/edit + fillCurrentForm + submitCurrentForm when already on the edit form.",
      parameters: {
        type: "object",
        properties: {
          id: { description: "Numeric database id OR alphanumeric employeeId code (e.g. 'EMP3vveng')." },
          employeeId: { type: "string", description: "Alphanumeric employee code (e.g. 'EMP3vveng') if numeric id is unknown." },
          currentName: { type: "string", description: "Current employee name to look up if id/employeeId is unknown." },
          fields: { type: "object", additionalProperties: true },
          summary: { type: "string" },
        },
        required: ["fields"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createCustomer",
      description: "Create a customer via API. Prefer guided dialog: navigateTo /customers?vedaNew=1 → fillCurrentForm → submitCurrentForm.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          address: { type: "string" },
          postalCode: { type: "string" },
          country: { type: "string" },
          contactPerson: { type: "string" },
          contactEmail: { type: "string" },
          phone: { type: "string" },
          currency: { type: "string" },
          gstRegistered: { type: "boolean" },
          gstNo: { type: "string" },
          shipToAddress: { type: "string" },
          quotationTerms: { type: "string" },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "updateCustomer",
      description: "Update an existing customer by id.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "integer" },
          fields: { type: "object", additionalProperties: true },
          summary: { type: "string" },
        },
        required: ["id", "fields"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createVendor",
      description: "Create a vendor via API. Prefer guided dialog on /vendors?vedaNew=1 when collecting fields with the user.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          address: { type: "string" },
          postalCode: { type: "string" },
          country: { type: "string" },
          contactPerson: { type: "string" },
          contactEmail: { type: "string" },
          phone: { type: "string" },
          currency: { type: "string" },
          gstRegistered: { type: "boolean" },
          gstNo: { type: "string" },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "updateVendor",
      description: "Update an existing vendor by id.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "integer" },
          fields: { type: "object", additionalProperties: true },
          summary: { type: "string" },
        },
        required: ["id", "fields"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createInvoice",
      description: "Create a new invoice draft via API. Fast path — use when user confirms. Prefer navigateTo for complex invoices with serials.",
      parameters: {
        type: "object",
        properties: {
          customerName: { type: "string" },
          customerAddress: { type: "string" },
          customerContact: { type: "string" },
          customerContactEmail: { type: "string" },
          currency: { type: "string", enum: ["SGD", "USD", "EUR", "GBP", "MYR", "INR"] },
          paymentTerms: { type: "string" },
          deliveryDate: { type: "string" },
          issueDate: { type: "string" },
          notes: { type: "string" },
          discountAmount: { type: "number" },
          gstRate: { type: "number" },
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                description: { type: "string" },
                partNumber: { type: "string", description: "Item / Part Number (stock code). Always include when known." },
                qty: { type: "number" },
                unitPrice: { type: "number" },
                amount: { type: "number" },
              },
              required: ["description", "qty", "unitPrice", "amount"],
            },
          },
          fromQuotationId: { type: "integer" },
        },
        required: ["customerName", "items", "currency"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "confirmDocument",
      description: "Confirm a document — changes its status from draft to confirmed. Works for invoices (inv), quotations (qt), purchase orders (po), and delivery orders (do). Always confirm with the user before calling.",
      parameters: {
        type: "object",
        properties: {
          docType: { type: "string", enum: ["inv", "qt", "po", "do"], description: "Document type" },
          id: { type: "integer", description: "Document ID (from a prior search)" },
          docNumber: { type: "string", description: "Document number for confirmation message, e.g. INV-0042" },
        },
        required: ["docType", "id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "voidInvoice",
      description: "Void an invoice with a reason. The invoice must be in draft or confirmed status. Always confirm the reason with the user before calling.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "integer" },
          invNumber: { type: "string", description: "Invoice number for confirmation message" },
          reason: { type: "string", description: "Reason for voiding" },
        },
        required: ["id", "reason"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "knockOffInvoice",
      description: "Mark an invoice as paid (knock-off / collect payment). Only call after the user confirms payment has been received.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "integer" },
          invNumber: { type: "string", description: "Invoice number for confirmation message" },
        },
        required: ["id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createPurchaseOrder",
      description: "Create a new purchase order draft via API. Fast path — use when user confirms. Ask for vendor name and items before creating.",
      parameters: {
        type: "object",
        properties: {
          vendorName: { type: "string" },
          vendorAddress: { type: "string" },
          vendorContact: { type: "string" },
          vendorContactEmail: { type: "string" },
          currency: { type: "string", enum: ["SGD", "USD", "EUR", "GBP", "MYR", "INR"] },
          paymentTerms: { type: "string" },
          deliveryDate: { type: "string" },
          deliveryAddress: { type: "string" },
          issueDate: { type: "string" },
          notes: { type: "string" },
          discountAmount: { type: "number" },
          gstRate: { type: "number" },
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                description: { type: "string" },
                partNumber: { type: "string" },
                qty: { type: "number" },
                unitPrice: { type: "number" },
                amount: { type: "number" },
              },
              required: ["description", "qty", "unitPrice", "amount"],
            },
          },
        },
        required: ["vendorName", "items", "currency"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createDeliveryOrder",
      description: "Create a new delivery order draft via API. Items have description and qty only — no pricing on DOs.",
      parameters: {
        type: "object",
        properties: {
          customerName: { type: "string" },
          customerAddress: { type: "string" },
          customerContact: { type: "string" },
          customerContactEmail: { type: "string" },
          currency: { type: "string", enum: ["SGD", "USD", "EUR", "GBP", "MYR", "INR"] },
          deliveryDate: { type: "string" },
          issueDate: { type: "string" },
          notes: { type: "string" },
          invNumber: { type: "string", description: "Linked invoice number if this DO is for an invoice" },
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                description: { type: "string" },
                partNumber: { type: "string" },
                qty: { type: "number" },
              },
              required: ["description", "qty"],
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
      name: "sendDocumentEmail",
      description: "Email a document PDF (invoice, quotation, PO, DO, credit note or debit note) to one or more addresses. Give the id, or the document number (e.g. CN2) if you do not know the id. On a document's own page (/invoices/12) 'send email' / 'email this' means that document: docType and id may be left out and are taken from the page. This triggers a real browser-side PDF generate + SMTP send, then marks the document as sent. Recipients are required. After calling, tell the user you are sending the email now and they should see Sent / Sent To update shortly. Do NOT claim delivery succeeded unless the tool result includes triggered:true — and even then say you have started sending, not that the inbox already received it.",
      parameters: {
        type: "object",
        properties: {
          docType: { type: "string", enum: ["inv", "qt", "po", "do", "cn", "dn"], description: "Document type: inv invoice, qt quotation, po purchase order, do delivery order, cn credit note, dn debit note" },
          id: { type: "integer", description: "Document ID (or give docNumber)" },
          docNumber: { type: "string", description: "Document number e.g. PO26 or INV-0042" },
          recipients: { type: "array", items: { type: "string" }, description: "Email addresses to send to" },
        },
        required: ["recipients"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getSalesHistory",
      description: "Sales history to reason over and suggest from: recent quotation and invoice lines for a customer and/or an item, with per-item last/min/max/average price, usual quantity, how often quoted and invoiced, the customer's usual payment terms and currency, and list price, cost and stock on hand. Use it before suggesting items, quantities, prices or terms for a new quotation or invoice, and for questions like \"what did we charge Acme for pipes?\". Read-only.",
      parameters: {
        type: "object",
        properties: {
          customerName: { type: "string", description: "Customer name or part of it (optional)" },
          item: { type: "string", description: "Item name or code, or part of it (optional)" },
          months: { type: "integer", description: "How far back to look, 1-36 (default 12)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createQuotation",
      description: "Create a new quotation draft via API. Fast path — use when user confirms.",
      parameters: {
        type: "object",
        properties: {
          customerName: { type: "string" },
          customerAddress: { type: "string" },
          customerContact: { type: "string" },
          customerContactEmail: { type: "string" },
          currency: { type: "string", enum: ["SGD", "USD", "EUR", "GBP", "MYR", "INR"] },
          paymentTerms: { type: "string" },
          deliveryDate: { type: "string" },
          issueDate: { type: "string" },
          notes: { type: "string" },
          discountAmount: { type: "number" },
          gstRate: { type: "number" },
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                description: { type: "string" },
                partNumber: { type: "string" },
                qty: { type: "number" },
                unitPrice: { type: "number" },
                amount: { type: "number" },
              },
              required: ["description", "qty", "unitPrice", "amount"],
            },
          },
        },
        required: ["customerName", "items", "currency"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "searchAssets",
      description: "Search company fixed assets by asset tag, name/type, category, serial number, model, manufacturer, or assignee.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search term (tag, name, serial, category, etc.)" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getAsset",
      description: "Get detailed information about a specific fixed asset by its database ID or asset tag.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "integer", description: "Asset database ID" },
          tag: { type: "string", description: "Asset tag, e.g. FA-0001" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createAsset",
      description: "Create a new fixed asset in the system. Required fields: type (name) and category.",
      parameters: {
        type: "object",
        properties: {
          type: { type: "string", description: "Asset name / type, e.g. Laptop, MacBook Pro, Monitor" },
          category: { type: "string", description: "Asset category, e.g. Hardware, Software, Furniture" },
          serial: { type: "string", description: "Serial number" },
          model: { type: "string", description: "Model number or description" },
          manufacturer: { type: "string", description: "Manufacturer brand, e.g. Apple, Dell, HP" },
          location: { type: "string", description: "Location, e.g. Headquarters, IT Room, Remote" },
          status: { type: "string", enum: ["available", "assigned", "maintenance", "retired"] },
          condition: { type: "string", enum: ["new", "used", "refurbished", "damaged"] },
          assignedTo: { type: "string", description: "Assigned employee name" },
          cost: { type: "string", description: "Purchase cost or value" },
          description: { type: "string", description: "Additional notes" },
        },
        required: ["type", "category"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "updateAsset",
      description: "Update an existing asset by database ID.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "integer", description: "Asset database ID" },
          type: { type: "string" },
          category: { type: "string" },
          serial: { type: "string" },
          model: { type: "string" },
          manufacturer: { type: "string" },
          location: { type: "string" },
          status: { type: "string", enum: ["available", "assigned", "maintenance", "retired"] },
          condition: { type: "string" },
          assignedTo: { type: "string" },
          cost: { type: "string" },
          description: { type: "string" },
        },
        required: ["id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "waitForPath",
      description: "Client directive: wait until the in-app router is on the given path. Use after navigateTo to verify the page opened. Do not claim success without the client ACK.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Expected path, e.g. /assets or /invoices/new" },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "assertVisible",
      description: "Client directive: assert a CSS selector is visible on the current page. Prefer data-testid or stable labels. Do not claim success without the client ACK.",
      parameters: {
        type: "object",
        properties: {
          selector: { type: "string", description: "CSS selector to find on the page" },
        },
        required: ["selector"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "capturePageScreenshot",
      description: "VERIFICATION ONLY: capture a headless screenshot of a local app URL via Playwright when available. Not for primary navigation. Secrets/cookies stay server-side.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Local app URL, e.g. http://localhost:5173/assets" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "assertSelector",
      description: "VERIFICATION ONLY: Playwright assert that a selector exists on a local URL. Prefer assertVisible for in-app checks.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string" },
          selector: { type: "string" },
        },
        required: ["url", "selector"],
      },
    },
  },
  // Projects > Organizations & Sites
  ...ORGANIZATION_TOOLS,
] as const;
