import { useState, useRef, useEffect, useCallback } from "react";
import {
  Send, Mic, Volume2, Loader2, Sparkles, ExternalLink,
  Square, BarChart2, Navigation, X, CheckCircle2, Plus, Radio,
  PanelRightClose, Columns, Maximize2, Minimize2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/auth-context";
import { queueVedaFormFill, dispatchVedaFormFill } from "@/hooks/useVedaFormFill";
import { queueVedaFormAction, dispatchVedaFormAction } from "@/hooks/useVedaFormActions";
import { clickUiControl, matchUiClickCommand } from "@/lib/veda-ui-click";
import {
  dispatchOptimisticGuidedFill,
  guidedAnswerHint,
  isGuidedCreatePath,
  sanitizeGuidedAnswer,
  WAKE_WORD,
  WAKE_TOKEN_RE,
  isWakeWordDetected,
} from "@/lib/veda-optimistic-fill";
import {
  applyGuidedEmployeeAnswer,
  createGuidedEmployeeSession,
  currentEmployeeQuestion,
  type GuidedEmployeeSession,
} from "@/lib/veda-guided-employee";
import {
  applyGuidedSalesOrderAnswer,
  applyPickedPartyToGuidedSalesOrder,
  createGuidedSalesOrderSession,
  currentSoQuestion,
  type GuidedSalesOrderSession,
} from "@/lib/veda-guided-sales-order";
import {
  applyGuidedDocumentAnswer,
  applyPickedPartyToGuidedDocument,
  createGuidedDocumentSession,
  currentDocQuestion,
  isGuidedDocumentCreatePath,
  type GuidedDocumentSession,
} from "@/lib/veda-guided-document";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetPurchaseOrderQueryKey,
  getListPurchaseOrdersQueryKey,
  getGetInvoiceQueryKey,
  getListInvoicesQueryKey,
  getGetQuotationQueryKey,
  getListQuotationsQueryKey,
  getGetDeliveryOrderQueryKey,
  getListDeliveryOrdersQueryKey,
} from "@workspace/api-client-react";
import { vedaAutoSendDocumentEmail, type VedaEmailDocType } from "@/lib/veda-send-email";
import { useToast } from "@/hooks/use-toast";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: string[];
  complete?: boolean;
  docRef?: { number: string; path: string };
  navigated?: { path: string; label: string };
  fromVoice?: boolean;
}

// ── Memory ────────────────────────────────────────────────────────────────────
const MEMORY_KEY = "veda_memory_v1";
const MAX_MEMORY = 10;
function loadMemory(): string[] {
  try { return JSON.parse(localStorage.getItem(MEMORY_KEY) || "[]"); } catch { return []; }
}
function saveMemory(e: string[]) { localStorage.setItem(MEMORY_KEY, JSON.stringify(e.slice(-MAX_MEMORY))); }
function appendMemory(fact: string) {
  const m = loadMemory();
  if (!fact.trim() || m.includes(fact)) return;
  saveMemory([...m, fact]);
}

// ── Markdown ──────────────────────────────────────────────────────────────────
function MarkdownText({ text }: { text: string }) {
  if (!text) return null;
  return (
    <div className="space-y-1">
      {text.split("\n").map((line, li) => {
        const isBullet = /^[\s]*[-•*]\s+/.test(line);
        const content = isBullet ? line.replace(/^[\s]*[-•*]\s+/, "") : line;
        const parts: React.ReactNode[] = [];
        let k = 0, last = 0;
        const re = /(\*\*(.+?)\*\*|\*(.+?)\*)/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(content)) !== null) {
          if (m.index > last) parts.push(content.slice(last, m.index));
          parts.push(m[0].startsWith("**")
            ? <strong key={k++} className="font-semibold">{m[2]}</strong>
            : <em key={k++}>{m[3]}</em>);
          last = re.lastIndex;
        }
        if (last < content.length) parts.push(content.slice(last));
        if (!line.trim()) return <div key={li} className="h-1.5" />;
        if (isBullet) return (
          <div key={li} className="flex gap-2 items-baseline">
            <span className="shrink-0 w-1 h-1 rounded-full bg-current opacity-40 mt-[9px]" />
            <span>{parts.length ? parts : content}</span>
          </div>
        );
        return <div key={li}>{parts.length ? parts : line}</div>;
      })}
    </div>
  );
}

// ── Constants ─────────────────────────────────────────────────────────────────
const TOOL_LABELS: Record<string, string> = {
  searchCustomers: "Searching customers",
  searchVendors: "Searching vendors",
  searchQuotations: "Searching quotations",
  getQuotation: "Loading quotation",
  searchStockItems: "Searching catalogue",
  getStockItem: "Loading stock item",
  createStockItem: "Creating stock item",
  updateStockItem: "Updating stock item",
  searchPurchaseOrders: "Searching POs",
  getPurchaseOrder: "Loading PO",
  searchInvoices: "Searching invoices",
  getInvoice: "Loading invoice",
  searchDeliveryOrders: "Searching delivery orders",
  getDeliveryOrder: "Loading delivery order",
  searchVendorInvoices: "Searching vendor invoices",
  searchGRN: "Searching GRN",
  getCompanySettings: "Loading settings",
  getFinancialStats: "Calculating stats",
  fillCurrentForm: "Updating form",
  submitCurrentForm: "Saving form",
  previewCurrentDocument: "Opening preview",
  downloadCurrentDocument: "Downloading PDF",
  updateDocumentFields: "Updating document",
  navigateTo: "Navigating",
  clickUiControl: "Clicking",
  openDirectoryForm: "Opening form",
  searchEmployees: "Searching employees",
  createEmployee: "Creating employee",
  updateEmployee: "Updating employee",
  searchAssets: "Searching assets",
  getAsset: "Loading asset",
  createAsset: "Creating asset",
  updateAsset: "Updating asset",
  createCustomer: "Creating customer",
  updateCustomer: "Updating customer",
  createVendor: "Creating vendor",
  updateVendor: "Updating vendor",
  createInvoice: "Creating invoice",
  createQuotation: "Creating quotation",
  createPurchaseOrder: "Creating purchase order",
  createDeliveryOrder: "Creating delivery order",
  confirmDocument: "Confirming document",
  voidInvoice: "Voiding invoice",
  knockOffInvoice: "Marking invoice paid",
  sendDocumentEmail: "Preparing email",
};

/** Store navigation prefill for supported new-document pages (and legacy invoice key). */
function storeVedaPrefill(prefill: unknown) {
  if (!prefill) return;
  (window as any).__vedaPrefill = prefill;
  // Invoice new page still reads the legacy key — keep both in sync without changing that page.
  (window as any).__ariaPrefill = prefill;
}

/** Let Veda open any module page even if sidebar assignment would block it. */
function unlockVedaModules() {
  (window as any).__vedaModuleUnlock = true;
  try { sessionStorage.setItem("veda_module_unlock", "1"); } catch {}
}
export function isVedaModuleUnlocked(): boolean {
  if (typeof window === "undefined") return false;
  if ((window as any).__vedaModuleUnlock) return true;
  try { return sessionStorage.getItem("veda_module_unlock") === "1"; } catch { return false; }
}

const PATH_ALIASES: Record<string, string> = {
  "/warehouses": "/inventory/warehouses",
  "/warehouse": "/inventory/warehouses",
  "/stock-transfer": "/inventory/stock-transfer",
  "/stock-transfers": "/inventory/stock-transfer",
  "/stock_transfer": "/inventory/stock-transfer",
  "/stock-reports": "/inventory/reports",
  "/stock-report": "/inventory/reports",
  "/inventory-reports": "/inventory/reports",
  "/inventory-report": "/inventory/reports",
  "/inventory_reports": "/inventory/reports",
  "/inventory/stock-reports": "/inventory/reports",
  "/sales-person-wise-report": "/inventory/sales-person-wise-report",
  "/sales-person-report": "/inventory/sales-person-wise-report",
  "/salesperson-report": "/inventory/sales-person-wise-report",
  "/sales_person_wise_report": "/inventory/sales-person-wise-report",
  "/batch-expiry": "/inventory/batch-expiry",
  "/batch_expiry": "/inventory/batch-expiry",
  "/stock_items": "/stock",

  // Bank Reconciliation
  "/bank-reconciliation": "/accounting/bank-reconciliation",
  "/bank-recon": "/accounting/bank-reconciliation",
  "/bank_reconciliation": "/accounting/bank-reconciliation",
  "/bank_recon": "/accounting/bank-reconciliation",
  "/accounting/bank_recon": "/accounting/bank-reconciliation",
  "/accounting/bank-recon": "/accounting/bank-reconciliation",
  "/accounting_bank_recon": "/accounting/bank-reconciliation",
  "/accounting-bank-recon": "/accounting/bank-reconciliation",
  "/accounting_bank_reconciliation": "/accounting/bank-reconciliation",

  // Accounting module aliases
  "/chart-of-accounts": "/accounting/chart-of-accounts",
  "/coa": "/accounting/chart-of-accounts",
  "/accounting_coa": "/accounting/chart-of-accounts",
  "/accounting/coa": "/accounting/chart-of-accounts",
  "/journal-entries": "/accounting/journal-entries",
  "/journal-entry": "/accounting/journal-entries",
  "/accounting_je": "/accounting/journal-entries",
  "/general-ledger": "/accounting/general-ledger",
  "/gl": "/accounting/general-ledger",
  "/accounting_gl": "/accounting/general-ledger",
  "/trial-balance": "/accounting/trial-balance",
  "/tb": "/accounting/trial-balance",
  "/accounting_tb": "/accounting/trial-balance",
  "/balance-sheet": "/accounting/balance-sheet",
  "/bs": "/accounting/balance-sheet",
  "/accounting_bs": "/accounting/balance-sheet",
  "/profit-loss": "/accounting/profit-loss",
  "/profit-and-loss": "/accounting/profit-loss",
  "/pl": "/accounting/profit-loss",
  "/accounting_pl": "/accounting/profit-loss",
  "/cash-flow": "/accounting/cash-flow",
  "/cash-flow-statement": "/accounting/cash-flow",
  "/cf": "/accounting/cash-flow",
  "/accounting_cf": "/accounting/cash-flow",
  "/expenses": "/accounting/expenses",
  "/expense": "/accounting/expenses",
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
  "/withholding-tax": "/accounting/wht",
  "/accounting_wht": "/accounting/wht",
  "/eci": "/accounting/eci",
  "/accounting_eci": "/accounting/eci",
  "/form-cs": "/accounting/form-cs",
  "/form-c-s": "/accounting/form-cs",
  "/accounting_formcs": "/accounting/form-cs",
  "/iaf": "/accounting/iaf",
  "/iras-audit-file": "/accounting/iaf",
  "/accounting_iaf": "/accounting/iaf",
  "/ar": "/accounting/ar",
  "/ar-collections": "/accounting/ar",
  "/ar-aging": "/accounting/ar-aging",
  "/accounting_ar": "/accounting/ar",
  "/accounting_ar_aging": "/accounting/ar-aging",
  "/customer-statement": "/accounting/customer-statement",
  "/accounting_cust_stmt": "/accounting/customer-statement",
  "/ap": "/accounting/ap",
  "/ap-payments": "/accounting/ap",
  "/ap-aging": "/accounting/ap-aging",
  "/accounting_ap": "/accounting/ap",
  "/accounting_ap_aging": "/accounting/ap-aging",
  "/vendor-statement": "/accounting/vendor-statement",
  "/accounting_vendor_stmt": "/accounting/vendor-statement",

  // Documents & System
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
  "/backup": "/settings/backups",
  "/accounting/backups": "/settings/backups",
  "/backups/create": "/settings/backups?vedaCreate=1",
  "/backup/create": "/settings/backups?vedaCreate=1",
  "/create-backup": "/settings/backups?vedaCreate=1",
  "/year-end": "/settings/year-end",
  "/year-end-process": "/settings/year-end",
  "/yearend": "/settings/year-end",
  "/report-designer": "/report-templates",
  "/report-design": "/report-templates",
  "/report_templates": "/report-templates",
  "/pos": "/point-of-sale",
  "/bom": "/bill-of-materials",

  // Payroll & IR8A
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

  // Fixed Assets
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

  // Manpower Supply
  "/timesheets": "/manpower/suppliers/timesheets",
  "/timesheet": "/manpower/suppliers/timesheets",
  "/timesheet-management": "/manpower/suppliers/timesheets",
  "/manpower/timesheets": "/manpower/suppliers/timesheets",
  "/manpower/vendors/timesheets": "/manpower/suppliers/timesheets",
  "/manpower/vendors/quotations": "/manpower/suppliers/quotations",
  "/manpower/vendors/purchase-orders": "/manpower/suppliers/purchase-orders",
  "/manpower/vendors/vendor-invoices": "/manpower/suppliers/vendor-invoices",
};

function normalizeNavPath(path: string): string {
  let p = String(path || "").trim();
  if (!p) return "/dashboard";
  if (!p.startsWith("/")) p = `/${p}`;
  const [pathname, search] = p.split("?");
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (PATH_ALIASES[clean]) {
    const mapped = PATH_ALIASES[clean];
    return search ? `${mapped}?${search}` : mapped;
  }
  const withHyphens = clean.replace(/_/g, "-");
  if (PATH_ALIASES[withHyphens]) {
    const mapped = PATH_ALIASES[withHyphens];
    return search ? `${mapped}?${search}` : mapped;
  }
  return search ? `${clean}?${search}` : clean;
}

type QuickNavResult = { path: string; prefill?: Record<string, string>; spokenParty?: string };

/** True when text is a create/open navigation phrase, not a person/company name. */
function looksLikeCreateOrNavPhrase(text: string): boolean {
  const t = String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!t) return true;
  if (/\b(create|open|show|launch|add|make|go\s*to|goto|navigate|please\s*go|form|page|module)\b/.test(t)) return true;
  if (/\b(new\s+)?(employee|staff|invoice|quotation|quat(?:at)?ion|quote|purchase\s*order|purchase\s*quat(?:at)?ion|delivery\s*order|customer|vendor|asset|fixed\s*asset)\b/.test(t)) return true;
  return false;
}

/** Pull party name from "for Acme" / "named John" — never from "go to create employee". */
function extractPartyFromCommand(command: string): string | null {
  const raw = String(command || "").replace(/\s+/g, " ").trim();
  // Strip navigation "go/navigate/take me to …" so "to" is not treated as a party delimiter
  const t = raw.replace(
    /\b(?:go|goto|navigate|take\s+me|switch|bring\s+(?:me\s+)?(?:up\s+)?)(?:\s+to)?\b/gi,
    " ",
  ).replace(/\s+/g, " ").trim();

  // Prefer explicit "customer/vendor X" or "named/called X"
  const labeled = t.match(
    /\b(?:customer|vendor|supplier|client)\s+(?:name\s+)?(?:is\s+|as\s+)?(.+?)(?:\s+(?:please|now|today)\s*[.!]?\s*$|[.!?]?\s*$)/i,
  );
  const named = t.match(
    /\b(?:named|called)\s+(.+?)(?:\s+(?:please|now|today|thanks|thank\s*you)\s*[.!]?\s*$|[.!?]?\s*$)/i,
  );
  // "for Acme" / "to SP Systems" — safe after stripping "go to …"
  const forTo = t.match(
    /\b(?:for|to|under)\s+(.+?)(?:\s+(?:please|now|today|thanks|thank\s*you)\s*[.!]?\s*$|[.!?]?\s*$)/i,
  );
  const m = labeled || named || forTo;
  if (!m) return null;
  let name = m[1]
    .replace(/\b(a|an|the)\s+(new\s+)?(invoice|quotation|quote|purchase\s*order|delivery\s*order|employee|staff|form)\b/gi, "")
    .replace(/\b(customer|vendor|supplier|client|employee|staff|create|new|open|add|form|page|please|go)\b/gi, "")
    .replace(/[.,!?]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!name) return null;
  if (/^(me|us|myself|yourself|them|him|her|it|a|an|the|new|form|this|that|quotation|invoice|order|employee|staff)$/i.test(name)) return null;
  if (looksLikeCreateOrNavPhrase(name)) return null;
  // Reject tiny STT fragments
  if (name.length < 2) return null;
  if (name.split(/\s+/).length > 6) name = name.split(/\s+/).slice(0, 6).join(" ");
  return name;
}

/** Guided kickoff instructions after the create form is already open. */
function guidedCreateKickoffHint(path: string, partyHint?: string): string {
  const isEmployee = /\/employees\//.test(path);
  const navOnly =
    "NAVIGATION ONLY — do NOT fill any field from the open/create command. Do NOT invent values. Use ONLY later spoken answers.";
  if (isEmployee) {
    // Never prefill employee name from a create/nav utterance (false party hints)
    const safeName =
      partyHint && !looksLikeCreateOrNavPhrase(partyHint) ? partyHint.trim() : null;
    if (safeName) {
      return `${navOnly} User already gave employee name "${safeName}". Immediately fillCurrentForm with name only. Then ask ONLY "Employee ID?" in ≤6 words. After each answer: fill that field, then ask the next. Ask ALL fields one by one: employeeId → name → email → phone → address → department → salary → designation → nationality → prStatus (if PR) → dateOfBirth → joinDate → passportNumber → passportExpiry → visaType → visaNumber → visaExpiry → nricNumber → nricExpiry → status. Never skip. Never invent.`;
    }
    return `${navOnly} Start guided employee create: ask ONLY "Employee ID?" now. After each answer: fillCurrentForm with ONLY that field, then ask the next in ≤6 words. Ask ALL fields one by one: employeeId → name → email → phone → address → department → salary → designation → nationality → prStatus (if PR) → dateOfBirth → joinDate → passportNumber → passportExpiry → visaType → visaNumber → visaExpiry → nricNumber → nricExpiry → status. Never skip. Never invent. Never fill from the open command.`;
  }
  if (partyHint && !looksLikeCreateOrNavPhrase(partyHint)) {
    return `${navOnly} User already named the party as "${partyHint}". FIRST call searchCustomers or searchVendors with that exact text. Then fillCurrentForm with customerName/vendorName using the BEST directory match (or the spoken text if no match). Confirm what you filled, then ask ONLY the next required field. Do NOT ask for the name again.`;
  }
  return `${navOnly} Start guided create: ask ONLY the first field now.`;
}

function matchExplicitFormAction(text: string): "save" | "preview" | "download" | "close" | "browseFolder" | null {
  const t = normalizeVoiceTranscript(String(text || "")).toLowerCase().replace(/\s+/g, " ").trim();
  if (!t) return null;
  const clean = t
    .replace(/^(?:veda|please|kindly|can\s+you|could\s+you|yes|yeah|sure|ok|okay)\s+/i, "")
    .replace(/[.!?]+$/g, "")
    .trim();

  // Close / exit / cancel form commands
  if (
    /^(?:close|exit|leave|dismiss|cancel)(?:\s+(?:the|this|current)?\s*(?:form|dialog|modal|screen|drawer|page|editor|new|window|record|it))?$/i.test(clean) ||
    /^(?:back\s+to\s+list|go\s+back|discard(?:\s+form|\s+changes)?)$/i.test(clean) ||
    clean === "close" || clean === "close form" || clean === "cancel" || clean === "cancel form" || clean === "exit" || clean === "exit form"
  ) {
    return "close";
  }

  if (
    /^(?:save|submit|confirm|store)(?:\s+(?:the|this|as)?\s*(?:form|document|record|draft|changes|details|it|order|sales\s*order|invoice|quotation))?$/i.test(clean) ||
    /^(?:save\s+(?:and|&)\s+preview|save\s+preview|preview\s+(?:and|&)\s+save)$/i.test(clean) ||
    clean === "save" || clean === "submit" || clean === "save now" || clean === "save draft" || clean === "save as draft" || clean === "save it" || clean === "yes save"
  ) {
    return "save";
  }
  if (
    /^(?:preview|show\s+preview)(?:\s+(?:the|this)?\s*(?:form|document|record|draft|pdf|it))?$/i.test(clean) ||
    clean === "preview" || clean === "preview now"
  ) {
    return "preview";
  }
  if (
    /^(?:download|print)(?:\s+(?:the|this)?\s*(?:form|document|record|pdf|invoice|it))?$/i.test(clean) ||
    clean === "download" || clean === "download pdf"
  ) {
    return "download";
  }
  // Backup modal: "click browse folder" / "browse folder" / "select folder"
  if (
    /\b(?:click|press|tap|open|use|hit)\s+(?:the\s+)?browse\s*folder\b/i.test(clean)
    || /\b(?:click|press|tap)\s+(?:on\s+)?(?:the\s+)?(?:browse|folder)\s*button\b/i.test(clean)
    || /^(?:browse\s*folder|select\s*(?:a\s+|the\s+)?folder|choose\s*(?:a\s+|the\s+)?folder|pick\s*(?:a\s+|the\s+)?folder)$/i.test(clean)
    || /\bbrowse\s*folder\b/i.test(clean)
  ) {
    return "browseFolder";
  }
  return null;
}

function closeActiveFormsAndModals(navigate: (path: string) => void, currentPath: string): { closed: boolean; message: string } {
  // 1. Broadcast close action to any active form component
  queueVedaFormAction("close");

  // 2. Dispatch events for custom modals and directory forms
  window.dispatchEvent(new CustomEvent("veda:close-modal"));
  window.dispatchEvent(new CustomEvent("veda:open-directory-form", { detail: { mode: "close" } }));

  // 3. Dispatch Escape key to dismiss any open Radix UI Dialog / Sheet / Popover / Command
  try {
    const escEvent = new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      keyCode: 27,
      which: 27,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(escEvent);
    window.dispatchEvent(escEvent);
  } catch {}

  // 4. Click any open dialog/sheet close button
  try {
    const closeButtons = document.querySelectorAll<HTMLElement>(
      '[role="dialog"] button[aria-label="Close"], [data-state="open"] button[aria-label="Close"], [role="dialog"] button:has(svg.lucide-x)'
    );
    closeButtons.forEach((btn) => {
      try { btn.click(); } catch {}
    });
  } catch {}

  // 5. If on a form route (/module/new or /module/:id/edit or ?vedaNew=1), navigate back to parent list/view
  const cleanPath = (currentPath || "").split("?")[0];
  const editMatch = cleanPath.match(/^\/([a-z0-9-]+)\/(\d+)\/edit$/i);
  const newMatch = cleanPath.match(/^\/([a-z0-9-]+)\/new$/i);
  const isVedaNew = (currentPath || "").includes("vedaNew=1");

  if (editMatch) {
    const moduleName = editMatch[1];
    const id = editMatch[2];
    const parentPath = `/${moduleName}/${id}`;
    navigate(parentPath);
    const label = PATH_LABELS[`/${moduleName}`] || moduleName.replace(/-/g, " ");
    return { closed: true, message: `Closed form, returned to ${label}.` };
  }

  if (newMatch) {
    const moduleName = newMatch[1];
    const parentPath = `/${moduleName}`;
    navigate(parentPath);
    const label = PATH_LABELS[parentPath] || moduleName.replace(/-/g, " ");
    return { closed: true, message: `Closed form, returned to ${label}.` };
  }

  if (isVedaNew) {
    navigate(cleanPath);
    const label = PATH_LABELS[cleanPath] || cleanPath;
    return { closed: true, message: `Closed form, returned to ${label}.` };
  }

  return { closed: true, message: "Form closed." };
}

function matchDocViewEditAction(command: string, currentPath: string): { path: string; label: string } | null {
  const t = normalizeVoiceTranscript(String(command || "")).toLowerCase().replace(/\s+/g, " ").trim();
  const clean = t.replace(/^(?:veda|please|kindly|can\s+you|could\s+you)\s+/i, "").replace(/[.!?]+$/g, "").trim();

  const isEditCmd = /^(?:edit|update|modify|change)(?:\s+(?:this|the|current)?\s*(?:form|document|invoice|quotation|quote|order|purchase\s*order|delivery\s*order|sales\s*order|voucher|project))?$/i.test(clean);
  const isViewCmd = /^(?:view|show|see|open|display)(?:\s+(?:this|the|current)?\s*(?:form|document|invoice|quotation|quote|order|purchase\s*order|delivery\s*order|sales\s*order|voucher|project))?$/i.test(clean);

  const viewMatch = currentPath.match(/^\/(invoices|quotations|sales-orders|purchase-orders|delivery-orders|purchase-quotations|proforma-invoices|vendor-invoices|projects|assets)\/(\d+)$/);
  if (viewMatch && isEditCmd) {
    const [, moduleName, id] = viewMatch;
    return { path: `/${moduleName}/${id}/edit`, label: `Edit ${moduleName.replace(/-/g, " ")}` };
  }

  const editMatch = currentPath.match(/^\/(invoices|quotations|sales-orders|purchase-orders|delivery-orders|purchase-quotations|proforma-invoices|vendor-invoices|projects|assets)\/(\d+)\/edit$/);
  if (editMatch && isViewCmd) {
    const [, moduleName, id] = editMatch;
    return { path: `/${moduleName}/${id}`, label: `View ${moduleName.replace(/-/g, " ")}` };
  }

  return null;
}

/** Instant client-side navigate for clear "go to / open / create …" phrases (no LLM wait). */
function matchQuickNavigate(command: string): (QuickNavResult & { folderReply?: string }) | null {
  const t = normalizeVoiceTranscript(String(command || "")).toLowerCase().replace(/\s+/g, " ").trim();
  if (!t) return null;

  // Sidebar folder / group commands: expand folder & explain submenu items
  if (/^(?:go\s*to|goto|open|show|expand|navigate\s*to|switch\s*to)?\s*(?:the\s+)?fixed\s*(?:assets?|assests?)(?:\s+(?:folder|menu|section))?$/.test(t)) {
    return {
      path: "/assets",
      folderReply:
        "Opened Fixed Assets. Here are the available pages in Fixed Assets: " +
        "1. Add Assets — register new fixed assets. " +
        "2. Asset Register — view and manage all registered assets. " +
        "3. Depreciation Schedule — track monthly and annual asset depreciation. " +
        "4. Asset Disposal — record asset sales or write-offs. " +
        "5. Disposal Report — view disposed asset summaries. " +
        "6. Licenses — manage company licenses. " +
        "Which page would you like to open?",
    };
  }
  if (/^(?:go\s*to|goto|open|show|expand|navigate\s*to|switch\s*to)?\s*(?:the\s+)?(?:directory|director)(?:\s+(?:folder|menu|section))?$/.test(t)) {
    return {
      path: "/customers",
      folderReply:
        "Opened Directory. Here are the available pages in Directory: " +
        "Customers, Vendors, Employees, Sales Persons, Address Book, and Projects. " +
        "Which page would you like to open?",
    };
  }
  if (/^(?:go\s*to|goto|open|show|expand|navigate\s*to|switch\s*to)?\s*(?:the\s+)?payroll(?:\s+(?:folder|menu|section))?$/.test(t)) {
    return {
      path: "/payroll",
      folderReply:
        "Opened Payroll. Here are the available pages in Payroll: " +
        "Payroll Runs, Payroll Config, IR8A, and Employers (IR8A). " +
        "Which page would you like to open?",
    };
  }
  if (/^(?:go\s*to|goto|open|show|expand|navigate\s*to|switch\s*to)?\s*(?:the\s+)?manpower(?:\s+supply)?(?:\s+(?:folder|menu|section))?$/.test(t)) {
    return {
      path: "/manpower/suppliers/timesheets",
      folderReply:
        "Opened Manpower Supply. Here are the available pages in Manpower Supply: " +
        "Time Sheet Management, Manpower Quotations, Manpower Purchase Orders, and Manpower Vendor Invoices. " +
        "Which page would you like to open?",
    };
  }
  if (/^(?:go\s*to|goto|open|show|expand|navigate\s*to|switch\s*to)?\s*(?:the\s+)?transactions?(?:\s+(?:folder|menu|section))?$/.test(t)) {
    return {
      path: "/quotations",
      folderReply:
        "Opened Transactions. Here are the available pages in Transactions: " +
        "Quotations, Sales Orders, Delivery Orders, Tax Invoices, Proforma Invoices, Credit Notes, Debit Notes, Purchase Quotations, Purchase Orders, Goods Receipt Notes, Vendor Invoices, and Vendor Proforma Invoices. " +
        "Which page would you like to open?",
    };
  }
  if (/^(?:go\s*to|goto|open|show|expand|navigate\s*to|switch\s*to)?\s*(?:the\s+)?(?:accounting(?:\s+(?:folder|menu|section))?|main\s+folder)$/.test(t)) {
    return {
      path: "/accounting/chart-of-accounts",
      folderReply:
        "Opened Accounting. Here are the available pages in Accounting: " +
        "Chart of Accounts, Journal Entries, General Ledger, Trial Balance, Balance Sheet, Profit & Loss, Cash Flow, Income, Expenses, GST F5, GST F7, Form C-S, IRAS Audit File, AR Collections, AR Aging, Customer Statement, AP Payments, AP Aging, and Vendor Statement. " +
        "Which page would you like to open?",
    };
  }

  // Search / analytics / specific-record phrases must reach the agent — never short-circuit.
  // Allow "trial balance" / "trail balance" / "balance sheet" page navigation through.
  const isBalanceReportPage = /\b(?:(?:trial|trail)\s*balance|balance\s*sheet)\b/.test(t);
  if (/\b(find|search|look\s*up|latest|last|previous|recent|paid|confirmed|draft|void|revenue|total|amount|how\s+many|what(?:'s|\s+is)|which|when|whose)\b/.test(t)
    || (!isBalanceReportPage && /\bbalance\b/.test(t))) {
    return null;
  }
  if (/\b(inv-|qt-|po-|do-|pi-)\w*\d+/i.test(t)) return null;

  const wantsCreate =
    /\b(create|new|add|make)\b/.test(t)
    || /\b(open|show|launch)\b.+\b(new\s+)?(form|page)\b/.test(t)
    || /\b(open|show)\s+(?:a\s+|the\s+)?new\s+(?:invoice|quotation|quote|purchase\s*order|delivery\s*order|sales\s*order|employee|customer|vendor|stock\s*item|product|license|project|expense|income|journal)\b/.test(t);

  const party = extractPartyFromCommand(normalizeVoiceTranscript(command));

  if (wantsCreate) {
    const openNew = (path: string): QuickNavResult => ({
      path,
      spokenParty: party || undefined,
    });
    if (/\b(stock\s*items?|products?|inventory\s*items?|catalogue\s*items?)\b/.test(t)) return openNew("/stock/new");
    if (/\b(vendor\s*invoices?|supplier\s*invoices?)\b/.test(t)) return openNew("/vendor-invoices/new");
    if (/\bpurchase\s*quat(?:at)?ions?\b|\bpurchase\s*quotations?\b|\bpurchase\s*quotes?\b|\bpq\b/.test(t)) {
      return openNew("/purchase-quotations/new");
    }
    if (/\bproforma\s*invoices?\b|\bpi\b/.test(t)) return openNew("/proforma-invoices/new");
    if (/\binvoices?\b/.test(t)) return openNew("/invoices/new");
    if (/\bquotations?\b|\bquotes?\b|\bquat(?:at)?ions?\b/.test(t)) return openNew("/quotations/new");
    if (/\bpurchase\s*orders?\b|\bpurchase\s*ord(?:er)?s?\b|\bpo\b/.test(t)) return openNew("/purchase-orders/new");
    if (/\bdelivery\s*orders?\b/.test(t)) return openNew("/delivery-orders/new");
    if (/\bsales\s*orders?\b/.test(t)) return openNew("/sales-orders/new");
    if (/\bcredit\s*notes?\b/.test(t)) return openNew("/manpower/customers/credit-notes/new");
    if (/\bdebit\s*notes?\b/.test(t)) return openNew("/debit-notes/new");
    if (/\b(grn|goods\s*received|goods\s*receipt(?:\s*notes?)?)\b/.test(t)) return openNew("/grn/new");
    if (/\bemployees?\b|\bstaff\b|\bperson\b/.test(t)) return openNew("/employees/new");
    if (/\blicenses?\b/.test(t)) return openNew("/licenses/new");
    if (/\bcustomers?\b/.test(t)) return openNew("/customers?vedaNew=1");
    if (/\bvendors?\b|\bsuppliers?\b/.test(t)) return openNew("/vendors?vedaNew=1");
    if (/\bprojects?\b/.test(t)) return openNew("/projects/new");
    if (/\b(?:assets?|assests?|add)\s*register\b/.test(t)) return openNew("/assets/register");
    if (/\b(?:go\s*to|goto|open|show|navigate(?:\s*to)?)\s+add\s+(?:assets?|assests?)\b/.test(t)) return openNew("/assets");
    if (/\b(assets?|assests?|fixed\s*(?:assets?|assests?))\b/.test(t)) return openNew("/assets/new");
    if (/\bexpenses?\b/.test(t)) return openNew("/accounting/expenses/new");
    if (/\bincome\b/.test(t)) return openNew("/accounting/income/new");
    if (/\b(?:time\s*sheets?|timeshh?e?e?ts?)\b/.test(t)) {
      return openNew(/\bcustomers?\b/.test(t) ? "/manpower/customers/timesheets/new" : "/manpower/suppliers/timesheets/new");
    }
    if (/\b(journal\s*entries|journals?)\b/.test(t)) return openNew("/accounting/journal-entries/new");
    if (/\bbackups?\b/.test(t)) return openNew("/settings/backups?vedaCreate=1");
    if (/\bwarehouses?\b/.test(t)) return openNew("/inventory/warehouses");
    if (/\bstock\s*transfers?\b/.test(t)) return openNew("/inventory/stock-transfer");
  }

  // Direct bank reconciliation phrases (e.g. "Om bank reconciliation", "open bank reconciliation", "bank recon")
  if (/\b(?:bank\s*(?:reconciliation|recon|reconcile)|reconcile\s*bank|accounting_bank_recon)\b/.test(t)) {
    return { path: "/accounting/bank-reconciliation" };
  }

  // Plain list / module navigation (no create intent)
  if (t.split(/\s+/).length > 10) return null;

  const wantsNav = /\b(go\s*to|goto|open(?:ing)?|om|ope|op|on|show(?:ing)?|take\s*me|navigate|switch\s*to|bring\s*(me\s*)?up|launch|visit)\b/i.test(t)
    || /\b(page|module|screen|list)\b/.test(t)
    || /^(warehouses?|stock\s*transfers?|stock\s*reports?|inventory\s*reports?|sales\s*person\s*(?:wise\s*)?reports?|batch\s*(?:&|and)?\s*expiry|item\s*master|invoices?|quotations?|quotes?|purchase\s*orders?|delivery\s*orders?|sales\s*orders?|customers?|vendors?|suppliers?|employees?|staff|payroll|ir8a(?:\s*\/\s*ais)?|ais\s*submission|employer'?s?(?:\s*\(?ir8a\)?)?|licenses?|stock|grn|dashboard|home|settings|backups?|year\s*-?\s*end(?:\s*process)?|audit\s*logs?|point\s*of\s*sale|pos|bill\s*of\s*materials|bom|purchase\s*quotations?|proforma\s*invoices?|vendor\s*invoices?|credit\s*notes?|debit\s*notes?|projects?|inventory|catalogue|catalog|add\s*(?:assets?|assests?)|assets?|assests?|fixed\s*(?:assets?|assests?)|(?:assets?|assests?|add)\s*register|depreciation(?:\s*schedule)?|(?:(?:fixed\s*)?(?:assets?|assests?)\s*)?disposals?|(?:(?:assets?|assests?)\s*)?disposal\s*reports?|(?:time\s*sheets?|timeshh?e?e?ts?)(?:\s*management)?|sales\s*(?:persons?|perosns?)|salespeople|sales\s*rep|address\s*book|contacts?|bank\s*(?:reconciliation|recon)|chart\s*of\s*acc(?:ounts?|punts?)|coa|journal\s*(?:entries|entry)|journals?|general\s*ledger|account\s*ledger|ledger|(?:trial|trail)\s*balance|balance\s*sheet|profit\s*(?:and|&)?\s*loss|p\s*(?:and|&)?\s*l|income\s*statement|cash\s*flow|income|expenses?|gst\s*f5|gst\s*f7|gst\s*io|withholding\s*tax|wht|eci|form\s*c-?s|iras\s*audit\s*file|iaf|ar\s*collections?|receivables?|ar\s*aging|customer\s*statements?|ap\s*(?:payments?|paymnets?)|payables?|ap\s*aging|vendor\s*statements?|admin|user\s*management|users?|report\s*(?:templates?|design(?:er)?))$/.test(t);
  if (!wantsNav) return null;

  // "show/open X for Y" without create → let agent search (unless it's clearly a page jump or a module name containing "of")
  const tWithoutModuleOf = t.replace(/\b(?:chart\s+of\s+acc(?:ounts?|punts?)|bill\s+of\s+materials|point\s+of\s+sale)\b/g, "");
  if (/\b(show|open|display|get)\b.+\b(for|of|from|about|with)\b/.test(tWithoutModuleOf) && !/\b(page|list|module|screen|form)\b/.test(t)) {
    return null;
  }

  // Inventory
  if (/\bwarehouses?\b/.test(t)) return { path: "/inventory/warehouses" };
  if (/\bstock\s*transfers?\b/.test(t)) return { path: "/inventory/stock-transfer" };
  if (/\b(stock\s*reports?|inventory\s*reports?)\b/.test(t)) return { path: "/inventory/reports" };
  if (/\bsales\s*person\s*(?:wise\s*)?reports?\b/.test(t)) return { path: "/inventory/sales-person-wise-report" };
  if (/\bbatch\s*(?:&|and)?\s*expiry\b/.test(t)) return { path: "/inventory/batch-expiry" };
  if (/\b(item\s*master|catalogue|catalog)\b/.test(t)) return { path: "/stock" };

  // Bank Reconciliation
  if (/\bbank\s*(?:reconciliation|recon)\b/.test(t)) return { path: "/accounting/bank-reconciliation" };

  // Manpower Supply (Vendors & Customers)
  if (/\b(?:vendors?|suppliers?)\b/.test(t)) {
    if (/\b(?:time\s*sheets?|timeshh?e?e?ts?)\b/.test(t)) return { path: "/manpower/suppliers/timesheets" };
    if (/\bquotations?\b|\bquotes?\b/.test(t)) return { path: "/manpower/suppliers/quotations" };
    if (/\bpurchase\s*orders?\b/.test(t)) return { path: "/manpower/suppliers/purchase-orders" };
    if (/\b(?:vendor\s*)?invoices?\b/.test(t)) return { path: "/manpower/suppliers/vendor-invoices" };
  }
  if (/\bcustomers?\b/.test(t)) {
    if (/\b(?:time\s*sheets?|timeshh?e?e?ts?)\b/.test(t)) return { path: "/manpower/customers/timesheets" };
    if (/\bquotations?\b|\bquotes?\b/.test(t)) return { path: "/manpower/customers/quotations" };
    if (/\bsales\s*orders?\b/.test(t)) return { path: "/manpower/customers/sales-orders" };
    if (/\b(?:tax\s*)?invoices?\b/.test(t)) return { path: "/manpower/customers/tax-invoices" };
  }
  if (/\b(?:time\s*sheets?|timeshh?e?e?ts?)\b/.test(t)) {
    return { path: "/manpower/suppliers/timesheets" };
  }
  if (/\bman\s*power(?:\s*supply)?\b/.test(t)) {
    if (/\bquotations?\b|\bquotes?\b/.test(t)) return { path: "/manpower/suppliers/quotations" };
    if (/\bpurchase\s*orders?\b/.test(t)) return { path: "/manpower/suppliers/purchase-orders" };
    if (/\bvendor\s*invoices?\b/.test(t)) return { path: "/manpower/suppliers/vendor-invoices" };
    if (/\bsales\s*orders?\b/.test(t)) return { path: "/manpower/customers/sales-orders" };
    if (/\btax\s*invoices?\b/.test(t)) return { path: "/manpower/customers/tax-invoices" };
    return { path: "/manpower/suppliers/timesheets" };
  }

  // Documents
  if (/\b(vendor\s*invoices?|supplier\s*invoices?)\b/.test(t)) return { path: "/vendor-invoices" };
  if (/\bpurchase\s*quat(?:at)?ions?\b|\bpurchase\s*quotations?\b|\bpurchase\s*quotes?\b/.test(t)) {
    return { path: "/purchase-quotations" };
  }
  if (/\bproforma\s*invoices?\b|\bpi\b/.test(t)) return { path: "/proforma-invoices" };
  if (/\bpurchase\s*orders?\b/.test(t)) return { path: "/purchase-orders" };
  if (/\bdelivery\s*orders?\b/.test(t)) return { path: "/delivery-orders" };
  if (/\bsales\s*orders?\b/.test(t)) return { path: "/sales-orders" };
  if (/\bcredit\s*notes?\b/.test(t)) return { path: "/manpower/customers/credit-notes" };
  if (/\bdebit\s*notes?\b/.test(t)) return { path: "/debit-notes" };
  if (/\bpoint\s*of\s*sale\b|\bpos\b/.test(t)) return { path: "/point-of-sale" };
  if (/\bbill\s*of\s*materials\b|\bbom\b/.test(t)) return { path: "/bill-of-materials" };
  if (/\b(tax\s*)?invoices?\b/.test(t)) return { path: "/invoices" };
  if (/\bquotations?\b|\bquotes?\b/.test(t)) return { path: "/quotations" };
  if (/\b(grn|goods\s*received|goods\s*receipt(?:\s*notes?)?)\b/.test(t)) return { path: "/grn" };

  // Operations
  if (/\bemployees?\b|\bstaff\b/.test(t)) return { path: "/employees" };
  if (/\bemployer'?s?\b/.test(t)) return { path: "/payroll/ir8a/employers" };
  if (/\bais\s*submission\b/.test(t)) return { path: "/payroll/ir8a/ais" };
  if (/\bir8a\b/.test(t)) return { path: "/payroll/ir8a" };
  if (/\bpayroll\b/.test(t)) return { path: "/payroll" };
  if (/\blicenses?\b/.test(t)) return { path: "/licenses" };
  if (/\b(?:(?:assets?|assests?)\s*)?disposal\s*reports?\b/.test(t)) return { path: "/assets/disposal-report" };
  if (/\b(?:(?:fixed\s*)?(?:assets?|assests?)\s*)?disposals?\b/.test(t)) return { path: "/assets/disposal" };
  if (/\bdepreciation(?:\s*schedule)?\b/.test(t)) return { path: "/assets/depreciation" };
  if (/\b(?:assets?|assests?|add)\s*register\b/.test(t)) return { path: "/assets/register" };
  if (/\b(?:add\s*)?(?:fixed\s*)?(?:assets?|assests?)\b/.test(t)) return { path: "/assets" };

  // Accounting statements (must come before Directory customers/vendors)
  if (/\bcustomer\s*statements?\b/.test(t)) return { path: "/accounting/customer-statement" };
  if (/\bvendor\s*statements?\b/.test(t)) return { path: "/accounting/vendor-statement" };

  // Directory
  if (/\bcustomers?\b/.test(t)) return { path: "/customers" };
  if (/\bvendors?\b|\bsuppliers?\b/.test(t)) return { path: "/vendors" };
  if (/\b(sales\s*(?:persons?|perosns?)|salespeople|sales\s*rep)\b/.test(t)) return { path: "/sales-persons" };
  if (/\b(address\s*book|contacts?)\b/.test(t)) return { path: "/address-book" };

  // Accounting
  if (/\b(chart\s*of\s*acc(?:ounts?|punts?)|coa)\b/.test(t)) return { path: "/accounting/chart-of-accounts" };
  if (/\b(journal\s*(?:entries|entry)|journals?)\b/.test(t)) return { path: "/accounting/journal-entries" };
  if (/\b((?:general|account)\s*ledger|ledger)\b/.test(t)) return { path: "/accounting/general-ledger" };
  if (/\b(?:trial|trail)\s*balance\b/.test(t)) return { path: "/accounting/trial-balance" };
  if (/\bbalance\s*sheet\b/.test(t)) return { path: "/accounting/balance-sheet" };
  if (/\b(profit\s*(?:and|&)\s*loss|p\s*(?:and|&)?\s*l|income\s*statement)\b/.test(t)) return { path: "/accounting/profit-loss" };
  if (/\bcash\s*flow\b/.test(t)) return { path: "/accounting/cash-flow" };
  if (/\bincome\b/.test(t)) return { path: "/accounting/income" };
  if (/\bexpenses?\b/.test(t)) return { path: "/accounting/expenses" };
  if (/\bgst\s*f5\b/.test(t)) return { path: "/accounting/gst-f5" };
  if (/\bgst\s*f7\b/.test(t)) return { path: "/accounting/gst-f7" };
  if (/\bgst\s*io\b/.test(t)) return null;
  if (/\b(withholding\s*tax|wht)\b/.test(t)) return null;
  if (/\beci\b/.test(t)) return null;
  if (/\bform\s*c-?s\b/.test(t)) return { path: "/accounting/form-cs" };
  if (/\b(iras\s*audit\s*file|iaf)\b/.test(t)) return { path: "/accounting/iaf" };
  if (/\b(ar\s*collections?|receivables?)\b/.test(t)) return { path: "/accounting/ar" };
  if (/\bar\s*aging\b/.test(t)) return { path: "/accounting/ar-aging" };
  if (/\bcustomer\s*statements?\b/.test(t)) return { path: "/accounting/customer-statement" };
  if (/\b(ap\s*(?:payments?|paymnets?)|payables?)\b/.test(t)) return { path: "/accounting/ap" };
  if (/\bap\s*aging\b/.test(t)) return { path: "/accounting/ap-aging" };
  if (/\bvendor\s*statements?\b/.test(t)) return { path: "/accounting/vendor-statement" };

  // System
  if (/\b(user\s*management|users?|admin)\b/.test(t)) return { path: "/admin" };
  if (/\baudit\s*logs?\b/.test(t)) return { path: "/audit-log" };
  if (/\byear\s*-?\s*end(?:\s*process)?\b/.test(t)) return { path: "/settings/year-end" };
  if (/\bsettings?\b/.test(t)) return { path: "/settings" };
  if (/\bbackups?\b/.test(t)) return { path: "/settings/backups" };
  if (/\breport\s*(?:templates?|design(?:er)?)\b/.test(t)) return { path: "/report-templates" };
  if (/\bprojects?\b/.test(t)) return { path: "/projects" };
  if (/\bdashboard\b|\bhome\b/.test(t)) return { path: "/dashboard" };
  if (/\b(stock|inventory)\b/.test(t)) return { path: "/stock" };
  if (/\baccounting\b/.test(t)) return { path: "/accounting/chart-of-accounts" };
  return null;
}

const PATH_LABELS: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/inventory/warehouses": "Warehouses",
  "/warehouses": "Warehouses",
  "/inventory/stock-transfer": "Stock Transfer",
  "/stock-transfer": "Stock Transfer",
  "/inventory/reports": "Stock Reports",
  "/inventory/sales-person-wise-report": "Sales Person Wise Report",
  "/inventory/batch-expiry": "Batch & Expiry",
  "/stock": "Item Master",
  "/stock/new": "New Stock Item",
  "/invoices": "Invoices",
  "/invoices/new": "New Invoice",
  "/quotations": "Quotations",
  "/quotations/new": "New Quotation",
  "/purchase-orders": "Purchase Orders",
  "/purchase-orders/new": "New Purchase Order",
  "/delivery-orders": "Delivery Orders",
  "/delivery-orders/new": "New Delivery Order",
  "/sales-orders": "Sales Orders",
  "/sales-orders/new": "New Sales Order",
  "/purchase-quotations": "Purchase Quotations",
  "/purchase-quotations/new": "New Purchase Quotation",
  "/proforma-invoices": "Proforma Invoices",
  "/proforma-invoices/new": "New Proforma Invoice",
  "/credit-notes": "Credit Notes",
  "/credit-notes/new": "New Credit Note",
  "/manpower/customers/credit-notes": "Manpower Customer — Credit Note",
  "/manpower/customers/credit-notes/new": "New Credit Note",
  "/debit-notes": "Debit Notes",
  "/debit-notes/new": "New Debit Note",
  "/point-of-sale": "Point of Sale",
  "/bill-of-materials": "Bill of Materials",
  "/multi-price-level": "Multi Price Level",
  "/grn": "Goods Receipt Notes",
  "/grn/new": "New Goods Receipt Note",
  "/vendor-invoices": "Vendor Invoices",
  "/vendor-invoices/new": "New Vendor Invoice",
  "/customers": "Customers",
  "/customers?vedaNew=1": "New Customer",
  "/vendors": "Vendors",
  "/vendors?vedaNew=1": "New Vendor",
  "/sales-persons": "Sales Persons",
  "/address-book": "Address Book",
  "/assets": "Fixed Assets",
  "/assets/new": "New Asset",
  "/assets/register": "Asset Register",
  "/assets/register/new": "Create Asset",
  "/assets/depreciation": "Depreciation Schedule",
  "/assets/disposal": "Asset Disposal",
  "/assets/disposal-report": "Asset Disposal Report",
  "/licenses": "Licenses",
  "/licenses/new": "New License",
  "/employees": "Employees",
  "/employees/new": "New Employee",
  "/payroll": "Payroll",
  "/payroll/ir8a": "IR8A",
  "/payroll/ir8a/ais": "AIS Submission",
  "/payroll/ir8a/employers": "Employer's (IR8A)",
  "/manpower/suppliers/quotations": "Manpower Vendors — Quotation",
  "/manpower/suppliers/purchase-orders": "Manpower Vendors — Purchase Order",
  "/manpower/suppliers/timesheets": "Manpower Vendors — Time Sheet Management",
  "/manpower/suppliers/timesheets/new": "New Vendor Timesheet",
  "/manpower/suppliers/vendor-invoices": "Manpower Vendors — Vendor Invoice",
  "/manpower/customers/quotations": "Manpower Customer — Quotation",
  "/manpower/customers/sales-orders": "Manpower Customer — Sales Order",
  "/manpower/customers/timesheets": "Manpower Customer — Time Sheet Management",
  "/manpower/customers/timesheets/new": "New Customer Timesheet",
  "/manpower/customers/tax-invoices": "Manpower Customer — Tax Invoice",
  "/accounting/chart-of-accounts": "Chart of Accounts",
  "/accounting/bank-reconciliation": "Bank Reconciliation",
  "/accounting/journal-entries": "Journal Entries",
  "/accounting/journal-entries/new": "New Journal Entry",
  "/accounting/profit-loss": "Profit & Loss",
  "/accounting/cash-flow": "Cash Flow Statement",
  "/accounting/iaf": "IRAS Audit File",
  "/accounting/gst-f5": "GST F5 Return",
  "/accounting/gst-f7": "GST F7 Amended Return",
  "/accounting/gst-io": "GST IO Listing",
  "/accounting/wht": "Withholding Tax",
  "/accounting/eci": "ECI",
  "/accounting/form-cs": "Form C-S",
  "/accounting/ar": "AR Collections",
  "/accounting/ar-aging": "AR Aging",
  "/accounting/ap": "AP Payments",
  "/accounting/ap-aging": "AP Aging",
  "/accounting/balance-sheet": "Balance Sheet",
  "/accounting/trial-balance": "Trial Balance",
  "/accounting/customer-statement": "Customer Statement",
  "/accounting/vendor-statement": "Vendor Statement",
  "/accounting/general-ledger": "General Ledger",
  "/accounting/expenses": "Expenses",
  "/accounting/expenses/new": "New Expense",
  "/accounting/income": "Income",
  "/accounting/income/new": "New Income",
  "/projects": "Projects",
  "/projects/new": "New Project",
  "/admin": "User Management",
  "/admin/users": "User Management",
  "/audit-log": "Audit Log",
  "/settings": "Settings",
  "/settings/backups": "Backup & Restore",
  "/settings/backups?vedaCreate=1": "Create Backup",
  "/settings/year-end": "Year End Process",
  "/report-templates": "Report Templates",
};

const SUGGESTIONS = [
  { label: "Create new invoice", icon: "📄" },
  { label: "This quarter's revenue", icon: "📊" },
  { label: "Go to Purchase Orders", icon: "🗂️" },
  { label: "Search customers", icon: "🔍" },
  { label: "Convert quotation to invoice", icon: "✨" },
  { label: "Check low stock items", icon: "📦" },
];

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

function applyVedaDocumentCache(
  queryClient: ReturnType<typeof useQueryClient>,
  payload: { docType: string; id: number; document?: any },
) {
  const { docType, id, document } = payload;
  if (!id) return;

  const detailKey =
    docType === "po" ? getGetPurchaseOrderQueryKey(id)
    : docType === "inv" ? getGetInvoiceQueryKey(id)
    : docType === "qt" ? getGetQuotationQueryKey(id)
    : docType === "do" ? getGetDeliveryOrderQueryKey(id)
    : null;
  const listKey =
    docType === "po" ? getListPurchaseOrdersQueryKey()
    : docType === "inv" ? getListInvoicesQueryKey()
    : docType === "qt" ? getListQuotationsQueryKey()
    : docType === "do" ? getListDeliveryOrdersQueryKey()
    : null;

  if (detailKey && document) {
    queryClient.setQueryData(detailKey, (old: any) => old ? { ...old, ...document } : document);
  }
  if (detailKey) {
    void queryClient.invalidateQueries({ queryKey: detailKey });
  }
  if (listKey) {
    if (document) {
      queryClient.setQueryData(listKey, (old: any) => {
        if (!Array.isArray(old)) return old;
        return old.map((row: any) => (row.id === id ? { ...row, ...document } : row));
      });
    }
    void queryClient.invalidateQueries({ queryKey: listKey });
  }
}

// ── Track user gesture so we know TTS is unblocked ────────────────────────
let _userHasInteracted = false;
if (typeof window !== "undefined") {
  const _markInteracted = () => { _userHasInteracted = true; };
  window.addEventListener("click", _markInteracted, { once: false, capture: true, passive: true });
  window.addEventListener("keydown", _markInteracted, { once: false, capture: true, passive: true });
  window.addEventListener("touchstart", _markInteracted, { once: false, capture: true, passive: true });
}

// ── Browser TTS — voice cache (must load BEFORE first speak call) ─────────
let _cachedVoice: SpeechSynthesisVoice | null = null;

function pickBestVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  // Priority: Indian English (clear, neutral, non-Western accent) →
  //           Google US English (crisp synthesis) → neutral US voices → fallback
  return (
    // Indian English female — Microsoft/Google (Heera = Windows en-IN, Neerja = some Windows)
    voices.find(v => /heera|neerja/i.test(v.name))
    // Google Indian English (Chrome on some platforms)
    || voices.find(v => v.lang === "en-IN" && /google/i.test(v.name))
    // Any en-IN local voice
    || voices.find(v => v.lang === "en-IN" && v.localService)
    // Google US English (very clean synthesis, available in Chrome)
    || voices.find(v => /google us english/i.test(v.name))
    // Clear US female voices (macOS/Windows)
    || voices.find(v => /samantha/i.test(v.name))   // macOS — clear US
    || voices.find(v => /zira/i.test(v.name))        // Windows — clear US
    // Any Google English voice (avoid Google UK Female — too accented for this app)
    || voices.find(v => /google/i.test(v.name) && v.lang.startsWith("en")
        && !/uk.*male|uk.*female|australian|ireland/i.test(v.name))
    // Any Google English voice as last resort
    || voices.find(v => /google/i.test(v.name) && v.lang.startsWith("en"))
    // Any en-US local voice that isn't a male or joke voice
    || voices.find(v => v.lang === "en-US" && v.localService
        && !/\b(alex|daniel|fred|lee|tom|ralph|albert|bruce|jorge|trinoids|bubbles|zarvox|whisper|bells)\b/i.test(v.name))
    // Widest net fallback
    || voices.find(v => v.lang.startsWith("en") && v.localService
        && !/\b(alex|daniel|fred|lee|tom|ralph|albert|bruce|jorge|trinoids|bubbles|zarvox|whisper|bells)\b/i.test(v.name))
    || null
  );
}

// Eagerly cache voice — runs at module load and again when voices change
function _initVoiceCache() {
  if (!window.speechSynthesis) return;
  const voices = window.speechSynthesis.getVoices();
  if (voices.length > 0) {
    _cachedVoice = null; // reset before re-picking so priority changes take effect
    _cachedVoice = pickBestVoice(voices);
  }
}
if (typeof window !== "undefined" && window.speechSynthesis) {
  _cachedVoice = null; // always start fresh (ensures code change takes effect on reload)
  window.speechSynthesis.addEventListener("voiceschanged", _initVoiceCache);
  _initVoiceCache();
}

/** Instant sensory audio chime (<1ms latency) using Web Audio API when wake word is detected. */
function playWakeChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    const now = ctx.currentTime;

    // First tone (warm ascending chime: D5 ~ 587Hz)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(587.33, now);
    gain1.gain.setValueAtTime(0.14, now);
    gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.12);

    // Second tone (higher crisp chime: A5 ~ 880Hz)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(880, now + 0.07);
    gain2.gain.setValueAtTime(0.18, now + 0.07);
    gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.07);
    osc2.stop(now + 0.28);

    setTimeout(() => {
      try { void ctx.close(); } catch {}
    }, 350);
  } catch {}
}

let _browserTtsResolve: (() => void) | null = null;
let _browserTtsTimeout: ReturnType<typeof setTimeout> | null = null;
let _isSpeakingTts = false;
let _lastTtsSpokenText = "";
let _ttsFinishedTimestamp = 0;

function stripTtsEcho(transcript: string, lastSpoken: string): string {
  if (!transcript) return "";
  if (!lastSpoken) return transcript.trim();

  // If TTS finished more than 6 seconds ago, don't strip
  if (_ttsFinishedTimestamp > 0 && Date.now() - _ttsFinishedTimestamp > 6000) {
    return transcript.trim();
  }

  const cleanT = transcript.trim();
  const cleanSpoken = lastSpoken.trim().toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ");
  if (!cleanSpoken) return cleanT;

  const spokenWords = cleanSpoken.split(" ").filter(w => w.length > 1);
  if (spokenWords.length === 0) return cleanT;

  const lowerT = cleanT.toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();

  // 1. Exact or near-exact match -> completely echo
  if (lowerT === cleanSpoken) return "";

  // 2. All words in transcript are a subset of the spoken words -> completely echo
  const tWords = lowerT.split(" ").filter(Boolean);
  if (tWords.length > 0 && tWords.every(w => cleanSpoken.includes(w))) {
    return "";
  }

  // 3. Transcript starts with spoken phrase or significant part of it
  // e.g. spoken: "opening sales persons", transcript: "opening sales person open vendor"
  const pattern = spokenWords
    .map(w => w.replace(/s$/, "s?").replace(/ing$/, "(?:ing)?"))
    .join("\\s+");
  try {
    const rx = new RegExp(`^\\s*${pattern}\\s*`, "i");
    if (rx.test(cleanT)) {
      const rest = cleanT.replace(rx, "").trim();
      return rest;
    }
  } catch {}

  // 4. Try matching first 2+ words of spoken phrase at the start of transcript
  if (spokenWords.length >= 2) {
    const firstTwo = spokenWords.slice(0, 2).map(w => w.replace(/s$/, "s?").replace(/ing$/, "(?:ing)?")).join("\\s+");
    try {
      const rx2 = new RegExp(`^\\s*${firstTwo}\\s*`, "i");
      if (rx2.test(cleanT)) {
        const rest = cleanT.replace(rx2, "").trim();
        const lowerRest = rest.toLowerCase().replace(/[^\w\s]/g, " ").trim();
        if (spokenWords.slice(2).join(" ").includes(lowerRest)) return "";
        return rest;
      }
    } catch {}
  }

  return cleanT;
}

function speakBrowser(text: string, opts?: { rate?: number; deferMs?: number }): Promise<void> {
  return new Promise((resolve) => {
    if (!window.speechSynthesis) { resolve(); return; }

    // Clear any prior pending promise and utterance
    if (_browserTtsTimeout) { clearTimeout(_browserTtsTimeout); _browserTtsTimeout = null; }
    window.speechSynthesis.cancel();
    _browserTtsResolve?.();
    _browserTtsResolve = resolve;

    if (window.speechSynthesis.paused) {
      try { window.speechSynthesis.resume(); } catch {}
    }

    const clean = text.replace(/\*\*/g, "").replace(/\*/g, "").replace(/#{1,6}\s/g, "").replace(/`/g, "").replace(/•\s*/g, "").trim();
    if (!clean) { _browserTtsResolve = null; resolve(); return; }

    _isSpeakingTts = true;
    _lastTtsSpokenText = clean;

    const done = () => {
      _isSpeakingTts = false;
      _ttsFinishedTimestamp = Date.now();
      if (_browserTtsTimeout) { clearTimeout(_browserTtsTimeout); _browserTtsTimeout = null; }
      if (_browserTtsResolve === resolve) { _browserTtsResolve = null; resolve(); }
    };

    const rate = opts?.rate ?? 0.95;
    const deferMs = opts?.deferMs ?? 80;
    // Slower rate → longer hard timeout so speech isn't cut off early
    const estimatedMs = Math.max(2500, Math.round(clean.split(/\s+/).length * (480 / rate) + 1500));
    _browserTtsTimeout = setTimeout(done, estimatedMs);

    // Split into sentence chunks (<= 180 chars) so Chrome speechSynthesis never silently truncates long responses
    const chunks: string[] = [];
    const sentences = clean.split(/(?<=[.!?])\s+|\n+/);
    let current = "";
    for (const s of sentences) {
      const part = s.trim();
      if (!part) continue;
      if (current && (current.length + 1 + part.length) > 180) {
        chunks.push(current);
        current = part;
      } else {
        current = current ? `${current} ${part}` : part;
      }
    }
    if (current) chunks.push(current);
    if (chunks.length === 0) chunks.push(clean);

    setTimeout(() => {
      if (_browserTtsResolve !== resolve) return; // already cancelled by a newer call
      const voice = _cachedVoice ?? pickBestVoice(window.speechSynthesis.getVoices());
      let idx = 0;
      const speakNext = () => {
        if (_browserTtsResolve !== resolve) return;
        if (idx >= chunks.length) {
          done();
          return;
        }
        const utt = new SpeechSynthesisUtterance(chunks[idx++]);
        utt.rate = rate;
        utt.pitch = 1.05;
        utt.volume = 1.0;
        if (voice) utt.voice = voice;
        utt.onend = speakNext;
        utt.onerror = speakNext;
        window.speechSynthesis.speak(utt);
      };
      speakNext();
    }, deferMs);
  });
}

/** Gateway TTS health — skip slow/down LAN synthesizer so voice stays snappy. */
let _gatewayTtsCooldownUntil = 0;
let _gatewayTtsFails = 0;
let _gatewayAudioEl: HTMLAudioElement | null = null;

/**
 * Optional gateway TTS with a hard time budget.
 * Root cause of "chat fast, voice slow": every reply waited on /api/agent/speak
 * (LAN Piper synthesize + base64 round-trip, often 2–15s, or hung when gateway was down).
 */
async function speakGateway(text: string, budgetMs = 1400): Promise<boolean> {
  if (Date.now() < _gatewayTtsCooldownUntil) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), budgetMs);
  try {
    const r = await fetch(`${BASE}/api/agent/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ text }),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error("gateway tts http");
    const data = await r.json().catch(() => ({} as { audio?: string; mimeType?: string }));
    if (!data?.audio) throw new Error("gateway tts empty");
    const mime = data.mimeType || "audio/wav";
    const src = `data:${mime};base64,${data.audio}`;
    await new Promise<void>((resolve, reject) => {
      const audio = new Audio(src);
      _gatewayAudioEl = audio;
      _isSpeakingTts = true;
      audio.onended = () => {
        _isSpeakingTts = false;
        _ttsFinishedTimestamp = Date.now();
        if (_gatewayAudioEl === audio) _gatewayAudioEl = null;
        resolve();
      };
      audio.onerror = () => {
        _isSpeakingTts = false;
        if (_gatewayAudioEl === audio) _gatewayAudioEl = null;
        reject(new Error("gateway audio failed"));
      };
      void audio.play().catch(reject);
    });
    _gatewayTtsFails = 0;
    return true;
  } catch {
    _gatewayTtsFails += 1;
    // After repeated slow/fail, skip gateway TTS for a while (browser TTS is instant).
    if (_gatewayTtsFails >= 1) _gatewayTtsCooldownUntil = Date.now() + 60_000;
    _isSpeakingTts = false;
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Fast wake acknowledgment — browser TTS only (must feel instant). */
async function speakWakeGreeting(text: string): Promise<void> {
  const clean = String(text || "Ready!").trim();
  if (!clean) return;
  _userHasInteracted = true;
  if (typeof window !== "undefined" && window.speechSynthesis?.paused) {
    try { window.speechSynthesis.resume(); } catch {}
  }
  await speakBrowser(clean, { rate: 1.2, deferMs: 0 });
}

/**
 * Speak replies with browser TTS first (local, near-instant).
 * Gateway TTS is only attempted for longer answers when the LAN synth is healthy.
 */
async function speak(text: string): Promise<void> {
  const clean = text.replace(/\*\*/g, "").replace(/\*/g, "").replace(/#{1,6}\s/g, "").replace(/`/g, "").replace(/•\s*/g, "").trim().slice(0, 600);
  if (!clean) return;
  // Short voice turns must not wait on LAN TTS — that was the lag after a fast chat reply.
  if (clean.length <= 160 || Date.now() < _gatewayTtsCooldownUntil) {
    await speakBrowser(clean, { rate: 1.12, deferMs: 0 });
    return;
  }
  if (await speakGateway(clean, 1600)) return;
  await speakBrowser(clean, { rate: 1.12, deferMs: 0 });
}

/** Guided prompts — always local TTS so field questions start immediately. */
async function speakGuidedFast(text: string): Promise<void> {
  const clean = String(text || "").trim().slice(0, 80);
  if (!clean) return;
  await speakBrowser(clean, { rate: 1.08, deferMs: 0 });
}

function cancelSpeech() {
  _isSpeakingTts = false;
  _ttsFinishedTimestamp = Date.now();
  window.speechSynthesis?.cancel();
  _browserTtsResolve?.();
  _browserTtsResolve = null;
  if (_browserTtsTimeout) { clearTimeout(_browserTtsTimeout); _browserTtsTimeout = null; }
  if (_gatewayAudioEl) {
    try { _gatewayAudioEl.pause(); _gatewayAudioEl.src = ""; } catch {}
    _gatewayAudioEl = null;
  }
}

// Chrome allows only ONE SpeechRecognition at a time. All Veda voice paths must
// go through this mutex or wake / listen / barge-in steal the mic from each other.
let _activeSpeechRec: any = null;
function killSpeechMic() {
  const rec = _activeSpeechRec;
  _activeSpeechRec = null;
  if (!rec) return;
  try {
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    rec.abort();
  } catch {}
}
function claimSpeechMic(rec: any) {
  killSpeechMic();
  _activeSpeechRec = rec;
}

function getSpeechLang(): string {
  if (typeof navigator !== "undefined" && navigator.language) return navigator.language;
  return "en-SG";
}

/** Fix common Web Speech mishears for BizOne / Singapore ERP phrases. */
function normalizeVoiceTranscript(raw: string): string {
  let t = String(raw || "").replace(/\s+/g, " ").trim();
  if (!t) return "";

  t = t
    .replace(/\bcotations?\b/gi, (m) => (/s$/i.test(m) ? "quotations" : "quotation"))
    .replace(/\bkotations?\b/gi, (m) => (/s$/i.test(m) ? "quotations" : "quotation"))
    .replace(/\bkotat(ion|ions)\b/gi, (_m, g1) => (g1 === "ions" ? "quotations" : "quotation"))
    .replace(/\bquote\s*a\s*tions?\b/gi, (m) => (/s$/i.test(m) ? "quotations" : "quotation"))
    .replace(/\bquote\s*form\b/gi, "quotation form")
    .replace(/\bopen\s+a\s+quote\b/gi, "open a quotation")
    .replace(/\bcreate\s+a\s+quote\b/gi, "create a quotation")
    .replace(/\bmake\s+a\s+quote\b/gi, "create a quotation")
    .replace(/\bin\s*voices?\b/gi, (m) => (/s$/i.test(m) ? "invoices" : "invoice"))
    .replace(/\bgo\s+to\s+the\b/gi, "go to")
    .replace(/\bplease\s*$/i, "")
    .replace(/\bfor\s+me\s+please\b/gi, "for me");

  return t.replace(/\s+/g, " ").trim();
}

const ERP_SCORE_WORDS = [
  "quotation", "quotations", "quote", "invoice", "invoices", "purchase", "order", "orders",
  "delivery", "customer", "vendor", "supplier", "employee", "create", "open", "form",
  "save", "preview", "download", "veda", "new", "edit", "asset", "assets", "stock", "items",
];

/** Prefer the SpeechRecognition alternative that best matches ERP vocabulary. */
function pickBestSpeechAlternative(result: SpeechRecognitionResult | any): { text: string; conf: number } {
  const alts: Array<{ text: string; conf: number; score: number }> = [];
  const n = result?.length ?? 0;
  for (let j = 0; j < n; j++) {
    const raw = String(result[j]?.transcript || "").trim();
    if (!raw) continue;
    const text = normalizeVoiceTranscript(raw);
    const conf = typeof result[j]?.confidence === "number" ? result[j].confidence : 0;
    const lower = text.toLowerCase();
    let score = conf * 10;
    for (const w of ERP_SCORE_WORDS) {
      if (lower.includes(w)) score += 1.5;
    }
    // Prefer phrases that look like create/open commands
    if (/\b(create|open|new|add|make|go to|show)\b/i.test(text)) score += 2;
    if (/\b(quotation|invoice|purchase order|delivery order|employee|customer|vendor)\b/i.test(text)) score += 2;
    alts.push({ text, conf, score });
  }
  if (!alts.length) return { text: "", conf: 0 };
  alts.sort((a, b) => b.score - a.score || b.conf - a.conf);
  return { text: alts[0].text, conf: alts[0].conf };
}

// Only clear stop intents — do NOT match "thank you" / "done" / "close" (causes false auto-stop)
const HARD_STOP_RE =
  /\b(stop\s+it|stop\s+veda|stop\s+talking|shut\s*up|be\s*quiet|cancel\s+that|never\s*mind|that'?s\s+all|goodbye|good\s*bye)\b/i;
const HARD_STOP_ONLY_RE =
  /^\s*(stop(\s+it)?|bye|goodbye|exit)\s*[.!]?\s*$/i;

function isStopCommand(text: string) {
  const t = String(text || "").trim();
  if (!t) return false;
  return HARD_STOP_ONLY_RE.test(t) || HARD_STOP_RE.test(t);
}

/** Ignore empty / filler / wake-only — never drop real short answers (names, IT, HR, phones). */
function isLikelyNoise(text: string): boolean {
  const t = String(text || "").trim().toLowerCase();
  if (!t) return true;
  if (isStopCommand(t)) return false;
  if (/^(close|cancel|exit|dismiss|save|preview|download)$/i.test(t)) return false;
  // Digits, emails, yes/no, currencies, common form answers are always real
  if (/\d/.test(t) || /@/.test(t)) return false;
  if (/^(yes|yeah|yep|yup|ok|okay|sure|no|nope|nah|skip|later|none|sgd|usd|eur|inr|myr|gbp|active|singapore|foreigner|pr)$/i.test(t)) return false;
  const words = t.split(/\s+/).filter(Boolean);
  // Wake word alone (or repeated) is never a field answer
  if (words.every(w => /^(veda|veeda|vida|vita|veta|veja|beda|vetta|weda|weeder|veeder|vader|feder|vedha|veyda|veida|beeda|bheda|hey)$/i.test(w))) {
    return true;
  }
  // Pure filler tokens only
  if (words.length === 1 && /^(um|uh|ah|oh|hmm|ha|la|na|aa|ee|the|a|an|so|and|then|please|hey|hi)$/i.test(words[0])) return true;
  if (t.replace(/\s+/g, "").length < 2) return true;
  // After stripping wake/filler, nothing left → noise
  if (!sanitizeGuidedAnswer(t)) return true;
  return false;
}

/** Speak fully unless user clearly says stop — do NOT barge-in on room chatter. */
function speakWithHardStopOnly(
  text: string,
  opts?: { signal?: AbortSignal },
): Promise<{ interrupted: boolean; stop?: boolean }> {
  return speakAndMaybeCapture(text, { ...opts, captureAnswer: false }).then(r => ({
    interrupted: r.interrupted,
    stop: r.stop,
  }));
}

/** True when STT likely heard Veda's own question (TTS echo), not a user answer. */
function looksLikeEchoOfQuestion(answer: string, question: string): boolean {
  const a = String(answer || "").toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();
  const q = String(question || "").toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!a || !q) return false;
  if (a === q || a === q.replace(/\s+/g, "")) return true;
  const qCore = q.replace(/\b(please|what|is|the|your|a|an)\b/g, " ").replace(/\s+/g, " ").trim();
  if (qCore && (a === qCore || a.includes(qCore) || qCore.includes(a))) return true;
  const qWords = qCore.split(/\s+/).filter(w => w.length > 1);
  const aWords = new Set(a.split(/\s+/).filter(Boolean));
  if (qWords.length >= 2 && qWords.every(w => aWords.has(w))) return true;
  // Single-word questions like "Email?" — ignore if answer is just that label
  if (qWords.length === 1 && a === qWords[0]) return true;
  return false;
}

/**
 * Speak a short guided question while listening for the user's answer.
 * fast=true: snappy TTS + accept solid interim answers (don't wait for isFinal).
 */
function speakAndMaybeCapture(
  text: string,
  opts?: { signal?: AbortSignal; captureAnswer?: boolean; fast?: boolean },
): Promise<{ interrupted: boolean; stop?: boolean; answer?: string }> {
  return new Promise((resolve) => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    let settled = false;
    let bargeRec: any = null;
    let startRecTimer: ReturnType<typeof setTimeout> | null = null;
    let interimTimer: ReturnType<typeof setTimeout> | null = null;
    let heardFinal = "";
    let lastInterim = "";
    const capture = !!opts?.captureAnswer;
    const fast = !!opts?.fast;
    const question = String(text || "");

    const usableAnswer = (raw: string): string | undefined => {
      const cleaned = sanitizeGuidedAnswer(raw);
      if (!cleaned || isLikelyNoise(cleaned)) return undefined;
      if (looksLikeEchoOfQuestion(cleaned, question)) return undefined;
      return cleaned;
    };

    const finish = (result: { interrupted: boolean; stop?: boolean; answer?: string }) => {
      if (settled) return;
      settled = true;
      if (startRecTimer) clearTimeout(startRecTimer);
      if (interimTimer) clearTimeout(interimTimer);
      if (_activeSpeechRec === bargeRec) _activeSpeechRec = null;
      try {
        if (bargeRec) {
          bargeRec.onresult = null;
          bargeRec.onerror = null;
          bargeRec.onend = null;
          bargeRec.abort();
        }
      } catch {}
      bargeRec = null;
      if (result.stop || result.answer) cancelSpeech();
      resolve(result);
    };

    opts?.signal?.addEventListener("abort", () => finish({ interrupted: false }));

    // Mic ASAP in fast mode so answers aren't lost under TTS
    startRecTimer = setTimeout(() => {
      if (settled || !SR) return;
      try {
        bargeRec = new SR();
        bargeRec.continuous = true;
        bargeRec.interimResults = true;
        bargeRec.lang = getSpeechLang();
        bargeRec.maxAlternatives = 5;
        claimSpeechMic(bargeRec);
        bargeRec.onresult = (evt: any) => {
          if (settled) return;
          let heard = "";
          for (let i = evt.resultIndex; i < evt.results.length; i++) {
            const picked = pickBestSpeechAlternative(evt.results[i]);
            if (!picked.text) continue;
            heard += (heard ? " " : "") + picked.text;
            if (evt.results[i].isFinal) {
              heardFinal = (heardFinal ? `${heardFinal} ${picked.text}` : picked.text).trim();
            } else {
              lastInterim = picked.text.trim();
            }
          }
          heard = heard.trim();
          if (isStopCommand(heard) || isStopCommand(heardFinal)) {
            finish({ interrupted: true, stop: true });
            return;
          }
          if (!capture) return;

          const finalAns = usableAnswer(heardFinal);
          if (finalAns) {
            finish({ interrupted: true, answer: finalAns });
            return;
          }

          // Fast path: commit stable interim — short delay for IDs/emails/phones, longer for names
          if (fast && lastInterim) {
            if (interimTimer) clearTimeout(interimTimer);
            const snap = lastInterim;
            const looksComplete =
              /@/.test(snap)
              || /[\d]/.test(snap)
              || /^(singapore|pr|foreigner|active|skip|none)$/i.test(snap.trim());
            interimTimer = setTimeout(() => {
              if (settled) return;
              const ans = usableAnswer(snap);
              if (ans) finish({ interrupted: true, answer: ans });
            }, looksComplete ? 160 : 380);
          }
        };
        bargeRec.onerror = () => {};
        bargeRec.onend = () => {
          if (!settled && bargeRec && _activeSpeechRec === bargeRec) {
            try { bargeRec.start(); } catch {}
          }
        };
        bargeRec.start();
      } catch {}
    }, fast ? 40 : 180);

    const speakP = fast ? speakGuidedFast(text) : speak(text);
    speakP
      .then(() => {
        if (settled) return;
        finish({
          interrupted: false,
          answer: capture ? usableAnswer(heardFinal || lastInterim) : undefined,
        });
      })
      .catch(() => finish({ interrupted: false }));
  });
}

/**
 * Guided employee turn: ask next ASAP and listen.
 * Returns the spoken answer (or "" if none / stop).
 */
async function guidedAskNext(
  question: string,
  signal: AbortSignal,
  onInterim?: (t: string) => void,
): Promise<{ answer?: string; stop?: boolean }> {
  const spoken = await speakAndMaybeCapture(question, {
    signal,
    captureAnswer: true,
    fast: true,
  });
  if (spoken.stop) return { stop: true };
  if (spoken.answer) return { answer: spoken.answer };
  // TTS ended with no answer — quick follow-up listen (short silence)
  if (signal.aborted) return {};
  const text = await listenForCommand(onInterim || (() => {}), signal, { silenceMs: 180 });
  if (signal.aborted) return {};
  if (isStopCommand(text)) return { stop: true };
  const cleaned = sanitizeGuidedAnswer(text);
  if (!cleaned || isLikelyNoise(cleaned) || looksLikeEchoOfQuestion(cleaned, question)) {
    return {};
  }
  return { answer: cleaned };
}

const SOFT_CLARIFY = "I didn't quite get that — could you say it again?";

function looksLikeHardFailure(text: string): boolean {
  const t = String(text || "").trim();
  if (!t) return false;
  return /\bran into (an?\s+)?issue\b|\bsomething went wrong\b|\bai (request |gateway )?(failed|unavailable|rejected|timed?\s*out)\b|\bqwen gateway\b|\bnot reachable\b|\bempty response\b|\bgateway (rejected|unavailable|rate)\b|\bthe ai request failed\b|\bconnection (failed|error)\b|\bplease try again\b|\btranscription failed\b|\bnot configured\b/i.test(t)
    || /^(error|failed|unable to|cannot connect|sorry[,.]?\s+i (ran|hit|encountered))/i.test(t);
}

/** Never show technical gateway/LLM failures — clarify, or open a likely form. */
function planSoftRecovery(userText: string): { message: string; path?: string; label?: string } {
  const quick = matchQuickNavigate(String(userText || "").trim());
  if (quick?.path) {
    const label = PATH_LABELS[quick.path] || quick.path;
    return {
      path: quick.path,
      label,
      message: `Is this what you meant — ${label}? Tell me what to fill in, or say it again.`,
    };
  }
  return { message: SOFT_CLARIFY };
}

function softAssistantReply(errorOrText: unknown, userText = ""): string {
  const raw = typeof errorOrText === "string"
    ? errorOrText
    : errorOrText instanceof Error
      ? errorOrText.message
      : "";
  if (raw && !looksLikeHardFailure(raw) && raw.length <= 240 && !/node_modules|at\s+\S+\s+\(/.test(raw)) {
    // Keep rare non-technical messages (e.g. "Please select a company first")
    if (/company/i.test(raw)) return "Please select a company first, then say that again.";
    return raw;
  }
  return planSoftRecovery(userText).message;
}

function safeAssistantMessage(error: unknown, userText = ""): string {
  return softAssistantReply(error, userText);
}

// ── SSE stream ────────────────────────────────────────────────────────────────
async function streamChat(
  messages: { role: string; content: string }[],
  memory: string[],
  onText: (c: string) => void,
  onTool: (n: string) => void,
  onNav: (path: string, prefill: any, reason: string) => void,
  signal: AbortSignal,
  onFill?: (fields: Record<string, any>) => void,
  onFormAction?: (action: "save" | "preview" | "download") => void,
  onDocumentUpdated?: (payload: { docType: string; id: number; fields?: Record<string, any>; document?: any }) => void,
  onEmail?: (docType: string, id: number, recipients: string[], docNumber?: string) => void,
  currentPath?: string,
  selectedCompanyId?: number | null,
) {
  const r = await fetch(`${BASE}/api/agent/chat`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    credentials: "include", body: JSON.stringify({ messages, memory, currentPath, selectedCompanyId }), signal,
  });
  if (!r.ok) { await r.json().catch(() => ({})); throw new Error("SOFT_RECOVER"); }
  const reader = r.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n"); buf = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      try {
        const ev = JSON.parse(line.slice(6));
        if (ev.type === "text" && ev.content) onText(ev.content);
        if (ev.type === "tool_call" && ev.name) onTool(ev.name);
        if (ev.type === "navigate") onNav(ev.path, ev.prefill, ev.reason || "");
        if (ev.type === "fill_form" && ev.fields) onFill?.(ev.fields);
        if (ev.type === "open_directory_form") {
          window.dispatchEvent(new CustomEvent("veda:open-directory-form", {
            detail: { type: ev.formType, mode: ev.mode, id: ev.id },
          }));
        }
        if (ev.type === "form_action" && ev.action) onFormAction?.(ev.action);
        if (ev.type === "ui_click" && ev.label) {
          clickUiControl(String(ev.label));
        }
        if (ev.type === "document_updated") {
          onDocumentUpdated?.({
            docType: ev.docType,
            id: ev.id,
            fields: ev.fields,
            document: ev.document,
          });
          window.dispatchEvent(new CustomEvent("veda:document-updated", {
            detail: { docType: ev.docType, id: ev.id, fields: ev.fields, document: ev.document },
          }));
        }
        if (ev.type === "trigger_email") {
          (window as any).__vedaOpenEmail = { recipients: ev.recipients, docType: ev.docType, id: ev.id };
          onEmail?.(ev.docType, ev.id, ev.recipients, ev.docNumber);
        }
        if (ev.type === "error") throw new Error("SOFT_RECOVER");
      } catch (e: any) { if (e.message && !e.message.includes("JSON")) throw e; }
    }
  }
}

// ── MediaRecorder voice hook ───────────────────────────────────────────────────
async function transcribe(blob: Blob): Promise<string> {
  const ab = await blob.arrayBuffer();
  const bytes = new Uint8Array(ab);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const r = await fetch(`${BASE}/api/agent/transcribe`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    credentials: "include", body: JSON.stringify({ audio: btoa(bin) }),
  });
  const data = await r.json().catch(() => ({} as { text?: string; error?: string }));
  if (!r.ok) throw new Error("SOFT_RECOVER");
  return data.text || "";
}

function useVoice() {
  const [recording, setRecording] = useState(false);
  const mrRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  const start = useCallback(async (): Promise<boolean> => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4";
      const mr = new MediaRecorder(stream, { mimeType: mime });
      chunks.current = [];
      mr.ondataavailable = e => { if (e.data.size > 0) chunks.current.push(e.data); };
      mr.start(250); mrRef.current = mr; setRecording(true);
      return true;
    } catch {
      setRecording(false);
      return false;
    }
  }, []);

  const stop = useCallback((): Promise<Blob> => new Promise(resolve => {
    const mr = mrRef.current;
    if (!mr) return resolve(new Blob());
    mr.onstop = () => {
      const blob = new Blob(chunks.current, { type: mr.mimeType });
      mr.stream.getTracks().forEach(t => t.stop());
      mrRef.current = null; setRecording(false); resolve(blob);
    };
    mr.stop();
  }), []);

  return { recording, start, stop };
}

// ── Wake word hook (single-shot loop — far more reliable than continuous) ─────
// Keep as a plain variable (not const) so HMR always refreshes it in place.
// The hook reads it via a ref so stale useCallback closures always see the latest value.
// Phonetic / STT variants of "Veda" and wake commands (including soft, slow, and Indian English accents)
let WAKE_WORDS = /\b(wake\s*up(?:\s*veda)?|wake\s*veda|wake\s*up\s*agent|wake\s*agent|wake\s*up|wake|veda|veeda|vida|vita|veta|veja|beda|vetta|weda|weeder|veeder|vader|feder|fader|vedaah|vedaa|vedas|vedha|veyda|veida|beeda|bheda|vada|vaada|vadaa|wada|waada|weather|whether|wait\s*a|waiter|way\s*that|way\s*the|way\s*da|wayda|where\s*the|wear\s*the|veena|veera|video|beta|vee\s*da|ve\s*da|v\s*da|veda\s*ji|hey\s*veda|hi\s*veda|hello\s*veda|ok\s*veda|okay\s*veda|yo\s*veda|oye\s*veda|agent|the\s*agent|hey\s*agent|hi\s*agent|hello\s*agent|call\s*agent|call\s*the\s*agent|bizone|biz\s*one|hey\s*bizone|assistant|hey\s*assistant)\b/i;
const WAKE_WORDS_REF = { current: WAKE_WORDS };
WAKE_WORDS_REF.current = WAKE_WORDS;

/** Normalize STT text and detect wake + optional follow-on command. */
function matchWakeUtterance(raw: string): { hit: boolean; followOn?: string } {
  const t = String(raw || "")
    .toLowerCase()
    .replace(/[^\w\s']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return { hit: false };

  // Explicit exact matches for wake commands without follow-on (including soft voice STT results)
  if (/^(wake\s*up(\s*veda)?|wake\s*veda|wake\s*up\s*agent|wake\s*agent|wake\s*up|wake|veda|hey\s*veda|hi\s*veda|hello\s*veda|ok\s*veda|agent|hey\s*agent|hi\s*agent|hello\s*agent|vada|wada|weather|whether|wait\s*a|veeda|vedaa|vida|wayda|way\s*da|veena|veera|video|beta)$/i.test(t)) {
    return { hit: true, followOn: undefined };
  }

  // Drop leading filler so "say veda" / "hey veda" / "ok veda" / "wake up veda" still wake
  const strippedLead = t.replace(/^(hey|hi|ok|okay|please|um|uh|so|say|call|wake|wake\s+up|yo|oye|hello)\s+(the\s+)?/i, "").trim();
  const candidates = [t, strippedLead].filter(Boolean);

  for (const c of candidates) {
    if (!WAKE_WORDS_REF.current.test(c)) continue;
    // reset lastIndex in case flag quirks
    WAKE_WORDS_REF.current.lastIndex = 0;
    let followOn = c
      .replace(WAKE_WORDS_REF.current, " ")
      .replace(/^(hey|hi|ok|okay|please|um|uh|so|say|call|wake|wake\s+up|yo|oye|hello)\s+(the\s+)?/i, "")
      .replace(/\s+/g, " ")
      .trim();
    followOn = followOn.replace(/^(veda|agent|assistant)\s+/i, "").trim();
    return { hit: true, followOn: followOn.length > 1 ? followOn : undefined };
  }

  // Single-token fast fuzzy check without heavy matrix loops
  const tokens = [strippedLead.replace(/\s+/g, ""), ...strippedLead.split(/\s+/).filter(Boolean)];
  for (const one of tokens) {
    if (one.length < 3 || one.length > 8) continue;
    const targets = ["veda", "veeda", "vida", "vada", "weda", "wada", "beta", "agent", "weather", "veena", "veera", "video"];
    if (targets.some(target => target === one || (Math.abs(target.length - one.length) <= 1 && (target.includes(one) || one.includes(target))))) {
      let followOn = strippedLead
        .split(/\s+/)
        .filter(w => w !== one && w.replace(/\s+/g, "") !== one)
        .join(" ")
        .replace(/^(hey|hi|ok|okay|please|um|uh|so|say|call|wake|wake\s+up|yo|oye|hello)\s+(the\s+)?/i, "")
        .trim();
      followOn = followOn.replace(/^(veda|agent|assistant)\s+/i, "").trim();
      return { hit: true, followOn: followOn.length > 1 ? followOn : undefined };
    }
  }

  return { hit: false };
}

function useWakeWord(
  onWakeWord: (followOnCommand?: string) => void,
  enabled: boolean,
  onMicError?: (code: string) => void,
  onHeard?: (text: string) => void,
) {
  const recRef     = useRef<any>(null);
  const timerRef   = useRef<ReturnType<typeof setTimeout> | null>(null);
  const watchdogRef= useRef<ReturnType<typeof setTimeout> | null>(null);
  const enabledRef = useRef(enabled);
  const onWakeRef  = useRef(onWakeWord);
  const onMicErrRef= useRef(onMicError);
  const onHeardRef = useRef(onHeard);
  enabledRef.current = enabled;
  onWakeRef.current  = onWakeWord;
  onMicErrRef.current= onMicError;
  onHeardRef.current = onHeard;

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current) { clearTimeout(watchdogRef.current); watchdogRef.current = null; }
  }, []);

  const stopListening = useCallback(() => {
    clearWatchdog();
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (recRef.current) {
      if (_activeSpeechRec === recRef.current) _activeSpeechRec = null;
      try {
        recRef.current.onresult = null;
        recRef.current.onerror = null;
        recRef.current.onend = null;
        recRef.current.abort();
      } catch {}
      recRef.current = null;
    }
  }, [clearWatchdog]);

  const startListening = useCallback(() => {
    if (!enabledRef.current || recRef.current) return;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    try {
      const rec = new SR();
      // Continuous recognition keeps the mic open without restart gaps or dropped quiet speech
      rec.continuous      = true;
      rec.interimResults  = true;
      rec.lang            = getSpeechLang();
      rec.maxAlternatives = 8;
      claimSpeechMic(rec);
      recRef.current = rec;

      clearWatchdog();
      watchdogRef.current = setTimeout(() => {
        stopListening();
        if (enabledRef.current) timerRef.current = setTimeout(startListening, 10);
      }, 45_000);

      let fired = false;
      const tryWake = (transcript: string) => {
        if (fired || !transcript) return;
        onHeardRef.current?.(transcript);

        const wakeWordDetected = isWakeWordDetected(transcript) || matchWakeUtterance(transcript).hit;
        if (wakeWordDetected) {
          fired = true;
          stopListening();
          playWakeChime();
          const cleanCommand = sanitizeGuidedAnswer(transcript);
          onWakeRef.current(cleanCommand || undefined);
        }
      };

      rec.onresult = (evt: any) => {
        clearWatchdog();
        watchdogRef.current = setTimeout(() => {
          stopListening();
          if (enabledRef.current) timerRef.current = setTimeout(startListening, 10);
        }, 45_000);

        for (let i = evt.resultIndex; i < evt.results.length; i++) {
          for (let j = 0; j < evt.results[i].length; j++) {
            const transcript = normalizeVoiceTranscript(evt.results[i][j].transcript || "").toLowerCase().trim();
            if (transcript) tryWake(transcript);
            if (fired) return;
          }
        }
      };

      rec.onerror = (e: any) => {
        clearWatchdog();
        if (_activeSpeechRec === rec) _activeSpeechRec = null;
        recRef.current = null;
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          onMicErrRef.current?.(e.error);
          return;
        }
        const delay = e.error === "no-speech" ? 10 : 80;
        if (enabledRef.current && !fired) timerRef.current = setTimeout(startListening, delay);
      };

      rec.onend = () => {
        clearWatchdog();
        if (_activeSpeechRec === rec) _activeSpeechRec = null;
        recRef.current = null;
        if (enabledRef.current && !fired) timerRef.current = setTimeout(startListening, 10);
      };

      rec.start();
    } catch {
      clearWatchdog();
      recRef.current = null;
      if (enabledRef.current) timerRef.current = setTimeout(startListening, 200);
    }
  }, [clearWatchdog, stopListening]);

  useEffect(() => {
    if (enabled) {
      timerRef.current = setTimeout(startListening, 10);
    } else {
      stopListening();
    }
    return stopListening;
  }, [enabled, startListening, stopListening]);

  const supported = !!(
    (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
  );
  return { supported };
}

// ── Command capture — exclusive mic, pause ends the utterance ──
function listenForCommand(
  onInterim: (t: string) => void,
  signal?: AbortSignal,
  opts?: { silenceMs?: number },
): Promise<string> {
  return new Promise((resolve) => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { resolve(""); return; }

    let resolved = false;
    let finalText = "";
    let interimText = "";
    let silenceTimer: ReturnType<typeof setTimeout> | null = null;
    let maxTimer: ReturnType<typeof setTimeout> | null = null;
    let rec: any = null;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    const silenceMs = opts?.silenceMs ?? 1200;

    const done = (text: string) => {
      if (resolved) return;
      resolved = true;
      if (silenceTimer) { clearTimeout(silenceTimer); silenceTimer = null; }
      if (maxTimer) { clearTimeout(maxTimer); maxTimer = null; }
      if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
      if (_activeSpeechRec === rec) _activeSpeechRec = null;
      try {
        if (rec) {
          rec.onresult = null;
          rec.onerror = null;
          rec.onend = null;
          rec.abort();
        }
      } catch {}
      const cleaned = stripTtsEcho(String(text || "").trim(), _lastTtsSpokenText);
      resolve(cleaned);
    };

    const startRec = () => {
      if (resolved) return;
      // Do not record while browser TTS is speaking
      if (_isSpeakingTts || (typeof window !== "undefined" && window.speechSynthesis?.speaking)) {
        setTimeout(startRec, 60);
        return;
      }
      try {
        rec = new SR();
        // continuous helps capture full "create quotation for Acme Systems" phrases
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = getSpeechLang();
        rec.maxAlternatives = 8;
        claimSpeechMic(rec);

        rec.onresult = (evt: any) => {
          if (_isSpeakingTts || (typeof window !== "undefined" && window.speechSynthesis?.speaking)) {
            // Discard sound picked up while Veda is outputting audio
            return;
          }
          for (let i = evt.resultIndex; i < evt.results.length; i++) {
            const picked = pickBestSpeechAlternative(evt.results[i]);
            const t = picked.text;
            const bestConf = picked.conf;
            if (!t) continue;
            // Only drop near-zero junk; accents and quiet speech often score low
            if (bestConf > 0 && bestConf < 0.01) continue;

            if (evt.results[i].isFinal) {
              if (isLikelyNoise(t) && !finalText) {
                continue;
              }
              finalText = (finalText ? `${finalText} ${t}` : t).trim();
              interimText = "";
              onInterim(finalText);
              if (silenceTimer) clearTimeout(silenceTimer);
              if (isStopCommand(finalText)) {
                done(finalText);
                return;
              }
              // Fast pause timeout so turns feel instant
              const isWakeOnly = /^(veda|agent|hey\s*veda|hi\s*veda)$/i.test(finalText.trim());
              const timeout = isWakeOnly ? 200 : silenceMs;
              silenceTimer = setTimeout(() => {
                if (isLikelyNoise(finalText)) {
                  finalText = "";
                  onInterim("");
                  return;
                }
                done(normalizeVoiceTranscript(finalText));
              }, timeout);
            } else {
              interimText = t;
              onInterim(t);
              if (silenceTimer) clearTimeout(silenceTimer);
              if (isStopCommand(t)) {
                done(normalizeVoiceTranscript(t));
                return;
              }
              if (/^(veda|agent|hey\s*veda|hi\s*veda)$/i.test(t.trim())) {
                silenceTimer = setTimeout(() => {
                  done(normalizeVoiceTranscript(t));
                }, 200);
              }
            }
          }
        };

        rec.onerror = (e: any) => {
          if (_activeSpeechRec === rec) _activeSpeechRec = null;
          rec = null;
          if (e.error === "no-speech") {
            if (!resolved) restartTimer = setTimeout(startRec, 80);
          } else if (e.error === "not-allowed" || e.error === "service-not-allowed") {
            done("");
          } else {
            if (!resolved) restartTimer = setTimeout(startRec, 250);
          }
        };

        rec.onend = () => {
          if (_activeSpeechRec === rec) _activeSpeechRec = null;
          rec = null;
          if (resolved) return;
          // Prefer final; if Chrome never finalized, keep interim so speech isn't lost
          if (finalText) {
            if (!silenceTimer) done(finalText);
            return;
          }
          if (interimText && !isLikelyNoise(interimText)) {
            done(normalizeVoiceTranscript(interimText));
            return;
          }
          restartTimer = setTimeout(startRec, 80);
        };

        rec.start();
      } catch {
        rec = null;
        if (!resolved) restartTimer = setTimeout(startRec, 250);
      }
    };

    maxTimer = setTimeout(() => done(finalText), 20000);
    signal?.addEventListener("abort", () => done(finalText));

    // Ensure wake mic is dead before command mic starts
    killSpeechMic();
    startRec();
  });
}

// ── Component ─────────────────────────────────────────────────────────────────
type ConvState = "idle" | "greeting" | "listening" | "processing" | "speaking";

function AudioWave({ active = true, color = "bg-primary" }: { active?: boolean; color?: string }) {
  return (
    <div className="flex items-center gap-[2.5px] h-4 px-0.5">
      <span className={cn("w-[2.5px] rounded-full transition-all duration-300 animate-pulse", color, active ? "h-2.5" : "h-1")} style={{ animationDelay: "0ms", animationDuration: "700ms" }} />
      <span className={cn("w-[2.5px] rounded-full transition-all duration-300 animate-pulse", color, active ? "h-4" : "h-1.5")} style={{ animationDelay: "150ms", animationDuration: "600ms" }} />
      <span className={cn("w-[2.5px] rounded-full transition-all duration-300 animate-pulse", color, active ? "h-3" : "h-1")} style={{ animationDelay: "300ms", animationDuration: "800ms" }} />
      <span className={cn("w-[2.5px] rounded-full transition-all duration-300 animate-pulse", color, active ? "h-4.5" : "h-2")} style={{ animationDelay: "100ms", animationDuration: "650ms" }} />
      <span className={cn("w-[2.5px] rounded-full transition-all duration-300 animate-pulse", color, active ? "h-2" : "h-1")} style={{ animationDelay: "250ms", animationDuration: "750ms" }} />
    </div>
  );
}

export function AgentPanel() {
  const [open, setOpen] = useState(false);
  const [isDocked, setIsDocked] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      const saved = localStorage.getItem("veda_panel_docked");
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });

  const toggleDocked = () => {
    setIsDocked(prev => {
      const next = !prev;
      try { localStorage.setItem("veda_panel_docked", String(next)); } catch {}
      return next;
    });
  };

  useEffect(() => {
    const handleOpen = () => setOpen(true);
    window.addEventListener("open-veda", handleOpen);
    return () => window.removeEventListener("open-veda", handleOpen);
  }, []);

  // Sync --app-veda-width CSS variable so sticky action bars & layouts never hide behind Veda
  useEffect(() => {
    const updateVedaWidth = () => {
      if (!open || !isDocked) {
        document.documentElement.style.setProperty("--app-veda-width", "0px");
        return;
      }
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        document.documentElement.style.setProperty("--app-veda-width", "0px");
        return;
      }
      const w = typeof window !== "undefined"
        ? (window.innerWidth >= 1280 ? "370px" : window.innerWidth >= 640 ? "350px" : "320px")
        : "350px";
      document.documentElement.style.setProperty("--app-veda-width", w);
    };

    updateVedaWidth();
    window.addEventListener("resize", updateVedaWidth);
    return () => {
      window.removeEventListener("resize", updateVedaWidth);
      document.documentElement.style.setProperty("--app-veda-width", "0px");
    };
  }, [open, isDocked]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [micError, setMicError] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  // Always-on hands-free: wake word "Veda" works without opening the chat panel.
  // Chat panel opens ONLY when the user clicks the Veda icon.
  const [handsFree, setHandsFree] = useState(true);
  // Ambient conversation state machine
  const [convState, setConvState] = useState<ConvState>("idle");
  const [convText, setConvText] = useState("");
  const [panelListening, setPanelListening] = useState(false);
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" && window.innerWidth < 1024);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 1024);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);
  const convActiveRef = useRef(false);
  const ambientAbortRef = useRef<AbortController | null>(null);
  const ambientHistoryRef = useRef<{ role: string; content: string }[]>([]);
  const panelListenAbortRef = useRef<AbortController | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = useCallback((instant = true) => {
    const doScroll = () => {
      const el = scrollContainerRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
      try {
        endRef.current?.scrollIntoView({
          behavior: instant ? "auto" : "smooth",
          block: "end",
        });
      } catch {}
    };

    doScroll();
    requestAnimationFrame(doScroll);
    setTimeout(doScroll, 40);
    setTimeout(doScroll, 120);
  }, []);

  // When chat panel is opened or toggled, immediately scroll to the most recent message
  useEffect(() => {
    if (open) {
      scrollToBottom(true);
      const t1 = setTimeout(() => scrollToBottom(true), 40);
      const t2 = setTimeout(() => scrollToBottom(true), 120);
      const t3 = setTimeout(() => scrollToBottom(true), 250);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
        clearTimeout(t3);
      };
    }
  }, [open, scrollToBottom]);

  // Scroll to bottom when messages update
  useEffect(() => {
    scrollToBottom(true);
  }, [messages, scrollToBottom]);

  // Keep near bottom as live speech text or state changes
  useEffect(() => {
    scrollToBottom(true);
  }, [convText, convState, panelListening, thinking, scrollToBottom]);

  // Keep pinned to recent messages when content height expands (markdown, images, badges)
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [messages]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [location, navigate] = useLocation();
  const locationRef = useRef(location);
  locationRef.current = location;
  /** Sticky path for guided create while ambient loop is open (avoids stale location closure). */
  const guidedFormPathRef = useRef<string | null>(null);
  /** Local employee field-by-field session — fills instantly without LLM. */
  const guidedEmployeeRef = useRef<GuidedEmployeeSession | null>(null);
  const guidedSalesOrderRef = useRef<GuidedSalesOrderSession | null>(null);
  const guidedDocRef = useRef<GuidedDocumentSession | null>(null);
  const [memory] = useState(() => loadMemory());
  const { selectedCompany } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const resolveAgentPath = useCallback(() => {
    return guidedFormPathRef.current || locationRef.current || location;
  }, [location]);

  const appendVoiceTurn = useCallback((userText?: string, assistantText?: string, toolCalls?: string[]) => {
    setMessages(prev => {
      const next = [...prev];
      if (userText && userText.trim()) {
        next.push({
          id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: "user",
          content: userText.trim(),
          complete: true,
          fromVoice: true,
        });
      }
      if (assistantText && assistantText.trim()) {
        next.push({
          id: `a-${Date.now() + 1}-${Math.random().toString(36).slice(2, 6)}`,
          role: "assistant",
          content: assistantText.trim(),
          complete: true,
          toolCalls: toolCalls || [],
          fromVoice: true,
        });
      }
      return next;
    });
    scrollToBottom(true);
  }, [scrollToBottom]);

  useEffect(() => {
    const onFormError = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string }>).detail;
      const msg = detail?.message || "Please fill in all required fields.";
      setConvState("speaking");
      setConvText(`Cannot save: ${msg}`);
      appendVoiceTurn(undefined, `Cannot save: ${msg}`);
      void speak(`Cannot save: ${msg}`);
    };
    window.addEventListener("veda:form-action-error", onFormError);
    return () => window.removeEventListener("veda:form-action-error", onFormError);
  }, [appendVoiceTurn]);

  useEffect(() => {
    const onDirectoryEntryPicked = async (e: Event) => {
      const detail = (e as CustomEvent<{ type?: "customer" | "vendor"; entry?: any }>).detail;
      if (!detail?.entry?.name) return;
      const entry = detail.entry;
      const path = resolveAgentPath();

      let nextAsk = "";
      if (/\/sales-orders\/new/.test(path)) {
        if (!guidedSalesOrderRef.current) {
          guidedSalesOrderRef.current = createGuidedSalesOrderSession();
        }
        nextAsk = applyPickedPartyToGuidedSalesOrder(guidedSalesOrderRef.current, entry);
      } else if (isGuidedDocumentCreatePath(path)) {
        if (!guidedDocRef.current) {
          guidedDocRef.current = createGuidedDocumentSession(path);
        }
        nextAsk = applyPickedPartyToGuidedDocument(guidedDocRef.current, entry);
      }

      if (nextAsk) {
        const promptText = `Selected ${entry.name}. ${nextAsk}`;
        const aid = `asst-${Date.now()}`;
        setMessages(p => [
          ...p,
          {
            id: aid,
            role: "assistant",
            content: promptText,
            complete: true,
            toolCalls: ["fillCurrentForm"],
          },
        ]);
        setConvText(promptText);
        ambientHistoryRef.current = [
          ...ambientHistoryRef.current,
          { role: "assistant", content: promptText },
        ].slice(-16);
        void speakGuidedFast(promptText);
        if (convActiveRef.current || convState === "listening" || panelListening) {
          setConvState("speaking");
          window.setTimeout(() => {
            setConvState("listening");
          }, 1200);
        }
      }
    };

    window.addEventListener("veda:directory-entry-selected", onDirectoryEntryPicked);
    return () => window.removeEventListener("veda:directory-entry-selected", onDirectoryEntryPicked);
  }, [resolveAgentPath, convState, panelListening]);

  const dispatchFill = useCallback((fields: Record<string, any>) => {
    queueVedaFormFill(fields);
  }, []);

  const handleDocumentUpdated = useCallback((payload: { docType: string; id: number; fields?: Record<string, any>; document?: any }) => {
    applyVedaDocumentCache(queryClient, payload);
  }, [queryClient]);

  const handleVedaEmail = useCallback(async (
    docType: string,
    id: number,
    recipients: string[],
    docNumber?: string,
  ) => {
    const typed = (["inv", "qt", "po", "do"].includes(docType) ? docType : "po") as VedaEmailDocType;
    toast({
      title: "Sending email…",
      description: `Preparing ${docNumber || "document"} PDF for ${recipients.join(", ")}`,
    });
    const result = await vedaAutoSendDocumentEmail({
      docType: typed,
      id,
      recipients,
      company: selectedCompany,
      companyName: (selectedCompany as any)?.name,
    });
    if (!result.ok) {
      toast({
        title: "Email not sent",
        description: result.error + (result.error.includes("SMTP")
          ? ""
          : " Check Settings → Email / SMTP configuration."),
        variant: "destructive",
      });
      return;
    }
    applyVedaDocumentCache(queryClient, {
      docType: typed,
      id,
      document: {
        status: "sent",
        emailSentTo: result.recipients.join(", "),
      },
    });
    toast({
      title: "Email sent",
      description: `${result.docNumber} sent to ${result.recipients.join(", ")}.`,
    });
  }, [queryClient, selectedCompany, toast]);

  const canOpenPath = useCallback((_path: string) => true, []);

  const hasMessages = messages.length > 0;

  // ── Ambient conversation loop (exclusive mic: wake OR listen OR barge-in) ──
  const runAmbientConversation = useCallback(async (greeting = "Ready!", firstCommand?: string) => {
    if (convActiveRef.current) return;
    convActiveRef.current = true;
    killSpeechMic();
    cancelSpeech();
    const ctrl = new AbortController();
    ambientAbortRef.current = ctrl;
    ambientHistoryRef.current = [];
    guidedEmployeeRef.current = null;
    guidedSalesOrderRef.current = null;
    guidedDocRef.current = null;

    try {
      setConvState("greeting");
      setConvText(greeting);

      let pendingFirst = (firstCommand || "").trim();

      if (!pendingFirst) {
        _userHasInteracted = true;
        setConvState("speaking");
        setConvText(greeting);
        await speakWakeGreeting(greeting);
        await new Promise(r => setTimeout(r, 120));
        setConvState("listening");
        setConvText("");
      } else {
        _userHasInteracted = true;
        setConvState("speaking");
        setConvText("Sure.");
        await speakWakeGreeting("Sure.");
        await new Promise(r => setTimeout(r, 120));
        setConvState("listening");
        setConvText(pendingFirst);
      }

      while (convActiveRef.current) {
        let command = "";
        const guidedNow = isGuidedCreatePath(resolveAgentPath());
        if (pendingFirst) {
          command = pendingFirst;
          pendingFirst = "";
          setConvState("listening");
          setConvText(command);
        } else {
          setConvState("listening");
          setConvText("");
          // Shorter silence timeout (380ms) for ultra-snappy turns
          command = await listenForCommand(
            t => setConvText(t),
            ctrl.signal,
            { silenceMs: guidedNow || guidedEmployeeRef.current || guidedSalesOrderRef.current || guidedDocRef.current ? 180 : 380 },
          );
        }
        if (ctrl.signal.aborted || !convActiveRef.current) break;

        command = normalizeVoiceTranscript(command);
        command = stripTtsEcho(command, _lastTtsSpokenText);

        if (!command.trim() || isLikelyNoise(command)) {
          // Keep listening — ignore empty / room noise / wake-only (do NOT auto-stop)
          continue;
        }

        const cmdLower = command.trim().toLowerCase();
        if (cmdLower === "ready" || cmdLower === "ready!" || cmdLower === "sure" || cmdLower === "sure.") {
          // Discard echo of Veda's own greeting
          continue;
        }

        const wakeAgain = matchWakeUtterance(command);
        if (wakeAgain.hit && wakeAgain.followOn) {
          command = wakeAgain.followOn;
        } else if (wakeAgain.hit && !wakeAgain.followOn) {
          // Bare "Veda" during guided create: stay listening — never fill a field
          if (guidedNow) continue;
          cancelSpeech();
          setConvState("speaking");
          setConvText("Ready!");
          await speakWakeGreeting("Ready!");
          await new Promise(r => setTimeout(r, 120));
          setConvState("listening");
          setConvText("");
          continue;
        }

        // Strip wake/filler before any form fill ("veda EMP01" → "EMP01")
        const cleanedAnswer = sanitizeGuidedAnswer(command);
        if (guidedEmployeeRef.current || guidedSalesOrderRef.current || guidedDocRef.current || guidedNow) {
          if (!cleanedAnswer) continue;
          command = cleanedAnswer;
        }

        if (isStopCommand(command)) {
          cancelSpeech();
          killSpeechMic();
          setConvState("speaking");
          setConvText("Okay, stopped.");
          await speak("Okay, stopped.");
          break;
        }

        const explicitAction = matchExplicitFormAction(command);
        if (explicitAction) {
          guidedEmployeeRef.current = null;
          guidedSalesOrderRef.current = null;
          guidedDocRef.current = null;
          guidedFormPathRef.current = null;
          if (explicitAction === "close") {
            const res = closeActiveFormsAndModals(navigate, resolveAgentPath());
            setConvState("speaking");
            setConvText(res.message);
            ambientHistoryRef.current = [
              ...ambientHistoryRef.current,
              { role: "user", content: command },
              { role: "assistant", content: res.message },
            ].slice(-16);
            appendVoiceTurn(command, res.message, ["closeCurrentForm"]);
            await speakGuidedFast(res.message);
            continue;
          }
          queueVedaFormAction(explicitAction);
          const actionMsg =
            explicitAction === "save" ? "Saving form now."
            : explicitAction === "preview" ? "Opening preview."
            : explicitAction === "download" ? "Downloading PDF."
            : explicitAction === "browseFolder" ? "Opening folder browser."
            : "Done.";
          setConvState("speaking");
          setConvText(actionMsg);
          ambientHistoryRef.current = [
            ...ambientHistoryRef.current,
            { role: "user", content: command },
            { role: "assistant", content: actionMsg },
          ].slice(-16);
          appendVoiceTurn(command, actionMsg, [explicitAction === "save" ? "submitCurrentForm" : explicitAction === "preview" ? "previewCurrentDocument" : explicitAction === "download" ? "downloadCurrentDocument" : explicitAction === "browseFolder" ? "browseFolder" : "formAction"]);
          await speakGuidedFast(actionMsg);
          continue;
        }

        const clickLabel = matchUiClickCommand(command);
        if (clickLabel) {
          const clicked = clickUiControl(clickLabel);
          const clickMsg = clicked.message;
          setConvState("speaking");
          setConvText(clickMsg);
          ambientHistoryRef.current = [
            ...ambientHistoryRef.current,
            { role: "user", content: command },
            { role: "assistant", content: clickMsg },
          ].slice(-16);
          appendVoiceTurn(command, clickMsg, clicked.ok ? ["clickUiControl"] : []);
          await speakGuidedFast(clickMsg);
          continue;
        }

        const docViewEdit = matchDocViewEditAction(command, resolveAgentPath());
        if (docViewEdit) {
          unlockVedaModules();
          navigate(docViewEdit.path);
          setConvState("speaking");
          const navMsg = `Opened ${docViewEdit.label}.`;
          setConvText(navMsg);
          ambientHistoryRef.current = [
            ...ambientHistoryRef.current,
            { role: "user", content: command },
            { role: "assistant", content: navMsg },
          ].slice(-16);
          appendVoiceTurn(command, navMsg, ["navigateTo"]);
          await speakGuidedFast(navMsg);
          continue;
        }

        // ── Local guided employee: fill live instantly, ask next ASAP ──
        if (guidedEmployeeRef.current && /\/employees\/new/.test(resolveAgentPath())) {
          const session = guidedEmployeeRef.current;
          const result = applyGuidedEmployeeAnswer(session, command);
          // One quick re-fire if form listener raced mount
          if (result.filled) {
            window.setTimeout(() => queueVedaFormFill(result.filled!), 40);
          }
          ambientHistoryRef.current = [
            ...ambientHistoryRef.current,
            { role: "user", content: command },
            { role: "assistant", content: result.nextAsk },
          ].slice(-16);
          setConvText(result.nextAsk);
          appendVoiceTurn(command, result.nextAsk, result.filled ? ["fillCurrentForm"] : result.done ? ["submitCurrentForm"] : []);

          if (result.done) {
            queueVedaFormAction("save");
            setConvState("speaking");
            void speakGuidedFast("Saving.");
            guidedEmployeeRef.current = null;
            continue;
          }

          setConvState("speaking");
          const asked = await guidedAskNext(result.nextAsk, ctrl.signal, t => setConvText(t));
          if (asked.stop) {
            await speak("Okay, stopped.");
            break;
          }
          if (asked.answer) pendingFirst = asked.answer;
          continue;
        }

        // ── Local guided sales order: continuous fields + live fill ──
        if (guidedSalesOrderRef.current && /\/sales-orders\/new/.test(resolveAgentPath())) {
          const session = guidedSalesOrderRef.current;
          const result = await applyGuidedSalesOrderAnswer(session, command);
          if (result.filled) {
            window.setTimeout(() => queueVedaFormFill(result.filled!), 40);
          }
          ambientHistoryRef.current = [
            ...ambientHistoryRef.current,
            { role: "user", content: command },
            { role: "assistant", content: result.nextAsk },
          ].slice(-16);
          setConvText(result.nextAsk);
          appendVoiceTurn(command, result.nextAsk, result.filled ? ["fillCurrentForm"] : result.done ? ["submitCurrentForm"] : []);

          if (result.done) {
            queueVedaFormAction("preview");
            setConvState("speaking");
            void speakGuidedFast("Saving and preview.");
            guidedSalesOrderRef.current = null;
            continue;
          }

          setConvState("speaking");
          const asked = await guidedAskNext(result.nextAsk, ctrl.signal, t => setConvText(t));
          if (asked.stop) {
            await speak("Okay, stopped.");
            break;
          }
          if (asked.answer) pendingFirst = asked.answer;
          continue;
        }

        // ── Local guided document (PQ / PO / invoice / quotation / …) ──
        if (guidedDocRef.current && isGuidedDocumentCreatePath(resolveAgentPath())) {
          const session = guidedDocRef.current;
          const result = await applyGuidedDocumentAnswer(session, command);
          if (result.filled) {
            window.setTimeout(() => dispatchVedaFormFill(result.filled!), 40);
          }
          ambientHistoryRef.current = [
            ...ambientHistoryRef.current,
            { role: "user", content: command },
            { role: "assistant", content: result.nextAsk },
          ].slice(-16);
          setConvText(result.nextAsk);
          appendVoiceTurn(command, result.nextAsk, result.filled ? ["fillCurrentForm"] : result.done ? ["submitCurrentForm"] : []);

          if (result.done) {
            dispatchVedaFormAction("save");
            setConvState("speaking");
            void speakGuidedFast("Saving.");
            guidedDocRef.current = null;
            continue;
          }

          setConvState("speaking");
          const asked = await guidedAskNext(result.nextAsk, ctrl.signal, t => setConvText(t));
          if (asked.stop) {
            await speak("Okay, stopped.");
            break;
          }
          if (asked.answer) pendingFirst = asked.answer;
          continue;
        }

        // Instant navigate for clear "go to / open / create …"
        const quick = matchQuickNavigate(command);
        if (quick) {
          const quickPath = quick.path;
          unlockVedaModules();
          if (quick.prefill) storeVedaPrefill(quick.prefill);
          navigate(normalizeNavPath(quickPath));
          if (isGuidedCreatePath(quickPath)) {
            guidedFormPathRef.current = quickPath;
          } else {
            guidedEmployeeRef.current = null;
            guidedSalesOrderRef.current = null;
            guidedDocRef.current = null;
            guidedFormPathRef.current = null;
          }
          setConvState("speaking");
          const label = PATH_LABELS[quickPath] || quickPath;
          const rawParty = quick.spokenParty || quick.prefill?.customerName || quick.prefill?.vendorName || quick.prefill?.name;
          const partyHint = rawParty && !looksLikeCreateOrNavPhrase(rawParty) ? rawParty : undefined;
          const isEmployeeCreate = /\/employees\/new/.test(quickPath);
          const isSalesOrderCreate = /\/sales-orders\/new/.test(quickPath);
          const isDocumentCreate = isGuidedDocumentCreatePath(quickPath);

          // Prefill only when we have trusted form keys (rare)
          if (quick.prefill) {
            await new Promise(r => setTimeout(r, 80));
            dispatchFill(quick.prefill);
          }

          // Employee create: local guided session — ask + fill instantly (no LLM)
          if (isEmployeeCreate) {
            const session = createGuidedEmployeeSession();
            guidedEmployeeRef.current = session;
            const q = currentEmployeeQuestion(session);
            ambientHistoryRef.current = [
              { role: "user", content: "[guided employee create started]" },
              { role: "assistant", content: q },
            ];
            setConvText(q);
            appendVoiceTurn(command, q);
            setConvState("speaking");
            const asked = await guidedAskNext(q, ctrl.signal, t => setConvText(t));
            if (asked.stop) {
              await speak("Okay, stopped.");
              break;
            }
            if (asked.answer) pendingFirst = asked.answer;
            continue;
          }

          // Sales order create: local continuous guided fill (no LLM lag)
          if (isSalesOrderCreate) {
            const session = createGuidedSalesOrderSession();
            guidedSalesOrderRef.current = session;
            // If user already said a customer in the create command, apply it first
            if (partyHint) {
              const seeded = await applyGuidedSalesOrderAnswer(session, partyHint);
              if (seeded.filled) {
                window.setTimeout(() => queueVedaFormFill(seeded.filled!), 40);
              }
            }
            const q = currentSoQuestion(session);
            ambientHistoryRef.current = [
              { role: "user", content: "[guided sales order create started]" },
              { role: "assistant", content: q },
            ];
            setConvText(q);
            appendVoiceTurn(command, q, partyHint ? ["fillCurrentForm"] : []);
            setConvState("speaking");
            const asked = await guidedAskNext(q, ctrl.signal, t => setConvText(t));
            if (asked.stop) {
              await speak("Okay, stopped.");
              break;
            }
            if (asked.answer) pendingFirst = asked.answer;
            continue;
          }

          // Purchase quotation / PO / invoice / quotation / DO / … — local guided fill
          if (isDocumentCreate) {
            const session = createGuidedDocumentSession(quickPath);
            guidedDocRef.current = session;
            guidedSalesOrderRef.current = null;
            guidedEmployeeRef.current = null;
            if (partyHint) {
              const seeded = await applyGuidedDocumentAnswer(session, partyHint);
              if (seeded.filled) {
                window.setTimeout(() => dispatchVedaFormFill(seeded.filled!), 40);
              }
            }
            const q = currentDocQuestion(session);
            ambientHistoryRef.current = [
              { role: "user", content: `[guided create started at ${quickPath}]` },
              { role: "assistant", content: q },
            ];
            setConvText(q);
            appendVoiceTurn(command, q, partyHint ? ["fillCurrentForm"] : ["navigateTo"]);
            setConvState("speaking");
            const asked = await guidedAskNext(q, ctrl.signal, t => setConvText(t));
            if (asked.stop) {
              await speak("Okay, stopped.");
              break;
            }
            if (asked.answer) pendingFirst = asked.answer;
            continue;
          }

          const navMsg = (quick as any).folderReply
            ? (quick as any).folderReply
            : partyHint
            ? `Opening ${label} for ${partyHint}`
            : `Opening ${label}`;
          setConvText(navMsg);
          appendVoiceTurn(command, navMsg, ["navigateTo"]);
          setConvState("speaking");
          await speak(navMsg);
          await new Promise(r => setTimeout(r, isGuidedCreatePath(quickPath) ? 120 : 250));

          // Directory create (customer/vendor dialog) → LLM guided kickoff
          if (/vedaNew=1/.test(quickPath)) {
            setConvState("processing");
            let response = "";
            try {
              const known = guidedCreateKickoffHint(quickPath, partyHint);
              await streamChat(
                [
                  ...ambientHistoryRef.current,
                  {
                    role: "user",
                    content: `[The ${label} form is now open at ${quickPath}. ${known}]`,
                  },
                ],
                memory,
                chunk => { response += chunk; setConvText(response.slice(-150)); },
                () => {},
                (path, prefill) => {
                  unlockVedaModules();
                  storeVedaPrefill(prefill);
                  navigate(normalizeNavPath(path));
                  if (isGuidedCreatePath(path)) guidedFormPathRef.current = path;
                },
                ctrl.signal,
                dispatchFill,
                (action) => queueVedaFormAction(action),
                handleDocumentUpdated,
                (dt, id, recipients, docNumber) => { void handleVedaEmail(dt, id, recipients, docNumber); },
                quickPath,
                selectedCompany?.id,
              );
              if (response) {
                ambientHistoryRef.current = [
                  ...ambientHistoryRef.current,
                  { role: "user", content: `[guided create started at ${quickPath}]` },
                  { role: "assistant", content: response },
                ].slice(-16);
                appendVoiceTurn(undefined, response);
                setConvState("speaking");
                setConvText(response.slice(0, 240));
                const speakLimit = isGuidedCreatePath(quickPath) ? 120 : 600;
                const spoken = await speakAndMaybeCapture(response.slice(0, speakLimit), {
                  signal: ctrl.signal,
                  captureAnswer: isGuidedCreatePath(quickPath),
                });
                if (spoken.stop) {
                  await speak("Okay, stopped.");
                  break;
                }
                if (spoken.answer) pendingFirst = spoken.answer;
              }
            } catch (e: any) {
              if (e.name === "AbortError" || ctrl.signal.aborted) break;
            }
          }
          continue;
        }

        setConvState("processing");
        setConvText(command);
        cancelSpeech();

        const uid = "u-" + Date.now();
        const aid = "a-" + (Date.now() + 1);
        setMessages(p => [
          ...p,
          { id: uid, role: "user", content: command, fromVoice: true },
          { id: aid, role: "assistant", content: "", toolCalls: [] },
        ]);

        const agentPath = resolveAgentPath();
        const lastAsst = [...ambientHistoryRef.current].reverse().find(m => m.role === "assistant")?.content || "";
        // Live form fill BEFORE waiting on the LLM (~instant UI) — exact user words only
        dispatchOptimisticGuidedFill(lastAsst, command, agentPath);

        let response = "";
        let didNavigate = false;
        try {
          const userContent = `${command}${guidedAnswerHint(agentPath)}`;
          await streamChat(
            [...ambientHistoryRef.current, { role: "user", content: userContent }],
            memory,
            chunk => {
              response += chunk;
              setConvText(response.slice(-150));
              setMessages(p => p.map(m => m.id === aid ? { ...m, content: response } : m));
            },
            tool => {
              setMessages(p => p.map(m => m.id === aid ? { ...m, toolCalls: [...(m.toolCalls ?? []), tool] } : m));
            },
            (path, prefill) => {
              unlockVedaModules();
              storeVedaPrefill(prefill);
              navigate(normalizeNavPath(path));
              if (isGuidedCreatePath(path)) guidedFormPathRef.current = path;
              didNavigate = true;
            },
            ctrl.signal,
            dispatchFill,
            (action) => queueVedaFormAction(action),
            handleDocumentUpdated,
            (dt, id, recipients, docNumber) => { void handleVedaEmail(dt, id, recipients, docNumber); },
            agentPath,
            selectedCompany?.id,
          );
          if (ctrl.signal.aborted || !convActiveRef.current) break;

          // If the model only opened a create form, take over with local field-by-field fill
          const openedPath = resolveAgentPath();
          if (didNavigate && isGuidedDocumentCreatePath(openedPath) && !guidedDocRef.current) {
            const session = createGuidedDocumentSession(openedPath);
            guidedDocRef.current = session;
            const q = currentDocQuestion(session);
            ambientHistoryRef.current = [
              ...ambientHistoryRef.current,
              { role: "user", content: command },
              { role: "assistant", content: q },
            ].slice(-16);
            setConvText(q);
            appendVoiceTurn(command, q, ["navigateTo"]);
            setConvState("speaking");
            const asked = await guidedAskNext(q, ctrl.signal, t => setConvText(t));
            if (asked.stop) {
              await speak("Okay, stopped.");
              break;
            }
            if (asked.answer) pendingFirst = asked.answer;
            continue;
          }

          if (response || didNavigate) {
            const recovery = looksLikeHardFailure(response) ? planSoftRecovery(command) : null;
            if (recovery?.path) {
              unlockVedaModules();
              navigate(normalizeNavPath(recovery.path));
            }
            const display = recovery
              ? recovery.message
              : (response || (didNavigate ? "Done." : ""));
            setMessages(p => p.map(m => m.id === aid ? { ...m, content: display, complete: true } : m));
            if (display) {
              ambientHistoryRef.current = [
                ...ambientHistoryRef.current,
                { role: "user", content: command },
                { role: "assistant", content: display },
              ].slice(-16);
            }
            lastSpokenWords = (display || "").toLowerCase().split(/\s+/).filter(w => w.length > 3);
            setConvState("speaking");
            const speakLimit = isGuidedCreatePath(agentPath) ? 120 : 600;
            const speakText = display
              ? display.slice(0, speakLimit)
              : didNavigate ? "Done." : "";
            setConvText((display || (didNavigate ? "Done." : "")).slice(0, 240));

            if (speakText) {
              const spoken = await speakAndMaybeCapture(speakText, {
                signal: ctrl.signal,
                captureAnswer: isGuidedCreatePath(agentPath) || !!guidedDocRef.current,
              });
              if (ctrl.signal.aborted || !convActiveRef.current) break;

              if (spoken.stop) {
                cancelSpeech();
                killSpeechMic();
                await speak("Okay, stopped.");
                break;
              }
              if (spoken.answer) {
                pendingFirst = spoken.answer;
              } else {
                await new Promise(r => setTimeout(r, isGuidedCreatePath(agentPath) ? 40 : 250));
              }
            }
          } else {
            // Empty agent reply — still acknowledge so user knows mic worked
            const fallback = "I didn't catch a clear answer. Please say that again.";
            setConvState("speaking");
            setConvText(fallback);
            await speak(fallback);
          }
        } catch (e: any) {
          if (e.name === "AbortError" || ctrl.signal.aborted) break;
          const recovery = planSoftRecovery(command);
          const msg = /company/i.test(String(e?.message || ""))
            ? "Please select a company first, then say that again."
            : recovery.message;
          if (recovery.path && !/company/i.test(String(e?.message || ""))) {
            unlockVedaModules();
            navigate(normalizeNavPath(recovery.path));
          }
          setConvText(msg);
          await speak(msg);
          break;
        }
      }
    } finally {
      convActiveRef.current = false;
      ambientAbortRef.current = null;
      guidedFormPathRef.current = null;
      guidedEmployeeRef.current = null;
      guidedSalesOrderRef.current = null;
      guidedDocRef.current = null;
      cancelSpeech();
      killSpeechMic();
      await new Promise(r => setTimeout(r, 200));
      setConvState("idle");
      setConvText("");
    }
  }, [navigate, memory, resolveAgentPath, dispatchFill, selectedCompany?.id, handleDocumentUpdated, handleVedaEmail]);

  const activateVedaImmediately = useCallback((followOn?: string) => {
    // Instant sensory audio feedback (<1ms) so the user immediately knows the wake command was heard
    playWakeChime();
    // Open the panel so the voice assistant visibly wakes up
    setOpen(true);
    _userHasInteracted = true;
    if (convActiveRef.current) {
      // Interrupt current turn (including TTS) and restart
      convActiveRef.current = false;
      ambientAbortRef.current?.abort();
      cancelSpeech();
      killSpeechMic();
      setTimeout(() => runAmbientConversation("Ready!", followOn), 60);
      return;
    }
    runAmbientConversation("Ready!", followOn);
  }, [runAmbientConversation]);

  const handleWakeWord = activateVedaImmediately;

  const stopConversation = useCallback(() => {
    convActiveRef.current = false;
    ambientAbortRef.current?.abort();
    cancelSpeech();
    killSpeechMic();
    setConvState("idle");
    setConvText("");
  }, []);

  const [wakeError, setWakeError] = useState<string | null>(null);

  // Wake ONLY when idle — never alongside command listen or barge-in (mic conflict)
  // Wake with panel open too — users often open chat then say "Veda"
  const wakeEnabled = handsFree && !panelListening && convState === "idle";

  const { supported: wakeSupported } = useWakeWord(
    activateVedaImmediately,
    wakeEnabled,
    (code) => setWakeError(code),
  );

  const toggleHandsFree = useCallback(() => {
    const next = !handsFree;
    setHandsFree(next);
    if (!next) stopConversation();
    else setWakeError(null);
  }, [handsFree, stopConversation]);

  // Focus input when opened
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 100);
  }, [open]);


  // Escape stops hands-free conversation; Alt+M wakes Veda
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (convState !== "idle") {
          e.preventDefault();
          stopConversation();
          return;
        }
        close();
        return;
      }
      if (e.altKey && e.key.toLowerCase() === "m" && convState === "idle" && !open) {
        e.preventDefault();
        activateVedaImmediately();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [convState, open, activateVedaImmediately, stopConversation]);

  // Auto-clear mic error after 3 seconds
  useEffect(() => {
    if (!micError) return;
    const t = setTimeout(() => setMicError(false), 3000);
    return () => clearTimeout(t);
  }, [micError]);

  // Hardware microphone warmup & Automatic Gain Control (AGC) keeper
  // Keeping an active audio stream with autoGainControl boosts quiet/slow speech so users don't need to shout
  const warmMicStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    let active = true;
    const startWarmMic = async () => {
      if (!handsFree || warmMicStreamRef.current) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            autoGainControl: true,
            noiseSuppression: false,
            echoCancellation: true,
          },
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        warmMicStreamRef.current = stream;
        setWakeError(null);
      } catch {
        // SpeechRecognition will manage permissions if getUserMedia fails
      }
    };

    if (handsFree) {
      void startWarmMic();
    } else {
      if (warmMicStreamRef.current) {
        warmMicStreamRef.current.getTracks().forEach((t) => t.stop());
        warmMicStreamRef.current = null;
      }
    }

    const unlockOnGesture = () => {
      if (handsFree && !warmMicStreamRef.current) {
        void startWarmMic();
      }
    };
    window.addEventListener("pointerdown", unlockOnGesture, { capture: true });
    window.addEventListener("keydown", unlockOnGesture, { capture: true });

    return () => {
      active = false;
      window.removeEventListener("pointerdown", unlockOnGesture, true);
      window.removeEventListener("keydown", unlockOnGesture, true);
      if (warmMicStreamRef.current) {
        warmMicStreamRef.current.getTracks().forEach((t) => t.stop());
        warmMicStreamRef.current = null;
      }
    };
  }, [handsFree]);

  const history = messages.filter(m => m.content).map(m => ({ role: m.role, content: m.content }));

  const handleNavigate = useCallback((path: string, prefill: any, reason: string) => {
    unlockVedaModules();
    storeVedaPrefill(prefill);
    const normalized = normalizeNavPath(path);
    if (isGuidedCreatePath(normalized)) {
      guidedFormPathRef.current = normalized;
    } else {
      guidedEmployeeRef.current = null;
      guidedSalesOrderRef.current = null;
      guidedDocRef.current = null;
      guidedFormPathRef.current = null;
    }
    const label = PATH_LABELS[normalized] || reason || normalized.split("/").filter(Boolean).map(s => s.charAt(0).toUpperCase() + s.slice(1)).join(" ");
    setMessages(p => p.map(m =>
      m.role === "assistant" && !m.complete
        ? { ...m, navigated: { path: normalized, label } }
        : m
    ));
    navigate(normalized);
  }, [navigate]);

  const send = useCallback(async (text: string, fromVoice = false) => {
    if (!text.trim() || thinking) return;
    text = normalizeVoiceTranscript(text);

    const explicitAction = matchExplicitFormAction(text);
    if (explicitAction) {
      const uid = Date.now().toString();
      const aid = `asst-${uid}`;
      if (explicitAction === "close") {
        guidedEmployeeRef.current = null;
        guidedSalesOrderRef.current = null;
        guidedDocRef.current = null;
        guidedFormPathRef.current = null;
        const res = closeActiveFormsAndModals(navigate, resolveAgentPath());
        setMessages(p => [...p,
          { id: uid, role: "user", content: text.trim(), fromVoice },
          { id: aid, role: "assistant", content: res.message, complete: true },
        ]);
        setInput("");
        if (fromVoice) await speak(res.message);
        return;
      }
      guidedEmployeeRef.current = null;
      guidedSalesOrderRef.current = null;
      guidedDocRef.current = null;
      guidedFormPathRef.current = null;
      queueVedaFormAction(explicitAction);
      const actionMsg =
            explicitAction === "save" ? "Saving form now."
            : explicitAction === "preview" ? "Opening preview."
            : explicitAction === "download" ? "Downloading PDF."
            : explicitAction === "browseFolder" ? "Opening folder browser."
            : "Done.";
      setMessages(p => [...p,
        { id: uid, role: "user", content: text.trim(), fromVoice },
        { id: aid, role: "assistant", content: actionMsg, complete: true, toolCalls: [explicitAction === "save" ? "submitCurrentForm" : explicitAction === "preview" ? "previewCurrentDocument" : explicitAction === "download" ? "downloadCurrentDocument" : explicitAction === "browseFolder" ? "browseFolder" : "formAction"] },
      ]);
      setInput("");
      if (fromVoice) await speak(actionMsg);
      return;
    }

    const clickLabel = matchUiClickCommand(text);
    if (clickLabel) {
      const uid = Date.now().toString();
      const aid = `asst-${uid}`;
      const clicked = clickUiControl(clickLabel);
      const clickMsg = clicked.message;
      setMessages(p => [...p,
        { id: uid, role: "user", content: text.trim(), fromVoice },
        { id: aid, role: "assistant", content: clickMsg, complete: true, toolCalls: clicked.ok ? ["clickUiControl"] : [] },
      ]);
      setInput("");
      if (fromVoice) await speak(clickMsg);
      return;
    }

    // Guided kickoff from quick-nav — skip another navigate short-circuit
    const isGuidedKickoff = /\[The .+ form is now open at /.test(text);
    const quick = isGuidedKickoff ? null : matchQuickNavigate(text.trim());
    if (quick) {
      unlockVedaModules();
      const quickPath = quick.path;
      const label = PATH_LABELS[quickPath] || quickPath;
      const rawParty = quick.spokenParty || quick.prefill?.customerName || quick.prefill?.vendorName || quick.prefill?.name;
      const partyHint = rawParty && !looksLikeCreateOrNavPhrase(rawParty) ? rawParty : undefined;
      const uid = Date.now().toString();
      const aid = `asst-${uid}`;
      const isEmployee = /\/employees\//.test(quickPath);
      const isSalesOrder = /\/sales-orders\//.test(quickPath);
      const isDocumentCreate = isGuidedDocumentCreatePath(quickPath);

      // Start local guided sessions BEFORE navigate so the first question is never lost
      let firstAsk = "";
      if (isEmployee) {
        const session = createGuidedEmployeeSession();
        guidedEmployeeRef.current = session;
        guidedSalesOrderRef.current = null;
        guidedDocRef.current = null;
        firstAsk = currentEmployeeQuestion(session);
      } else if (isSalesOrder) {
        const session = createGuidedSalesOrderSession();
        guidedSalesOrderRef.current = session;
        guidedEmployeeRef.current = null;
        guidedDocRef.current = null;
        if (partyHint) {
          const seeded = await applyGuidedSalesOrderAnswer(session, partyHint);
          if (seeded.filled) window.setTimeout(() => dispatchVedaFormFill(seeded.filled!), 40);
        }
        firstAsk = currentSoQuestion(session);
      } else if (isDocumentCreate) {
        const session = createGuidedDocumentSession(quickPath);
        guidedDocRef.current = session;
        guidedEmployeeRef.current = null;
        guidedSalesOrderRef.current = null;
        if (partyHint) {
          const seeded = await applyGuidedDocumentAnswer(session, partyHint);
          if (seeded.filled) window.setTimeout(() => dispatchVedaFormFill(seeded.filled!), 40);
        }
        firstAsk = currentDocQuestion(session);
      }

      const msg = (quick as any).folderReply
        ? (quick as any).folderReply
        : partyHint
        ? `Opening ${label} for ${partyHint}.${firstAsk ? ` ${firstAsk}` : ""}`
        : `Opening ${label}.${firstAsk ? ` ${firstAsk}` : ""}`;
      setMessages(p => [...p,
        { id: uid, role: "user", content: text.trim(), fromVoice },
        { id: aid, role: "assistant", content: msg, complete: true, navigated: { path: quickPath, label }, toolCalls: firstAsk ? ["navigateTo"] : ["navigateTo"] },
      ]);
      setInput("");
      if (quick.prefill) storeVedaPrefill(quick.prefill);
      if (isGuidedCreatePath(quickPath)) {
        guidedFormPathRef.current = quickPath;
      } else if (!firstAsk) {
        guidedEmployeeRef.current = null;
        guidedSalesOrderRef.current = null;
        guidedDocRef.current = null;
        guidedFormPathRef.current = null;
      } else {
        guidedFormPathRef.current = quickPath;
      }
      navigate(normalizeNavPath(quickPath));
      if (quick.prefill) {
        window.setTimeout(() => {
          dispatchFill(quick.prefill);
        }, 200);
      }
      if (fromVoice) await speak(firstAsk || msg);
      else if (firstAsk) void speak(firstAsk);

      // Local guided create already asked the first field above
      if (isEmployee || isSalesOrder || isDocumentCreate) {
        return;
      }

      // Directory create (customer/vendor dialog) → LLM guided kickoff
      if (/vedaNew=1/.test(quickPath)) {
        const known = guidedCreateKickoffHint(quickPath, partyHint);
        const kickoff = `[The ${label} form is now open at ${quickPath}. ${known}]`;
        const gid = `asst-guide-${uid}`;
        setMessages(p => [...p, { id: gid, role: "assistant", content: "", toolCalls: [] }]);
        setThinking(true);
        abortRef.current = new AbortController();
        let full = "";
        try {
          await streamChat(
            [...history, { role: "user", content: text.trim() }, { role: "user", content: kickoff }],
            memory,
            chunk => { full += chunk; setMessages(p => p.map(m => m.id === gid ? { ...m, content: full } : m)); },
            tool => setMessages(p => p.map(m => m.id === gid ? { ...m, toolCalls: [...(m.toolCalls ?? []), tool] } : m)),
            (path, prefill, reason) => handleNavigate(path, prefill, reason),
            abortRef.current.signal,
            dispatchFill,
            (action) => dispatchVedaFormAction(action),
            handleDocumentUpdated,
            (dt, id, recipients, docNumber) => { void handleVedaEmail(dt, id, recipients, docNumber); },
            quickPath,
            selectedCompany?.id,
          );
          const reply = looksLikeHardFailure(full) ? planSoftRecovery(text.trim()).message : full;
          setMessages(p => p.map(m => m.id === gid ? { ...m, complete: true, content: reply || SOFT_CLARIFY } : m));
          if (fromVoice && reply) await speak(isGuidedCreatePath(quickPath) ? reply.slice(0, 120) : reply);
        } catch (e: any) {
          if (e.name !== "AbortError") {
            const recovery = planSoftRecovery(text.trim());
            setMessages(p => p.map(m => m.id === gid ? { ...m, complete: true, content: recovery.message } : m));
            if (fromVoice) await speak(recovery.message);
          }
        } finally {
          setThinking(false);
          abortRef.current = null;
        }
      }
      return;
    }
    const uid = Date.now().toString();
    const aid = `asst-${uid}`;
    const agentPath = resolveAgentPath();

    const docViewEdit = matchDocViewEditAction(text, agentPath);
    if (docViewEdit) {
      unlockVedaModules();
      navigate(docViewEdit.path);
      const navMsg = `Opened ${docViewEdit.label}.`;
      setMessages(p => [...p,
        { id: uid, role: "user", content: text.trim(), fromVoice },
        { id: aid, role: "assistant", content: navMsg, complete: true, toolCalls: ["navigateTo"], navigated: { path: docViewEdit.path, label: docViewEdit.label } },
      ]);
      setInput("");
      if (fromVoice) await speak(navMsg);
      return;
    }

    const lastAsst = [...messages].reverse().find(m => m.role === "assistant" && m.content)?.content || "";
    // Guided: never send wake/filler into fields — use exact cleaned user words only
    let answerText = text.trim();
    if (isGuidedCreatePath(agentPath) || guidedEmployeeRef.current || guidedSalesOrderRef.current || guidedDocRef.current) {
      const cleaned = sanitizeGuidedAnswer(answerText);
      if (!cleaned) return;
      answerText = cleaned;
    }

    // Local employee guided session — instant fill, no LLM
    if (guidedEmployeeRef.current && /\/employees/.test(agentPath)) {
      const session = guidedEmployeeRef.current;
      const result = applyGuidedEmployeeAnswer(session, answerText);
      if (result.filled) {
        window.setTimeout(() => queueVedaFormFill(result.filled!), 40);
      }
      setMessages(p => [...p,
        { id: uid, role: "user", content: answerText, fromVoice },
        { id: aid, role: "assistant", content: result.nextAsk, complete: true, toolCalls: result.filled ? ["fillCurrentForm"] : [] },
      ]);
      setInput("");
      if (result.done) {
        queueVedaFormAction("save");
        guidedEmployeeRef.current = null;
      }
      if (fromVoice) await speak(result.nextAsk);
      return;
    }

    // Local sales-order guided session — continuous ask + live fill, then preview
    if (guidedSalesOrderRef.current && /\/sales-orders/.test(agentPath)) {
      const session = guidedSalesOrderRef.current;
      setInput("");
      const result = await applyGuidedSalesOrderAnswer(session, answerText);
      if (result.filled) {
        window.setTimeout(() => queueVedaFormFill(result.filled!), 40);
      }
      setMessages(p => [...p,
        { id: uid, role: "user", content: answerText, fromVoice },
        { id: aid, role: "assistant", content: result.nextAsk, complete: true, toolCalls: result.filled ? ["fillCurrentForm"] : [] },
      ]);
      if (result.done) {
        queueVedaFormAction("preview");
        guidedSalesOrderRef.current = null;
      }
      if (fromVoice) await speak(result.nextAsk);
      return;
    }

    // Local document guided session (PQ / PO / invoice / quotation / …)
    if (guidedDocRef.current && isGuidedDocumentCreatePath(agentPath)) {
      const session = guidedDocRef.current;
      setInput("");
      const result = await applyGuidedDocumentAnswer(session, answerText);
      if (result.filled) {
        window.setTimeout(() => dispatchVedaFormFill(result.filled!), 40);
      }
      setMessages(p => [...p,
        { id: uid, role: "user", content: answerText, fromVoice },
        { id: aid, role: "assistant", content: result.nextAsk, complete: true, toolCalls: result.filled ? ["fillCurrentForm"] : result.done ? ["submitCurrentForm"] : [] },
      ]);
      if (result.done) {
        dispatchVedaFormAction("save");
        guidedDocRef.current = null;
      }
      if (fromVoice) await speak(result.nextAsk);
      return;
    }

    dispatchOptimisticGuidedFill(lastAsst, answerText, agentPath);
    setMessages(p => [...p,
      { id: uid, role: "user", content: answerText, fromVoice },
      { id: aid, role: "assistant", content: "", toolCalls: [] },
    ]);
    setInput(""); setThinking(true);
    abortRef.current = new AbortController();
    let full = "";
    try {
      const userContent = `${answerText}${guidedAnswerHint(agentPath)}`;
      await streamChat(
        [...history, { role: "user", content: userContent }],
        memory,
        chunk => { full += chunk; setMessages(p => p.map(m => m.id === aid ? { ...m, content: full } : m)); },
        tool => setMessages(p => p.map(m => m.id === aid ? { ...m, toolCalls: [...(m.toolCalls ?? []), tool] } : m)),
        (path, prefill, reason) => {
          if (isGuidedCreatePath(path)) guidedFormPathRef.current = path;
          handleNavigate(path, prefill, reason);
        },
        abortRef.current.signal,
        dispatchFill,
        (action) => queueVedaFormAction(action),
        handleDocumentUpdated,
        (dt, id, recipients, docNumber) => { void handleVedaEmail(dt, id, recipients, docNumber); },
        agentPath,
        selectedCompany?.id,
      );
      if (looksLikeHardFailure(full) || !full.trim()) {
        const recovery = planSoftRecovery(answerText);
        let firstAsk = "";
        if (recovery.path) {
          unlockVedaModules();
          const path = recovery.path;
          if (/\/employees\//.test(path)) {
            const session = createGuidedEmployeeSession();
            guidedEmployeeRef.current = session;
            guidedSalesOrderRef.current = null;
            guidedDocRef.current = null;
            firstAsk = currentEmployeeQuestion(session);
          } else if (/\/sales-orders\//.test(path)) {
            const session = createGuidedSalesOrderSession();
            guidedSalesOrderRef.current = session;
            guidedEmployeeRef.current = null;
            guidedDocRef.current = null;
            firstAsk = currentSoQuestion(session);
          } else if (isGuidedDocumentCreatePath(path)) {
            const session = createGuidedDocumentSession(path);
            guidedDocRef.current = session;
            guidedEmployeeRef.current = null;
            guidedSalesOrderRef.current = null;
            firstAsk = currentDocQuestion(session);
          }
          guidedFormPathRef.current = path;
          navigate(normalizeNavPath(path));
        }
        const msg = firstAsk ? `${recovery.message.replace(/Tell me what to fill in, or say it again\./, "").trim()} ${firstAsk}` : recovery.message;
        setMessages(p => p.map(m => m.id === aid ? {
          ...m,
          complete: true,
          content: msg,
          navigated: recovery.path && recovery.label ? { path: recovery.path, label: recovery.label } : undefined,
          toolCalls: recovery.path ? ["navigateTo"] : [],
        } : m));
        if (fromVoice) await speak(firstAsk || msg);
      } else {
        const inv = full.match(/\b(INV-\d+)\b/);
        const qt = full.match(/\b(QT-\d+)\b/);
        if (inv) { setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, docRef: { number: inv[1], path: "/invoices" } } : m)); appendMemory(`Created invoice ${inv[1]}`); }
        else if (qt) { setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, docRef: { number: qt[1], path: "/quotations" } } : m)); appendMemory(`Created quotation ${qt[1]}`); }
        else { setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true } : m)); }
        if (fromVoice && full) await speak(isGuidedCreatePath(agentPath) ? full.slice(0, 120) : full);
      }
    } catch (e: any) {
      if (e.name !== "AbortError") {
        const recovery = planSoftRecovery(answerText);
        let firstAsk = "";
        if (recovery.path) {
          unlockVedaModules();
          const path = recovery.path;
          if (/\/employees\//.test(path)) {
            const session = createGuidedEmployeeSession();
            guidedEmployeeRef.current = session;
            guidedSalesOrderRef.current = null;
            guidedDocRef.current = null;
            firstAsk = currentEmployeeQuestion(session);
          } else if (/\/sales-orders\//.test(path)) {
            const session = createGuidedSalesOrderSession();
            guidedSalesOrderRef.current = session;
            guidedEmployeeRef.current = null;
            guidedDocRef.current = null;
            firstAsk = currentSoQuestion(session);
          } else if (isGuidedDocumentCreatePath(path)) {
            const session = createGuidedDocumentSession(path);
            guidedDocRef.current = session;
            guidedEmployeeRef.current = null;
            guidedSalesOrderRef.current = null;
            firstAsk = currentDocQuestion(session);
          }
          guidedFormPathRef.current = path;
          navigate(normalizeNavPath(path));
        }
        const msg = /company/i.test(String(e?.message || ""))
          ? "Please select a company first, then say that again."
          : firstAsk
            ? `${recovery.message.replace(/Tell me what to fill in, or say it again\./, "").trim()} ${firstAsk}`
            : recovery.message;
        setMessages(p => p.map(m => m.id === aid ? {
          ...m,
          complete: true,
          content: msg,
          navigated: recovery.path && recovery.label ? { path: recovery.path, label: recovery.label } : undefined,
          toolCalls: recovery.path ? ["navigateTo"] : [],
        } : m));
        if (fromVoice) await speak(firstAsk || msg);
      }
    } finally { setThinking(false); abortRef.current = null; }
  }, [thinking, history, memory, handleNavigate, resolveAgentPath, dispatchFill, messages, selectedCompany?.id, handleDocumentUpdated, handleVedaEmail, navigate]);

  const submit = () => send(input);
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); }
  };

  // Panel mic: one tap starts listening; utterance ends on pause (silence) — not tap-to-stop.
  const mic = async () => {
    if (thinking || transcribing) return;
    // Second tap only cancels if already listening (escape hatch)
    if (panelListening || convState === "listening") {
      panelListenAbortRef.current?.abort();
      setPanelListening(false);
      setConvState("idle");
      setConvText("");
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setVoiceError("Voice listening needs Chrome or Edge. Say \"Veda\" with hands-free, or type instead.");
      return;
    }
    setVoiceError(null);
    setMicError(false);
    setPanelListening(true);
    setConvState("listening");
    setConvText("");
    const ctrl = new AbortController();
    panelListenAbortRef.current = ctrl;
    try {
      while (!ctrl.signal.aborted) {
        setConvState("listening");
        setConvText("");
        const t = await listenForCommand(text => setConvText(text), ctrl.signal);
        if (ctrl.signal.aborted) break;
        const trimmed = t.trim();
        if (!trimmed) {
          setVoiceError("Couldn't catch that — listening again.");
          continue;
        }
        if (/^(?:stop|exit|quit|bye|goodbye|cancel|turn\s+off\s+voice|stop\s+listening)$/i.test(trimmed)) {
          await speak("Voice mode stopped.");
          break;
        }
        setVoiceError(null);
        setConvState("processing");
        await send(trimmed, true);
        if (ctrl.signal.aborted) break;
        setConvState("speaking");
        await speak("What would you like to do next?");
      }
    } catch {
      setVoiceError("Voice listening failed — try again or type instead.");
    } finally {
      setPanelListening(false);
      setConvState("idle");
      setConvText("");
      panelListenAbortRef.current = null;
    }
  };

  const stopAudio = () => {
    window.speechSynthesis?.cancel();
    _browserTtsResolve?.();
  };
  const clear = () => { stopAudio(); setMessages([]); };
  const close = () => { stopAudio(); setOpen(false); };

  const panelInner = (
    <div className="flex flex-col h-full w-full overflow-hidden bg-card text-card-foreground">
      {/* Header — Clean Gemini-style */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-blue-600 via-indigo-500 to-sky-400 text-white flex items-center justify-center shadow-xs">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-foreground">Veda</span>
        </div>
        <div className="flex items-center gap-1">
          {wakeSupported && (
            <button
              onClick={toggleHandsFree}
              title={
                wakeError
                  ? "Mic blocked by browser"
                  : handsFree
                  ? "Hands-free voice ON (say 'Veda')"
                  : "Turn on hands-free voice"
              }
              className={cn(
                "relative w-7 h-7 flex items-center justify-center rounded-lg transition-colors",
                wakeError
                  ? "text-yellow-600 hover:bg-yellow-500/10"
                  : handsFree
                  ? "text-primary hover:bg-primary/10"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              )}
            >
              <Radio className="h-3.5 w-3.5" />
              {handsFree && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-primary" />
              )}
            </button>
          )}
          {hasMessages && (
            <button
              onClick={clear}
              title="New chat"
              className="w-7 h-7 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <Plus className="h-4 w-4" />
            </button>
          )}
          <button
            onClick={toggleDocked}
            title={isDocked ? "Float panel" : "Dock to side"}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            {isDocked ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <Columns className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            onClick={close}
            title="Close"
            className="w-7 h-7 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto min-h-0 px-4 py-4">
        {!hasMessages ? (
          /* ── Gemini Welcome ── */
          <div className="flex flex-col items-center justify-center min-h-[320px] py-4">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-500 to-sky-400 text-white flex items-center justify-center shadow-lg shadow-primary/20 mb-3.5">
              <Sparkles className="h-6 w-6" />
            </div>

            <h2 className="text-xl font-semibold tracking-tight text-foreground text-center">
              Where should we start?
            </h2>
            <p className="text-xs text-muted-foreground mt-1 text-center max-w-[260px]">
              Ask questions, run reports, or navigate BizOne
            </p>



            {voiceError && (
              <p className="mt-2 text-xs text-red-600 text-center max-w-sm px-2">{voiceError}</p>
            )}

            {/* Prompt Starters */}
            <div className="w-full flex flex-col gap-2 mt-5">
              {SUGGESTIONS.map(s => (
                <button
                  key={s.label}
                  onClick={() => send(s.label)}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-border/70 bg-card hover:bg-muted/60 text-left text-xs text-foreground/85 hover:text-foreground transition-all hover:border-primary/40 hover:shadow-xs group cursor-pointer"
                >
                  <span className="text-base group-hover:scale-110 transition-transform shrink-0">{s.icon}</span>
                  <span className="font-medium flex-1 truncate">{s.label}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* ── Chat thread ── */
          <div className="space-y-4">
            {messages.map(msg => (
              <div key={msg.id} className={cn(
                "flex gap-2.5",
                msg.role === "user" ? "justify-end" : "justify-start",
              )}>
                {msg.role === "assistant" && (
                  <div className="shrink-0 w-6 h-6 rounded-lg bg-gradient-to-tr from-blue-600 via-indigo-500 to-sky-400 text-white flex items-center justify-center mt-0.5 shadow-xs">
                    <Sparkles className="h-3 w-3" />
                  </div>
                )}

                <div className={cn(
                  "flex flex-col gap-1.5",
                  msg.role === "user" ? "items-end max-w-[80%]" : "items-start max-w-[85%]",
                )}>
                  {/* Tool badges */}
                  {msg.toolCalls && msg.toolCalls.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {msg.toolCalls.map((tc, i) => {
                        const done = !!msg.complete;
                        const icon = done
                          ? <CheckCircle2 className="h-2.5 w-2.5 text-emerald-500" />
                          : tc === "getFinancialStats" ? <BarChart2 className="h-2.5 w-2.5" />
                          : tc === "navigateTo" ? <Navigation className="h-2.5 w-2.5" />
                          : <Loader2 className="h-2.5 w-2.5 animate-spin" />;
                        return (
                          <span key={i} className={cn(
                            "text-xs rounded-full px-2 py-0.5 flex items-center gap-1 border",
                            done
                              ? "bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-400"
                              : "bg-muted border-border text-muted-foreground",
                          )}>
                            {icon}
                            {TOOL_LABELS[tc] || tc}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Navigation chip */}
                  {msg.navigated && (
                    <span className="text-xs rounded-full px-2.5 py-1 flex items-center gap-1 bg-blue-50 border border-blue-200 text-blue-700 dark:bg-blue-950/30 dark:border-blue-800 dark:text-blue-400">
                      <Navigation className="h-2.5 w-2.5" />
                      Opened {msg.navigated.label}
                    </span>
                  )}

                  {/* Bubble */}
                  {(msg.content || msg.role === "assistant") && (
                    <div className={cn(
                      "text-sm leading-relaxed",
                      msg.role === "user"
                        ? "bg-primary text-primary-foreground px-3.5 py-2.5 rounded-2xl rounded-tr-sm"
                        : "text-foreground bg-muted/30 px-3.5 py-2.5 rounded-2xl rounded-tl-sm border border-border/40",
                    )}>
                      {msg.content ? (
                        <MarkdownText text={msg.content} />
                      ) : (
                        <div className="flex gap-1 items-center h-4">
                          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40 animate-bounce [animation-delay:0ms]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40 animate-bounce [animation-delay:150ms]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40 animate-bounce [animation-delay:300ms]" />
                        </div>
                      )}
                      {msg.docRef && canOpenPath(msg.docRef.path) && (
                        <button
                          onClick={() => { navigate(msg.docRef!.path); close(); }}
                          className="mt-2 flex items-center gap-1 text-xs text-primary hover:underline underline-offset-2"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Open {msg.docRef.number}
                        </button>
                      )}
                    </div>
                  )}

                  {msg.role === "assistant" && msg.content && (
                    <button
                      onClick={() => speak(msg.content)}
                      className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <Volume2 className="h-3 w-3" />
                      Listen
                    </button>
                  )}
                </div>

                {msg.role === "user" && (
                  <div className="shrink-0 w-6 h-6 rounded-lg bg-muted text-foreground/60 flex items-center justify-center text-xs font-bold mt-0.5">
                    Y
                  </div>
                )}
              </div>
            ))}

            {/* Assistant Thinking / Processing (fallback indicator before response stream) */}
            {(thinking || convState === "processing") && !panelListening && convState !== "listening" && (
              <div className="flex justify-start gap-2.5 animate-in fade-in duration-200">
                <div className="shrink-0 w-6 h-6 rounded-lg bg-gradient-to-tr from-blue-600 via-indigo-500 to-sky-400 text-white flex items-center justify-center mt-0.5 shadow-xs">
                  <Sparkles className="h-3.5 w-3.5 animate-spin text-white" />
                </div>
                <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl rounded-tl-sm bg-muted/40 border border-border/50 text-foreground text-sm">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                  <span className="text-xs text-muted-foreground font-medium">Thinking…</span>
                </div>
              </div>
            )}

            <div ref={endRef} className="h-px w-full shrink-0" />
          </div>
        )}
      </div>

      {/* ── Bottom Input Capsule (Gemini Style — Always Present) ── */}
      <div className="shrink-0 border-t border-border/70 px-3.5 pt-3 pb-3 bg-card">
        <div className={cn(
          "flex flex-col bg-muted/40 border border-border/80 rounded-2xl p-2.5 transition-all shadow-xs",
          "focus-within:ring-2 focus-within:ring-primary/25 focus-within:border-primary/40 focus-within:bg-background",
          (panelListening || convState === "listening") && "ring-2 ring-primary/40 border-primary/50 bg-primary/5"
        )}>
          <textarea
            ref={inputRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={onKey}
            placeholder={(panelListening || convState === "listening") ? "Listening… speak then pause" : "Ask Veda anything…"}
            rows={1}
            disabled={thinking || panelListening || transcribing}
            className="w-full resize-none bg-transparent text-sm focus:outline-none disabled:opacity-50 min-h-[32px] max-h-[120px] overflow-y-auto px-1 py-0.5 placeholder:text-muted-foreground/60 leading-relaxed"
            onInput={e => {
              const el = e.currentTarget;
              el.style.height = "auto";
              el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
            }}
          />

          <div className="flex items-center justify-between mt-1 pt-1.5 border-t border-border/30">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
              {panelListening || convState === "listening" ? (
                <span className="flex items-center gap-1.5 text-primary font-medium truncate">
                  <span className="w-2 h-2 rounded-full bg-red-500 animate-ping shrink-0" />
                  <AudioWave active={true} color="bg-primary" />
                  <span className="truncate max-w-[170px]">{convText ? `"${convText}"` : "Listening…"}</span>
                </span>
              ) : thinking || convState === "processing" ? (
                <span className="flex items-center gap-1.5 text-primary">
                  <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                  Thinking…
                </span>
              ) : convState === "speaking" ? (
                <span className="flex items-center gap-1.5 text-primary">
                  <AudioWave active={true} color="bg-primary" />
                  Speaking…
                </span>
              ) : (
                <span className="text-[11px] text-muted-foreground/70">
                  {handsFree ? 'Say "Veda" or type' : 'Press Enter to send'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1">
              {thinking && (
                <button
                  onClick={() => abortRef.current?.abort()}
                  className="w-7 h-7 rounded-full border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                  title="Stop generating"
                >
                  <Square className="h-3 w-3" />
                </button>
              )}
              <div className="relative">
                <button
                  onClick={mic}
                  disabled={transcribing || thinking}
                  title={micError ? "Mic access denied" : (panelListening || convState === "listening") ? "Cancel listening" : "Voice input (ends on pause)"}
                  className={cn(
                    "w-7 h-7 rounded-full flex items-center justify-center transition-all",
                    micError
                      ? "bg-red-100 text-red-500 dark:bg-red-950/40"
                      : (panelListening || convState === "listening")
                      ? "bg-primary text-white shadow-md shadow-primary/30 ring-2 ring-primary/50 animate-pulse"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted",
                  )}
                >
                  <Mic className="h-3.5 w-3.5" />
                </button>
                {micError && (
                  <div className="absolute bottom-full right-0 mb-1.5 whitespace-nowrap text-[11px] bg-red-600 text-white px-2 py-0.5 rounded pointer-events-none">
                    Mic denied
                  </div>
                )}
              </div>
              <button
                onClick={submit}
                disabled={!input.trim() || thinking || panelListening}
                className={cn(
                  "w-7 h-7 rounded-full flex items-center justify-center transition-all",
                  input.trim() && !thinking && !panelListening
                    ? "bg-primary text-primary-foreground hover:bg-primary/90 shadow-xs cursor-pointer"
                    : "bg-muted text-muted-foreground opacity-40 cursor-not-allowed"
                )}
                title="Send"
              >
                <Send className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>
        <p className="text-[10px] text-muted-foreground/60 text-center mt-1.5">
          Veda can make mistakes. Verify important financial info.
        </p>
      </div>
    </div>
  );

  return (
    <>
      {/* ── Active Voice Floating Pill when panel is closed ── */}
      {!open && convState !== "idle" && (
        <div className="fixed bottom-20 right-6 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-background border border-primary/40 shadow-2xl animate-in slide-in-from-bottom-2 duration-200">
          <div className="flex items-center justify-center w-7 h-7 rounded-full bg-primary text-primary-foreground shrink-0">
            {convState === "listening" ? (
              <Mic className="h-4 w-4 animate-pulse text-white" />
            ) : convState === "processing" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4 animate-pulse" />
            )}
          </div>
          <div className="flex flex-col text-xs max-w-[260px]">
            <span className="font-semibold text-primary">
              {convState === "greeting" ? "Veda awake" : convState === "listening" ? "Listening…" : convState === "speaking" ? "Speaking…" : "Processing…"}
            </span>
            <span className="truncate text-foreground/80">{convText || "Speak your command"}</span>
          </div>
          <button
            onClick={stopConversation}
            className="ml-1 p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted"
            title="Stop listening (Esc)"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}


      {/* ── Veda Panel: Docked (Gemini side panel) or Floating ── */}
      {open && (
        isDocked ? (
          isMobile ? (
            <>
              {/* Mobile / Tablet: Slide-over drawer */}
              <div
                className="fixed inset-0 bg-black/40 z-40 backdrop-blur-sm animate-in fade-in duration-200"
                onClick={close}
              />
              <div className="fixed inset-y-0 right-0 w-full sm:w-[360px] z-50 flex flex-col bg-card border-l border-border shadow-2xl animate-in slide-in-from-right duration-300">
                {panelInner}
              </div>
            </>
          ) : (
            /* Desktop: Docked right sidebar (decreased width so dashboard numbers never cramp) */
            <aside
              aria-label="Veda AI Assistant Panel"
              className="flex flex-col w-[320px] sm:w-[350px] xl:w-[370px] h-full min-h-0 max-h-full overflow-hidden shrink-0 border-l border-border bg-card z-30 shadow-sm transition-all duration-300"
            >
              {panelInner}
            </aside>
          )
        ) : (
          /* Floating window mode (user preference toggle) */
          <div className="fixed top-14 right-6 z-50 pointer-events-none flex flex-col items-end">
            <div className="pointer-events-auto flex flex-col w-[350px] sm:w-[380px] h-[580px] max-h-[85vh] bg-card border border-border rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
              {panelInner}
            </div>
          </div>
        )
      )}
    </>
  );
}
