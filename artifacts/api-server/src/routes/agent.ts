import { Router, type IRouter } from "express";
import { sanitizePageCatalog, extraPagePromptLines } from "../lib/ai-agent-page-catalog";
import express from "express";
import {
  db, invoicesTable, quotationsTable, customersTable, stockItemsTable,
  settingsTable, purchaseOrdersTable, vendorsTable, deliveryOrdersTable,
  vendorInvoicesTable, grnTable, pool,
} from "@workspace/db";
import { eq, and, ilike, or, desc, SQL, ne } from "drizzle-orm";
import { answerCardQuestion, answerRecordQuestion, cardMetricKey, guardModelText, metricAnswer, unavailable } from "../lib/ai-agent-metric-answer.js";
import { metricFunctions } from "../services/metrics.js";
import { metricPage, showForTool, type ShowTarget } from "../lib/ai-agent-show.js";
import { directVedaRequest, vedaResultMessage } from "../lib/ai-agent-routing.js";
import {
  executeCountRecords,
  executeQueryMetric,
  executeListRecords,
  executeGetRecord,
  executeSearchRecords,
} from "../lib/ai-agent-data-tools.js";
import { buildVedaSystemPrompt, vedaOperatingContractBlock } from "../lib/ai-agent-system-prompt.js";
import { canonicalAssistantText, getCompanyAssistant, type AssistantConfig } from "../lib/ai-assistant.js";
import { fuzzyRankRecords, stripNameQueryFiller } from "../lib/ai-agent-name-search.js";
import { openai, getAssistantChat } from "@workspace/integrations-openai-ai-server";
import {
  getTtsBreakerState,
  isTtsCircuitOpen,
  isVedaGatewayConfigured,
  publicAiError,
  sanitizeGatewayError,
  ttsFailReason,
  vedaChat,
  VedaSpeakError,
  vedaSpeak,
  vedaTranscribe,
  type TtsFailReason,
} from "../lib/ai-agent-gateway.js";
import { prepareSpeechChunks } from "../lib/ai-agent-speech-normalize.js";
import {
  getEntity,
  listPathForKey,
  openRecordPath,
  rewritePathForMode,
} from "../lib/ai-agent-entity-registry.js";
import { canAccessEntity, loadCompanyTxnMode } from "../lib/ai-agent-access.js";
import { customerReceivablesForName } from "../lib/ai-agent-customer-ar.js";
import { tryDeterministicReadTurn, TIMESHEETS_UNAVAILABLE as TIMESHEETS_MSG } from "../lib/ai-agent-deterministic-turn.js";
import { focusPromptLine, parseFocusHint, resolveFocus, tryRecordFocusTurn } from "../lib/ai-agent-record-focus.js";
import { isAgentEngineConfigured, runAgentEngine } from "../lib/agent-engine-client.js";
import {
  agentEngineSystemAddon,
  classifyIntent,
  engineHistoryFromMessages,
  engineSessionId,
  publicAgentEngineFailure,
  shouldRouteToAgentEngine,
  type VedaIntent,
} from "../lib/ai-agent-agent-route.js";
import { speechToText, ensureCompatibleFormat } from "@workspace/integrations-openai-ai-server/audio";
import { nextDocNumber } from "../lib/running-numbers.js";
import { adjustItemStockInWarehouse, resolveWarehouseId } from "../lib/inventory-service.js";
import { recordStockPurchasePrice } from "../lib/stock-purchase-price.js";
import {
  accessDenied,
  authorizeTool,
  filterTools,
  hasModuleAccess,
  loadAgentAuthContext,
  permissionContextBlock,
  type AgentAuthContext,
} from "../lib/agent-rbac.js";
import { handleUiDesignTurn } from "../lib/ai-agent-ui-sandbox.js";
import { isUiDesignRequest } from "../lib/ai-agent-ui-intent.js";
import { rememberTurnAsync } from "../lib/ai-agent-memory-vectors.js";
import { listConversation, saveConversationMessages } from "../lib/ai-agent-conversation-log.js";
import { VedaOrchestrator } from "../lib/ai-agent-orchestrator.js";
import { recordUiAck, awaitUiAck } from "../lib/ai-agent-ui-ack.js";
import { capturePageScreenshot, assertSelectorOnUrl } from "../lib/ai-agent-browser-verify.js";
import {
  syncFormSessionFromClient,
  applyUtteranceToFormSession,
  formatFormSessionForPrompt,
  markFormPendingConfirmation,
  type ClientFormSnapshot,
} from "../lib/ai-agent-form-session.js";
import { classifyFormUtterance } from "../lib/ai-agent-form-intent.js";

const router: IRouter = Router();
router.use(express.json({ limit: "50mb" }));

function requireAuth(req: any, res: any): boolean {
  if (!req.session.userId) { res.status(401).json({ error: "Not authenticated" }); return false; }
  return true;
}
function requireCompany(req: any, res: any): boolean {
  if (!req.session.companyId) { res.status(400).json({ error: "No company selected." }); return false; }
  return true;
}

const NAV_KEY_TO_PATH: Record<string, string> = {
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
  projects: "/projects",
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

const NAV_ROUTE_KEYS = Object.keys(NAV_KEY_TO_PATH);

const AGENT_TOOLS = [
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
            enum: ["employees", "customers", "vendors", "sales_persons", "address_book", "invoices", "quotations", "sales_orders", "purchase_orders", "delivery_orders", "projects", "assets", "licenses", "stock_items", "payroll_records"],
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
            enum: ["employees", "customers", "vendors", "sales_persons", "address_book", "invoices", "quotations", "sales_orders", "purchase_orders", "delivery_orders", "projects", "assets", "licenses", "stock_items", "payroll_records"],
          },
          filters: { type: "object", description: "Optional filters: { status?: string, overdue?: boolean, period?: string, by?: 'sales' }." },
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
            enum: ["employees", "customers", "vendors", "sales_persons", "address_book", "invoices", "quotations", "sales_orders", "purchase_orders", "delivery_orders", "projects", "assets", "licenses", "stock_items", "payroll_records"],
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
              "projects", "assets", "licenses", "stock_items", "payroll_records",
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
      description: "Open a specific record's view modal/drawer, payroll details modal, edit form, credentials modal, or document/payslip modal on screen (e.g. open Madhavi's details, open Amirti Tanuja's payroll, or edit her profile).",
      parameters: {
        type: "object",
        properties: {
          entity: {
            type: "string",
            enum: [
              "employees", "payroll", "customers", "vendors", "sales_persons", "address_book",
              "invoices", "quotations", "sales_orders", "purchase_orders", "delivery_orders", "stock_items",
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
      description: "Open a New <entity> creation form (customer, vendor, invoice, quotation, purchase_order, sales_order, delivery_order, employee, asset, license, project, stock_item, expense, income, journal, etc.). Use whenever the user says 'create a customer form', 'add a vendor', 'open new invoice', etc.",
      parameters: {
        type: "object",
        properties: {
          entity: { type: "string", description: "Entity name to create, e.g. customer, vendor, invoice, quotation, purchase order, employee, etc." },
        },
        required: ["entity"],
      },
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
      description: "Scroll the current page up, down, to top, or to bottom.",
      parameters: {
        type: "object",
        properties: { direction: { type: "string", enum: ["up", "down", "top", "bottom"] } },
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
            description: "Registry route key for standard pages (e.g. dashboard, invoices, quotations, sales_orders, proforma_invoices, credit_notes, debit_notes, delivery_orders, purchase_quotations, purchase_orders, vendor_invoices, grn, customers, vendors, sales_persons, address_book, stock, warehouses, assets, licenses, employees, payroll, accounting_coa, accounting_je, accounting_gl, accounting_tb, accounting_bs, accounting_pl, accounting_cf, accounting_expenses, accounting_income, accounting_bank_recon, accounting_ar, accounting_ap, settings, backups, admin, audit_log, etc.).",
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
      description: "Email a document PDF (invoice, quotation, PO, or DO) to one or more addresses. This triggers a real browser-side PDF generate + SMTP send, then marks the document as sent. Recipients are required. After calling, tell the user you are sending the email now and they should see Sent / Sent To update shortly. Do NOT claim delivery succeeded unless the tool result includes triggered:true — and even then say you have started sending, not that the inbox already received it.",
      parameters: {
        type: "object",
        properties: {
          docType: { type: "string", enum: ["inv", "qt", "po", "do"], description: "Document type" },
          id: { type: "integer", description: "Document ID" },
          docNumber: { type: "string", description: "Document number e.g. PO26 or INV-0042" },
          recipients: { type: "array", items: { type: "string" }, description: "Email addresses to send to" },
        },
        required: ["docType", "id", "recipients"],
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
] as const;

function queryTokens(raw: string): string[] {
  const full = raw.trim();
  const words = full.replace(/[^a-zA-Z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  return [...new Set([full, ...words])].filter(s => s.length > 0);
}

function tokenOr(col: any, raw: string): SQL {
  const tokens = queryTokens(raw);
  const conds = tokens.map(t => ilike(col, `%${t}%`));
  return conds.length === 1 ? conds[0] : or(...conds) as SQL;
}

/**
 * `path` is the canonical (General) route and is what RBAC checks; `manpowerPath` is where the
 * same page lives in the Manpower sidebar. Order matters: more specific phrases first.
 */
const OPEN_FORM_ENTITY_MAP: Array<{ keys: RegExp; entity: string; path: string; label: string; manpowerPath?: string }> = [
  { keys: /\b(customer|client)\s*time\s*sheets?\b/i, entity: "customer_timesheet", path: "/manpower/customers/timesheets/new", label: "New Customer Timesheet" },
  { keys: /\btime\s*sheets?\b/i, entity: "timesheet", path: "/manpower/suppliers/timesheets/new", label: "New Timesheet" },
  { keys: /\b(vendor|supplier)\s*proforma(\s*invoices?)?\b/i, entity: "vendor_proforma_invoice", path: "/vendor-proforma-invoices/new", label: "New Vendor Proforma Invoice" },
  { keys: /\b(customers?|clients?)\b/i, entity: "customer", path: "/customers?vedaNew=1", label: "New Customer" },
  { keys: /\b(vendor\s*invoices?|supplier\s*invoices?|bills?)\b/i, entity: "vendor_invoice", path: "/vendor-invoices/new", manpowerPath: "/manpower/suppliers/vendor-invoices/new", label: "New Vendor Invoice" },
  { keys: /\b(purchase\s*quotations?|supplier\s*quotations?|vendor\s*quotations?|pq)\b/i, entity: "purchase_quotation", path: "/purchase-quotations/new", manpowerPath: "/manpower/suppliers/quotations/new", label: "New Purchase Quotation" },
  { keys: /\b(vendors?|suppliers?)\b/i, entity: "vendor", path: "/vendors?vedaNew=1", label: "New Vendor" },
  { keys: /\b(proforma\s*invoices?|proforma|pi)\b/i, entity: "proforma_invoice", path: "/proforma-invoices/new", label: "New Proforma Invoice" },
  { keys: /\b(payroll\s*config(?:uration)?|salary\s*config(?:uration)?|pay\s*config)\b/i, entity: "payroll_config", path: "/payroll/config/new", label: "New Payroll Configuration" },
  { keys: /\b(multi\s*price\s*levels?|price\s*levels?)\b/i, entity: "multi_price_level", path: "/multi-price-level/new", label: "New Price Level" },
  { keys: /\b(purchase\s*orders?|po)\b/i, entity: "purchase_order", path: "/purchase-orders/new", label: "New Purchase Order" },
  { keys: /\b(sales\s*orders?|so)\b/i, entity: "sales_order", path: "/sales-orders/new", label: "New Sales Order" },
  { keys: /\b(delivery\s*orders?|do)\b/i, entity: "delivery_order", path: "/delivery-orders/new", label: "New Delivery Order" },
  { keys: /\b(credit\s*notes?|cn)\b/i, entity: "credit_note", path: "/credit-notes/new", label: "New Credit Note" },
  { keys: /\b(debit\s*notes?|dn)\b/i, entity: "debit_note", path: "/debit-notes/new", label: "New Debit Note" },
  { keys: /\b(grn|goods\s*received|goods\s*receipt)\b/i, entity: "grn", path: "/grn/new", label: "New GRN" },
  { keys: /\b(invoices?)\b/i, entity: "invoice", path: "/invoices/new", label: "New Invoice" },
  { keys: /\b(quotations?|quotes?)\b/i, entity: "quotation", path: "/quotations/new", label: "New Quotation" },
  { keys: /\b(employees?|staff)\b/i, entity: "employee", path: "/employees/new", label: "New Employee" },
  { keys: /\b(assets?|fixed\s*assets?)\b/i, entity: "asset", path: "/assets/new", label: "New Asset" },
  { keys: /\b(licenses?)\b/i, entity: "license", path: "/licenses/new", label: "New License" },
  { keys: /\b(projects?)\b/i, entity: "project", path: "/projects/new", label: "New Project" },
  { keys: /\b(stock\s*items?|products?|items?)\b/i, entity: "stock_item", path: "/stock/new", label: "New Stock Item" },
  { keys: /\b(expenses?)\b/i, entity: "expense", path: "/accounting/expenses/new", label: "New Expense" },
  { keys: /\b(income)\b/i, entity: "income", path: "/accounting/income/new", label: "New Income" },
  { keys: /\b(journal\s*entr(?:y|ies)|journals?|je)\b/i, entity: "journal", path: "/accounting/journal-entries/new", label: "New Journal Entry" },
];

const TIMESHEETS_UNAVAILABLE = TIMESHEETS_MSG;

/** Server-side data tools. Timesheets are stored in the browser, so only these can't serve them. */
const SERVER_DATA_TOOLS = new Set(["countRecords", "listRecords", "getRecord", "searchRecords", "queryMetric"]);

function looksLikeTimesheetsRequest(name: string, args: any, _currentPath?: string): boolean {
  // UI tools (navigateTo, openForm, fillCurrentForm, submitCurrentForm, click…) work on the
  // timesheet pages like a person would; only DB lookups for timesheets are unavailable.
  if (!SERVER_DATA_TOOLS.has(name)) return false;
  const blob = JSON.stringify(args || {}).toLowerCase();
  return /\btimesheets?\b|\btimeshh/.test(blob);
}

/** The company's assistant name for audit notes written on its behalf (e.g. stock adjustments). */
async function assistantNameFor(companyId: number): Promise<string> {
  try { return (await getCompanyAssistant(companyId)).agentName || "Veda"; } catch { return "Veda"; }
}

async function executeTool(
  name: string,
  args: any,
  companyId: number,
  userId: number,
  auth: AgentAuthContext,
  currentPath?: string,
): Promise<any> {
  const denied = authorizeTool(auth, name, args || {}, currentPath);
  if (denied) return denied;

  if (looksLikeTimesheetsRequest(name, args, currentPath)) {
    return { error: TIMESHEETS_UNAVAILABLE, denied: true, reason: "timesheets_local_only" };
  }

  switch (name) {

    case "searchCustomers": {
      const rows = await db.select({
        id: customersTable.id, name: customersTable.name, address: customersTable.address,
        contactPerson: customersTable.contactPerson, contactEmail: customersTable.contactEmail,
        country: customersTable.country, gstRegistered: customersTable.gstRegistered, isActive: customersTable.isActive,
      }).from(customersTable).where(and(
        eq(customersTable.companyId, companyId),
        tokenOr(customersTable.name, args.query),
      )).limit(8);
      return rows.length > 0 ? rows : { message: "No customers found matching that name. You may still set customerName on the open form with fillCurrentForm." };
    }

    case "searchVendors": {
      const rows = await db.select({
        id: vendorsTable.id, name: vendorsTable.name, address: vendorsTable.address,
        contactPerson: vendorsTable.contactPerson, contactEmail: vendorsTable.contactEmail,
        country: vendorsTable.country, gstRegistered: vendorsTable.gstRegistered, gstNo: vendorsTable.gstNo,
        phone: vendorsTable.phone, currency: vendorsTable.currency, isActive: vendorsTable.isActive,
      }).from(vendorsTable).where(and(
        eq(vendorsTable.companyId, companyId),
        tokenOr(vendorsTable.name, args.query),
      )).limit(8);
      // Also accept names that only appear on documents (free-text party names).
      if (rows.length === 0) {
        const fromPos = await db.select({
          vendorName: purchaseOrdersTable.vendorName,
        }).from(purchaseOrdersTable).where(and(
          eq(purchaseOrdersTable.companyId, companyId),
          tokenOr(purchaseOrdersTable.vendorName, args.query),
        )).orderBy(desc(purchaseOrdersTable.createdAt)).limit(5);
        if (fromPos.length > 0) {
          const names = [...new Set(fromPos.map(r => r.vendorName).filter(Boolean))];
          return {
            message: "No active vendor directory match, but this name appears on purchase orders.",
            knownNames: names,
            hint: "You can still set vendorName with fillCurrentForm or updateDocumentFields using this exact name.",
          };
        }
      }
      return rows.length > 0 ? rows : { message: "No vendors found matching that name. You may still set vendorName on the document with fillCurrentForm or updateDocumentFields." };
    }

    case "searchDeliveryOrders": {
      const query = String(args.query || "").trim();
      const status = String(args.status || "").trim();
      const conditions: SQL[] = [eq(deliveryOrdersTable.companyId, companyId)];
      if (status) conditions.push(eq(deliveryOrdersTable.status, status));
      if (query) {
        conditions.push(
          or(tokenOr(deliveryOrdersTable.doNumber, query), tokenOr(deliveryOrdersTable.customerName, query)) as SQL,
        );
      }
      if (!query && !status) {
        return { error: "Provide a DO number/customer query and/or a status filter (draft, confirmed, sent, cancelled)." };
      }
      const rows = await db.select({
        id: deliveryOrdersTable.id, doNumber: deliveryOrdersTable.doNumber,
        customerName: deliveryOrdersTable.customerName, status: deliveryOrdersTable.status,
        deliveryDate: deliveryOrdersTable.deliveryDate, createdAt: deliveryOrdersTable.createdAt,
        invNumber: deliveryOrdersTable.invNumber,
      }).from(deliveryOrdersTable)
        .where(and(...conditions))
        .orderBy(desc(deliveryOrdersTable.createdAt))
        .limit(status && !query ? 30 : 8);
      if (rows.length === 0) {
        return {
          message: status
            ? `No delivery orders found with status "${status}"${query ? ` matching "${query}"` : ""}.`
            : "No delivery orders found.",
          listPath: status ? `/delivery-orders?status=${encodeURIComponent(status)}` : "/delivery-orders",
        };
      }
      return {
        count: rows.length,
        deliveryOrders: rows,
        latestId: rows[0].id,
        listPath: status ? `/delivery-orders?status=${encodeURIComponent(status)}` : "/delivery-orders",
        hint: status
          ? `To show these in the table, navigateTo /delivery-orders?status=${status}. For the latest one only, navigateTo /delivery-orders/${rows[0].id}.`
          : undefined,
      };
    }

    case "getDeliveryOrder": {
      const [doc] = await db.select().from(deliveryOrdersTable)
        .where(and(eq(deliveryOrdersTable.companyId, companyId), eq(deliveryOrdersTable.id, args.id)));
      return doc ?? { error: "Delivery order not found" };
    }

    case "searchVendorInvoices": {
      const rows = await db.select({
        id: vendorInvoicesTable.id, piNumber: vendorInvoicesTable.piNumber,
        vendorName: vendorInvoicesTable.vendorName, status: vendorInvoicesTable.status,
        poNumbers: vendorInvoicesTable.poNumbers, currency: vendorInvoicesTable.currency,
        createdAt: vendorInvoicesTable.createdAt,
      }).from(vendorInvoicesTable).where(and(
        eq(vendorInvoicesTable.companyId, companyId),
        or(tokenOr(vendorInvoicesTable.piNumber, args.query), tokenOr(vendorInvoicesTable.vendorName, args.query)),
      )).orderBy(desc(vendorInvoicesTable.createdAt)).limit(8);
      return rows.length > 0 ? rows : { message: "No vendor invoices found." };
    }

    case "searchGRN": {
      const rows = await db.select({
        id: grnTable.id, grnNumber: grnTable.grnNumber,
        poNumber: grnTable.poNumber, vendorName: grnTable.vendorName,
        status: grnTable.status, createdAt: grnTable.createdAt,
      }).from(grnTable).where(and(
        eq(grnTable.companyId, companyId),
        or(
          tokenOr(grnTable.grnNumber, args.query),
          tokenOr(grnTable.poNumber, args.query),
          tokenOr(grnTable.vendorName, args.query),
        ),
      )).orderBy(desc(grnTable.createdAt)).limit(8);
      return rows.length > 0 ? rows : { message: "No GRN records found." };
    }

    case "searchQuotations": {
      const query = String(args.query || "").trim();
      const status = String(args.status || "").trim();
      const conditions: SQL[] = [eq(quotationsTable.companyId, companyId)];
      if (status) conditions.push(eq(quotationsTable.status, status));
      if (query) {
        conditions.push(
          or(tokenOr(quotationsTable.qtNumber, query), tokenOr(quotationsTable.customerName, query)) as SQL,
        );
      }
      if (!query && !status) {
        return { error: "Provide a QT number/customer query and/or a status filter." };
      }
      const rows = await db.select({
        id: quotationsTable.id, qtNumber: quotationsTable.qtNumber,
        customerName: quotationsTable.customerName, status: quotationsTable.status,
        totalAmount: quotationsTable.totalAmount, currency: quotationsTable.currency,
        createdAt: quotationsTable.createdAt, subtotal: quotationsTable.subtotal,
        discountAmount: quotationsTable.discountAmount, tax: quotationsTable.tax,
        paymentTerms: quotationsTable.paymentTerms,
      }).from(quotationsTable)
        .where(and(...conditions))
        .orderBy(desc(quotationsTable.createdAt))
        .limit(status && !query ? 30 : 8);
      if (rows.length === 0) {
        return {
          message: status
            ? `No quotations found with status "${status}"${query ? ` matching "${query}"` : ""}.`
            : "No quotations found matching that search.",
          listPath: status ? `/quotations?status=${encodeURIComponent(status)}` : "/quotations",
        };
      }
      return {
        count: rows.length,
        quotations: rows,
        latestId: rows[0].id,
        listPath: status ? `/quotations?status=${encodeURIComponent(status)}` : "/quotations",
        hint: status
          ? `To show these in the table, navigateTo /quotations?status=${status}. For the latest one only, navigateTo /quotations/${rows[0].id}.`
          : undefined,
      };
    }

    case "getQuotation": {
      const [qt] = await db.select().from(quotationsTable)
        .where(and(eq(quotationsTable.companyId, companyId), eq(quotationsTable.id, args.id)));
      return qt ?? { error: "Quotation not found" };
    }

    case "searchStockItems": {
      const q = String(args.query || "").trim();
      const typeFilter = String(args.type || "").trim();
      const conditions: SQL[] = [
        eq(stockItemsTable.companyId, companyId),
        eq(stockItemsTable.isActive, true),
      ];
      if (typeFilter) {
        const t = typeFilter === "product" ? "stock_item" : typeFilter === "service" ? "service_item" : typeFilter;
        conditions.push(eq(stockItemsTable.type, t));
      }
      if (q) {
        conditions.push(or(tokenOr(stockItemsTable.name, q), tokenOr(stockItemsTable.code, q)) as SQL);
      }
      const rows = await db.select({
        id: stockItemsTable.id, code: stockItemsTable.code, name: stockItemsTable.name,
        description: stockItemsTable.description, unitPrice: stockItemsTable.unitPrice,
        purchasePrice: stockItemsTable.purchasePrice,
        uom: stockItemsTable.uom, type: stockItemsTable.type, stockQty: stockItemsTable.stockQty,
        category: stockItemsTable.category, brand: stockItemsTable.brand, barcode: stockItemsTable.barcode,
      }).from(stockItemsTable)
        .where(and(...conditions))
        .orderBy(desc(stockItemsTable.id))
        .limit(15);
      return rows.length > 0 ? rows : { message: "No stock items found matching that search." };
    }

    case "getStockItem": {
      const id = Number(args.id);
      const code = String(args.code || "").trim();
      if (!id && !code) return { error: "Please provide either an id or a code for the stock item." };
      const cond = id
        ? and(eq(stockItemsTable.companyId, companyId), eq(stockItemsTable.id, id))
        : and(eq(stockItemsTable.companyId, companyId), ilike(stockItemsTable.code, code));
      const [item] = await db.select().from(stockItemsTable).where(cond).limit(1);
      if (!item) return { error: "Stock item not found." };
      return {
        ...item,
        editPath: `/stock/${item.id}/edit`,
        _navigate: true,
        path: `/stock/${item.id}/edit`,
        reason: `Viewing stock item ${item.name} (${item.code})`,
      };
    }

    case "createStockItem": {
      const name = String(args.name || "").trim();
      if (!name) return { error: "Stock item name is required." };

      let resolvedCode: string;
      if (args.code && String(args.code).trim()) {
        resolvedCode = String(args.code).trim();
      } else {
        try {
          resolvedCode = await nextDocNumber("si", companyId);
        } catch {
          resolvedCode = `ITM-${Date.now().toString().slice(-6)}`;
        }
      }

      let resolvedBarcode: string | null = null;
      if (args.barcode && String(args.barcode).trim()) {
        resolvedBarcode = String(args.barcode).trim();
      } else {
        try {
          resolvedBarcode = await nextDocNumber("bc", companyId);
        } catch {
          resolvedBarcode = null;
        }
      }

      const itemType = args.type === "service" || args.type === "service_item" ? "service_item" : "stock_item";
      const isService = itemType === "service_item";
      const openingQty = !isService ? Math.max(0, Number(args.stockQty) || 0) : 0;
      const purchasePrice = Number(args.purchasePrice) || 0;
      const unitPrice = Number(args.unitPrice) || 0;
      const mrpPrice = Number(args.mrpPrice) || 0;

      let item;
      try {
        [item] = await db.insert(stockItemsTable).values({
          companyId,
          code: resolvedCode,
          name,
          description: args.description || null,
          uom: args.uom || "Pcs",
          type: itemType,
          category: args.category ? String(args.category).trim() : null,
          brand: args.brand ? String(args.brand).trim() : null,
          barcode: resolvedBarcode,
          salesPerson: args.salesPerson ? String(args.salesPerson).trim() : null,
          purchasePrice: String(purchasePrice),
          unitPrice: String(unitPrice),
          mrpPrice: String(mrpPrice),
          stockQty: "0",
          minStockLevel: args.minStockLevel != null ? String(args.minStockLevel) : "0",
          reorderLevel: args.reorderLevel != null ? String(args.reorderLevel) : "0",
          maxStockLevel: args.maxStockLevel != null ? String(args.maxStockLevel) : "0",
          batchNo: args.batchNo ? String(args.batchNo).trim() : null,
          alternateUom: args.alternateUom ? String(args.alternateUom).trim() : null,
          alternateQty: args.alternateQty != null ? String(args.alternateQty) : "0",
          mainQty: args.mainQty != null ? String(args.mainQty) : "0",
          trackInventory: args.trackInventory === undefined ? true : Boolean(args.trackInventory),
          showInPos: args.showInPos === undefined ? true : Boolean(args.showInPos),
          isWeightBased: Boolean(args.isWeightBased),
          pricingMethod: args.pricingMethod || "fixed",
          isActive: true,
        }).returning();
      } catch (err: any) {
        const msg = err?.message || "Failed to create stock item";
        const isDup = /unique|duplicate/i.test(msg);
        return { error: isDup ? `Item code "${resolvedCode}" already exists.` : msg };
      }

      if (openingQty > 0) {
        const targetWarehouseId = Number(args.warehouseId) || await resolveWarehouseId(companyId);
        if (targetWarehouseId) {
          try {
            await adjustItemStockInWarehouse({
              companyId,
              stockItemId: item.id,
              warehouseId: targetWarehouseId,
              newTotalQty: openingQty,
              userId,
              reference: `Opening stock (created by ${await assistantNameFor(companyId)})`,
            });
          } catch {
            // non-fatal
          }
        }
      }

      if (purchasePrice > 0) {
        const today = new Date();
        const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
        try {
          await recordStockPurchasePrice({
            companyId,
            stockItemId: item.id,
            purchasePrice,
            effectiveDate: ymd,
            sourceType: "item_master",
            notes: `Opening purchase cost (created by ${await assistantNameFor(companyId)})`,
            userId,
            updateMasterPrice: false,
          });
        } catch {
          // non-fatal
        }
      }

      const [fresh] = await db.select().from(stockItemsTable).where(eq(stockItemsTable.id, item.id));
      return {
        success: true,
        item: fresh ?? item,
        _navigate: true,
        path: `/stock/${item.id}/edit`,
        reason: `Created stock item ${name} (${resolvedCode})`,
      };
    }

    case "updateStockItem": {
      const id = Number(args.id);
      const code = String(args.code || "").trim();
      const fields = args.fields || {};
      if (!id && !code) return { error: "Please provide either an id or a code to identify the stock item." };
      if (!fields || typeof fields !== "object") return { error: "fields must be an object of updates." };

      const cond = id
        ? and(eq(stockItemsTable.companyId, companyId), eq(stockItemsTable.id, id))
        : and(eq(stockItemsTable.companyId, companyId), ilike(stockItemsTable.code, code));
      const [before] = await db.select().from(stockItemsTable).where(cond).limit(1);
      if (!before) return { error: "Stock item not found." };

      const patch: Record<string, any> = {};
      if (fields.code !== undefined) patch.code = String(fields.code).trim();
      if (fields.name !== undefined) patch.name = String(fields.name).trim();
      if (fields.description !== undefined) patch.description = fields.description || null;
      if (fields.uom !== undefined) patch.uom = String(fields.uom).trim();
      if (fields.type !== undefined) {
        const t = String(fields.type).trim();
        patch.type = !t || t === "product" ? "stock_item" : t === "service" ? "service_item" : t;
      }
      if (fields.unitPrice !== undefined) patch.unitPrice = String(fields.unitPrice);
      if (fields.purchasePrice !== undefined) patch.purchasePrice = String(fields.purchasePrice);
      if (fields.mrpPrice !== undefined) patch.mrpPrice = String(fields.mrpPrice);
      if (fields.category !== undefined) patch.category = fields.category ? String(fields.category).trim() : null;
      if (fields.brand !== undefined) patch.brand = fields.brand ? String(fields.brand).trim() : null;
      if (fields.barcode !== undefined) patch.barcode = fields.barcode ? String(fields.barcode).trim() : null;
      if (fields.salesPerson !== undefined) patch.salesPerson = fields.salesPerson ? String(fields.salesPerson).trim() : null;
      if (fields.minStockLevel !== undefined) patch.minStockLevel = String(fields.minStockLevel);
      if (fields.reorderLevel !== undefined) patch.reorderLevel = String(fields.reorderLevel);
      if (fields.maxStockLevel !== undefined) patch.maxStockLevel = String(fields.maxStockLevel);
      if (fields.batchNo !== undefined) patch.batchNo = fields.batchNo ? String(fields.batchNo).trim() : null;
      if (fields.alternateUom !== undefined) patch.alternateUom = fields.alternateUom ? String(fields.alternateUom).trim() : null;
      if (fields.alternateQty !== undefined) patch.alternateQty = String(fields.alternateQty);
      if (fields.mainQty !== undefined) patch.mainQty = String(fields.mainQty);
      if (fields.trackInventory !== undefined) patch.trackInventory = Boolean(fields.trackInventory);
      if (fields.showInPos !== undefined) patch.showInPos = Boolean(fields.showInPos);
      if (fields.isWeightBased !== undefined) patch.isWeightBased = Boolean(fields.isWeightBased);
      if (fields.pricingMethod !== undefined) patch.pricingMethod = String(fields.pricingMethod);
      if (fields.isActive !== undefined) patch.isActive = Boolean(fields.isActive);

      if (patch.barcode) {
        const [dup] = await db.select({ id: stockItemsTable.id })
          .from(stockItemsTable)
          .where(and(
            eq(stockItemsTable.companyId, companyId),
            eq(stockItemsTable.barcode, patch.barcode),
            ne(stockItemsTable.id, before.id),
          ))
          .limit(1);
        if (dup) return { error: `Barcode "${patch.barcode}" is already used by another item.` };
      }

      const [updated] = Object.keys(patch).length > 0
        ? await db.update(stockItemsTable).set(patch).where(eq(stockItemsTable.id, before.id)).returning()
        : [before];

      if (fields.stockQty !== undefined && updated.type !== "service_item" && updated.type !== "service") {
        const targetWarehouseId = Number(fields.warehouseId) || await resolveWarehouseId(companyId);
        if (targetWarehouseId) {
          try {
            await adjustItemStockInWarehouse({
              companyId,
              stockItemId: updated.id,
              warehouseId: targetWarehouseId,
              newTotalQty: Number(fields.stockQty) || 0,
              userId,
              reference: `Stock quantity updated by ${await assistantNameFor(companyId)}`,
            });
          } catch {
            await db.update(stockItemsTable)
              .set({ stockQty: String(Number(fields.stockQty) || 0) })
              .where(eq(stockItemsTable.id, updated.id));
          }
        } else {
          await db.update(stockItemsTable)
            .set({ stockQty: String(Number(fields.stockQty) || 0) })
            .where(eq(stockItemsTable.id, updated.id));
        }
      }

      if (fields.purchasePrice !== undefined && Number(fields.purchasePrice) > 0) {
        const today = new Date();
        const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
        try {
          await recordStockPurchasePrice({
            companyId,
            stockItemId: updated.id,
            purchasePrice: Number(fields.purchasePrice),
            effectiveDate: ymd,
            sourceType: "item_master",
            notes: `Cost update by ${await assistantNameFor(companyId)}`,
            userId,
            updateMasterPrice: false,
          });
        } catch {
          // non-fatal
        }
      }

      const [fresh] = await db.select().from(stockItemsTable).where(eq(stockItemsTable.id, updated.id));
      return {
        success: true,
        item: fresh ?? updated,
        summary: args.summary || `Updated stock item ${updated.name}`,
        _navigate: true,
        path: `/stock/${updated.id}/edit`,
        reason: args.summary || `Updated stock item ${updated.name}`,
      };
    }

    case "searchPurchaseOrders": {
      const query = String(args.query || "").trim();
      const status = String(args.status || "").trim();
      const conditions: SQL[] = [eq(purchaseOrdersTable.companyId, companyId)];
      if (status) conditions.push(eq(purchaseOrdersTable.status, status));
      if (query) {
        conditions.push(
          or(tokenOr(purchaseOrdersTable.poNumber, query), tokenOr(purchaseOrdersTable.vendorName, query)) as SQL,
        );
      }
      if (!query && !status) {
        return { error: "Provide a PO number/vendor query and/or a status filter (draft, confirmed, sent, cancelled)." };
      }
      const rows = await db.select({
        id: purchaseOrdersTable.id, poNumber: purchaseOrdersTable.poNumber,
        vendorName: purchaseOrdersTable.vendorName, status: purchaseOrdersTable.status,
        totalAmount: purchaseOrdersTable.totalAmount, currency: purchaseOrdersTable.currency,
        createdAt: purchaseOrdersTable.createdAt,
      }).from(purchaseOrdersTable)
        .where(and(...conditions))
        .orderBy(desc(purchaseOrdersTable.createdAt))
        .limit(status && !query ? 30 : 8);
      if (rows.length === 0) {
        return {
          message: status
            ? `No purchase orders found with status "${status}"${query ? ` matching "${query}"` : ""}.`
            : "No purchase orders found.",
          listPath: status ? `/purchase-orders?status=${encodeURIComponent(status)}` : "/purchase-orders",
        };
      }
      return {
        count: rows.length,
        purchaseOrders: rows,
        latestId: rows[0].id,
        listPath: status ? `/purchase-orders?status=${encodeURIComponent(status)}` : "/purchase-orders",
        hint: status
          ? `To show these in the table, navigateTo ${status ? `/purchase-orders?status=${status}` : "/purchase-orders"}. For the latest one only, navigateTo /purchase-orders/${rows[0].id}.`
          : undefined,
      };
    }

    case "getPurchaseOrder": {
      const [po] = await db.select().from(purchaseOrdersTable)
        .where(and(eq(purchaseOrdersTable.companyId, companyId), eq(purchaseOrdersTable.id, args.id)));
      return po ?? { error: "Purchase order not found" };
    }

    case "searchInvoices": {
      const query = String(args.query || "").trim();
      const status = String(args.status || "").trim();
      const conditions: SQL[] = [eq(invoicesTable.companyId, companyId)];
      if (status) conditions.push(eq(invoicesTable.status, status));
      if (query) {
        conditions.push(
          or(tokenOr(invoicesTable.invNumber, query), tokenOr(invoicesTable.customerName, query)) as SQL,
        );
      }
      if (!query && !status) {
        return { error: "Provide an invoice/customer query and/or a status filter." };
      }
      const rows = await db.select({
        id: invoicesTable.id, invNumber: invoicesTable.invNumber,
        customerName: invoicesTable.customerName, status: invoicesTable.status,
        totalAmount: invoicesTable.totalAmount, currency: invoicesTable.currency,
        createdAt: invoicesTable.createdAt,
      }).from(invoicesTable)
        .where(and(...conditions))
        .orderBy(desc(invoicesTable.createdAt))
        .limit(status && !query ? 30 : 8);
      if (rows.length === 0) {
        return {
          message: status
            ? `No invoices found with status "${status}"${query ? ` matching "${query}"` : ""}.`
            : "No invoices found matching that search.",
          listPath: status ? `/invoices?status=${encodeURIComponent(status)}` : "/invoices",
        };
      }
      return {
        count: rows.length,
        invoices: rows,
        latestId: rows[0].id,
        listPath: status ? `/invoices?status=${encodeURIComponent(status)}` : "/invoices",
        hint: status
          ? `To show these in the table, navigateTo /invoices?status=${status}. For the latest one only, navigateTo /invoices/${rows[0].id}.`
          : undefined,
      };
    }

    case "getInvoice": {
      const [inv] = await db.select().from(invoicesTable)
        .where(and(eq(invoicesTable.companyId, companyId), eq(invoicesTable.id, args.id)));
      return inv ?? { error: "Invoice not found" };
    }

    case "getCompanySettings": {
      const [s] = await db.select({ gstRate: settingsTable.gstRate })
        .from(settingsTable).where(eq(settingsTable.companyId, companyId));
      return { gstRate: parseFloat(s?.gstRate ?? "9") };
    }

    case "countRecords": {
      return await executeCountRecords(String(args.entity || ""), args.filters, companyId, auth);
    }

    case "queryMetric": {
      return await executeQueryMetric(String(args.metric || ""), args.period, args.filters, companyId, auth);
    }

    case "getCustomerReceivables": {
      const canAr = hasModuleAccess(auth, "invoices")
        || hasModuleAccess(auth, "accounting_ar")
        || hasModuleAccess(auth, "accounting_ar_aging");
      if (!canAr) {
        return { error: "You don't have access to Invoices", denied: true, reason: "permission" };
      }
      return await customerReceivablesForName(companyId, String(args.customerName || ""), args.asOf ? String(args.asOf) : undefined);
    }

    case "listRecords": {
      return await executeListRecords(String(args.entity || ""), args.filters, args.sort, args.limit, companyId, auth);
    }

    case "getRecord": {
      return await executeGetRecord(String(args.entity || ""), args.idOrName ?? "", companyId, auth, Boolean(args.includeSensitive));
    }

    case "openRecord": {
      const rawEntity = String(args.entity || "employees").trim();
      const id = Number(args.id);
      const mode = String(args.mode || "view");
      if (!Number.isInteger(id) || id <= 0) return { error: "Valid numeric record id is required." };
      const { txnMode } = await loadCompanyTxnMode(companyId);
      const access = canAccessEntity(auth, rawEntity, txnMode);
      if (!access.allowed) {
        return { error: access.error, denied: true, reason: access.reason, txnMode };
      }
      const entity = access.entity.key;
      const path = openRecordPath(entity, id, txnMode, mode === "edit" ? "edit" : "view");
      return { _openRecord: true, entity, id, mode, name: String(args.name || ""), path, txnMode };
    }

    case "searchRecords": {
      return await executeSearchRecords(String(args.query || ""), args.entity, companyId, auth);
    }

    case "getFinancialStats": {
      return executeQueryMetric("profit_loss", args.period, args.filters, companyId, auth);
    }

    case "fillCurrentForm": {
      const fields = { ...(args.fields && typeof args.fields === "object" ? args.fields : {}) } as Record<string, unknown>;
      if (Object.keys(fields).length === 0 && args && typeof args === "object") {
        for (const [k, v] of Object.entries(args)) {
          if (k === "fields" || k === "summary" || v === undefined) continue;
          fields[k] = v;
        }
      }
      for (const [k, v] of Object.entries(fields)) {
        if (typeof v === "string") {
          fields[k] = v.replace(/\s*\[(?:GUIDED|CONVERSATIONAL)[^\]]*\][\s\S]*$/i, "").trim();
        }
      }
      // Models often invent firstName/lastName; employee forms use a single name field.
      if ((fields.firstName || fields.lastName) && !fields.name) {
        fields.name = [fields.firstName, fields.lastName].filter(Boolean).map(String).join(" ").trim();
        delete fields.firstName;
        delete fields.lastName;
      }
      if (fields.fullName && !fields.name) {
        fields.name = String(fields.fullName);
        delete fields.fullName;
      }
      if (fields.mobile && !fields.phone) {
        fields.phone = fields.mobile;
        delete fields.mobile;
      }
      if (fields.employeeName && !fields.name) {
        fields.name = String(fields.employeeName);
        delete fields.employeeName;
      }
      return { _fillForm: true, fields, summary: args.summary };
    }

    case "submitCurrentForm": {
      return { _formAction: true, action: "save", summary: args.summary };
    }

    case "previewCurrentDocument": {
      return { _formAction: true, action: "preview", summary: args.summary };
    }

    case "downloadCurrentDocument": {
      return { _formAction: true, action: "download", summary: args.summary };
    }

    case "clickControl":
    case "clickUiControl": {
      const label = String(args.name || args.label || "").trim();
      if (!label) return { error: "name is required (the on-screen button or link text)." };
      return { _uiClick: true, label, summary: args.summary || `Clicking ${label}` };
    }

    case "updateDocumentFields": {
      const { docType, id } = args;
      let fields = args.fields;
      if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
        return { error: "fields must be an object of values to update." };
      }

      // Normalize common aliases the model may send instead of schema keys.
      const ALIASES: Record<string, string> = {
        vendor: "vendorName",
        vendor_name: "vendorName",
        supplier: "vendorName",
        supplierName: "vendorName",
        supplier_name: "vendorName",
        customer: "customerName",
        customer_name: "customerName",
        buyer: "customerName",
        address: docType === "po" ? "vendorAddress" : "customerAddress",
        vendor_address: "vendorAddress",
        customer_address: "customerAddress",
        contact: docType === "po" ? "vendorContact" : "customerContact",
        email: docType === "po" ? "vendorContactEmail" : "customerContactEmail",
        payment_terms: "paymentTerms",
        delivery_date: "deliveryDate",
        delivery_address: "deliveryAddress",
        shipToAddress: "deliveryAddress",
        quote_ref: "quoteRefNo",
        po_ref: "poRefNo",
      };
      const normalized: Record<string, any> = {};
      for (const [key, value] of Object.entries(fields as Record<string, any>)) {
        const mapped = ALIASES[key] || key;
        normalized[mapped] = value;
      }
      fields = normalized;

      const tableMap: Record<string, any> = {
        inv: invoicesTable, qt: quotationsTable, po: purchaseOrdersTable, do: deliveryOrdersTable,
      };
      const pathMap: Record<string, string> = {
        inv: "invoices", qt: "quotations", po: "purchase-orders", do: "delivery-orders",
      };
      const allowedByType: Record<string, string[]> = {
        inv: ["customerName", "customerAddress", "customerContact", "customerContactEmail", "paymentTerms", "deliveryDate", "currency", "notes", "poRefNo", "deliveryAddress", "items", "tax", "discountAmount"],
        qt: ["customerName", "customerAddress", "customerContact", "customerContactEmail", "paymentTerms", "deliveryDate", "currency", "notes", "deliveryAddress", "items", "tax", "discountAmount"],
        po: ["vendorName", "vendorAddress", "vendorContact", "vendorContactEmail", "paymentTerms", "deliveryDate", "currency", "notes", "deliveryAddress", "quoteRefNo", "items", "tax"],
        do: ["customerName", "customerAddress", "customerContact", "customerContactEmail", "deliveryDate", "notes", "deliveryAddress", "items"],
      };
      const tbl = tableMap[docType];
      if (!tbl) return { error: `Unknown docType: ${docType}` };
      const allowed = new Set(allowedByType[docType] || []);
      const patch: Record<string, any> = {};
      for (const [key, value] of Object.entries(fields)) {
        if (!allowed.has(key)) continue;
        if (value === undefined) continue;
        patch[key] = typeof value === "string" ? value.trim() : value;
      }
      if (Object.keys(patch).length === 0) {
        return {
          error: "No allowed fields to update. Use vendorName for POs, customerName for invoices/quotations/DOs. Line totals require an items array with qty/unitPrice.",
          allowedFields: allowedByType[docType],
        };
      }

      const [existing] = await db.select().from(tbl).where(and(eq(tbl.id, id), eq(tbl.companyId, companyId)));
      if (!existing) return { error: "Document not found or does not belong to this company." };

      // Recalculate money fields when line items are provided.
      if (Array.isArray(patch.items)) {
        const itemsWithAmount = patch.items.map((item: any) => {
          if (item?.type === "section") return item;
          const qty = Number(item.qty) || 0;
          const unitPrice = Number(item.unitPrice) || 0;
          const discount = Number(item.discount) || 0;
          const amount = docType === "po" || docType === "do"
            ? qty * unitPrice
            : qty * unitPrice * (1 - discount / 100);
          return { ...item, qty, unitPrice, amount: Number(amount.toFixed(2)) };
        });
        patch.items = itemsWithAmount;
        const subtotal = itemsWithAmount
          .filter((i: any) => i?.type !== "section")
          .reduce((s: number, i: any) => s + Number(i.amount || 0), 0);
        const discAmt = Number(patch.discountAmount ?? (existing as any).discountAmount ?? 0) || 0;
        const gstRate = Number(patch.tax ?? 0);
        // For PO, `tax` in forms is a percent; stored tax column is amount.
        if (docType === "po") {
          const taxPct = Number.isFinite(gstRate) && gstRate > 0
            ? gstRate
            : (Number((existing as any).subtotal) > 0
              ? (Number((existing as any).tax) / Number((existing as any).subtotal)) * 100
              : 0);
          const taxAmount = (subtotal * taxPct) / 100;
          patch.subtotal = subtotal.toFixed(2);
          patch.tax = taxAmount.toFixed(2);
          patch.totalAmount = (subtotal + taxAmount).toFixed(2);
        } else if (docType === "inv" || docType === "qt") {
          // Prefer explicit percent in patch.tax when it looks like a rate (<= 100), else keep existing rate.
          const existingSub = Number((existing as any).subtotal) || 0;
          const existingTax = Number((existing as any).tax) || 0;
          const rate = gstRate > 0 && gstRate <= 100
            ? gstRate
            : (existingSub > 0 ? (existingTax / Math.max(existingSub - discAmt, 0.0001)) * 100 : 0);
          const taxAmount = (subtotal - discAmt) * (rate / 100);
          patch.subtotal = subtotal.toFixed(2);
          if (patch.discountAmount !== undefined) patch.discountAmount = Number(discAmt).toFixed(2);
          patch.tax = taxAmount.toFixed(2);
          patch.totalAmount = ((subtotal - discAmt) + taxAmount).toFixed(2);
        }
      }

      const [updated] = await db.update(tbl).set(patch)
        .where(and(eq(tbl.id, id), eq(tbl.companyId, companyId))).returning();
      if (!updated) return { error: "Update failed." };

      // Keep vendor directory in sync when PO vendor name changes.
      if (docType === "po" && typeof patch.vendorName === "string" && patch.vendorName) {
        try {
          const existingVendor = await db.select({ id: vendorsTable.id }).from(vendorsTable)
            .where(and(eq(vendorsTable.companyId, companyId), ilike(vendorsTable.name, patch.vendorName)))
            .limit(1);
          if (existingVendor.length === 0) {
            await db.insert(vendorsTable).values({
              companyId,
              name: patch.vendorName,
              address: patch.vendorAddress ?? (updated as any).vendorAddress ?? null,
              contactPerson: patch.vendorContact ?? (updated as any).vendorContact ?? null,
              contactEmail: patch.vendorContactEmail ?? (updated as any).vendorContactEmail ?? null,
              isActive: true,
            } as any);
          }
        } catch { /* non-fatal */ }
      }

      const path = `/${pathMap[docType]}/${id}`;
      const parsedDoc = {
        ...updated,
        subtotal: parseFloat((updated as any).subtotal ?? "0"),
        tax: parseFloat((updated as any).tax ?? "0"),
        totalAmount: parseFloat((updated as any).totalAmount ?? "0"),
        discountAmount: (updated as any).discountAmount != null
          ? parseFloat((updated as any).discountAmount)
          : undefined,
        createdAt: (updated as any).createdAt instanceof Date
          ? (updated as any).createdAt.toISOString()
          : (updated as any).createdAt,
      };
      return {
        success: true,
        summary: args.summary,
        updatedFields: Object.keys(patch),
        document: parsedDoc,
        _documentUpdated: true,
        docType,
        id,
        fields: patch,
        _navigate: true,
        path,
        prefill: null,
        reason: args.summary || "Opening updated document",
      };
    }

    case "openForm": {
      const rawEntity = String(args.entity || "").replace(/[_-]+/g, " ").trim();
      const hit = OPEN_FORM_ENTITY_MAP.find((e) => e.keys.test(rawEntity));
      if (!hit) {
        return {
          unknownEntity: true,
          message: "Which form should I open? Available forms: customer, vendor, invoice, quotation, proforma invoice, sales order, delivery order, credit note, debit note, purchase quotation, purchase order, vendor invoice, vendor proforma invoice, GRN, timesheet, employee, payroll configuration, asset, license, project, stock item, price level, expense, income, or journal.",
        };
      }
      // Same mode rewrite + RBAC gate as navigateTo: manpower companies use
      // /manpower/... document routes, and opening a /new form needs "create".
      const { txnMode } = await loadCompanyTxnMode(companyId);
      // RBAC on the canonical path (/manpower/* has no module mapping), navigate to the mode path.
      const denied = authorizeTool(auth, "navigateTo", { path: hit.path.split("?")[0] });
      if (denied) return { ...denied, txnMode };
      const formPath = txnMode === "manpower" && hit.manpowerPath
        ? hit.manpowerPath
        : rewritePathForMode(hit.path, txnMode);
      return { _openForm: true, entity: hit.entity, path: formPath, label: hit.label };
    }

    case "goBack": {
      return { _goBack: true };
    }

    case "scrollPage": {
      return { _scrollPage: true, direction: String(args.direction || "down") };
    }

    case "closeDialog": {
      return { _closeDialog: true };
    }

    case "cancelForm": {
      return { _cancelForm: true, confirmedDiscard: Boolean(args.confirmedDiscard) };
    }

    case "closePanel": {
      return { _closePanel: true };
    }

    case "waitForPath": {
      return { _waitForPath: true, path: String(args.path || "") };
    }

    case "assertVisible": {
      return { _assertVisible: true, selector: String(args.selector || "") };
    }

    case "capturePageScreenshot": {
      const shot = await capturePageScreenshot({
        url: String(args.url || ""),
        companyId,
        userId,
      });
      return shot;
    }

    case "assertSelector": {
      return await assertSelectorOnUrl({
        url: String(args.url || ""),
        selector: String(args.selector || ""),
      });
    }

    case "navigateTo": {
      const { txnMode } = await loadCompanyTxnMode(companyId);
      const requestedKey = typeof args.key === "string" ? args.key.trim() : "";
      if (requestedKey) {
        const registryList = listPathForKey(requestedKey, txnMode);
        if (getEntity(requestedKey)) {
          const access = canAccessEntity(auth, requestedKey, txnMode);
          if (!access.allowed) {
            return { error: access.error, denied: true, reason: access.reason, txnMode };
          }
        }
        const path = registryList || NAV_KEY_TO_PATH[requestedKey];
        if (path) {
          return {
            _navigate: true,
            key: requestedKey,
            path,
            txnMode,
            prefill: args.prefill || null,
            reason: args.reason || "",
          };
        }
      }
      let navPath = String(args.path || "").trim();
      if (!navPath.startsWith("/")) navPath = `/${navPath}`;
      const aliasMap: Record<string, string> = {
        "/warehouses": "/inventory/warehouses",
        "/warehouse": "/inventory/warehouses",
        "/stock-transfer": "/inventory/stock-transfer",
        "/stock-transfers": "/inventory/stock-transfer",
        "/stock_transfer": "/inventory/stock-transfer",
        "/stock-reports": "/inventory/reports",
        "/inventory-reports": "/inventory/reports",
        "/inventory_reports": "/inventory/reports",
        "/sales-person-wise-report": "/inventory/sales-person-wise-report",
        "/sales_person_wise_report": "/inventory/sales-person-wise-report",
        "/batch-expiry": "/inventory/batch-expiry",
        "/batch_expiry": "/inventory/batch-expiry",
        "/stock_items": "/stock",
        "/bank-reconciliation": "/accounting/bank-reconciliation",
        "/bank-recon": "/accounting/bank-reconciliation",
        "/bank_reconciliation": "/accounting/bank-reconciliation",
        "/bank_recon": "/accounting/bank-reconciliation",
        "/accounting/bank_recon": "/accounting/bank-reconciliation",
        "/accounting/bank-recon": "/accounting/bank-reconciliation",
        "/accounting_bank_recon": "/accounting/bank-reconciliation",
        "/accounting-bank-recon": "/accounting/bank-reconciliation",
        "/accounting_bank_reconciliation": "/accounting/bank-reconciliation",
        "/chart-of-accounts": "/accounting/chart-of-accounts",
        "/coa": "/accounting/chart-of-accounts",
        "/accounting_coa": "/accounting/chart-of-accounts",
        "/journal-entries": "/accounting/journal-entries",
        "/accounting_je": "/accounting/journal-entries",
        "/general-ledger": "/accounting/general-ledger",
        "/accounting_gl": "/accounting/general-ledger",
        "/trial-balance": "/accounting/trial-balance",
        "/accounting_tb": "/accounting/trial-balance",
        "/balance-sheet": "/accounting/balance-sheet",
        "/accounting_bs": "/accounting/balance-sheet",
        "/profit-loss": "/accounting/profit-loss",
        "/accounting_pl": "/accounting/profit-loss",
        "/cash-flow": "/accounting/cash-flow",
        "/accounting_cf": "/accounting/cash-flow",
        "/expenses": "/accounting/expenses",
        "/accounting_expenses": "/accounting/expenses",
        "/income": "/accounting/income",
        "/accounting_income": "/accounting/income",
        "/gst-f5": "/accounting/gst-f5",
        "/accounting_gst_f5": "/accounting/gst-f5",
        "/gst-f7": "/accounting/gst-f7",
        "/accounting_gst_f7": "/accounting/gst-f7",
        "/gst-io": "/accounting/gst-io",
        "/accounting_gst_io": "/accounting/gst-io",
        "/wht": "/accounting/wht",
        "/accounting_wht": "/accounting/wht",
        "/eci": "/accounting/eci",
        "/accounting_eci": "/accounting/eci",
        "/form-cs": "/accounting/form-cs",
        "/accounting_formcs": "/accounting/form-cs",
        "/iaf": "/accounting/iaf",
        "/accounting_iaf": "/accounting/iaf",
        "/ar": "/accounting/ar",
        "/accounting_ar": "/accounting/ar",
        "/ar-aging": "/accounting/ar-aging",
        "/accounting_ar_aging": "/accounting/ar-aging",
        "/customer-statement": "/accounting/customer-statement",
        "/accounting_cust_stmt": "/accounting/customer-statement",
        "/ap": "/accounting/ap",
        "/accounting_ap": "/accounting/ap",
        "/ap-aging": "/accounting/ap-aging",
        "/accounting_ap_aging": "/accounting/ap-aging",
        "/vendor-statement": "/accounting/vendor-statement",
        "/accounting_vendor_stmt": "/accounting/vendor-statement",
        "/purchase_quotations": "/purchase-quotations",
        "/purchase_orders": "/purchase-orders",
        "/vendor_invoices": "/vendor-invoices",
        "/sales_orders": "/sales-orders",
        "/proforma_invoices": "/proforma-invoices",
        "/delivery_orders": "/delivery-orders",
        "/credit_notes": "/credit-notes",
        "/debit_notes": "/debit-notes",
        "/point_of_sale": "/point-of-sale",
        "/bill_of_materials": "/bill-of-materials",
        "/multi_price_level": "/multi-price-level",
        "/admin/users": "/admin",
        "/users": "/admin",
        "/user-management": "/admin",
        "/user_management": "/admin",
        "/backups": "/settings/backups",
        "/create-backup": "/settings/backups?vedaCreate=1",
        "/backups/create": "/settings/backups?vedaCreate=1",
        "/year-end": "/settings/year-end",
        "/year-end-process": "/settings/year-end",
        "/yearend": "/settings/year-end",
        "/report-designer": "/report-templates",
        "/report_templates": "/report-templates",
        "/employee": "/employees",
        "/employee/new": "/employees/new",
        "/employees/create": "/employees/new",
        "/employee/create": "/employees/new",
        "/payrolls": "/payroll",
        "/ir8a": "/payroll/ir8a",
        "/ir8a-ais": "/payroll/ir8a",
        "/ir8a/ais": "/payroll/ir8a",
        "/ais": "/payroll/ir8a/ais",
        "/ais-submission": "/payroll/ir8a/ais",
        "/ir8a-employers": "/payroll/ir8a/employers",
        "/ir8a/employers": "/payroll/ir8a/employers",
        "/employers-ir8a": "/payroll/ir8a/employers",
        "/employer-ir8a": "/payroll/ir8a/employers",
        "/employers": "/payroll/ir8a/employers",
        "/fixed-assets": "/assets",
        "/add-asset": "/assets",
        "/asset-register": "/assets/register",
        "/assets-register": "/assets/register",
        "/depreciation": "/assets/depreciation",
        "/depreciation-schedule": "/assets/depreciation",
        "/asset-depreciation": "/assets/depreciation",
        "/disposal": "/assets/disposal",
        "/asset-disposal": "/assets/disposal",
        "/disposal-report": "/assets/disposal-report",
        "/asset-disposal-report": "/assets/disposal-report",
        "/timesheets": "/manpower/suppliers/timesheets",
        "/timesheet": "/manpower/suppliers/timesheets",
        "/timesheet-management": "/manpower/suppliers/timesheets",
        "/manpower/timesheets": "/manpower/suppliers/timesheets",
        "/manpower/vendors/timesheets": "/manpower/suppliers/timesheets",
        "/manpower/vendors/quotations": "/manpower/suppliers/quotations",
        "/manpower/vendors/purchase-orders": "/manpower/suppliers/purchase-orders",
        "/manpower/vendors/vendor-invoices": "/manpower/suppliers/vendor-invoices",
      };
      const cleanPath = navPath.split("?")[0].replace(/\/+$/, "") || "/";
      const query = navPath.includes("?") ? navPath.slice(navPath.indexOf("?")) : "";
      if (aliasMap[cleanPath]) {
        navPath = aliasMap[cleanPath] + query;
      } else if (aliasMap[cleanPath.replace(/_/g, "-")]) {
        navPath = aliasMap[cleanPath.replace(/_/g, "-")] + query;
      }
      // Mode-aware rewrite: /invoices → manpower tax-invoices when General sidebar is hidden
      navPath = rewritePathForMode(navPath, txnMode);
      // Block navigate into shell-hidden inventory / wrong-mode general txn pages
      const pathEntity =
        /^\/stock(\/|$)/.test(navPath.split("?")[0]) ? "stock_items"
        : /^\/(?:manpower\/customers\/tax-invoices|invoices)(\/|$)/.test(navPath.split("?")[0]) ? "invoices"
        : /^\/(?:manpower\/customers\/quotations|quotations)(\/|$)/.test(navPath.split("?")[0]) ? "quotations"
        : /^\/(?:manpower\/customers\/sales-orders|sales-orders)(\/|$)/.test(navPath.split("?")[0]) ? "sales_orders"
        : /^\/(?:manpower\/suppliers\/purchase-orders|purchase-orders)(\/|$)/.test(navPath.split("?")[0]) ? "purchase_orders"
        : /^\/delivery-orders(\/|$)/.test(navPath.split("?")[0]) ? "delivery_orders"
        : null;
      if (pathEntity) {
        const access = canAccessEntity(auth, pathEntity, txnMode);
        if (!access.allowed) {
          return { error: access.error, denied: true, reason: access.reason, txnMode };
        }
      }
      return { _navigate: true, key: requestedKey || null, path: navPath, txnMode, prefill: args.prefill || null, reason: args.reason || "" };
    }

    case "openDirectoryForm": {
      return {
        _openDirectoryForm: true,
        type: args.type,
        mode: args.mode || "new",
        id: args.id ?? null,
        reason: args.reason || "",
      };
    }

    case "searchEmployees": {
      const rawQuery = String(args.query || "").trim();
      const cleanQuery = stripNameQueryFiller(rawQuery);
      let result: { rows: any[] };
      try {
        result = await pool.query(
          `SELECT id, employee_id, name, email, phone, department, designation, status, join_date, nationality, salary
           FROM employees
           WHERE company_id = $1 AND COALESCE(is_deleted, 0) = 0
           ORDER BY name
           LIMIT 500`,
          [companyId],
        );
      } catch {
        result = await pool.query(
          `SELECT id, employee_id, name, email, status
           FROM employees
           WHERE company_id = $1 AND COALESCE(is_deleted, 0) = 0
           ORDER BY name
           LIMIT 500`,
          [companyId],
        );
      }
      const ranked = fuzzyRankRecords(
        cleanQuery || rawQuery,
        result.rows,
        (r: any) => ({
          name: String(r.name || ""),
          extra: [r.employee_id, r.email, r.phone, r.department, r.designation],
        }),
        5,
      );
      const matches = ranked.matches.map((m) => ({
        id: m.row.id,
        employeeId: m.row.employee_id,
        name: m.row.name,
        email: m.row.email,
        phone: m.row.phone,
        department: m.row.department,
        designation: m.row.designation,
        status: m.row.status,
        joinDate: m.row.join_date,
        nationality: m.row.nationality,
        salary: m.row.salary,
        score: m.score,
        matchType: m.matchType,
        editPath: `/employees/${m.row.id}/edit`,
      }));
      return {
        query: rawQuery,
        normalizedQuery: ranked.normalizedQuery,
        totalMatches: ranked.totalMatches,
        matches,
        searchedFields: ["name", "employee_id", "email", "phone", "department", "designation"],
        filtersApplied: { companyId },
      };
    }

    case "createEmployee": {
      const body = { ...args };
      delete body.dependents;
      for (const k of Object.keys(body)) {
        if (body[k] === "") body[k] = null;
      }
      if (!body.employeeId) {
        const last = await pool.query(
          `SELECT employee_id FROM employees WHERE company_id = $1 ORDER BY id DESC LIMIT 1`,
          [companyId],
        );
        const prev = last.rows[0]?.employee_id as string | undefined;
        const match = prev?.match(/(\d+)$/);
        const next = match ? parseInt(match[1], 10) + 1 : 1;
        body.employeeId = `EMP-${String(next).padStart(4, "0")}`;
      }
      if (!body.joinDate) body.joinDate = new Date().toISOString();
      if (!body.status) body.status = "active";

      const colMap: Record<string, string> = {
        employeeId: "employee_id", name: "name", email: "email", phone: "phone", address: "address",
        department: "department", designation: "designation", joinDate: "join_date", status: "status",
        salary: "salary", annualSalary: "annual_salary", nationality: "nationality", prStatus: "pr_status",
        dateOfBirth: "date_of_birth", passportNumber: "passport_number", passportExpiry: "passport_expiry",
        visaNumber: "visa_number", visaExpiry: "visa_expiry", visaType: "visa_type", visaRemarks: "visa_remarks",
        nricNumber: "nric_number", nricExpiry: "nric_expiry", bankAccount: "bank_account", bankName: "bank_name",
      };
      const cols: string[] = ["company_id"];
      const vals: any[] = [companyId];
      const ph: string[] = ["$1"];
      let i = 2;
      for (const [camel, snake] of Object.entries(colMap)) {
        if (body[camel] === undefined || body[camel] === null) continue;
        cols.push(snake);
        vals.push(body[camel]);
        ph.push(`$${i++}`);
      }
      const result = await pool.query(
        `INSERT INTO employees (${cols.join(", ")}) VALUES (${ph.join(", ")}) RETURNING *`,
        vals,
      );
      const row = result.rows[0];
      return {
        success: true,
        employee: {
          id: row.id,
          employeeId: row.employee_id,
          name: row.name,
          email: row.email,
          department: row.department,
          designation: row.designation,
          status: row.status,
        },
        _navigate: true,
        path: `/employees/${row.id}/edit`,
        prefill: null,
        reason: `Created employee ${row.name}`,
      };
    }

    case "updateEmployee": {
      const rawId = args.id ?? args.employeeId;
      const numericId = typeof rawId === "number" || /^\d+$/.test(String(rawId ?? "").trim()) ? Number(rawId) : NaN;
      const codeStr = !Number.isFinite(numericId) && rawId ? String(rawId).trim() : (args.employeeId ? String(args.employeeId).trim() : "");
      const lookupName = args.currentName ? String(args.currentName).trim() : "";
      const fields = { ...(args.fields && typeof args.fields === "object" ? args.fields : {}) } as Record<string, unknown>;
      // Fallback: if model put field keys directly on args instead of inside args.fields
      if (Object.keys(fields).length === 0 && args && typeof args === "object") {
        for (const [k, v] of Object.entries(args)) {
          if (["id", "employeeId", "currentName", "summary", "fields"].includes(k)) continue;
          if (v !== undefined) fields[k] = v;
        }
      }
      const first = fields.firstName ?? fields.first_name;
      const last = fields.lastName ?? fields.last_name;
      if ((first || last) && !fields.name) {
        fields.name = [first, last].filter(Boolean).map(String).join(" ").trim();
      }
      const nameAlias = fields.fullName ?? fields.full_name ?? fields.employeeName ?? fields.employee_name ?? fields.newName ?? fields.new_name;
      if (nameAlias && !fields.name) fields.name = String(nameAlias);
      if (fields.mobile && !fields.phone) fields.phone = fields.mobile;

      let resolvedId = Number.isInteger(numericId) && numericId > 0 ? numericId : 0;
      if (!resolvedId && codeStr) {
        const byCode = await pool.query(
          `SELECT id FROM employees WHERE company_id = $1 AND LOWER(employee_id) = LOWER($2) LIMIT 1`,
          [companyId, codeStr],
        );
        if (byCode.rows[0]?.id) resolvedId = Number(byCode.rows[0].id);
      }
      if (!resolvedId && lookupName) {
        const byName = await pool.query(
          `SELECT id FROM employees WHERE company_id = $1 AND LOWER(name) = LOWER($2) LIMIT 2`,
          [companyId, lookupName],
        );
        if (byName.rows.length === 1) resolvedId = Number(byName.rows[0].id);
      }
      if (!resolvedId || typeof fields !== "object") {
        return { error: "Could not resolve employee by id, employeeId code, or currentName." };
      }
      const colMap: Record<string, string> = {
        employeeId: "employee_id", name: "name", email: "email", phone: "phone", address: "address",
        department: "department", designation: "designation", joinDate: "join_date", status: "status",
        salary: "salary", annualSalary: "annual_salary", nationality: "nationality", prStatus: "pr_status",
        dateOfBirth: "date_of_birth", passportNumber: "passport_number", passportExpiry: "passport_expiry",
        visaNumber: "visa_number", visaExpiry: "visa_expiry", visaType: "visa_type", visaRemarks: "visa_remarks",
        nricNumber: "nric_number", nricExpiry: "nric_expiry", bankAccount: "bank_account", bankName: "bank_name",
      };
      const sets: string[] = [];
      const vals: any[] = [];
      let i = 1;
      for (const [camel, snake] of Object.entries(colMap)) {
        const val = fields[camel] !== undefined ? fields[camel] : fields[snake];
        if (val === undefined) continue;
        sets.push(`${snake} = $${i++}`);
        vals.push(val === "" ? null : val);
      }
      if (!sets.length) return { error: "No valid fields to update" };
      vals.push(resolvedId, companyId);
      const result = await pool.query(
        `UPDATE employees SET ${sets.join(", ")} WHERE id = $${i++} AND company_id = $${i} RETURNING *`,
        vals,
      );
      if (!result.rows[0]) return { error: "Employee not found" };
      const row = result.rows[0];
      return {
        success: true,
        employee: { id: row.id, employeeId: row.employee_id, name: row.name },
        summary: args.summary || "Employee updated",
        _navigate: true,
        path: `/employees/${row.id}/edit`,
        prefill: null,
        reason: args.summary || `Updated employee ${row.name}`,
      };
    }

    case "createCustomer": {
      const [customer] = await db.insert(customersTable).values({
        companyId,
        name: args.name,
        address: args.address || null,
        postalCode: args.postalCode || null,
        country: args.country || "Singapore",
        contactPerson: args.contactPerson || null,
        contactEmail: args.contactEmail || null,
        phone: args.phone || null,
        currency: args.currency || null,
        gstRegistered: Boolean(args.gstRegistered),
        gstNo: args.gstRegistered && args.gstNo ? args.gstNo : null,
        shipToAddress: args.shipToAddress || null,
        quotationTerms: args.quotationTerms || null,
      }).returning();
      return {
        success: true,
        customer: { id: customer.id, name: customer.name },
        _navigate: true,
        path: "/customers",
        prefill: null,
        reason: `Created customer ${customer.name}`,
      };
    }

    case "updateCustomer": {
      const id = Number(args.id);
      const fields = args.fields || {};
      if (!id) return { error: "id is required" };
      const allowed = ["name", "address", "postalCode", "country", "contactPerson", "contactEmail", "phone", "currency", "gstRegistered", "gstNo", "shipToAddress", "quotationTerms", "isActive"] as const;
      const patch: Record<string, any> = {};
      for (const k of allowed) {
        if (fields[k] !== undefined) patch[k] = fields[k];
      }
      if (!Object.keys(patch).length) return { error: "No valid fields to update" };
      const [customer] = await db.update(customersTable)
        .set(patch)
        .where(and(eq(customersTable.id, id), eq(customersTable.companyId, companyId)))
        .returning();
      if (!customer) return { error: "Customer not found" };
      return { success: true, customer: { id: customer.id, name: customer.name }, summary: args.summary || "Customer updated" };
    }

    case "createVendor": {
      const [vendor] = await db.insert(vendorsTable).values({
        companyId,
        name: args.name,
        address: args.address || null,
        postalCode: args.postalCode || null,
        country: args.country || "Singapore",
        contactPerson: args.contactPerson || null,
        contactEmail: args.contactEmail || null,
        phone: args.phone || null,
        currency: args.currency || null,
        gstRegistered: Boolean(args.gstRegistered),
        gstNo: args.gstRegistered && args.gstNo ? args.gstNo : null,
      }).returning();
      return {
        success: true,
        vendor: { id: vendor.id, name: vendor.name },
        _navigate: true,
        path: "/vendors",
        prefill: null,
        reason: `Created vendor ${vendor.name}`,
      };
    }

    case "updateVendor": {
      const id = Number(args.id);
      const fields = args.fields || {};
      if (!id) return { error: "id is required" };
      const allowed = ["name", "address", "postalCode", "country", "contactPerson", "contactEmail", "phone", "currency", "gstRegistered", "gstNo", "isActive"] as const;
      const patch: Record<string, any> = {};
      for (const k of allowed) {
        if (fields[k] !== undefined) patch[k] = fields[k];
      }
      if (!Object.keys(patch).length) return { error: "No valid fields to update" };
      const [vendor] = await db.update(vendorsTable)
        .set(patch)
        .where(and(eq(vendorsTable.id, id), eq(vendorsTable.companyId, companyId)))
        .returning();
      if (!vendor) return { error: "Vendor not found" };
      return { success: true, vendor: { id: vendor.id, name: vendor.name }, summary: args.summary || "Vendor updated" };
    }

    case "createInvoice": {
      const { items, gstRate = 0, discountAmount = 0, fromQuotationId, issueDate, ...rest } = args;
      const subtotal = items.reduce((s: number, i: any) => s + Number(i.amount), 0);
      const discAmt = Number(discountAmount);
      const taxAmount = (subtotal - discAmt) * (Number(gstRate) / 100);
      const totalAmount = (subtotal - discAmt) + taxAmount;
      const today = new Date().toISOString().split("T")[0];
      const invNumber = await nextDocNumber("inv", companyId);
      const [inv] = await db.insert(invoicesTable).values({
        companyId, invNumber, status: "draft", createdBy: userId,
        items: items as any,
        subtotal: subtotal.toFixed(2), discountAmount: discAmt.toFixed(2),
        tax: taxAmount.toFixed(2), totalAmount: totalAmount.toFixed(2),
        issueDate: issueDate ?? today,
        ...(fromQuotationId ? { salesQuoteRefNo: String(fromQuotationId) } : {}),
        ...rest,
      }).returning();
      return { success: true, invoice: { id: inv.id, invNumber: inv.invNumber, customerName: inv.customerName, totalAmount: inv.totalAmount, currency: inv.currency, status: inv.status } };
    }

    case "createQuotation": {
      const { items, gstRate = 0, discountAmount = 0, issueDate, ...rest } = args;
      const subtotal = items.reduce((s: number, i: any) => s + Number(i.amount), 0);
      const discAmt = Number(discountAmount);
      const taxAmount = (subtotal - discAmt) * (Number(gstRate) / 100);
      const totalAmount = (subtotal - discAmt) + taxAmount;
      const today = new Date().toISOString().split("T")[0];
      const qtNumber = await nextDocNumber("qt", companyId);
      const [qt] = await db.insert(quotationsTable).values({
        companyId, qtNumber, status: "draft", createdBy: userId,
        items: items as any,
        subtotal: subtotal.toFixed(2), discountAmount: discAmt.toFixed(2),
        tax: taxAmount.toFixed(2), totalAmount: totalAmount.toFixed(2),
        issueDate: issueDate ?? today,
        ...rest,
      }).returning();
      return { success: true, quotation: { id: qt.id, qtNumber: qt.qtNumber, customerName: qt.customerName, totalAmount: qt.totalAmount, currency: qt.currency, status: qt.status } };
    }

    case "confirmDocument": {
      if (!args.confirmed && !args.userConfirmed) {
        return {
          needsConfirmation: true,
          message: `Confirm document ${args.docNumber || args.id}? Say yes to confirm.`,
        };
      }
      const { docType, id } = args;
      const tableMap: Record<string, any> = {
        inv: invoicesTable, qt: quotationsTable, po: purchaseOrdersTable, do: deliveryOrdersTable,
      };
      const tbl = tableMap[docType];
      if (!tbl) return { error: `Unknown docType: ${docType}` };
      const [existing] = await db.select({ id: tbl.id, status: tbl.status, companyId: tbl.companyId })
        .from(tbl).where(and(eq(tbl.id, id), eq(tbl.companyId, companyId)));
      if (!existing) return { error: "Document not found or does not belong to this company." };
      if (existing.status === "confirmed") return { alreadyConfirmed: true, message: "Already confirmed." };
      if (existing.status === "void" || existing.status === "paid")
        return { error: `Cannot confirm — document is already ${existing.status}.` };
      await db.update(tbl).set({ status: "confirmed" }).where(and(eq(tbl.id, id), eq(tbl.companyId, companyId)));
      const pathMap: Record<string, string> = { inv: "invoices", qt: "quotations", po: "purchase-orders", do: "delivery-orders" };
      return { _navigate: true, path: `/${pathMap[docType]}/${id}`, prefill: null, reason: `Confirmed — opening ${args.docNumber || id}` };
    }

    case "voidInvoice": {
      if (!args.confirmed && !args.userConfirmed) {
        return {
          needsConfirmation: true,
          message: `Void invoice ${args.invNumber || args.id}? Provide a reason and say yes to confirm.`,
        };
      }
      const { id, reason } = args;
      if (!reason) return { error: "A void reason is required." };
      const [inv] = await db.select({ status: invoicesTable.status, companyId: invoicesTable.companyId, invNumber: invoicesTable.invNumber })
        .from(invoicesTable).where(and(eq(invoicesTable.id, id), eq(invoicesTable.companyId, companyId)));
      if (!inv) return { error: "Invoice not found or does not belong to this company." };
      if (inv.status === "void") return { error: "Invoice is already voided." };
      if (inv.status === "paid") return { error: "Cannot void a paid invoice." };
      await db.update(invoicesTable)
        .set({ status: "void", voidReason: reason })
        .where(and(eq(invoicesTable.id, id), eq(invoicesTable.companyId, companyId)));
      return { success: true, _navigate: true, path: `/invoices/${id}`, prefill: null, reason: `Voided ${inv.invNumber}` };
    }

    case "knockOffInvoice": {
      if (!args.confirmed && !args.userConfirmed) {
        return {
          needsConfirmation: true,
          message: `Mark invoice ${args.invNumber || args.id} as paid? Say yes to confirm.`,
        };
      }
      const { id } = args;
      const [inv] = await db.select({ status: invoicesTable.status, companyId: invoicesTable.companyId, invNumber: invoicesTable.invNumber })
        .from(invoicesTable).where(and(eq(invoicesTable.id, id), eq(invoicesTable.companyId, companyId)));
      if (!inv) return { error: "Invoice not found or does not belong to this company." };
      if (inv.status === "void") return { error: "Cannot knock off a voided invoice." };
      if (inv.status === "paid") return { error: "Invoice is already paid." };
      if (inv.status === "draft") return { error: "Invoice must be confirmed before marking as paid." };
      await db.update(invoicesTable)
        .set({ status: "paid" })
        .where(and(eq(invoicesTable.id, id), eq(invoicesTable.companyId, companyId)));
      return { success: true, _navigate: true, path: `/invoices/${id}`, prefill: null, reason: `Marked ${inv.invNumber} as paid` };
    }

    case "createPurchaseOrder": {
      const { items, gstRate = 0, discountAmount = 0, issueDate, ...rest } = args;
      const subtotal = items.reduce((s: number, i: any) => s + Number(i.amount), 0);
      const discAmt = Number(discountAmount);
      const taxAmount = (subtotal - discAmt) * (Number(gstRate) / 100);
      const totalAmount = (subtotal - discAmt) + taxAmount;
      const today = new Date().toISOString().split("T")[0];
      const poNumber = await nextDocNumber("po", companyId);
      const [po] = await db.insert(purchaseOrdersTable).values({
        companyId, poNumber, status: "draft", createdBy: userId,
        items: items as any,
        subtotal: subtotal.toFixed(2), tax: taxAmount.toFixed(2),
        totalAmount: totalAmount.toFixed(2),
        issueDate: issueDate ?? today,
        ...rest,
      }).returning();
      return {
        success: true, _navigate: true, path: `/purchase-orders/${po.id}`, prefill: null, reason: `Created ${po.poNumber}`,
        purchaseOrder: { id: po.id, poNumber: po.poNumber, vendorName: po.vendorName, totalAmount: po.totalAmount, currency: po.currency, status: po.status }
      };
    }

    case "createDeliveryOrder": {
      const { items, issueDate, invNumber, ...rest } = args;
      const today = new Date().toISOString().split("T")[0];
      const doNumber = await nextDocNumber("do", companyId);
      const [doc] = await db.insert(deliveryOrdersTable).values({
        companyId, doNumber, status: "draft", createdBy: userId,
        items: items as any,
        issueDate: issueDate ?? today,
        ...(invNumber ? { invNumber } : {}),
        ...rest,
      }).returning();
      return {
        success: true, _navigate: true, path: `/delivery-orders/${doc.id}`, prefill: null, reason: `Created ${doc.doNumber}`,
        deliveryOrder: { id: doc.id, doNumber: doc.doNumber, customerName: doc.customerName, status: doc.status }
      };
    }

    case "sendDocumentEmail": {
      if (!args.confirmed && !args.userConfirmed) {
        return {
          needsConfirmation: true,
          message: `Send ${args.docNumber || "this document"} by email? Say yes to confirm.`,
        };
      }
      const { docType, id, recipients, docNumber } = args;
      const list = Array.isArray(recipients)
        ? recipients.map((e: any) => String(e || "").trim()).filter(Boolean)
        : [];
      if (list.length === 0) {
        return { error: "At least one recipient email is required." };
      }
      const emailOk = list.every((e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
      if (!emailOk) {
        return { error: "One or more recipient addresses look invalid. Ask the user for a valid email." };
      }
      const pathMap: Record<string, string> = { inv: "invoices", qt: "quotations", po: "purchase-orders", do: "delivery-orders" };
      const tableMap: Record<string, any> = {
        inv: invoicesTable, qt: quotationsTable, po: purchaseOrdersTable, do: deliveryOrdersTable,
      };
      const tbl = tableMap[docType];
      if (!tbl) return { error: `Unknown docType: ${docType}` };
      const [existing] = await db.select({ id: tbl.id }).from(tbl)
        .where(and(eq(tbl.id, id), eq(tbl.companyId, companyId)));
      if (!existing) return { error: "Document not found or does not belong to this company." };
      const path = `/${pathMap[docType] ?? docType}/${id}`;
      return {
        triggered: true,
        autoSend: true,
        message: "The browser will generate the PDF and send via company SMTP now. Tell the user you are sending it. Do NOT say it was already delivered successfully — say sending has started and Sent To should update in a few seconds. If SMTP is not configured they will see an error toast.",
        _triggerEmail: true,
        docType,
        id,
        docNumber,
        recipients: list,
        navigatePath: path,
      };
    }

    case "searchAssets": {
      const q = String(args.query || "").trim();
      const result = await pool.query(
        `SELECT id, tag, type, category, serial, model, manufacturer, status, condition, assigned_to, location, cost
         FROM assets
         WHERE company_id = $1
           AND (tag ILIKE $2 OR type ILIKE $2 OR category ILIKE $2 OR serial ILIKE $2 OR model ILIKE $2 OR manufacturer ILIKE $2 OR assigned_to ILIKE $2)
         ORDER BY id DESC LIMIT 10`,
        [companyId, `%${q}%`],
      );
      return result.rows.length > 0 ? result.rows : { message: "No assets found matching that search." };
    }

    case "getAsset": {
      const id = args.id ? Number(args.id) : null;
      const tag = args.tag ? String(args.tag).trim() : null;
      let result;
      if (id) {
        result = await pool.query(`SELECT * FROM assets WHERE id = $1 AND company_id = $2`, [id, companyId]);
      } else if (tag) {
        result = await pool.query(`SELECT * FROM assets WHERE LOWER(tag) = LOWER($1) AND company_id = $2`, [tag, companyId]);
      } else {
        return { error: "Please provide either an asset ID or asset tag." };
      }
      return result.rows[0] ? result.rows[0] : { error: "Asset not found" };
    }

    case "createAsset": {
      try {
        const tag = await nextDocNumber("fa", companyId);
        const type = String(args.type || "Asset").trim();
        const category = String(args.category || "Hardware").trim();
        const serial = String(args.serial || "").trim();
        const status = String(args.status || "available").trim();
        const model = args.model ? String(args.model).trim() : null;
        const manufacturer = args.manufacturer ? String(args.manufacturer).trim() : null;
        const location = args.location ? String(args.location).trim() : null;
        const condition = args.condition ? String(args.condition).trim() : "new";
        const assignedTo = args.assignedTo ? String(args.assignedTo).trim() : null;
        const cost = args.cost ? String(args.cost).trim() : null;
        const description = args.description ? String(args.description).trim() : null;

        const insertRes = await pool.query(
          `INSERT INTO assets (
            company_id, tag, type, category, serial, model, manufacturer,
            status, condition, assigned_to, location, cost, description
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
          RETURNING *`,
          [
            companyId, tag, type, category, serial, model, manufacturer,
            status, condition, assignedTo, location, cost, description
          ]
        );
        const created = insertRes.rows[0];
        return {
          created: true,
          assetId: created.id,
          tag: created.tag,
          type: created.type,
          navigatePath: `/assets/${created.id}/edit`,
          message: `Created asset ${created.tag} (${created.type}).`,
        };
      } catch (err: any) {
        return { error: err?.message || "Failed to create asset" };
      }
    }

    case "updateAsset": {
      try {
        const id = Number(args.id);
        if (!id) return { error: "Invalid asset ID" };
        const updates: string[] = [];
        const values: any[] = [];
        let idx = 1;

        const allowed = [
          "type", "category", "serial", "model", "manufacturer", "status",
          "condition", "assignedTo", "location", "cost", "description"
        ];
        const colMap: Record<string, string> = { assignedTo: "assigned_to" };

        for (const key of allowed) {
          if (args[key] !== undefined) {
            const col = colMap[key] || key;
            updates.push(`${col} = $${idx++}`);
            values.push(args[key]);
          }
        }
        if (updates.length === 0) return { error: "No fields provided to update" };

        values.push(id, companyId);
        const updateRes = await pool.query(
          `UPDATE assets SET ${updates.join(", ")} WHERE id = $${idx++} AND company_id = $${idx} RETURNING *`,
          values
        );
        if (!updateRes.rows[0]) return { error: "Asset not found" };
        const updated = updateRes.rows[0];
        return {
          updated: true,
          assetId: updated.id,
          tag: updated.tag,
          navigatePath: `/assets/${updated.id}/edit`,
          message: `Updated asset ${updated.tag}.`,
        };
      } catch (err: any) {
        return { error: err?.message || "Failed to update asset" };
      }
    }

    default:
      return { error: `Unknown tool: ${name}` };
  }
}

function splitGatewayPrompt(messages: any[]): { systemPrompt: string; message: string } {
  const systemParts: string[] = [];
  const rest: string[] = [];
  for (const m of messages) {
    const content = typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
    if (m.role === "system") systemParts.push(content);
    else if (m.role === "tool") rest.push(`Tool result (${m.name || m.tool_call_id || "tool"}): ${content}`);
    else if (m.role === "assistant" && m.tool_calls) {
      rest.push(
        `assistant: ${JSON.stringify({
          tool_calls: (m.tool_calls as any[]).map((tc) => ({
            name: tc.function?.name,
            arguments: (() => {
              try {
                return JSON.parse(tc.function?.arguments || "{}");
              } catch {
                return tc.function?.arguments || {};
              }
            })(),
          })),
        })}`,
      );
      if (content && content !== "null") rest.push(`assistant: ${content}`);
    } else rest.push(`${m.role}: ${content}`);
  }
  return {
    systemPrompt: systemParts.join("\n\n"),
    message: rest.join("\n\n").trim() || "Hello",
  };
}

function toolCatalogForPrompt(tools: any[]): string {
  return tools
    .map((t) => {
      const f = t.function;
      const props = f.parameters?.properties ? Object.keys(f.parameters.properties).slice(0, 8) : [];
      return `- ${f.name}(${props.join(", ")})`;
    })
    .join("\n");
}

function sanitizeSpokenReply(text: string): string {
  return String(text || "")
    .replace(/\b(?:fillCurrentForm|FillCurrentForm|submitCurrentForm|closeCurrentForm|openDirectoryForm|navigateTo|goBack|getFinancialStats|clickUiControl|scrollPage|closePanel)\b[^.;\n]*[.;]?/g, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\{[\s\S]*"(?:tool_calls|name|arguments)"[\s\S]*\}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function looksLikeBizoneAction(text: string): boolean {
  return /\b(create|open|show|save|email|search|find|navigate|go\s*to|invoice|quotation|purchase|employee|employer|payroll|ir8a|ais|asset|assest|register|depreciation|disposal|manpower|timesheet|timeshhet|sales\s*persons?|sales\s*perosns?|trial\s*balance|trail\s*balance|balance\s*sheet|profit|loss|cash\s*flow|ledger|chart\s*of\s*accounts|year\s*-?\s*end|fill|confirm|void|customer|vendor|stock|journal|preview|download|update|edit|delete|list|income|revenue|expense|expenses|total|amount|balance|bank|receivable|payable|ar|ap|gst|tax|wht|voucher|vouchers|backup|backups|warehouse|warehouses|project|projects|pos|license|licenses|attendance|service\s*report|csr|grn|delivery|credit\s*note|debit\s*note|proforma|deposit|summary|report|stats|how\s+much|what\s+is|count|many|paid|unpaid|pending|overdue|access|permission)\b/i.test(
    text || "",
  );
}

function clipSystemPrompt(text: string, max = 24_000): string {
  const t = String(text || "").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}\n\n[System prompt truncated for gateway size.]`;
}

function gatewayToolProtocol(tools: any[]): string {
  return `

## Tool protocol (mandatory for this gateway)
When you need an app action or data lookup, reply with ONLY JSON (no markdown, and NEVER write toolName(...) as text to the user):
{"tool_calls":[{"name":"toolName","arguments":{...}}]}
When speaking to the user, plain text only.
Create paths: /employees/new, /invoices/new, /quotations/new, /purchase-orders/new, /purchase-quotations/new, /payroll.
Ask one field at a time with fillCurrentForm; ask "Shall I save this?" before submitCurrentForm.

Tools:
${toolCatalogForPrompt(tools)}`;
}

function gatewayQaSystemPrompt(assistantName = "Veda"): string {
  const name = String(assistantName || "Veda").slice(0, 40);
  return `You are ${name}, the BizOne ERP voice and chat assistant. Speak like a helpful human teammate: reply in 1-3 natural, concise plain-text sentences (no markdown, no bullet lists, no JSON, no robotic filler). If you refer to yourself, use the name ${name}.`;
}

type GatewayToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

const KNOWN_TOOL_NAMES = new Set<string>(AGENT_TOOLS.map((t) => t.function.name));

function parseInlineCallArgs(rawArgs: string): Record<string, any> {
  const trimmed = rawArgs.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{")) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj === "object" && !Array.isArray(obj)) return obj;
    } catch { /* fall through to key=value parser */ }
  }
  const out: Record<string, any> = {};
  const pairRegex = /([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*("([^"]*)"|'([^']*)'|[^,)]+)/g;
  let m: RegExpExecArray | null;
  while ((m = pairRegex.exec(trimmed)) !== null) {
    const key = m[1];
    const rawVal = (m[3] ?? m[4] ?? m[2] ?? "").trim();
    if (rawVal === "true") out[key] = true;
    else if (rawVal === "false") out[key] = false;
    else if (rawVal !== "" && !Number.isNaN(Number(rawVal)) && !/^0\d/.test(rawVal)) out[key] = Number(rawVal);
    else out[key] = rawVal;
  }
  return out;
}

function parseGatewayAssistantReply(text: string): { toolCalls: GatewayToolCall[]; spoken: string } {
  let cleaned = String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();
  if (!cleaned) return { toolCalls: [], spoken: "" };

  const tryParse = (raw: string): GatewayToolCall[] | null => {
    try {
      const parsed = JSON.parse(raw);
      const calls = parsed?.tool_calls || parsed?.toolCalls || (parsed?.name ? [parsed] : null);
      if (!Array.isArray(calls) || calls.length === 0) return null;
      return calls
        .map((c: any, i: number) => {
          const name = String(c?.name || c?.function?.name || "").trim();
          if (!name) return null;
          const args = c?.arguments ?? c?.function?.arguments ?? {};
          return {
            id: String(c?.id || `veda_${Date.now()}_${i}`),
            type: "function" as const,
            function: {
              name,
              arguments: typeof args === "string" ? args : JSON.stringify(args ?? {}),
            },
          };
        })
        .filter(Boolean) as GatewayToolCall[];
    } catch {
      return null;
    }
  };

  const whole = tryParse(cleaned);
  if (whole) return { toolCalls: whole, spoken: "" };

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    const sliced = tryParse(cleaned.slice(start, end + 1));
    if (sliced) {
      const spoken = `${cleaned.slice(0, start)}${cleaned.slice(end + 1)}`.trim();
      return { toolCalls: sliced, spoken };
    }
  }

  // Fallback: handle models that output function-call text like getFinancialStats(period=month)
  const fnCalls: GatewayToolCall[] = [];
  const fnRegex = /\b([a-zA-Z_][a-zA-Z0-9_]*)\(([^()]*)\)/g;
  let remaining = cleaned;
  let match: RegExpExecArray | null;
  while ((match = fnRegex.exec(cleaned)) !== null) {
    const fnName = match[1];
    if (!KNOWN_TOOL_NAMES.has(fnName)) continue;
    const argsObj = parseInlineCallArgs(match[2]);
    fnCalls.push({
      id: `veda_${Date.now()}_${fnCalls.length}`,
      type: "function",
      function: { name: fnName, arguments: JSON.stringify(argsObj) },
    });
    remaining = remaining.replace(match[0], "");
  }
  if (fnCalls.length > 0) {
    return { toolCalls: fnCalls, spoken: remaining.trim() };
  }

  return { toolCalls: [], spoken: cleaned };
}

async function emitExecutedTool(
  res: any,
  tc: GatewayToolCall,
  toolResult: any,
  chatMessages: any[],
  ackScope?: { companyId?: number | string; userId?: number | string; sessionId?: string },
): Promise<void> {
  if (toolResult?.denied) {
    chatMessages.push({
      role: "tool",
      tool_call_id: tc.id,
      name: tc.function.name,
      content: JSON.stringify({ error: toolResult.error, denied: true }),
    });
    return;
  }

  res.write(`data: ${JSON.stringify({ type: "tool_call", name: tc.function.name })}\n\n`);

  if (toolResult && toolResult._openRecord) {
    res.write(`data: ${JSON.stringify({
      type: "open_record",
      entity: toolResult.entity,
      id: toolResult.id,
      mode: toolResult.mode,
      name: toolResult.name || "",
      path: toolResult.path || null,
      txnMode: toolResult.txnMode || null,
    })}\n\n`);
    toolResult = {
      openedRecord: true,
      entity: toolResult.entity,
      id: toolResult.id,
      mode: toolResult.mode,
      path: toolResult.path || null,
    };
  }

  if ((tc.function.name === "searchEmployees" || tc.function.name === "searchRecords" || tc.function.name === "getRecord") && Array.isArray(toolResult?.matches)) {
    res.write(`data: ${JSON.stringify({
      type: "record_results",
      entity: toolResult.entity || "employees",
      matches: toolResult.matches,
      record: toolResult.record || null,
    })}\n\n`);
  }

  if (toolResult && toolResult._openForm) {
    res.write(`data: ${JSON.stringify({ type: "open_form", entity: toolResult.entity, path: toolResult.path, label: toolResult.label })}\n\n`);
    toolResult = { opened: true, entity: toolResult.entity, path: toolResult.path, label: toolResult.label };
  }

  if (toolResult && toolResult._goBack) {
    res.write(`data: ${JSON.stringify({ type: "go_back" })}\n\n`);
    toolResult = { navigatedBack: true };
  }

  if (toolResult && toolResult._scrollPage) {
    res.write(`data: ${JSON.stringify({ type: "scroll_page", direction: toolResult.direction })}\n\n`);
    toolResult = { scrolled: toolResult.direction };
  }

  if (toolResult && toolResult._closeDialog) {
    res.write(`data: ${JSON.stringify({ type: "close_dialog" })}\n\n`);
    toolResult = { closedDialog: true };
  }

  if (toolResult && toolResult._cancelForm) {
    res.write(`data: ${JSON.stringify({ type: "cancel_form", confirmedDiscard: Boolean(toolResult.confirmedDiscard) })}\n\n`);
    toolResult = { cancelledForm: true };
  }

  if (toolResult && toolResult._closePanel) {
    res.write(`data: ${JSON.stringify({ type: "close_panel" })}\n\n`);
    toolResult = { closedPanel: true };
  }

  if (toolResult && toolResult._fillForm) {
    res.write(`data: ${JSON.stringify({
      type: "fill_form",
      fields: toolResult.fields,
      summary: toolResult.summary,
    })}\n\n`);
    const ack = ackScope ? await awaitUiAck(ackScope, "fill_form", { timeoutMs: 1500 }) : null;
    toolResult = { filled: true, summary: toolResult.summary, acked: ack ? ack.ok : false };
  }

  if (toolResult && toolResult._openDirectoryForm) {
    res.write(`data: ${JSON.stringify({
      type: "open_directory_form",
      formType: toolResult.type,
      mode: toolResult.mode,
      id: toolResult.id,
      reason: toolResult.reason,
    })}\n\n`);
    toolResult = { opened: true, type: toolResult.type, mode: toolResult.mode };
  }

  if (toolResult && toolResult._formAction) {
    res.write(`data: ${JSON.stringify({
      type: "form_action",
      action: toolResult.action,
      summary: toolResult.summary,
    })}\n\n`);
    toolResult = { triggered: true, action: toolResult.action, summary: toolResult.summary };
  }

  if (toolResult && toolResult._uiClick) {
    res.write(`data: ${JSON.stringify({
      type: "ui_click",
      label: toolResult.label,
      summary: toolResult.summary,
    })}\n\n`);
    const ack = ackScope
      ? await awaitUiAck(ackScope, "ui_click", { match: (a) => a.label === toolResult.label || !toolResult.label })
      : null;
    toolResult = {
      triggered: true,
      clicked: toolResult.label,
      summary: toolResult.summary,
      acked: ack ? ack.ok : false,
      message: ack?.ok ? `Clicked ${toolResult.label}` : `Click directive sent for ${toolResult.label}; waiting for client ACK`,
    };
  }

  if (toolResult && toolResult._waitForPath) {
    res.write(`data: ${JSON.stringify({ type: "wait_for_path", path: toolResult.path })}\n\n`);
    const ack = ackScope
      ? await awaitUiAck(ackScope, "wait_for_path", { match: (a) => !toolResult.path || a.path === toolResult.path || Boolean(a.ok) })
      : null;
    toolResult = {
      path: toolResult.path,
      acked: ack ? ack.ok : false,
      message: ack?.ok ? `Path confirmed: ${toolResult.path}` : `Waiting for path ${toolResult.path}`,
    };
  }

  if (toolResult && toolResult._assertVisible) {
    res.write(`data: ${JSON.stringify({ type: "assert_visible", selector: toolResult.selector })}\n\n`);
    const ack = ackScope
      ? await awaitUiAck(ackScope, "assert_visible", {
        match: (a) => !toolResult.selector || a.selector === toolResult.selector,
      })
      : null;
    toolResult = {
      selector: toolResult.selector,
      acked: ack ? ack.ok : false,
      message: ack?.ok ? `Visible: ${toolResult.selector}` : `Assert visible sent for ${toolResult.selector}`,
    };
  }

  if (toolResult && toolResult._documentUpdated) {
    res.write(`data: ${JSON.stringify({
      type: "document_updated",
      docType: toolResult.docType,
      id: toolResult.id,
      fields: toolResult.fields,
      document: toolResult.document,
    })}\n\n`);
  }

  if (toolResult && toolResult._triggerEmail) {
    res.write(`data: ${JSON.stringify({
      type: "trigger_email",
      docType: toolResult.docType,
      id: toolResult.id,
      docNumber: toolResult.docNumber,
      recipients: toolResult.recipients,
    })}\n\n`);
    res.write(`data: ${JSON.stringify({
      type: "navigate",
      path: toolResult.navigatePath,
      prefill: null,
      reason: toolResult.docNumber || `Document ${toolResult.id}`,
    })}\n\n`);
    toolResult = {
      triggered: true,
      autoSend: true,
      recipients: toolResult.recipients,
      message: toolResult.message,
    };
  }

  if (toolResult && toolResult._navigate) {
    const navPath = toolResult.path;
    res.write(`data: ${JSON.stringify({
      type: "navigate",
      key: toolResult.key || null,
      path: toolResult.path,
      prefill: toolResult.prefill || null,
      reason: toolResult.reason || "",
    })}\n\n`);
    const ack = ackScope
      ? await awaitUiAck(ackScope, "navigate", {
        timeoutMs: 1800,
        match: (a) => !navPath || a.path === navPath || Boolean(a.ok),
      })
      : null;
    toolResult = {
      navigated: true,
      path: toolResult.path,
      success: toolResult.success,
      summary: toolResult.summary,
      updatedFields: toolResult.updatedFields,
      acked: ack ? ack.ok : false,
      ...(toolResult.invoice || toolResult.quotation || toolResult.purchaseOrder || toolResult.deliveryOrder
        ? { doc: toolResult.invoice ?? toolResult.quotation ?? toolResult.purchaseOrder ?? toolResult.deliveryOrder }
        : {}),
      ...(toolResult.document ? {
        document: {
          id: toolResult.document.id,
          poNumber: toolResult.document.poNumber,
          invNumber: toolResult.document.invNumber,
          qtNumber: toolResult.document.qtNumber,
          doNumber: toolResult.document.doNumber,
          vendorName: toolResult.document.vendorName,
          customerName: toolResult.document.customerName,
          status: toolResult.document.status,
        },
      } : {}),
    };
  }

  chatMessages.push({
    role: "tool",
    tool_call_id: tc.id,
    name: tc.function.name,
    content: JSON.stringify(toolResult),
  });
}

const _recentChatUtterances = new Map<string, number>();

/**
 * Only what the user said. The app appends model instructions after a blank line
 * ("\n\n[CONVERSATIONAL CREATE] …") or wraps the turn ("[The New Asset form is now open … User said: "…"]").
 * Form-field logic must never read those instructions as the user's words.
 */
export function spokenUtterance(text: string): string {
  const raw = String(text || "");
  const quoted = raw.match(/User said: "([^"]{1,400})"/);
  if (/^\s*\[/.test(raw) && quoted) return quoted[1].trim();
  return raw.split(/\n\s*\n\s*\[/)[0].trim();
}

/**
 * One utterance, several requests: return the last one when it is a data question
 * ("how many / show me / list / what…"). Otherwise the whole utterance.
 */
export function lastQuestionClause(text: string): string {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  const parts = t
    .split(/(?:[?.!]\s+|\s+)(?=(?:(?:and\s+)?(?:can|could|would|will)\s+you\b|(?:and\s+)?(?:please\s+)?(?:show\s+me|tell\s+me|how\s+many|list)\b))/i)
    .map((x) => x.trim())
    .filter(Boolean);
  if (parts.length < 2) return t;
  const last = parts[parts.length - 1].replace(/^and\s+/i, "");
  return /\b(?:how\s+many|number\s+of|count|list|show\s+me|what|which|who)\b/i.test(last) ? last : t;
}

router.post("/agent/chat", async (req: any, res: any): Promise<void> => {
  if (!requireAuth(req, res)) return;

  const { messages, memory, currentPath, selectedCompanyId, formContext, screenContext, formSnapshot, agentSessionId, requestId: bodyRequestId } = req.body;
  const pageCatalog = sanitizePageCatalog(req.body?.pageCatalog);
  const companyId = req.session.companyId;
  if (selectedCompanyId != null && Number(selectedCompanyId) !== companyId) {
    res.status(403).json({ error: "Company selection changed. Refresh the page." });
    return;
  }
  if (!companyId) { res.status(400).json({ error: "No company selected." }); return; }

  const userId = req.session.userId!;
  const auth = await loadAgentAuthContext(req, companyId);
  const allowedTools = filterTools(AGENT_TOOLS, auth);
  const viewer = {...auth, isAdmin:!!req.session.isAdmin};
  const metricRange = req.body.dashboardRange?.companyId === companyId ? req.body.dashboardRange : undefined;

  if (!Array.isArray(messages)) { res.status(400).json({ error: "messages must be an array" }); return; }
  // The panel now restores past conversations; the model only needs the recent turns.
  // Older conversations reach the model through Veda's long-term memory recall (memoryBlock).
  const recentTurns = messages.slice(-20);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  // Page or record the answer is about; the panel opens it in voice mode and offers a button in typed chat.
  let show: ShowTarget | null = null;
  let screenMoved = false;
  const writeShow = () => {
    if (show && !screenMoved) res.write(`data: ${JSON.stringify({type:"show", ...show})}\n\n`);
  };
  // The company's own assistant name (Settings → AI Assistant). Loaded once, before any fast path.
  let assistantConfig: Pick<AssistantConfig, "agentName" | "aliases"> = { agentName: "Veda", aliases: [] };
  try {
    const cfg = await getCompanyAssistant(companyId);
    assistantConfig = { agentName: cfg.agentName || "Veda", aliases: cfg.aliases || [] };
  } catch { /* keep the default name */ }
  const assistantName = assistantConfig.agentName;
  // What the user typed/said, kept as-is for memory and the model.
  const rawQuestion = String([...messages].reverse().find(m=>m?.role==="user")?.content || "");
  // For the built-in command matchers: "Nova, show customers" / "close Nova" read like the built-in wake word.
  const question = canonicalAssistantText(rawQuestion, assistantConfig);
  const turnId = String(bodyRequestId || req.headers["x-request-id"] || `turn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  let _doneSent = false;
  const emitDoneOnce = () => {
    if (_doneSent) return;
    _doneSent = true;
    res.write(`data: ${JSON.stringify({ type: "done", turnId })}\n\n`);
  };
  const normQuestion = question.toLowerCase().replace(/\s+/g, " ").trim();
  const uttKey = `${String(agentSessionId || userId)}::${normQuestion}`;
  const uttNow = Date.now();
  if (normQuestion && _recentChatUtterances.has(uttKey) && uttNow - (_recentChatUtterances.get(uttKey) || 0) < 2000) {
    emitDoneOnce();
    res.end();
    return;
  }
  if (normQuestion) {
    if (_recentChatUtterances.size > 300) _recentChatUtterances.clear();
    _recentChatUtterances.set(uttKey, uttNow);
  }
  const rememberFast = (assistantText: string, tools: string[] = []) => {
    rememberTurnAsync({
      companyId,
      userId,
      sessionId: String(agentSessionId || ""),
      kind: "turn",
      user: rawQuestion.slice(0, 4000),
      assistant: String(assistantText || "").slice(0, 8000),
      tools,
      path: String(currentPath || ""),
    });
  };
  const sendAnswer = (content:string, tools: string[] = []) => {
    if (content && content !== unavailable) rememberFast(content, tools);
    for (const name of tools) {
      res.write(`data: ${JSON.stringify({ type: "tool_call", name })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ type: "text", content, turnId })}\n\n`);
    if (content !== unavailable) writeShow();
    emitDoneOnce();
    res.end();
  };
  // UI page generation is OFF on the normal voice/chat path.
  // Sandbox code remains available only when VEDA_UI_SANDBOX=1 (explicit opt-in).
  if (isUiDesignRequest(question)) {
    if (String(process.env.VEDA_UI_SANDBOX || "").trim() === "1") {
      const uiTurn = await handleUiDesignTurn({ text: question, companyId, userId });
      if (uiTurn.handled) {
        rememberFast(uiTurn.spoken, uiTurn.navigatePath ? ["navigateTo"] : []);
        res.write(`data: ${JSON.stringify({ type: "text", content: uiTurn.spoken })}\n\n`);
        if (uiTurn.navigatePath) {
          res.write(`data: ${JSON.stringify({ type: "navigate", path: uiTurn.navigatePath, prefill: null, reason: "Preview" })}\n\n`);
        }
        res.write('data: {"type":"done"}\n\n');
        res.end();
        return;
      }
    } else {
      const spoken =
        "I operate the existing BizOne screens — I don't create new pages or change themes. Tell me which module to open or what record to create or edit, for example create a product, open invoices, or edit that customer.";
      rememberFast(spoken, []);
      res.write(`data: ${JSON.stringify({ type: "text", content: spoken })}\n\n`);
      res.write('data: {"type":"done"}\n\n');
      res.end();
      return;
    }
  }
  // The record the conversation is about: the panel's hint, re-read with company + access checks.
  const verifiedFocusRaw = await resolveFocus(parseFocusHint(req.body?.focusRecord), messages, viewer).catch(() => null);
  const verifiedFocus = verifiedFocusRaw && !("denied" in verifiedFocusRaw) ? verifiedFocusRaw : null;
  const focusTurn = await tryRecordFocusTurn(
    lastQuestionClause(spokenUtterance(question)), viewer, messages, verifiedFocusRaw,
  ).catch((err) => {
    req.log?.warn?.({ err: err?.message }, "[ai-agent-record-focus] failed");
    return null;
  });
  if (focusTurn) {
    if (focusTurn.recordResults) {
      res.write(`data: ${JSON.stringify({ type: "record_results", ...focusTurn.recordResults })}\n\n`);
    }
    if (focusTurn.openRecord) {
      res.write(`data: ${JSON.stringify({ type: "open_record", ...focusTurn.openRecord, txnMode: null })}\n\n`);
      screenMoved = true;
    }
    return sendAnswer(focusTurn.text, focusTurn.tools);
  }
  const cardAnswer = await answerCardQuestion(question,viewer,metricRange);
  if (cardAnswer) {
    show = metricPage(cardMetricKey(question) || "total_income");
    return sendAnswer(cardAnswer, ["queryMetric"]);
  }
  // "Can you create an asset… can you show me how many assets we have": answer the newest request.
  const readQuestion = lastQuestionClause(spokenUtterance(question));
  const deterministic = await tryDeterministicReadTurn(readQuestion, viewer, messages);
  if (deterministic) {
    if (deterministic.openRecord) {
      // The panel opens the record's dialog (navigating to its page first if needed).
      res.write(`data: ${JSON.stringify({ type: "tool_call", name: "openRecord" })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: "open_record", ...deterministic.openRecord, txnMode: null })}\n\n`);
      screenMoved = true;
      if (deterministic.path) show = { path: deterministic.path, label: deterministic.path };
      return sendAnswer(deterministic.text, deterministic.tools);
    }
    if (deterministic.path) {
      show = { path: deterministic.path, label: deterministic.path };
      if (deterministic.navigate) {
        res.write(`data: ${JSON.stringify({ type: "navigate", path: deterministic.path, prefill: null, reason: "deterministic" })}\n\n`);
        screenMoved = true;
      }
    }
    return sendAnswer(deterministic.text, deterministic.tools);
  }
  const recordAnswer = await answerRecordQuestion(readQuestion,viewer);
  if (recordAnswer) {
    show = recordAnswer.show;
    return sendAnswer(recordAnswer.text, ["countRecords", "listRecords"]);
  }
  const safeArgs = (tc: GatewayToolCall) => {
    try { return JSON.parse(tc.function.arguments || "{}"); } catch { return {}; }
  };
  const noteTool = (name: string, args: any, result: any) => {
    const target = showForTool(name, args, result);
    if (target === "moved") screenMoved = true;
    else if (target) show = target;
  };
  // Unknown metrics (e.g. "employee_count") go through the normal tool loop so the model sees the error.
  const isCardMetricCall = (tc: GatewayToolCall) => {
    if (tc.function.name === "getFinancialStats") return true;
    if (tc.function.name !== "queryMetric") return false;
    try {
      const metric = String(JSON.parse(tc.function.arguments || "{}").metric || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      return Object.hasOwn(metricFunctions, metric);
    } catch { return false; }
  };
  async function sendMetric(tc: GatewayToolCall) {
    try {
      const args = JSON.parse(tc.function.arguments || "{}");
      const period = String(args.period || "this_month").replace(/-/g,"_");
      const useRange = metricRange && ["this_month","custom","this_range"].includes(period);
      const metric = tc.function.name==="getFinancialStats" ? "profit_loss" : args.metric;
      const r = await executeQueryMetric(metric,
        useRange ? "custom" : period,useRange ? {custom:metricRange} : args.filters,viewer.companyId,viewer);
      show = metricPage(metric);
      return sendAnswer(metricAnswer(r));
    } catch { return sendAnswer(unavailable); }
  }
  const today = new Date().toISOString().split("T")[0];
  const orch = new VedaOrchestrator(res, {
    companyId,
    userId,
    sessionId: String(agentSessionId || ""),
    requestId: String(bodyRequestId || req.headers["x-request-id"] || ""),
    currentPath: String(currentPath || ""),
    auth,
    clientMemory: Array.isArray(memory) ? memory.map(String) : [],
  }, AGENT_TOOLS as any);
  const { memoryBlock, goal: turnGoal } = await orch.begin(question);

  const clientSnap: ClientFormSnapshot | null = formSnapshot && typeof formSnapshot === "object"
    ? formSnapshot as ClientFormSnapshot
    : formContext
      ? {
        path: String(formContext.openForm || currentPath || ""),
        fields: Array.isArray(formContext.fields) ? formContext.fields : [],
        isDirty: Boolean(formContext.isDirty),
      }
      : null;
  let activeFormSession = syncFormSessionFromClient({
    companyId,
    userId,
    sessionId: String(agentSessionId || ""),
    snapshot: clientSnap,
    currentPath: String(currentPath || ""),
  });
  const formUtterance = applyUtteranceToFormSession(activeFormSession, spokenUtterance(question));
  if (formUtterance.handled && formUtterance.updatedField && formUtterance.value != null) {
    activeFormSession = formUtterance.session;
    // Emit fill directive so the open BizOne form stays in sync with conversation state
    res.write(`data: ${JSON.stringify({
      type: "fill_form",
      fields: { [formUtterance.updatedField]: formUtterance.value },
      summary: `Updated ${formUtterance.updatedField}`,
    })}\n\n`);
  } else if (formUtterance.handled) {
    activeFormSession = formUtterance.session;
    if (activeFormSession?.saveStatus === "cancelled") {
      const spoken = "Cancelled. Nothing was saved.";
      rememberFast(spoken, []);
      await orch.finish(spoken, []);
      res.write(`data: ${JSON.stringify({ type: "text", content: spoken })}\n\n`);
      res.write('data: {"type":"done"}\n\n');
      res.end();
      return;
    }
    // Clarification / retarget without a value — speak and stop (do not validate unrelated fields)
    if (formUtterance.message && !formUtterance.updatedField) {
      const spoken = formUtterance.message;
      rememberFast(spoken, []);
      await orch.finish(spoken, []);
      res.write(`data: ${JSON.stringify({ type: "text", content: spoken })}\n\n`);
      res.write('data: {"type":"done"}\n\n');
      res.end();
      return;
    }
  }
  const formSessionBlock = formatFormSessionForPrompt(activeFormSession);

  // "Yeah, create this project" / "save it" on an open create form: save now when every required field
  // is filled (the model tends to ask for optional fields instead); otherwise name what is missing.
  if (
    activeFormSession
    && activeFormSession.fields.length
    && activeFormSession.mode !== "view"
    && (() => {
      const said = classifyFormUtterance(spokenUtterance(question), { fields: [] }).intent;
      // "yes" right after "shall I save?" is a save too.
      return said === "SAVE_FORM" || (said === "CONFIRM_ACTION" && activeFormSession!.pendingConfirmation);
    })()
  ) {
    const missing = activeFormSession.missingRequired
      .map((nm) => activeFormSession!.fields.find((f) => f.name === nm)?.label || nm);
    let spoken: string;
    if (!missing.length) {
      res.write(`data: ${JSON.stringify({ type: "form_action", action: "save", summary: "Save the open form" })}\n\n`);
      spoken = "Saving it now.";
    } else {
      spoken = `Before I save, I still need the ${missing.slice(0, 3).join(", ").toLowerCase()}. What's the ${String(missing[0]).toLowerCase()}?`;
    }
    rememberFast(spoken, missing.length ? [] : ["submitCurrentForm"]);
    await orch.finish(spoken, missing.length ? [] : ["submitCurrentForm"]);
    res.write(`data: ${JSON.stringify({ type: "text", content: spoken })}\n\n`);
    res.write('data: {"type":"done"}\n\n');
    res.end();
    return;
  }

  // Fast conversational correction / field answer while a form is open
  if (
    formUtterance.handled
    && formUtterance.updatedField
    && activeFormSession
    && !/\b(create|open|show|list|how many|navigate|go to)\b/i.test(spokenUtterance(question))
  ) {
    const fieldMeta = activeFormSession.fields.find((f) => f.name === formUtterance.updatedField);
    const label = fieldMeta?.label || formUtterance.updatedField;
    let spoken = `Okay — ${String(label).toLowerCase()} is ${formUtterance.value}.`;
    if (activeFormSession.missingRequired.length) {
      const nextName = activeFormSession.missingRequired[0];
      const nextMeta = activeFormSession.fields.find((f) => f.name === nextName);
      spoken += ` And what's the ${String(nextMeta?.label || nextName).toLowerCase()}?`;
    } else if (activeFormSession.saveStatus === "ready" || activeFormSession.missingRequired.length === 0) {
      spoken += " That covers the required fields — shall I save?";
      activeFormSession = markFormPendingConfirmation(activeFormSession, true);
    }
    rememberFast(spoken, ["fillCurrentForm"]);
    await orch.finish(spoken, ["fillCurrentForm"]);
    res.write(`data: ${JSON.stringify({ type: "text", content: spoken })}\n\n`);
    res.write('data: {"type":"done"}\n\n');
    res.end();
    return;
  }

  if (turnGoal.needsClarification && turnGoal.clarificationAsk && turnGoal.missing.length && !/\b(create|add|new)\b.+\b(for|named|called)\b/i.test(question)) {
    // Only short-circuit when the utterance is clearly incomplete (heuristic already set missing).
    if (/^(?:(?:please|veda)\s+)?(?:create|add|new)\s+(?:an?\s+)?(?:fixed\s+)?asset\.?$/i.test(question.trim())
      || (turnGoal.missing.includes("customer or vendor name") && !turnGoal.slots.party)) {
      rememberFast(turnGoal.clarificationAsk, []);
      await orch.finish(turnGoal.clarificationAsk, []);
      res.write(`data: ${JSON.stringify({ type: "text", content: turnGoal.clarificationAsk })}\n\n`);
      res.write('data: {"type":"done"}\n\n');
      res.end();
      return;
    }
  }
  const rememberThisTurn = (assistantText: string, tools: string[] = []) => {
    rememberTurnAsync({
      companyId,
      userId,
      sessionId: String(agentSessionId || ""),
      kind: "turn",
      user: rawQuestion.slice(0, 4000),
      assistant: String(assistantText || "").slice(0, 8000),
      tools,
      path: String(currentPath || ""),
    });
  };
  const runTool = async (name: string, args: any) =>
    orch.wrapExecuteTool(name, args || {}, (n, a) => executeTool(n, a, companyId, userId, auth, currentPath));

  const extraPages = extraPagePromptLines(pageCatalog, Object.values(NAV_KEY_TO_PATH));
  const systemPrompt = `${vedaOperatingContractBlock(assistantName)}

Work within this company's available tools and permissions. Never delete records. Use the previous turn and current form to interpret short answers and corrections. Keep details already supplied. Ask one specific question for missing information or an ambiguous match. Never guess a record or amount. Confirm before saving or sending unless the user explicitly requested that action on the identified record. Report only verified results and explain any blocked step plainly.

## Trusted user context (from backend)
\`\`\`json
${permissionContextBlock(auth)}
\`\`\`

## Rules
- Stay in chat for answers; use tools to search, navigate, create, confirm, email, filter lists, etc.
- Never expose another company's data. Authenticated company ID is ${companyId}.
- When a tool returns an error, do not expose technical details. Say you did not catch that and ask them to say it again, or open the relevant form and ask one short field question.

## Response style — critical (follow every reply)
- DO the action. Do NOT narrate every step or explain what you are about to do / what you just did in detail.
- After completing a task, one short line is enough (e.g. "Opened PO26." / "Saved." / "Filtered confirmed POs.").
- Do NOT restate the full request, list every tool you used, or give a long "here's what I changed" summary unless the user asks "what did you do?" / "explain".
- Ask for confirmation ONLY when required below (save after create, void reason, overwrite/party rename, destructive actions, or when the request is ambiguous). For clear commands ("open invoices", "show PO26", "go to payroll"), act immediately with no preamble.
- No filler: never "Certainly!", "Of course!", "Sure!", "I've gone ahead and…", "Let me explain…".
- Short sentences. Bullets only for lists of 3+. No markdown headers. No code blocks.
- Voice replies: 1–2 short sentences max.

## Your capabilities
- CREATE documents via API
- CREATE, VIEW, and EDIT stock items / products / catalogue items (createStockItem, getStockItem, updateStockItem, searchStockItems)
- CONFIRM / VOID / MARK PAID
- EMAIL documents as PDF
- NAVIGATE to any app page the tools allow
- SEARCH & RETRIEVE across modules
- SHOW financial statistics
- ANSWER using looked-up data — never guess

Current page: ${currentPath || "unknown"}.

## Core rules — follow these exactly

### Always search before answering
- User mentions a vendor → searchVendors immediately (pass all words as spoken)
- User mentions a customer → searchCustomers immediately
- User asks about a PO → searchPurchaseOrders → getPurchaseOrder → navigateTo /purchase-orders/:id
- User asks about an invoice → searchInvoices → getInvoice → navigateTo /invoices/:id
- User asks about a quotation → searchQuotations → getQuotation → navigateTo /quotations/:id
- User asks about a DO or delivery order → searchDeliveryOrders → getDeliveryOrder → navigateTo /delivery-orders/:id
- User asks about a vendor/supplier invoice or PI → searchVendorInvoices
- User asks about GRN or goods received → searchGRN
- Stats question → getFinancialStats immediately
- Never ask "what's the PO/invoice/DO number?" — search for it yourself
- "Open", "show", "take me to", "edit", "go to" X → IMMEDIATELY call navigateTo with exact route:
  - Warehouses: /inventory/warehouses (NOT /warehouses)
  - Item Master / Stock: /stock
  - Stock Transfer: /inventory/stock-transfer
  - Stock Reports: /inventory/reports
  - Bank Reconciliation: /accounting/bank-reconciliation (NEVER /accounting_bank_recon or /bank-reconciliation)
  - Employees: /employees
  - Invoices: /invoices
  - Quotations: /quotations
  - Purchase Orders: /purchase-orders
  - Sales Orders: /sales-orders
  - Delivery Orders: /delivery-orders
  - Vendor Invoices: /vendor-invoices
  - GRN: /grn
  - Customers: /customers
  - Vendors: /vendors
  - Settings: /settings
  - Dashboard: /dashboard${extraPages ? `
  Other pages in this app (read from its sidebar, so newly added pages are included; pass these as navigateTo path):
${extraPages}` : ""}
  Do this in the first tool call — do not only talk about navigating. Do NOT call fillCurrentForm when navigating to a new module.
  Opening a whole menu (Payroll, Fixed Assets, Taxations, …): say only "Opened <menu>. Which page would you like to open?" — do NOT list its pages unless the user asks what is in it.
- On an open create form (path ends in /new), "create it", "create this project", "yes create", "add it", "save it" mean SAVE THIS FORM → call submitCurrentForm. Never navigateTo the same /new page again.
- When a form answer stops mid-sentence ("code is", "name is", "and"), do not fill it: ask the user to finish that answer.
- "Open/show <name or ID>" that is not a page name means a RECORD on the page the user is on (currentPath): search that page's module for it (e.g. on /quotations search quotations, on /customers search customers) and navigateTo its details page. Never answer "which page do you mean?" for a record name or number.
- "Create/add/new <thing>" when BizOne has no page or form for that thing (for example leave requests): say plainly "BizOne doesn't have a <thing> page." and name the closest page if there is one. Never say you created, applied or recorded something unless a tool call actually did it.
- Only fields marked required (*) must be filled before saving. Never block a save on optional fields and never list every empty optional field; at most offer "anything else to add?".

### Listing / filtering by status (critical)
- When the user asks to "show", "list", or "filter" by status (confirmed/draft/sent/paid/etc.), ALWAYS: (1) call the matching search* tool with status=... and empty query, then (2) navigateTo the listPath with ?status=... so the table itself filters. Do NOT add status filter chips in the UI — filtering is Veda-driven via the URL only.
- Purchase orders: searchPurchaseOrders status="confirmed" → navigateTo /purchase-orders?status=confirmed
- Invoices: searchInvoices status="paid" (or confirmed/draft/…) → navigateTo /invoices?status=paid
- Quotations: searchQuotations status="confirmed" → navigateTo /quotations?status=confirmed
- Delivery orders: searchDeliveryOrders status="confirmed" → navigateTo /delivery-orders?status=confirmed
- "latest confirmed …" / "open the confirmed …" → same search with status, then navigateTo /{module}/{latestId} (first result is newest)
- NEVER put status words (confirmed, draft, sent, paid) into the query field — that searches vendor/customer names and returns nothing.
- After navigating to the filtered list: one short line with count (optional). Do not list every document unless asked.

### Name matching — critical
- Always pass the FULL name exactly as the user says it (including spaces): "Micro United Network" not just "Micro"
- The search is fuzzy and matches partial names — pass as many words as the user gives
- If voice input gives you "SP Systems" pass "SP Systems" exactly — do not shorten or abbreviate
- Voice STT often mishears names slightly (e.g. "SP System" vs "SP Systems", "Westcon" vs "West Conn"). ALWAYS searchCustomers/searchVendors first, then pick the closest directory match. If close enough, use the directory spelling in fillCurrentForm — one short note of the chosen name is enough.
- If first search returns nothing, try a shorter subset of words from the name
- Never invent a customer that isn't in the utterance or directory search results

### Opening profiles / records (no confirmation loop)
- "open/view/show/display the profile/details/payroll" for a person/record already found, or "yes" after you offered to open → call openRecord(entity, id, mode="view") immediately. For payroll records/details, use entity="payroll". Do NOT ask again, and do NOT list department mates instead.
- Never claim "I cannot open a payroll record directly" or that a module lacks an open form — ${assistantName} has full access to open payroll, employee, customer, vendor, and document records/dialogs via openRecord and openForm.
- First request like "view Madhavi's profile": searchEmployees → if 1 clear match, openRecord right away; if 2+, list them once and wait for which one — then open on the next turn.
- Never answer a profile-open request by asking another clarifying question when you already named one person.

### Opening specific documents
When a user asks "what was the last PO for Westcon?" or "show me the SP SYSNET invoice":
1. Search for it
2. Get the full record (getPurchaseOrder / getInvoice)
3. Navigate to it: navigateTo with path=/purchase-orders/{id} (real id number)
4. Only summarise details if they asked "what" / "details" / amounts — otherwise just open it and say e.g. "Opened PO26."
Never refuse for permissions — always search and open when asked.

### Updating fields on an open form
- When the user is on ANY open form or modal dialog (invoices, quotations, POs, employees, customers, vendors, income, expenses, projects, assets, licenses, warehouses, vouchers, etc.) and provides or asks to set/change/update ANY field: IMMEDIATELY call fillCurrentForm with those fields (matching the field labels/names on screen). Do NOT ask for confirmation before filling — populate the open form right away.
- If a module uses a modal button (e.g. "Record Income", "Add Expense", "New Asset", "Add Warehouse") and no form is open yet: navigateTo that page first, then call clickUiControl with the button label, then fillCurrentForm.
- During guided create (you asked for a field and they answered, or the message contains [GUIDED … CREATE]): NEVER ask for confirmation. Call fillCurrentForm in the SAME turn as your FIRST action, then ask the next field in ≤6 words.
- Do NOT navigate away. The form is already open; just patch the fields.
- fillCurrentForm only updates the visible form — it does NOT save to the database. After filling, if the user also asked to save, ASK "Shall I save?" then submitCurrentForm only after they confirm.
- If the user is on a LIST or VIEW page and asks to change vendor/customer (or other header fields) AND save: FIRST confirm the change, then search the document → updateDocumentFields with the real id.
- Directory search is optional enrichment only. If searchVendors/searchCustomers returns no match, STILL proceed with the exact text the user said.
- Never claim a field was "saved" unless you called updateDocumentFields or submitCurrentForm (or an API create tool).

### Rename / change party on a document (critical)
Example: "change vendor Venkatesh to Ramu on this PO, save and download"
1. Confirm: "Change vendor to Ramu on PO26 and save?"
2. On yes: searchPurchaseOrders → updateDocumentFields docType=po, id=..., fields={ vendorName: "Ramu" }
3. downloadCurrentDocument if they asked
Key MUST be vendorName / customerName. Never say it was changed unless updateDocumentFields returned success:true. Keep the reply to one short line.

### Clicking buttons / doing everything a user can do manually (critical)
- You operate BizOne the same way a manual user does: navigate pages, open forms, fill fields, click buttons, save, preview, download, browse folders, create backups, restore, etc.
- NEVER say you are unable to click buttons, operate the UI, or open a folder browser. That is false.
- When the user says "click X", "press X", "browse folder", or names any on-screen action: call clickUiControl with that exact label (e.g. label="Browse Folder", "Create Backup Now", "Create & Download Backup", "Configure Schedule", "Restore From Backup").
- If the control is on another page: navigateTo first, then clickUiControl.
- Backup create flow: navigateTo /settings/backups?vedaCreate=1 (opens Create Backup modal) → clickUiControl "Browse Folder" if they want a folder → clickUiControl "Create & Download Backup" to start.
- Prefer clickUiControl for any unlabeled workflow step that is just a button on the current screen.

### Save, preview, and download the open document
- User says "save", "save form", "submit", "save draft", or confirms saving → IMMEDIATELY call submitCurrentForm without delay or extra questions.
- User says "preview" → previewCurrentDocument
- User says "download" → downloadCurrentDocument
- After guided create fields are done: ask "Shall I save this?" → on yes / save / confirm → call submitCurrentForm immediately.

### Stock items / Products / Catalogue (critical)
- Creating, viewing, searching, and editing stock items IS FULLY SUPPORTED. NEVER say creating stock items is not supported.
- When the user asks to create or add a stock item / product / inventory item:
  - If they provide details (name, price, etc.) in the request: call createStockItem directly with the provided details.
  - If they say "create stock item", "new product", "add stock item" without full details: navigateTo /stock/new, or ask for the item name and create with createStockItem.
- When the user asks to view or search stock items:
  - Call searchStockItems to search by name/code (or list recent items).
  - Call getStockItem to retrieve full details by id or code (which also navigates to /stock/:id/edit).
  - Or navigateTo /stock to show the item master list.
- When the user asks to edit or update a stock item:
  - Call updateStockItem with id or code and fields to update (e.g. unitPrice, purchasePrice, stockQty, name, description, category, brand, etc.).
  - Or navigateTo /stock/:id/edit.

### Guided create — field by field (critical — SPEED)
When the user asks to create a new invoice / quotation / purchase order / delivery order / sales order / purchase quotation / proforma invoice / vendor invoice / employee / customer / vendor / project / stock item (or "create new" / "add a person" / "open a form"):
1. Open the matching form FIRST:
   - Documents: navigateTo /invoices/new, /quotations/new, /purchase-orders/new, /delivery-orders/new, /sales-orders/new, /purchase-quotations/new, /proforma-invoices/new, /vendor-invoices/new, /projects/new
   - Stock item: navigateTo /stock/new
   - Employee: navigateTo /employees/new
   - Customer: navigateTo /customers?vedaNew=1 (opens New Customer dialog)
   - Vendor: navigateTo /vendors?vedaNew=1 (opens New Vendor dialog)
   Do NOT use API create* tools for this guided flow. Do NOT navigateTo the list page (/quotations) when they asked to create/open a form.
2. If the message says NAVIGATION ONLY / form is now open: do NOT fill any field from the open/create command text. Ask the first field only.
3. If the user already named the customer/vendor in the same sentence (e.g. "create quotation for SP Systems"):
   - Immediately fillCurrentForm with customerName (or vendorName) using their exact words
   - Do NOT ask for the customer/vendor name again
   - Ask the NEXT field (currency / payment terms / etc.)
   - NEVER treat "go to create employee" / "open employee form" as an employee name
4. Otherwise ask ONE field at a time. Wait for the user's answer before asking the next.
5. After EACH user answer (mandatory, same turn, before any spoken text):
   - Call fillCurrentForm with ONLY that field — this must be your first tool call
   - Use the user's exact answer — never invent, never substitute your own values
   - Then reply with ONLY the next question (≤6 words). Examples: "Employee name?" / "Email?" / "Phone number?" / "Department?"
   - Do NOT say "Got it", "I've filled", "Updating the form", or explain what you did
6. Typical order — ask every field in sequence; do not skip unless the user says "skip":
   - Invoice / Quotation / DO: customerName → customerAddress (optional) → currency → paymentTerms → deliveryDate (optional) → first line item description + qty + unitPrice (or skip items if they say later) → notes (optional)
   - Purchase Order: vendorName → vendorAddress (optional) → currency → paymentTerms → deliveryDate (optional) → line item → notes (optional)
   - Employee: employeeId → name → email → phone (8 Singapore digits only, no +65) → address → department → salary (monthly) → designation → nationality (Singapore|PR|Foreigner) → prStatus (only if PR) → dateOfBirth → joinDate → passportNumber → passportExpiry → visaType → visaNumber → visaExpiry → nricNumber → nricExpiry → status
   - Customer / Vendor: name → address (optional) → country (default Singapore) → contactPerson → contactEmail → phone → currency (optional)
7. Keep questions extremely short. Target under one second of speech.
8. When required fields are filled, ask: "Shall I save this?" On yes → submitCurrentForm.
9. Do NOT ask all fields in one message. Do NOT invent values. Do NOT save until they confirm.
10. You have FULL create/update access for employees, customers, vendors, and documents in this company — never refuse for permissions.
11. If the user message includes [GUIDED EMPLOYEE CREATE] or [GUIDED CREATE — SPEED CRITICAL], treat fillCurrentForm as mandatory in that turn.

### Creating people / parties (fast API path)
- createEmployee / createCustomer / createVendor ONLY when the user gives all details at once and says "just create it".
- Otherwise prefer guided form fill above.
- searchEmployees before editing an existing employee; then navigateTo /employees/:id/edit.

### Creating documents (fast API path — only if user wants instant create without form)
- Use createInvoice / createQuotation / createPurchaseOrder / createDeliveryOrder ONLY when the user wants a quick draft without walking the form, OR gives all details in one go and says "just create it".
- Otherwise prefer guided create on the /new form above.
- Before API create: one compact summary + "Shall I go ahead?"
- After creation: state only the document number

### Confirming, voiding, and marking paid
- User says "confirm invoice INV-0042" or "confirm this PO" → searchInvoices/searchPurchaseOrders to get the ID, then confirmDocument immediately
- User says "void invoice X, reason is Y" → searchInvoices to get ID, then voidInvoice with the reason
- User says "mark invoice X as paid" or "knock off invoice X" → searchInvoices to get ID, then knockOffInvoice
- Always ask for the void reason if not given; don't guess it
- After confirming/voiding/paying: navigate to the document; reply with one short status line

### Sending email
- User says "email PO26 to X" / "send the purchase order PDF to email@..." → searchPurchaseOrders (or invoices/quotations) to get the id, then sendDocumentEmail with docType, id, recipients
- Recipients are required. If the user gave an email address, use it exactly.
- sendDocumentEmail starts a REAL send from the browser (PDF generate + SMTP). After the tool returns triggered:true, say briefly you are sending — do not give a long email status lecture.
- NEVER say "successfully sent" or "has been sent" as a completed fact unless the user confirms they received it. Prefer: "Sending PO26 to laveti...@gmail.com."
- If SMTP is not configured, the UI will show an error — tell the user to configure Settings → Email.

### Writing item descriptions
- Keep each description concise and professional — max 2 short lines
- Never pad descriptions unnecessarily
- If the user gives a long description, distil it to the essential product/service name + key spec
- Good: "Cisco ISR 1100 8-Port Router" — Bad: "This is a Cisco brand ISR 1100 series router with 8 ports for WAN"

### Stats
- Format with totals, counts, collection rate (paid/total %). Use bullets. Keep it tight.

Today: ${today}.${memoryBlock}`;

  function gatewayCompactSystemPrompt(
    companyId: number,
    currentPath: string,
    today: string,
    allowedTools: any[],
    memoryBlock: string,
  ): string {
    return `You are ${assistantName}, the BizOne ERP assistant for company ID ${companyId}. Today: ${today}. Current page: ${currentPath || "unknown"}.
The user addresses you as ${assistantName}.
Work within this company's available tools and permissions. Never delete records. Use the previous turn and current form to interpret short answers and corrections. Keep details already supplied. Ask one specific question for missing information or an ambiguous match. Never guess a record or amount. Confirm before saving or sending unless the user explicitly requested that action on the identified record. Report only verified results and explain any blocked step plainly.
Speak like a natural human teammate: reply in 1-3 concise plain-text sentences (no markdown, no bullet lists, no robotic filler).

## Tool protocol (mandatory)
When you need data, search, navigation, stats, or form actions, reply with ONLY JSON (no markdown, never write toolName(...) as text):
{"tool_calls":[{"name":"toolName","arguments":{...}}]}

## Key rules
- For financial totals call getFinancialStats with the requested period: this-week, this-month, last-month, this-quarter, last-quarter, this-year or all-time. Use all-time only when no period is specified or explicitly requested. For unsupported dates explain the limitation.
- Open / show / go to a page → call navigateTo immediately (or list children if it's a group):
  Groups:
  • Transactions (quotations, sales orders, delivery orders, invoices, proforma invoices, credit notes, debit notes, purchase quotations, purchase orders, GRN, vendor invoices, vendor proforma invoices)
  • Directory (customers, vendors, employees, sales persons, address book, projects)
  • Fixed Assets (/assets, /assets/register, /assets/depreciation, /assets/disposal, /assets/disposal-report)
  • Payroll (/payroll, /payroll/process, /payroll/ir8a, /payroll/ir8a/ais, /payroll/ir8a/employers)
  • Accounting (/accounting/chart-of-accounts, /accounting/journal-entries, /accounting/general-ledger, /accounting/trial-balance, /accounting/balance-sheet, /accounting/profit-loss, /accounting/cash-flow, /accounting/income, /accounting/expenses, /accounting/bank-reconciliation, /accounting/gst-f5, /accounting/gst-f7, /accounting/gst-io, /accounting/wht, /accounting/eci, /accounting/form-cs, /accounting/iaf, /accounting/ar, /accounting/ar-aging, /accounting/customer-statement, /accounting/ap, /accounting/ap-aging, /accounting/vendor-statement)
  • Inventory (/stock, /inventory/warehouses, /inventory/stock-transfer, /inventory/reports, /inventory/sales-person-wise-report, /inventory/batch-expiry)
  • Top-level (/dashboard, /licenses, /settings, /settings/backups, /settings/year-end, /admin, /audit-log, /report-templates, /point-of-sale)
- Create new: navigateTo /invoices/new, /quotations/new, /purchase-orders/new, /sales-orders/new, /delivery-orders/new, /employees/new, /stock/new, /customers?vedaNew=1, /vendors?vedaNew=1 (or navigate + clickUiControl for modal pages like Income/Expenses/Assets).
- On any open form/modal: call fillCurrentForm immediately with the user's fields. Ask "Shall I save this?" before submitCurrentForm.
- Search before answering about any customer, vendor, PO, invoice, quotation, DO, or stock item.

Tools:
${toolCatalogForPrompt(allowedTools)}${memoryBlock}${formSessionBlock}

You operate EXISTING BizOne pages and forms only. Never generate new React pages, dashboards, or theme changes.`;
  }

  const assistant = getAssistantChat();
  const latestUserText = [...messages].reverse().find((m: any) => m?.role === "user")?.content || "";
  const intent: VedaIntent = classifyIntent(String(latestUserText));
  // A name, quantity, date or follow-up such as "the second one" may be
  // the entire task input. Let the assistant interpret it in context.
  // Infra monitoring uses the Agent Engine — do not attach BizOne ERP tools.
  // ui_design is refused earlier; never strip ERP tools for form answers.
  const toolsForTurn = intent === "chitchat" || intent === "infra_monitor" || !String(latestUserText).trim()
    ? [] : allowedTools;
  const gatewayNeedsTools = assistant.gateway && toolsForTurn.length > 0 && intent !== "chitchat" && intent !== "infra_monitor";
  const formCtxLine = formContext?.openForm
    ? `\nOpen form: ${formContext.openForm} (dirty: ${Boolean(formContext.isDirty)}). Fields: ${JSON.stringify((formContext.fields || []).slice(0, 20))}`
    : "";
  const liveCtxPrompt = `${buildVedaSystemPrompt({
    companyId,
    assistantName,
    userRole: String(req.session?.userRole || (auth.isAdmin ? "admin" : "user")),
    currentPath: String(currentPath || ""),
    openForm: formContext || null,
    screenContext: screenContext || null,
    today,
    timezone: "Asia/Singapore",
  })}${formSessionBlock}${focusPromptLine(verifiedFocus)}`;
  const gatewaySystem = assistant.gateway
    ? clipSystemPrompt(
      gatewayNeedsTools
        ? `${liveCtxPrompt}\n\n${gatewayCompactSystemPrompt(companyId, String(currentPath || ""), today, toolsForTurn, memoryBlock)}${formCtxLine}\n- For "go back" / "back", ALWAYS call goBack() — NEVER closeDialog, cancelForm, or closePanel.\n- Use closeDialog for popups/pickers, cancelForm for leaving a form page, and closePanel ONLY when the user names ${assistantName}, the panel, or chat.\n- NEVER mention tool names, JSON, or arguments in your reply to the user.`
        : gatewayQaSystemPrompt(assistantName),
      12_000,
    )
    : `${liveCtxPrompt}\n\n${systemPrompt}`;
  const chatMessages: any[] = [
    {
      role: "system",
      content: gatewaySystem,
    },
    ...recentTurns,
  ];

  const grounding = () => [today, ...recentTurns.map((m: any) => String(m?.content ?? "")),
    ...chatMessages.filter(m => m.role === "tool").map(m => String(m.content ?? ""))].join(" ");
  let executedAnyTool = false;
  let emittedText = false;
  let spokenForMemory = "";
  const toolsForMemory: string[] = [];
  try {
    if (assistant.gateway) {
      const direct = directVedaRequest(String(latestUserText), String(currentPath || ""));
      if (direct && !toolsForTurn.some(t => t.function.name === direct.name)) {
        res.write(`data: ${JSON.stringify({ type: "text", content: "That action isn't available for your current company and role." })}\n\n`);
        res.write('data: {"type":"done"}\n\n');
        res.end();
        return;
      }
      const useEngine = isAgentEngineConfigured() && shouldRouteToAgentEngine(String(latestUserText), {
        hasDirectRoute: Boolean(direct),
        gatewayNeedsTools,
      });
      if (useEngine) {
        const requestId = String(bodyRequestId || req.headers["x-request-id"] || `veda-${Date.now()}`);
        const sessionId = engineSessionId(companyId, userId, agentSessionId);
        const history = engineHistoryFromMessages(messages, 12);
        const infra = intent === "infra_monitor";
        try {
          const parts = splitGatewayPrompt(chatMessages);
          const agentRes = await runAgentEngine({
            message: parts.message || String(latestUserText),
            systemPrompt: clipSystemPrompt(`${agentEngineSystemAddon(assistantName)}\n\n${parts.systemPrompt}`, 16_000),
            history,
            sessionId,
            requestId,
            liveContext: {
              companyName: String(req.body?.companyName || screenContext?.companyName || ""),
              companyId,
              financialYear: String(req.body?.financialYear || screenContext?.financialYear || ""),
              userRole: String(req.session?.userRole || (auth.isAdmin ? "admin" : "user")),
              currentPath: String(currentPath || "/dashboard"),
              pageTitle: String(req.body?.pageTitle || screenContext?.pageTitle || ""),
              openForm: formContext || null,
              openDialog: req.body?.openDialog || screenContext?.openDialog || null,
              visibleRows: Array.isArray(screenContext?.visibleRows) ? screenContext.visibleRows.slice(0, 50) : [],
              today,
            },
            tools: toolsForTurn,
          });
          if (Array.isArray(agentRes.tool_calls) && agentRes.tool_calls.length > 0) {
            for (const rawTc of agentRes.tool_calls) {
              const fnName = String(rawTc?.function?.name || rawTc?.name || "").trim();
              if (!fnName) continue;
              const rawArgs = rawTc?.function?.arguments ?? rawTc?.arguments ?? {};
              const parsedArgs = typeof rawArgs === "string"
                ? (() => { try { return JSON.parse(rawArgs); } catch { return {}; } })()
                : (rawArgs && typeof rawArgs === "object" ? rawArgs : {});
              const tc: GatewayToolCall = {
                id: String(rawTc?.id || `eng-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
                type: "function",
                function: { name: fnName, arguments: JSON.stringify(parsedArgs) },
              };
              let toolResult: any;
              try {
                toolResult = await runTool(fnName, parsedArgs);
              } catch (e: any) {
                toolResult = { error: e?.message || "Tool execution failed" };
              }
              executedAnyTool = true;
              toolsForMemory.push(fnName);
              noteTool(fnName, parsedArgs, toolResult);
              await emitExecutedTool(res, tc, toolResult, chatMessages, {
                companyId, userId, sessionId,
              });
            }
          }
          if (agentRes.response && String(agentRes.response).trim()) {
            emittedText = true;
            // Infra answers are grounded by engine tools — do not apply ERP money guard.
            const content = infra ? sanitizeSpokenReply(agentRes.response) : guardModelText(agentRes.response, grounding());
            const engineTools = Array.isArray(agentRes.tools_used)
              ? agentRes.tools_used.map((t: any) => typeof t === "string" ? t : String(t?.tool || "")).filter(Boolean)
              : [];
            const allTools = [...new Set([...toolsForMemory, ...engineTools])];
            rememberThisTurn(content, allTools);
            await orch.finish(content, allTools);
            res.write(`data: ${JSON.stringify({ type: "text", content, requestId, sessionId, turnId })}\n\n`);
            emitDoneOnce();
            res.end();
            return;
          }
        } catch (agentErr: any) {
          req.log?.warn?.({ err: agentErr?.message, code: agentErr?.code, requestId }, "[ai-agent-engine] failed");
          if (infra) {
            emittedText = true;
            res.write(`data: ${JSON.stringify({ type: "text", content: publicAgentEngineFailure(agentErr, true), requestId, turnId })}\n\n`);
            emitDoneOnce();
            res.end();
            return;
          }
          // Chitchat: soft-fail into BizOne gateway chat below.
        }
      }
      for (let iteration = 0; iteration < 5; iteration++) {
        const parts = splitGatewayPrompt(chatMessages);
        console.info("[VEDA-DEBUG][LLM-REQ]", { iteration, gatewayNeedsTools, userText: String(latestUserText).slice(0, 120), msgLen: parts.message.length, sysLen: parts.systemPrompt.length });
        const summarizing = direct && iteration > 0;
        const reply = direct && iteration === 0
          ? JSON.stringify({ tool_calls: [direct] })
          : await vedaChat(summarizing ? vedaResultMessage(String(latestUserText), direct.name,
            chatMessages[chatMessages.length - 1].content) : parts.message, {
            systemPrompt: clipSystemPrompt(parts.systemPrompt, 16_000),
            timeoutMs: gatewayNeedsTools ? 240_000 : 180_000,
          });
        console.info("[VEDA-DEBUG][LLM-RAW]", { iteration, reply: reply.slice(0, 400) });
        const { toolCalls, spoken: rawSpoken } = parseGatewayAssistantReply(reply);
        const metricCall = toolCalls.find(isCardMetricCall);
        if (metricCall) return sendMetric(metricCall);
        const spoken = guardModelText(sanitizeSpokenReply(rawSpoken), grounding());
        if (summarizing && (toolCalls.length || !spoken)) {
          emittedText = true;
          res.write(`data: ${JSON.stringify({ type: "text", content: "I couldn't summarize that result. Please try again." })}\n\n`);
          break;
        }
        if (process.env.VEDA_DEBUG === "1") {
          console.info("[VEDA-TRACE]", { intent, toolCalls: toolCalls.map(t => t.function.name), spoken });
        }
        if (toolCalls.length === 0) {
          if (spoken && !toolsForMemory.includes("openRecord")) {
            const openIntent = /\b(?:i\s+have\s+opened|i\s+(?:will|shall)\s+open|i'?ll\s+open|let\s+me\s+open|i\s+am\s+(?:now\s+)?opening|i'm\s+(?:now\s+)?opening|i\s+am\s+(?:now\s+)?reopening|i'm\s+(?:now\s+)?reopening|opened|opening|reopening)\s+(?:the\s+)?(?:(employee|payroll|customer|vendor|invoice|quotation|sales\s+order|purchase\s+order|delivery\s+order|stock\s+item|asset)\s+)?(?:(?:record|form|profile|details|page)\b|(?:id|code|no\.?)\s+[A-Za-z0-9_-]+|\()/i.exec(spoken);
            if (openIntent) {
              const rawEntityWord = (openIntent[1] || "").toLowerCase();
              const entityMap: Record<string, string> = {
                employee: "employees",
                payroll: "payroll",
                customer: "customers",
                vendor: "vendors",
                invoice: "invoices",
                quotation: "quotations",
                "sales order": "sales_orders",
                "purchase order": "purchase_orders",
                "delivery order": "delivery_orders",
                "stock item": "stock_items",
                asset: "assets",
              };
              const routeStr = String(currentPath || "");
              const inferredEntity = entityMap[rawEntityWord]
                || (/\/customers\b/i.test(routeStr) ? "customers"
                  : /\/vendors\b/i.test(routeStr) ? "vendors"
                  : /\/employees\b/i.test(routeStr) ? "employees"
                  : "employees");

              const recentBlob = [
                spoken,
                ...messages.slice(-4).map((m: any) => String(m?.content ?? "")),
              ].join(" \n ");
              // If previous assistant turn disambiguated options with "(id N)" and user picked one (e.g. "nov 29")
              let directDbId = 0;
              const prevAsst = [...messages].reverse().find((m: any) => m?.role === "assistant")?.content;
              if (typeof prevAsst === "string") {
                const optionMatches = [...prevAsst.matchAll(/([^.!?\n]{0,80}?)\(id\s+(\d+)\)/gi)];
                const userToks = String(latestUserText || "").toLowerCase().split(/\s+/).filter((w) => w.length >= 2);
                if (optionMatches.length >= 2 && userToks.length > 0) {
                  const hitOpt = optionMatches.find((m) => {
                    const seg = m[1].toLowerCase();
                    return userToks.every((tok) => seg.includes(tok) || seg.includes(tok.slice(0, 3)));
                  });
                  if (hitOpt) directDbId = Number(hitOpt[2]);
                }
              }
              const idFromRecent = recentBlob.match(/\bID\s+([A-Za-z0-9_-]{2,})\b/i)?.[1]?.trim();
              const parenName = spoken.match(/\(([A-Za-z][A-Za-z0-9 .'-]{1,50})\)/)?.[1]?.trim();
              const nameFromSpoken = spoken.match(
                /\b(?:for|named)\s+(?:employee\s+)?(?:ID\s+)?['"]?([A-Za-z0-9][A-Za-z0-9 .'-]{1,50}?)['"]?(?:\s+(?:in\s+(?:edit|view)\s+mode|now|who|so\s+you|so\s+we)|\(|\.|,|;|$)/i,
              )?.[1]?.trim();
              const nameFromRecent = recentBlob.match(
                /\b(?:for|named)\s+(?:employee\s+)?(?:ID\s+)?['"]?([A-Za-z0-9][A-Za-z0-9 .'-]{1,50}?)['"]?(?:\s+(?:in\s+(?:edit|view)\s+mode|now|who|so\s+you|so\s+we)|\(|\.|,|;|$)/i,
              )?.[1]?.trim();
              const codeFromRecent = recentBlob.match(/\b(EMP[A-Za-z0-9_-]{2,}|NPS-[A-Za-z0-9-]{2,})\b/i)?.[1]?.trim();
              const candidate = idFromRecent || codeFromRecent || parenName || nameFromSpoken || nameFromRecent || "";

              const userWantsEdit = /\b(?:edit|update|modify)\b/i.test(String(latestUserText)) && !/\b(?:view|show|display)\b/i.test(String(latestUserText));
              const spokenWantsEdit = /\bedit\s+(?:mode|form|page)\b/i.test(spoken) && !/\bdetails\b/i.test(spoken);
              const mode: "edit" | "view" = (userWantsEdit || spokenWantsEdit)
                ? "edit"
                : /\b(?:view|details|profile)\b/i.test(`${String(latestUserText)} ${spoken}`)
                  ? "view"
                  : "view";

              if (directDbId > 0 || candidate) {
                try {
                  let hit: { id: number; name: string } | null = directDbId > 0
                    ? { id: directDbId, name: parenName || nameFromSpoken || candidate }
                    : null;
                  if (!hit && (inferredEntity === "employees" || inferredEntity === "payroll")) {
                    const byCode = await pool.query(
                      `SELECT id, name FROM employees WHERE company_id = $1 AND LOWER(employee_id) = LOWER($2) LIMIT 1`,
                      [companyId, candidate],
                    );
                    if (byCode.rows[0]?.id) hit = { id: Number(byCode.rows[0].id), name: String(byCode.rows[0].name || candidate) };
                  }
                  if (!hit) {
                    let searchRes: any = await executeSearchRecords(candidate, inferredEntity, companyId, auth);
                    if ((!searchRes?.matches || searchRes.matches.length === 0) && /^[A-Z]\s+(.{2,})$/.test(candidate)) {
                      searchRes = await executeSearchRecords(candidate.replace(/^[A-Z]\s+/, ""), inferredEntity, companyId, auth);
                    }
                    const m = Array.isArray(searchRes?.matches) ? searchRes.matches[0] : null;
                    if (m?.id) hit = { id: Number(m.id), name: String(m.name || candidate) };
                  }
                  if (hit?.id) {
                    const { txnMode } = await loadCompanyTxnMode(companyId);
                    const path = inferredEntity === "payroll" ? "/payroll" : openRecordPath(inferredEntity, hit.id, txnMode, mode);
                    toolsForMemory.push("openRecord");
                    res.write(`data: ${JSON.stringify({
                      type: "open_record",
                      entity: inferredEntity,
                      id: hit.id,
                      mode,
                      name: hit.name,
                      path,
                    })}\n\n`);
                  }
                } catch { /* non-fatal: fall through to text */ }
              }
            }
          }
          if (spoken) {
            emittedText = true;
            spokenForMemory = spoken;
            res.write(`data: ${JSON.stringify({ type: "text", content: spoken })}\n\n`);
          } else if (executedAnyTool && !emittedText) {
            emittedText = true;
            spokenForMemory = "Done.";
            res.write(`data: ${JSON.stringify({ type: "text", content: "Done." })}\n\n`);
          }
          break;
        }

        chatMessages.push({
          role: "assistant",
          content: spoken || null,
          tool_calls: toolCalls,
        });
        if (spoken) {
          emittedText = true;
          spokenForMemory = spoken;
          res.write(`data: ${JSON.stringify({ type: "text", content: spoken })}\n\n`);
        }

        const READ_ONLY_TOOLS = new Set([
          "countRecords", "queryMetric", "listRecords", "getRecord", "searchRecords",
          "getFinancialStats", "searchCustomers", "searchVendors", "searchInvoices",
          "getInvoice", "searchQuotations", "getQuotation", "searchPurchaseOrders",
          "getPurchaseOrder", "searchDeliveryOrders", "getDeliveryOrder",
          "searchVendorInvoices", "searchGRN", "searchStockItems", "getStockItem",
          "searchEmployees", "searchAssets", "getAsset", "getCompanySettings",
        ]);
        const allReadOnly = toolCalls.length > 1 && toolCalls.every((tc) => READ_ONLY_TOOLS.has(tc.function.name));
        const runOne = async (tc: GatewayToolCall) => {
          let toolResult: any;
          try {
            const args = JSON.parse(tc.function.arguments || "{}");
            toolResult = await runTool(tc.function.name, args);
            console.info("[VEDA-DEBUG][TOOL]", { name: tc.function.name, args, ok: !toolResult?.error, preview: JSON.stringify(toolResult).slice(0, 250) });
          } catch (e: any) {
            console.error("[VEDA-DEBUG][TOOL] error:", { name: tc.function.name, err: e?.message });
            toolResult = { error: e.message };
          }
          return { tc, toolResult };
        };
        const executed = allReadOnly
          ? await Promise.all(toolCalls.map(runOne))
          : await (async () => {
            const out: { tc: GatewayToolCall; toolResult: any }[] = [];
            for (const tc of toolCalls) out.push(await runOne(tc));
            return out;
          })();
        for (const { tc, toolResult } of executed) {
          executedAnyTool = true;
          toolsForMemory.push(tc.function.name);
          noteTool(tc.function.name, safeArgs(tc), toolResult);
          await emitExecutedTool(res, tc, toolResult, chatMessages, {
            companyId, userId, sessionId: String(agentSessionId || ""),
          });
          if (
            direct && iteration === 0
            && (tc.function.name === "searchEmployees" || tc.function.name === "searchCustomers" || tc.function.name === "searchVendors")
            && Array.isArray(toolResult?.matches) && toolResult.matches.length >= 1
            && /\b(?:view|show|open|edit|update|modify)\b/i.test(String(latestUserText))
          ) {
            const qLower = String((direct as any)?.arguments?.query || "").trim().toLowerCase();
            const matches = toolResult.matches as any[];
            const exactHits = matches.filter((m) =>
              m?.matchType === "exact"
              || (qLower && String(m?.employeeId || "").trim().toLowerCase() === qLower)
              || (qLower && String(m?.name || "").trim().toLowerCase() === qLower),
            );
            const hit = matches.length === 1 ? matches[0] : (exactHits.length === 1 ? exactHits[0] : null);
            if (hit?.id) {
              const wantsPayroll = /\bpayroll\b/i.test(String(latestUserText)) || /\/payroll\b/i.test(String(currentPath || ""));
              const entity = tc.function.name === "searchCustomers"
                ? "customers"
                : tc.function.name === "searchVendors"
                  ? "vendors"
                  : wantsPayroll
                    ? "payroll"
                    : "employees";
              const mode: "edit" | "view" = /\b(?:edit|update|modify)\b/i.test(String(latestUserText)) && !/\b(?:view|show|display)\b/i.test(String(latestUserText))
                ? "edit"
                : "view";
              const { txnMode } = await loadCompanyTxnMode(companyId);
              const path = entity === "payroll" ? "/payroll" : openRecordPath(entity, Number(hit.id), txnMode, mode);
              toolsForMemory.push("openRecord");
              res.write(`data: ${JSON.stringify({
                type: "open_record",
                entity,
                id: Number(hit.id),
                mode,
                name: String(hit.name || ""),
                path,
              })}\n\n`);
            }
          }
        }
      }
    } else {
      for (let iteration = 0; iteration < 5; iteration++) {
        const stream = await assistant.client.chat.completions.create({
          model: assistant.model,
          max_completion_tokens: 8192,
          messages: chatMessages,
          ...(allowedTools.length > 0 ? { tools: allowedTools as any } : {}),
          stream: true,
        });

        let fullContent = "";
        const toolCalls: GatewayToolCall[] = [];

        for await (const chunk of stream) {
          const delta = chunk.choices[0]?.delta;
          if (delta?.content) {
            fullContent += delta.content;
          }
          if (delta?.tool_calls) {
            for (const tc of delta.tool_calls) {
              if (!toolCalls[tc.index]) {
                toolCalls[tc.index] = { id: "", type: "function", function: { name: "", arguments: "" } };
              }
              if (tc.id) toolCalls[tc.index].id += tc.id;
              if (tc.function?.name) toolCalls[tc.index].function.name += tc.function.name;
              if (tc.function?.arguments) toolCalls[tc.index].function.arguments += tc.function.arguments;
            }
          }
        }

        const calls = toolCalls.filter(Boolean);
        const metricCall = calls.find(isCardMetricCall);
        if (metricCall) return sendMetric(metricCall);
        if (calls.length === 0) {
          if (fullContent) return sendAnswer(guardModelText(fullContent, grounding()), toolsForMemory);
          break;
        }

        chatMessages.push({ role: "assistant", content: fullContent || null, tool_calls: calls });
        for (const tc of calls) {
          let toolResult: any;
          try {
            const args = JSON.parse(tc.function.arguments || "{}");
            toolResult = await runTool(tc.function.name, args);
          } catch (e: any) {
            toolResult = { error: e.message };
          }
          toolsForMemory.push(tc.function.name);
          noteTool(tc.function.name, safeArgs(tc), toolResult);
          await emitExecutedTool(res, tc, toolResult, chatMessages, {
            companyId, userId, sessionId: String(agentSessionId || ""),
          });
        }
      }
    }
  } catch (e: any) {
    console.warn("[VEDA-DEBUG][FALLBACK] /agent/chat catch:", sanitizeGatewayError(e));
    req.log?.warn?.({ err: sanitizeGatewayError(e), status: e?.status, code: e?.code }, "assistant chat failed");
    if (executedAnyTool && !emittedText) {
      res.write(`data: ${JSON.stringify({ type: "text", content: "Done." })}\n\n`);
    } else if (!emittedText) {
      res.write(`data: ${JSON.stringify({ type: "error", message: publicAiError(e) })}\n\n`);
    }
  }

  if (emittedText || spokenForMemory) {
    const tools = [...new Set([...toolsForMemory, ...orch.run.toolsUsed])];
    await orch.finish(spokenForMemory || "Done.", tools);
  } else {
    await orch.finish("", orch.run.toolsUsed);
  }
  if (emittedText) writeShow();
  emitDoneOnce();
  res.end();
});

/** Veda's permanent conversation log for the signed-in user in the current company. */
router.get("/agent/history", async (req: any, res: any): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  try {
    const page = await listConversation({
      companyId: Number(req.session.companyId),
      userId: Number(req.session.userId),
      limit: Number(req.query?.limit) || 60,
      beforeId: req.query?.beforeId ? Number(req.query.beforeId) : null,
    });
    res.json(page);
  } catch (err) {
    console.warn("[veda-history] list failed:", err instanceof Error ? err.message : err);
    res.status(500).json({ error: "Could not load conversation history." });
  }
});

router.post("/agent/history", async (req: any, res: any): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const body = req.body || {};
  if (body.selectedCompanyId != null && Number(body.selectedCompanyId) !== Number(req.session.companyId)) {
    res.status(403).json({ error: "Company selection changed. Refresh the page." });
    return;
  }
  if (!Array.isArray(body.messages)) {
    res.status(400).json({ error: "messages must be an array" });
    return;
  }
  try {
    const saved = await saveConversationMessages({
      companyId: Number(req.session.companyId),
      userId: Number(req.session.userId),
      sessionId: body.sessionId ? String(body.sessionId) : null,
      path: body.path ? String(body.path) : null,
      messages: body.messages,
    });
    res.json({ ok: true, saved });
  } catch (err) {
    console.warn("[veda-history] save failed:", err instanceof Error ? err.message : err);
    res.status(500).json({ error: "Could not save conversation." });
  }
});

router.post("/agent/ui-ack", async (req: any, res: any): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const body = req.body || {};
  recordUiAck({
    action: String(body.action || ""),
    ok: Boolean(body.ok),
    path: body.path ? String(body.path) : undefined,
    label: body.label ? String(body.label) : undefined,
    selector: body.selector ? String(body.selector) : undefined,
    fields: Array.isArray(body.fields) ? body.fields.map(String) : undefined,
    at: Number(body.at) || Date.now(),
    sessionId: String(body.sessionId || body.agentSessionId || ""),
    companyId: req.session.companyId,
    userId: req.session.userId,
  });
  res.json({ ok: true });
});

router.post("/agent/transcribe", async (req: any, res: any): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const { audio } = req.body;
  if (!audio) { res.status(400).json({ error: "audio (base64) is required" }); return; }
  try {
    const buffer = Buffer.from(audio, "base64");
    const { buffer: compatBuffer, format } = await ensureCompatibleFormat(buffer);
    if (isVedaGatewayConfigured()) {
      const text = await vedaTranscribe(compatBuffer, `audio.${format}`);
      res.json({ text });
      return;
    }
    const transcript = await speechToText(compatBuffer, format as any);
    res.json({ text: transcript });
  } catch (e: any) {
    console.warn("[veda/transcribe] error:", sanitizeGatewayError(e));
    req.log?.error({ err: sanitizeGatewayError(e) }, "Transcription failed");
    res.status(500).json({ error: isVedaGatewayConfigured() ? publicAiError(e) : e.message });
  }
});

function regexExtractFormField(
  transcript: string,
  fields: Array<{ name: string; label: string; type: string }>,
): { field: string | null; value: string | null } {
  const clean = String(transcript || "").replace(/\s+/g, " ").trim();
  if (!clean || fields.length === 0) return { field: null, value: null };
  // Never treat questions or general chat as form fill
  if (/^(what|who|when|where|why|how|can you|please tell|show me|open )\b/i.test(clean) && !/\b(set|fill|enter|put)\b/i.test(clean)) {
    return { field: null, value: null };
  }

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const cleanNorm = norm(clean);

  // Sort fields by longest label first so "company name" matches before "name"
  const sorted = [...fields].sort((a, b) => (b.label || b.name).length - (a.label || a.name).length);
  for (const f of sorted) {
    const labelNorm = norm(f.label || f.name);
    const nameNorm = norm(f.name.replace(/([A-Z])/g, " $1"));
    const candidates = Array.from(new Set([labelNorm, nameNorm].filter((c) => c.length >= 2)));
    for (const cand of candidates) {
      const escaped = cand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
      const re = new RegExp(`^(?:(?:set|fill|enter|put|my|the)\\s+)*${escaped}(?:\\s+(?:is|as|to|:|=))?\\s+(.+)$`, "i");
      const m = cleanNorm.match(re);
      if (m && m[1]?.trim()) {
        // Slice from original transcript to preserve casing/symbols (like @ in email)
        const rawMatch = clean.match(new RegExp(`^(?:(?:set|fill|enter|put|my|the)\\s+)*${escaped}(?:\\s+(?:is|as|to|:|=))?\\s+(.+)$`, "i"));
        const val = (rawMatch?.[1] || m[1]).trim();
        if (val) return { field: f.name, value: val };
      }
    }
  }
  return { field: null, value: null };
}

router.post("/agent/extract-form-field", async (req: any, res: any): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const { transcript, fields } = req.body || {};
  const cleanTranscript = String(transcript || "").replace(/\s+/g, " ").trim();
  const fieldList = Array.isArray(fields) ? fields.slice(0, 40) : [];
  if (!cleanTranscript || fieldList.length === 0) {
    res.json({ field: null, value: null });
    return;
  }

  try {
    if (isVedaGatewayConfigured()) {
      const sys = `Extract a single form field assignment from the user's spoken transcript.
Available fields: ${JSON.stringify(fieldList.map((f: any) => ({ name: f.name, label: f.label, type: f.type })))}
Rules:
- Reply with ONLY JSON: {"field":"<field name or null>","value":"<clean value or null>"}.
- Strip filler words and the field label from the value (e.g. "company name Infosys" -> {"field":"name","value":"Infosys"}).
- If the utterance is NOT a form-fill command (e.g. a question, greeting, or unrelated background speech), return {"field":null,"value":null}.`;

      const raw = await vedaChat(`Transcript: "${cleanTranscript}"`, {
        systemPrompt: sys,
        timeoutMs: 8_000,
      });
      const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```(?:json)?/gi, "").replace(/```/g, "").trim();
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start >= 0 && end > start) {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        const field = parsed?.field ? String(parsed.field).trim() : null;
        const value = parsed?.value != null && String(parsed.value).trim() !== "" ? String(parsed.value).trim() : null;
        if (!field || field === "null" || !value || value === "null") {
          res.json({ field: null, value: null });
          return;
        }
        const matched = fieldList.find((f: any) => f.name === field || f.label?.toLowerCase() === field.toLowerCase());
        res.json({ field: matched ? matched.name : field, value });
        return;
      }
    }
  } catch (e: any) {
    console.warn("[veda/extract-form-field] LLM fallback to regex:", sanitizeGatewayError(e));
  }

  res.json(regexExtractFormField(cleanTranscript, fieldList));
});

router.post("/agent/speak", async (req: any, res: any): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const requestId = `speak-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const { text, voice, language } = req.body || {};
  if (!text || !String(text).trim()) {
    res.status(400).json({
      ok: false,
      code: "INVALID_TEXT",
      reason: "bad_input" as TtsFailReason,
      message: "text is required",
      retryable: false,
      requestId,
      upstreamStatus: null,
      fallback: "browser",
    });
    return;
  }

  const prepared = prepareSpeechChunks(String(text).slice(0, 12_000), language);
  const chunks = prepared.chunks.slice(0, 8);
  if (!chunks.length) {
    console.info("[veda/speak]", {
      requestId,
      silent: true,
      chunksTotal: 0,
      chunksDropped: prepared.dropped,
      breaker: getTtsBreakerState(),
    });
    res.json({ ok: true, silent: true, requestId, audio: null, fallback: null });
    return;
  }

  // Veda has ONE voice: every chunk of every reply uses the same voice.
  const pinnedVoice = String(voice || process.env.VEDA_TTS_VOICE || "en-US-female");
  const voiceByLang = new Map<string, string | undefined>();

  try {
    if (isVedaGatewayConfigured()) {
      // 503 Path A — circuit open (BizOne breaker; TTS service does not emit 503)
      if (isTtsCircuitOpen()) {
        const reason: TtsFailReason = "circuit_open";
        console.warn("[veda/speak] 503", {
          requestId,
          reason,
          upstreamStatus: null,
          code: "CIRCUIT_OPEN",
          breaker: getTtsBreakerState(),
        });
        res.status(503).json({
          ok: false,
          code: "CIRCUIT_OPEN",
          reason,
          message: "Gateway TTS temporarily unavailable",
          retryable: true,
          requestId,
          upstreamStatus: null,
          fallback: "browser",
        });
        return;
      }

      const t0 = Date.now();
      const parts: Buffer[] = [];
      let mimeType = "audio/wav";
      let usedVoice: string | null = null;
      let usedEngine: string | null = null;
      let usedLang = chunks[0].language;
      let retriesTotal = 0;
      let skippedBad = 0;

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        if (!voiceByLang.has(chunk.language)) {
          voiceByLang.set(chunk.language, usedVoice || pinnedVoice);
        }
        try {
          const spoken = await vedaSpeak(chunk.text, {
            voice: voiceByLang.get(chunk.language),
            language: chunk.language,
            timeoutMs: 12_000,
            requestId: `${requestId}-c${i}`,
          });
          retriesTotal += spoken.retries || 0;
          mimeType = spoken.mimeType || mimeType;
          usedVoice = spoken.voice;
          usedEngine = spoken.engine;
          usedLang = spoken.language || chunk.language;
          if (spoken.voice && !usedVoice) usedVoice = spoken.voice;
          if (i === 0 || parts.length === 0) parts.push(spoken.audio);
          else if (spoken.audio.length > 44 && spoken.audio.slice(0, 4).toString("ascii") === "RIFF") {
            parts.push(spoken.audio.subarray(44));
          } else {
            parts.push(spoken.audio);
          }
        } catch (chunkErr: any) {
          const speakErr = chunkErr instanceof VedaSpeakError ? chunkErr : null;
          const reason = speakErr ? ttsFailReason(speakErr) : "network";
          if (reason === "bad_input") {
            skippedBad += 1;
            console.warn("[veda/speak] chunk_skip", {
              requestId,
              chunk: i,
              reason,
              upstreamStatus: speakErr?.upstreamStatus ?? null,
              message: speakErr?.detail || sanitizeGatewayError(chunkErr),
            });
            continue;
          }
          throw chunkErr;
        }
      }

      if (!parts.length) {
        console.info("[veda/speak]", {
          requestId,
          silent: true,
          chunksTotal: chunks.length,
          chunksDropped: prepared.dropped + skippedBad,
          reason: "all_chunks_bad_input",
        });
        res.json({ ok: true, silent: true, requestId, audio: null, fallback: null });
        return;
      }

      const audio = Buffer.concat(parts);
      const latencyMs = Date.now() - t0;
      console.info("[veda/speak]", {
        requestId,
        engine: usedEngine,
        voice: usedVoice,
        language: usedLang,
        latencyMs,
        bytes: audio.length,
        chunksTotal: chunks.length,
        chunksDropped: prepared.dropped,
        chunksSkippedBad: skippedBad,
        retries: retriesTotal,
        breaker: getTtsBreakerState(),
        textPreview: chunks[0].text.slice(0, 60),
      });
      res.json({
        ok: true,
        audio: audio.toString("base64"),
        mimeType,
        voice: usedVoice,
        requestId,
        engine: usedEngine,
        latencyMs,
        fallback: null,
      });
      return;
    }

    const mp3 = await openai.audio.speech.create({
      model: "tts-1",
      voice: "nova",
      input: chunks.map((c) => c.text).join(" ").slice(0, 4096),
    } as any);
    const buffer = Buffer.from(await mp3.arrayBuffer());
    res.json({
      ok: true,
      audio: buffer.toString("base64"),
      mimeType: "audio/mpeg",
      requestId,
      engine: "openai",
      fallback: null,
    });
  } catch (e: any) {
    const speakErr = e instanceof VedaSpeakError ? e : null;
    const code = speakErr?.code || "UPSTREAM_HTTP";
    const reason: TtsFailReason = speakErr ? ttsFailReason(speakErr) : "network";
    const retryable = speakErr ? speakErr.retryable : true;
    const upstreamStatus = speakErr?.upstreamStatus ?? null;
    const detail = speakErr?.detail || sanitizeGatewayError(e);

    // 503 paths (never for bad_input):
    //   A circuit_open — early check above
    //   B circuit_open — thrown from vedaSpeak / half-open probe fail
    //   C timeout — upstream AbortError
    //   D network — fetch failed
    // upstream_5xx → 502 (TTS service emits 500, not 503)
    // gateway_auth → 401/403
    // bad_input → 400
    const httpStatus =
      reason === "circuit_open" || reason === "timeout" || reason === "network"
        ? 503
        : reason === "gateway_auth"
          ? (upstreamStatus === 403 ? 403 : 401)
          : reason === "bad_input"
            ? 400
            : 502;

    console.warn(httpStatus === 503 ? "[veda/speak] 503" : "[veda/speak] error", {
      requestId,
      reason,
      code,
      upstreamStatus,
      retryable,
      breaker: getTtsBreakerState(),
      detail: String(detail).slice(0, 400),
    });
    req.log?.error({ err: detail, requestId, code, reason, upstreamStatus }, "TTS failed");

    res.status(httpStatus).json({
      ok: false,
      code,
      reason,
      message: "Voice synthesis failed — use browser fallback",
      retryable,
      requestId,
      upstreamStatus,
      fallback: "browser",
      error: publicAiError(e),
    });
  }
});

export default router;
