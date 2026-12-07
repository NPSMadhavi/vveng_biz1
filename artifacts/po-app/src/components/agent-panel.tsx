import { useState, useRef, useEffect, useCallback } from "react";
import { currencyEcho, speakCurrency } from "@/lib/ai-agent-money";
import {
  getSpeechVoicePrefs,
  shouldAcceptTranscript,
  voiceStateLabel,
  type VoiceConvState,
} from "@/lib/ai-agent-voice";
import { humanizeForSpeech } from "@/lib/ai-agent-speak-style";
import {
  installVoiceTimelineGlobals,
  voiceTimelineMark,
  voiceTimelinePrint,
} from "@/lib/ai-agent-voice-timeline";
import {
  attachVoiceVisibilityHandlers,
  cancelSpeak as runtimeCancelSpeak,
  classifyTranscriptEcho,
  configureVoiceRuntime,
  endSessionToIdle,
  enterListening,
  enterThinking,
  getLastSpokenText,
  getMicPhase,
  isSpeakingNow,
  subscribeSpeaking,
  isVoiceUnlocked,
  needsVoiceUnlock,
  playWakeChime as runtimePlayWakeChime,
  setTtsDegradedHandler,
  setVoiceUnavailableHandler,
  speakText as runtimeSpeakText,
  startVoiceRuntime,
  stopVoiceRuntime,
  unlockVoiceAudio,
  warmVoiceServices,
  prepareWakeGreeting,
  getWakeGreetingPhrase,
  lastHeardSpeechAt,
} from "@/lib/ai-agent-voice-runtime";
import {
  beginPendingAssistantListen,
  cancelPendingAssistantListen,
  clearPendingAssistantListen,
  configureAssistantEmit,
  emitAssistantMessage,
  speakAssistant,
  speakOnce,
  type AssistantEmitKind,
} from "@/lib/ai-agent-assistant-emit";
import {
  classifyEchoDrop,
  ECHO_TAIL_MS as ECHO_TAIL_MS_SHARED,
  isWakeOnlyUtterance,
  overlapsSpokenText,
} from "@/lib/ai-agent-echo-guard";

installVoiceTimelineGlobals();
import {
  acquireSharedMic,
  getSharedMicStream,
  getMicStats,
  releaseSharedMic,
  startLocalVad,
  recordVoiceMetric,
  getVoiceMetrics,
  vadConfigForSensitivity,
  ResponseGenerationGuard,
  MIC_CONSTRAINTS,
} from "@/lib/ai-agent-voice-engine";

const _responseGen = new ResponseGenerationGuard();

try {
  if (typeof window !== "undefined") {
    (window as any).__vedaVoiceMetrics = getVoiceMetrics;
    (window as any).__vedaMicStats = getMicStats;
  }
} catch { /* ignore */ }
import {
  Send, Mic, Volume2, Loader2, Sparkles, ExternalLink,
  Square, BarChart2, Navigation, X, CheckCircle2, Plus, Radio,
  PanelRightClose, Columns, Maximize2, Minimize2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/auth-context";
import { NAV_ROUTES, resolveNav, findNavByKey, getParentListRoute } from "@/lib/ai-agent-nav";
import { CATALOG_GROUPS, CATALOG_PAGES, pageCatalogForServer, pagesInGroup, speakableLabel, labelFromPath, moduleForPath, visibleSidebarPaths } from "@/lib/ai-agent-page-catalog";
import {
  collectVisibleScreenContext,
  correctSttNameTokens,
  inferEntityFromPath,
  preloadEntityNames,
} from "@/lib/ai-agent-stt-names";
import { markHistoryCleared, useVedaHistorySync } from "@/lib/ai-agent-history-sync";
import { queueVedaFormFill, dispatchVedaFormFill, clearVedaFormFillQueue, scanVisibleFormFields, applyStructuredFormFill, blurGlobalSearchInput, isElementInsideActiveForm, scrollToAskedField } from "@/hooks/useAiAgentFormFill";
import { getActiveVedaForm } from "@/hooks/useAiAgentForm";
import { executeVedaRecordAction, queueVedaRecordAction, type VedaRecordMode } from "@/hooks/useAiAgentActions";
import { queueVedaFormAction, dispatchVedaFormAction } from "@/hooks/useAiAgentFormActions";
import { clickUiControl, matchPickerCommand } from "@/lib/ai-agent-ui-click";
import { findScreenAction, splitOpenThenAct, waitForScreenAction, screenActionReply } from "@/lib/ai-agent-screen-actions";
import {
  clickControl,
  getPendingDestructiveControl,
  handlePickerUtterance,
  setPendingDestructiveControl,
} from "@/lib/ai-agent-ui";
import { matchAssistantWake, getAssistantIdentity, getAssistantName, canonicalAssistantText } from "@/lib/assistant-identity";
import { useAssistantName } from "@/contexts/ai-assistant-context";
import { assertSpeakerForVoice } from "@/lib/speaker-gate";
import {
  dispatchOptimisticGuidedFill,
  guidedAnswerHint,
  isGuidedCreatePath,
  sanitizeGuidedAnswer,
  WAKE_WORD,
  WAKE_TOKEN_RE,
  isWakeWordDetected,
} from "@/lib/ai-agent-optimistic-fill";
import {
  applyGuidedEmployeeAnswer,
  createGuidedEmployeeSession,
  prepareGuidedEmployeeSession,
  currentEmployeeQuestion,
  currentGuidedChoiceOptions,
  guidedSilenceMs,
  quickRepliesForCurrentAsk,
  undoGuidedChoice,
  type GuidedEmployeeSession,
  type GuidedQuickReply,
  type GuidedUndoChip,
} from "@/lib/ai-agent-guided-employee";
import { applySpeechChoiceBias, SILENCE_MS_FREE_TEXT } from "@/lib/ai-agent-choice-resolve";
import {
  applyGuidedSalesOrderAnswer,
  applyPickedPartyToGuidedSalesOrder,
  createGuidedSalesOrderSession,
  currentSoQuestion,
  type GuidedSalesOrderSession,
} from "@/lib/ai-agent-guided-sales-order";
import {
  applyGuidedDocumentAnswer,
  applyPickedPartyToGuidedDocument,
  createGuidedDocumentSession,
  currentDocQuestion,
  guidedDocPartyFromPath,
  isConversationalFormCreatePath,
  isGuidedDocumentCreatePath,
  type GuidedDocumentSession,
} from "@/lib/ai-agent-guided-document";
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
import { vedaAutoSendDocumentEmail, type VedaEmailDocType } from "@/lib/ai-agent-send-email";
import { isUiDesignRequest } from "@/lib/ai-agent-ui-intent";
import { collectFormSnapshot } from "@/lib/ai-agent-form-snapshot";
import { useToast } from "@/hooks/use-toast";

/** Page or record an answer is about (sent by the server as a "show" event). */
type ShowTarget = { path: string; label: string; entity?: string; id?: number; name?: string };

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: string[];
  complete?: boolean;
  docRef?: { number: string; path: string };
  navigated?: { path: string; label: string };
  showTarget?: ShowTarget;
  undoChip?: GuidedUndoChip;
  quickReplies?: GuidedQuickReply[];
  recordMatches?: Array<{
    id: number;
    name: string;
    employeeId?: string;
    department?: string;
    designation?: string;
    joiningDate?: string;
    nationality?: string;
    status?: string;
    email?: string;
    phone?: string;
    matchType?: string;
  }>;
  recordEntity?: string;
  fromVoice?: boolean;
  planSteps?: Array<{ id: string; title: string }>;
  progressNote?: string;
  verified?: boolean;
  verifyClaim?: string;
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
  countRecords: "Counting records",
  queryMetric: "Querying metric",
  listRecords: "Listing records",
  getRecord: "Loading record",
  searchRecords: "Searching records",
  closeDialog: "Closing popup",
  cancelForm: "Closing form",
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

/** Let Veda open any module page in DEV mode even if sidebar assignment would block it. */
function unlockVedaModules() {
  if (!import.meta.env.DEV) return;
  (window as any).__vedaModuleUnlock = true;
  try { sessionStorage.setItem("veda_module_unlock", "1"); } catch {}
}
export function isVedaModuleUnlocked(): boolean {
  if (!import.meta.env.DEV || typeof window === "undefined") return false;
  if ((window as any).__vedaModuleUnlock) return true;
  try { return sessionStorage.getItem("veda_module_unlock") === "1"; } catch { return false; }
}

/**
 * "open projects" for a user without the Projects module: go where the sidebar's own "Projects" link
 * goes (a page they can open) instead of refusing. Create/edit pages are never redirected.
 */
function resolveAccessiblePath(path: string, hasModuleAccess: (m: any) => boolean): string {
  const clean = String(path || "").split("?")[0].replace(/\/+$/, "") || "/";
  if (/\/(?:new|edit)$/.test(clean) || /[?&]vedaNew=1/.test(path)) return path;
  const entry = NAV_ROUTES.find(r => r.path === clean);
  const mod = entry?.module || moduleForPath(clean);
  if (!mod || hasModuleAccess(mod)) return path;
  const want = speakableLabel(entry?.label || "").toLowerCase();
  if (!want) return path;
  const visible = visibleSidebarPaths();
  const page = CATALOG_PAGES.find(p => !p.hidden && p.path !== clean
    && speakableLabel(p.label).toLowerCase() === want
    && (!visible || visible.has(p.path)));
  if (!page) return path;
  const pageMod = moduleForPath(page.path);
  if (pageMod && !hasModuleAccess(pageMod)) return path;
  return page.path;
}

/** Route entry with its path swapped for the accessible sidebar page, when resolveAccessiblePath finds one. */
function accessibleNavEntry<T extends { path: string; module?: string }>(entry: T, isNew: boolean, hasModuleAccess: (m: any) => boolean): T {
  if (isNew) return entry;
  const alt = resolveAccessiblePath(entry.path, hasModuleAccess);
  return alt === entry.path ? entry : { ...entry, path: alt, module: undefined };
}

function checkPathAccess(path: string, hasModuleAccess: (m: any) => boolean): { allowed: boolean; label?: string } {
  const clean = path.split("?")[0].replace(/\/new$/, "");
  const entry = NAV_ROUTES.find(r => r.path === clean || r.newPath === path.split("?")[0]);
  if (entry?.module && !hasModuleAccess(entry.module)) {
    return { allowed: false, label: entry.label };
  }
  return { allowed: true };
}

/**
 * "open the employee id 164", "show customer Acme Corp", "edit employee Prem Sai": one record, not a page.
 * Mirrors openRecordRequest() on the server; "open employees", "open employee list/form/payroll" stay page navigation.
 */
function looksLikeOneRecordOpen(t: string): boolean {
  t = canonicalAssistantText(t); // company assistant name → built-in wake word
  const m = t.match(/^(?:can\s+you\s+|could\s+you\s+|please\s+|veda\s+)*(?:open|show|view|display|pull\s+up|bring\s+up|edit)\s+(?:me\s+)?(?:the\s+)?(?:employee|employees|empolyee|staff|worker|customer|customers|client|clients|vendor|vendors|supplier|suppliers)(?:['’]s)?\s+(.+)$/i);
  if (!m) return false;
  const ident = m[1]
    .replace(/^(?:with\s+(?:the\s+)?)?(?:(?:employee\s+)?(?:(?:id|code|number|no)\b\.?|#)\s*(?:is\s+|of\s+|=\s*)?|named\s+|called\s+)/i, "")
    .replace(/(?:\s+(?:profile|details?|record|page|in\s+(?:view|edit)\s+mode|for\s+editing|please|now))+$/i, "")
    .replace(/[.!?]+$/, "")
    .trim();
  if (!ident) return false;
  if (/^(?:list|lists|page|module|screen|form|new|all|management|section|tab|directory|details?|profile|record)$/i.test(ident)) return false;
  if (/\b(?:payroll|payslip|salary|form|create|add)\b/i.test(ident)) return false;
  if (/^(?:it|him|her|them|this|that|the|his|their)$/i.test(ident)) return false;
  return ident.split(/\s+/).length <= 6;
}

function looksLikePageNavOnly(command: string): boolean {
  command = canonicalAssistantText(command); // company assistant name → built-in wake word
  const t = command.toLowerCase().trim();
  const hasNavVerb = /^(?:can\s+you\s+|could\s+you\s+|please\s+|veda\s+)*(?:go\s*to|goto|open|show|navigate\s*to|take\s+me\s+to|switch\s+to)\b/i.test(t);
  if (!hasNavVerb) {
    // Also allow bare exact page/group names like "Dashboard." or "Employees" (no question mark)
    if (/\?/.test(t)) return false;
    const clean = t.replace(/^(?:veda|please)\s+/i, "").replace(/[.!]+$/g, "").trim();
    if (!clean || clean.split(/\s+/).length > 3) return false;
    return NAV_ROUTES.some((r) => r.label.toLowerCase() === clean || r.aliases.includes(clean));
  }
  if (/\b(?:inv-|qt-|po-|do-|pi-)\w*\d+/i.test(t)) return false;
  if (looksLikeOneRecordOpen(t)) return false; // "open employee id 164" → the server opens that record
  if (/\b(?:details|profile|her|him|that\s+one|first\s+one|second\s+one|latest|last|recent|confirmed|draft|paid|void|for|with|from|about|total|how\s+many|what|which)\b/i.test(t)) return false;
  return true;
}

function resolveCandidateSelection(
  command: string,
  candidates: any[],
): any | null {
  if (!candidates || candidates.length === 0) return null;
  const t = command.toLowerCase().trim();
  if (/^(?:the\s+)?(?:first|1st|one|1)(?:\s+one)?$/i.test(t)) return candidates[0] ?? null;
  if (/^(?:the\s+)?(?:second|2nd|two|2)(?:\s+one)?$/i.test(t)) return candidates[1] ?? null;
  if (/^(?:the\s+)?(?:third|3rd|three|3)(?:\s+one)?$/i.test(t)) return candidates[2] ?? null;
  if (candidates.length === 1 && /^(?:yes|yeah|that\s+one|confirm|only\s+.+)$/i.test(t)) return candidates[0];

  const cleanAttr = t.replace(/^(?:the\s+|only\s+|open\s+|show\s+)/i, "").replace(/\s+(?:one|record|employee)$/i, "").trim();
  if (cleanAttr.length >= 2) {
    const byAttr = candidates.filter((c) => {
      const hay = `${c.name || ""} ${c.department || ""} ${c.designation || ""} ${c.employeeId || ""}`.toLowerCase();
      return hay.includes(cleanAttr);
    });
    if (byAttr.length === 1) return byAttr[0];
    // Prefer exact name match if multiple contain the word (e.g. "only Madhavi" -> "Madhavi" over "MADHAVI MLA")
    const exactName = candidates.find((c) => String(c.name || "").toLowerCase() === cleanAttr);
    if (exactName) return exactName;
  }
  return null;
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
function conversationalCreateKickoffHint(path: string, userSaid: string): string {
  const said = String(userSaid || "").replace(/\s+/g, " ").trim().slice(0, 240);
  const quoted = said ? ` User said: "${said}".` : "";
  if (/\/assets\//.test(path)) {
    return (
      `CONVERSATIONAL CREATE (not a form wizard).${quoted} ` +
      "Understand the full request like a helpful colleague. " +
      "If the user already gave details, call fillCurrentForm ONCE with every field you can extract " +
      "(type=asset name, category, serial, manufacturer, location, purchaseDate, cost, description; status=available and condition=new are fine defaults). " +
      "Do NOT invent values. Do NOT ask Asset name? then Asset category? one-by-one. " +
      "If name or category is missing, ask ONE short natural question covering what is still needed. " +
      "When enough is filled, ask if they want you to save. Speak in 1–2 plain sentences."
    );
  }
  if (/\/projects\//.test(path)) {
    return (
      `CONVERSATIONAL CREATE (not a form wizard).${quoted} ` +
      "Fill name/code/description from THIS request in one fillCurrentForm when possible (never reuse names from earlier chats). " +
      "Only Project Name is required; code, description, budget, start and end date are optional — never demand them or list them. " +
      "If the name is missing, ask only: \"What's the project name?\" Once the name is filled, ask only: \"Anything else to add, or shall I create it?\" " +
      "When the user says create/save/yes, call submitCurrentForm. Speak in one short sentence."
    );
  }
  if (/\/licenses\//.test(path)) {
    return (
      `CONVERSATIONAL CREATE (not a form wizard).${quoted} ` +
      "Fill name/type/status from the request in one fillCurrentForm when possible. " +
      "Ask one natural clarifying question only if name is missing. Confirm before save."
    );
  }
  if (/\/stock\//.test(path)) {
    return (
      `CONVERSATIONAL CREATE (not a form wizard).${quoted} ` +
      "Use the EXISTING stock/product form only — never generate a new page. " +
      "Inspect visible fields, fill what the user already said via fillCurrentForm, " +
      "ask ONE natural question for the next missing required field, accept corrections like 'change quantity to 50', " +
      "then ask to save and verify. Speak in 1–2 plain sentences."
    );
  }
  return `CONVERSATIONAL CREATE.${quoted} Use the existing open form only. Fill what you can; ask one natural question for missing required fields; confirm before save.`;
}

function guidedCreateKickoffHint(path: string, partyHint?: string, userSaid?: string): string {
  if (isConversationalFormCreatePath(path)) {
    return conversationalCreateKickoffHint(path, userSaid || "");
  }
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

function matchClosePanelCommand(text: string): boolean {
  text = canonicalAssistantText(text); // company assistant name → built-in wake word
  const t = normalizeVoiceTranscript(String(text || ""))
    .toLowerCase()
    .replace(/^(?:veda|please|kindly|can\s+you|could\s+you)\s+/i, "")
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return /^(?:close|hide|minimize)\s+(?:veda|the\s+panel|panel|the\s+chat|chat|the\s+assistant|assistant)$/.test(t);
}

function matchExplicitFormAction(text: string): "save" | "preview" | "download" | "close" | "browseFolder" | null {
  text = canonicalAssistantText(text); // company assistant name → built-in wake word
  const t = normalizeVoiceTranscript(String(text || "")).toLowerCase().replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (matchClosePanelCommand(t)) return null;
  const clean = t
    .replace(/^(?:(?:veda|please|kindly|can\s+you|could\s+you|yes|yeah|yep|sure|ok|okay|alright)[,\s]+)+/i, "")
    .replace(/[.!?]+$/g, "")
    .trim();

  // Close / exit / cancel form or dialog commands (never matches "go back" or "close veda/panel")
  if (
    /^(?:close|exit|leave|dismiss|cancel)(?:\s+(?:(?:the|this|that|current)\s+)?(?:(?:employee|customer|vendor|invoice|quotation|order|record|profile|details|view)\s+)?(?:form|dialog|modal|screen|drawer|popup|picker|page|editor|window|details|profile|record|view|it|this|that))?(?:\s+now)?$/i.test(clean) ||
    clean === "close" || clean === "close form" || clean === "cancel" || clean === "cancel form" || clean === "exit" || clean === "exit form"
  ) {
    return "close";
  }

  if (
    /^(?:save|submit|confirm|store)(?:\s+(?:(?:the|this|that|as)\s+)?(?:form|file|document|record|draft|changes?|details|employee|profile|entry|it|this|that|order|sales\s*order|invoice|quotation))?$/i.test(clean) ||
    /^(?:save\s+(?:and|&)\s+preview|save\s+preview|preview\s+(?:and|&)\s+save)$/i.test(clean) ||
    clean === "save" || clean === "submit" || clean === "save now" || clean === "save draft" || clean === "save as draft" || clean === "save it" || clean === "save this" || clean === "yes save"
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

function findTopMostOpenDialog(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[role="dialog"]:not([aria-hidden="true"]), [aria-modal="true"]:not([aria-hidden="true"]), [data-radix-popper-content-wrapper], [data-state="open"][role="listbox"]'
    )
  ).filter((el) => {
    if (el.closest("[data-veda-panel]")) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
  return candidates.length > 0 ? candidates[candidates.length - 1] : null;
}

/** Close ONLY the top-most open dialog, popover, picker, or drawer. Never navigates or closes Veda. */
function closeDialog(): { closed: boolean; message: string; closedWhat?: string } {
  const top = findTopMostOpenDialog();
  if (!top) {
    return { closed: false, message: "There's nothing to close." };
  }

  const titleEl = top.querySelector<HTMLElement>("h1, h2, h3, [id*='title'], [data-slot='dialog-title']");
  const titleText = (titleEl?.textContent || "").trim();
  const closedWhat = titleText || "dialog";

  // 1. Prefer clicking its own Close / Cancel button
  const closeBtn =
    top.querySelector<HTMLElement>('button[aria-label="Close"], button:has(svg.lucide-x)') ||
    Array.from(top.querySelectorAll<HTMLElement>("button")).find((b) =>
      /^(?:close|cancel|dismiss)$/i.test((b.textContent || "").trim())
    ) ||
    null;

  if (closeBtn) {
    try { closeBtn.click(); } catch {}
  } else {
    // 2. Fallback: Escape keydown on the dialog & document
    try {
      const escEvent = new KeyboardEvent("keydown", {
        key: "Escape",
        code: "Escape",
        keyCode: 27,
        which: 27,
        bubbles: true,
        cancelable: true,
      });
      top.dispatchEvent(escEvent);
      document.dispatchEvent(escEvent);
    } catch {}
    window.dispatchEvent(new CustomEvent("veda:close-modal"));
  }

  const friendlyMsg = /customer/i.test(titleText)
    ? "Closed the customer list."
    : /vendor|supplier/i.test(titleText)
      ? "Closed the vendor list."
      : titleText
        ? `Closed ${titleText.toLowerCase()}.`
        : "Closed the popup.";

  return { closed: true, message: friendlyMsg, closedWhat };
}

function isFormPageOpen(currentPath: string): boolean {
  const clean = (currentPath || "").split("?")[0];
  if (/\/(new|\d+\/edit)$/i.test(clean)) return true;
  if ((currentPath || "").includes("vedaNew=1")) return true;
  if (typeof document !== "undefined" && scanVisibleFormFields().length > 0 && /\/(new|edit)\b/i.test(window.location.pathname || "")) {
    return true;
  }
  return false;
}

/** Leave the current form page and return to its parent list page. Never closes dialogs or Veda. */
function cancelForm(
  navigate: (path: string) => void,
  currentPath: string,
  opts?: { confirmedDiscard?: boolean; previousPath?: string | null },
): { closed: boolean; needsConfirm?: boolean; message: string; closedWhat?: string } {
  const dirty = hasUnsavedFormChanges();
  if (!opts?.confirmedDiscard && dirty) {
    return {
      closed: false,
      needsConfirm: true,
      message: "You have unsaved changes. Discard and close, or keep editing?",
      closedWhat: "dirty_confirm",
    };
  }

  const cleanPath = (currentPath || "").split("?")[0];
  if ((currentPath || "").includes("vedaNew=1")) {
    window.dispatchEvent(new CustomEvent("veda:open-directory-form", { detail: { mode: "close" } }));
    navigate(cleanPath);
    return {
      closed: true,
      message: opts?.confirmedDiscard ? "Form closed. Changes discarded." : "Closed the form.",
      closedWhat: cleanPath,
    };
  }

  const parentList = getParentListRoute(currentPath) || "/dashboard";
  if (opts?.previousPath && opts.previousPath === parentList && window.history.length > 1) {
    window.history.back();
  } else {
    navigate(parentList);
  }

  return {
    closed: true,
    message: opts?.confirmedDiscard ? "Form closed. Changes discarded." : "Closed the form.",
    closedWhat: parentList,
  };
}

function matchDocViewEditAction(command: string, currentPath: string): { path: string; label: string } | null {
  command = canonicalAssistantText(command); // company assistant name → built-in wake word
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

function hasUnsavedFormChanges(): boolean {
  if (typeof document === "undefined") return false;
  if (document.querySelector('[data-dirty="true"]')) return true;
  const fields = scanVisibleFormFields();
  if (fields.length === 0) return false;
  const p = window.location.pathname || "";
  const isFormPage = /\/(new|edit)\b/.test(p) || !!findTopMostOpenDialog();
  if (!isFormPage) return false;
  const inputs = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea"));
  return inputs.some((el) => {
    if (el.closest("[data-veda-panel]")) return false;
    if (el.disabled || el.readOnly || el.type === "hidden" || el.type === "checkbox" || el.type === "radio" || el.type === "search") return false;
    if (/search|filter/i.test(el.placeholder || "")) return false;
    if (el.defaultValue !== el.value) return true;
    return /\/new\b/.test(p) && el.value.trim().length > 0;
  });
}

function isGoBackCommand(text: string): boolean {
  text = canonicalAssistantText(text); // company assistant name → built-in wake word
  const t = normalizeVoiceTranscript(String(text || "")).toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:can\s+you\s+|could\s+you\s+|please\s+|veda\s+)*(?:go\s*back|back|previous\s+page|navigate\s+back|return\s+back)$/.test(t);
}

function logNavTrace(payload: Record<string, unknown>) {
  try {
    if ((typeof window !== "undefined" && (window as any).__VEDA_DEBUG__) || localStorage.getItem("vedaDebug") === "1") {
      console.info("[VEDA-NAV-TRACE]", payload);
    }
  } catch {}
}

/** Instant client-side navigate for clear "go to / open / create …" phrases (no LLM wait). */
/** Sidebar menus (groups). Saying one opens its dropdown; pages are listed only when asked. */
type SidebarFolder = { groupId: string; subBranch?: "general" | "manpower"; label: string; pages: string[] };
const SIDEBAR_FOLDERS: Array<SidebarFolder & { re: RegExp }> = [
  { groupId: "payroll", label: "Payroll", re: /payroll/, pages: ["Employees", "Payroll Processing", "IR8A", "Employers (IR8A)"] },
  { groupId: "fixed_assets", label: "Fixed Assets", re: /fixed\s*(?:assets?|assests?)/, pages: ["Add Asset", "Asset Register", "Depreciation Schedule", "Asset Disposal", "Asset Disposal Report", "Licenses"] },
  { groupId: "business_entities", label: "Business Entities", re: /business\s+entit(?:y|ies)|directory|director/, pages: ["Vendors", "Customers", "Address Book"] },
  { groupId: "documents", subBranch: "manpower", label: "Manpower Supply", re: /man\s*power(?:\s+supply)?/, pages: ["Manpower Quotations", "Manpower Purchase Orders", "Manpower Vendor Invoices", "Customer Quotations", "Sales Orders", "Time Sheets", "Tax Invoices", "Credit Notes"] },
  { groupId: "documents", label: "Transactions", re: /transactions?/, pages: ["Quotations", "Sales Orders", "Delivery Orders", "Tax Invoices", "Proforma Invoices", "Credit Notes", "Debit Notes", "Purchase Quotations", "Purchase Orders", "Goods Receipt Notes", "Vendor Invoices", "Vendor Proforma Invoices"] },
  { groupId: "core_accounting", label: "Core Accounting", re: /(?:core\s+)?accounting|main\s+folder/, pages: ["Chart of Accounts", "Journal Entries", "General Ledger", "Trial Balance", "AR Collections", "AR Aging", "Customer Statement", "AP Payments", "AP Aging", "Vendor Statement"] },
  { groupId: "income_expenses", label: "Income & Expenses", re: /income\s+(?:and|&)\s+expenses?/, pages: ["Income", "Expenses", "Income & Expenses"] },
  { groupId: "financial_statements", label: "Financial Statements", re: /financial\s+statements?/, pages: ["Balance Sheet", "Profit & Loss", "Cash Flow"] },
  { groupId: "taxations", label: "Taxations", re: /taxations?|tax\s+menu/, pages: ["GST F5", "GST F7", "Form C-S", "IRAS Audit File"] },
  { groupId: "point_of_sale", label: "Point of Sale", re: /point\s+of\s+sales?|pos/, pages: ["Retail", "Supermarket", "Restaurants", "Pharmacy", "Electronics", "POS Reports", "Bill of Materials"] },
  { groupId: "system", label: "System", re: /system(?:\s+settings)?/, pages: ["Admin", "Audit Log", "Settings", "Backups", "Year End", "Report Templates"] },
];

/** Menus added to the sidebar later get a folder too, matched by their own label. */
for (const g of CATALOG_GROUPS) {
  if (g.hidden || SIDEBAR_FOLDERS.some((f) => f.groupId === g.id && !f.subBranch)) continue;
  const words = g.label.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").trim().split(/\s+/).map((w) => (w === "and" ? "(?:and|&)" : `${w}s?`));
  SIDEBAR_FOLDERS.push({ groupId: g.id, label: g.label, re: new RegExp(words.join("\\s+")), pages: [] });
}

/** The pages a menu shows right now (live sidebar, so new pages and RBAC are reflected). */
function folderPages(f: SidebarFolder): string[] {
  const branch = f.subBranch === "manpower" ? "Man power supply" : f.subBranch === "general" ? "General" : null;
  const live = pagesInGroup(f.groupId, branch).map((p) => speakableLabel(p.label));
  return live.length ? [...new Set(live)] : f.pages;
}

/**
 * "open payroll" / "payroll menu" / "expand fixed assets" → open that dropdown (listOnly false).
 * "what's in payroll" / "what pages are in fixed assets" / "list the payroll pages" → say the pages (listOnly true).
 */
function matchSidebarFolder(raw: string): (SidebarFolder & { listPages: boolean }) | null {
  raw = canonicalAssistantText(raw); // company assistant name → built-in wake word
  // "what are the pages it has", "what's in it", "list them", "what pages are there" → the menu just opened.
  {
    const q = String(raw || "").toLowerCase().replace(/[?.!,]+/g, " ").replace(/\s+/g, " ").trim()
      .replace(/^(?:hey\s+)?(?:veda\s+)?(?:can\s+you\s+|could\s+you\s+|please\s+)*/, "");
    const asksThis = /^(?:what|which)(?:\s+all)?(?:\s+are|'re|\s+is|'s)?\s+(?:the\s+)?(?:pages?|options?|items?|things?|sub\s*menus?)\s+(?:(?:does\s+)?it\s+(?:has|have)|(?:are\s+)?(?:there|in\s+(?:it|this|that|here|there))|(?:it|this|that)\s+(?:has|have|contains?)|(?:here|available))$/.test(q)
      || /^(?:what(?:'s|\s+is)?|what\s+do\s+(?:we|you|i)\s+have)\s+in\s+(?:it|this|that|there|here)(?:\s+menu)?$/.test(q)
      || /^(?:list|tell|read|show)\s+(?:me\s+)?(?:them|all|the\s+pages|those|the\s+options)(?:\s+(?:out|please))?$/.test(q)
      || /^(?:what\s+are\s+(?:they|those|the\s+pages)|which\s+pages)$/.test(q)
      || /^what\s+pages\s+(?:does\s+it|do\s+(?:they|you))\s+have$/.test(q);
    if (asksThis && _lastOpenedFolder && Date.now() - _lastOpenedFolder.at < 5 * 60_000) {
      return { ..._lastOpenedFolder.folder, listPages: true };
    }
  }
  const t = String(raw || "").toLowerCase().replace(/[?.!,]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^(?:hey\s+)?(?:veda\s+)?(?:can\s+you\s+|could\s+you\s+|please\s+)*/, "");
  if (!t) return null;
  for (const f of SIDEBAR_FOLDERS) {
    if (CATALOG_GROUPS.some((g) => g.id === f.groupId && g.hidden)) continue; // menu hidden in the sidebar
    const name = f.re.source;
    const asks = new RegExp(
      `^(?:what(?:'?s|\\s+is|\\s+are)?|which|list|tell\\s+me|show\\s+me)\\s+(?:all\\s+)?(?:the\\s+)?(?:pages?|options?|items?|things?|menus?|sub\\s*menus?)?\\s*(?:are\\s+)?(?:there\\s+)?(?:in|under|inside|of)\\s+(?:the\\s+)?(?:${name})(?:\\s+(?:menu|folder|section|group))?$`
      + `|^(?:what(?:'?s|\\s+is)|what\\s+do\\s+we\\s+have)\\s+(?:in|under|inside)\\s+(?:the\\s+)?(?:${name})(?:\\s+(?:menu|folder|section|group))?$`
      + `|^(?:list|tell\\s+me|show\\s+me)\\s+(?:the\\s+|all\\s+)?(?:${name})\\s+(?:pages|options|items|menu\\s+items)$`
      + `|^(?:what\\s+are\\s+)?(?:the\\s+)?(?:${name})\\s+(?:pages|options|menu\\s+items)$`,
    );
    if (asks.test(t)) return { ...f, listPages: true };
    const opens = new RegExp(
      `^(?:(?:go\\s*to|goto|open|show|expand|navigate\\s*to|switch\\s*to|drop\\s*down|dropdown)\\s+)?(?:the\\s+)?(?:${name})(?:\\s+(?:menu|folder|section|group|drop\\s*down|dropdown|tab|menu\\s+bar))?$`,
    );
    if (opens.test(t)) return { ...f, listPages: false };
  }
  return null;
}

/** Open the dropdown in the sidebar and return what Veda says. */
/** The menu Veda opened last, so "what pages does it have?" / "list them" refers to it. */
let _lastOpenedFolder: { folder: SidebarFolder; at: number } | null = null;

function openSidebarFolder(f: SidebarFolder & { listPages: boolean }): string {
  _lastOpenedFolder = { folder: f, at: Date.now() };
  try {
    window.dispatchEvent(new CustomEvent("veda:expand-sidebar-group", { detail: { groupId: f.groupId, subBranch: f.subBranch } }));
  } catch { /* ignore */ }
  if (!f.listPages) return `Opened the ${f.label} menu. Which page would you like to open?`;
  const list = folderPages(f);
  if (!list.length) return `Opened the ${f.label} menu. Which page would you like to open?`;
  const pages = list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}` : list[0];
  return `${f.label} has ${pages}. Which one would you like to open?`;
}

/**
 * Timesheets live in the browser, so only data questions about them ("how many timesheets") are
 * impossible. Opening, creating or filling the timesheet pages is normal UI work (same rule as the server).
 */
function isTimesheetDataQuestion(text: string): boolean {
  const q = String(text || "");
  return /\b(?:time\s*sheets?|timeshh?e?e?ts?)\b/i.test(q)
    && /\b(?:how\s+many|count|number\s+of|total|sum|list|which|what|who|search|find|look\s*up)\b/i.test(q)
    && !/\b(?:open|create|new|add|go\s+to|navigate|take\s+me|show\s+(?:the\s+)?(?:page|form|screen)|fill|enter|edit|update|change|set|save|submit|approve|reject|print|download|preview|management)\b/i.test(q);
}

/**
 * "open employee id 164" / "go to payroll" said while Veda is filling a form: a new command, not the
 * answer to her question. (A customer or item name never starts with "open … page/record".)
 */
function leavesGuidedForm(text: string): boolean {
  text = canonicalAssistantText(text); // company assistant name → built-in wake word
  const t = normalizeVoiceTranscript(String(text || "")).toLowerCase().replace(/^(?:hey\s+)?(?:veda\s+)?(?:can\s+you\s+|could\s+you\s+|please\s+)*/, "").trim();
  if (!/^(?:open|go\s*to|goto|navigate\s+to|take\s+me\s+to|switch\s+to)\b/.test(t)) return false;
  if (looksLikeOneRecordOpen(t) || matchSidebarFolder(t)) return true;
  const r = resolveNav(t);
  return r.type === "route" || r.type === "group";
}

/** A request with no reply text or event for this long is cancelled, so Veda never hangs. */
const TURN_STALL_MS = 25_000;

/** Voice conversation: silence this long → "What should I do?"; the same again → shut down. */
const VEDA_IDLE_MS = 10_000;

/**
 * "Yeah, create this project" while New Project is already open means "save it", not "open a fresh
 * New Project form". Returns null then, so the turn goes on to the form/LLM path (submitCurrentForm).
 */
function matchQuickNavigate(command: string): (QuickNavResult & { folderReply?: string }) | null {
  const quick = matchQuickNavigateInner(command);
  if (!quick || typeof window === "undefined") return quick;
  const here = window.location.pathname.replace(/\/+$/, "");
  const target = quick.path.split("?")[0].replace(/\/+$/, "");
  const onCreateForm = /\/new$/.test(here) || /[?&]vedaNew=1/.test(window.location.search);
  if (onCreateForm && target === here && /\b(?:create|add|save|submit|make)\b/i.test(command)) return null;
  return quick;
}

function matchQuickNavigateInner(command: string): (QuickNavResult & { folderReply?: string }) | null {
  command = canonicalAssistantText(command); // company assistant name → built-in wake word
  const t = normalizeVoiceTranscript(String(command || ""))
    .toLowerCase()
    .replace(/^(?:can\s+you\s+|could\s+you\s+|please\s+|veda\s+)+/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return null;
  if (isUiDesignRequest(t)) return null;

  // Sidebar menu names ("open payroll", "fixed assets menu") open the dropdown — handled before this.
  if (matchSidebarFolder(t)) return null;

  // Search / analytics / specific-record phrases must reach the agent — never short-circuit.
  // Allow "trial balance" / "trail balance" / "balance sheet" page navigation through.
  const isBalanceReportPage = /\b(?:(?:trial|trail)\s*balance|balance\s*sheet)\b/.test(t);
  if (/\b(find|search|look\s*up|latest|last|previous|recent|paid|confirmed|draft|void|revenue|total|amount|how\s+many|what\s+are|what(?:'s|\s+is)|which|when|whose|do\s+we\s+have|we\s+have)\b/.test(t)
    || (!isBalanceReportPage && /\bbalance\b/.test(t))) {
    return null;
  }
  if (/\b(inv-|qt-|po-|do-|pi-)\w*\d+/i.test(t)) return null;
  // "open employee id 164" / "open employee Madhavi" is one record, not the Employees page.
  if (looksLikeOneRecordOpen(t)) return null;

  // The exact name of a page ("income and expenses reports", "time sheet management") wins over the
  // keyword rules below. Names come from the sidebar, so pages added later open with no new rule.
  if (!/\b(create|new|add|make|record)\b/.test(t)) {
    const exact = resolveNav(t);
    if (exact.type === "route" && (exact.entry.label.toLowerCase() === exact.normalized || exact.entry.aliases.includes(exact.normalized))) {
      return { path: exact.entry.path };
    }
  }

  const wantsCreate =
    /\b(create|new|add|make|record)\b/.test(t)
    || /\b(open|show|launch)\b.+\b(new\s+)?(form|page)\b/.test(t)
    || /\b(open|show)\s+(?:a\s+|the\s+)?new\s+(?:invoice|quotation|quote|purchase\s*order|delivery\s*order|sales\s*order|employee|customer|vendor|stock\s*item|product|license|project|expense|income|journal)\b/.test(t);

  const party = extractPartyFromCommand(normalizeVoiceTranscript(command));

  if (wantsCreate) {
    const openNew = (path: string): QuickNavResult => ({
      path,
      // "create customer timesheet" names no customer: a document word is not a party name.
      spokenParty: party && !/^(?:time\s*sheets?|timesheets?|sheets?|orders?|invoices?|notes?|forms?|entry|entries)$/i.test(party.trim()) ? party : undefined,
    });
    // No leave module in BizOne: say so (the model otherwise claims it "opened the Leave form").
    if (/\b(?:create|new|add|apply|make|record)\s+(?:for\s+)?(?:a\s+|an\s+)?(?:new\s+)?(?:leaves?|leave\s+requests?|vacations?|holidays?|time\s*off)\b/.test(t)
      && typeof window !== "undefined") {
      return {
        path: window.location.pathname + window.location.search,
        folderReply: "BizOne doesn't have a Leave page, so I can't create leave. You can use Employees or Payroll for staff records.",
      };
    }
    // Timesheets live under Manpower: customer timesheets, else supplier timesheets (the default
    // "timesheets" page). Checked first: "customer timesheet" is not a new customer.
    if (/\b(?:time\s*sheets?|timeshh?e?e?ts?)\b/.test(t)) {
      return openNew(/\bcustomers?\b|\bclients?\b/.test(t) ? "/manpower/customers/timesheets/new" : "/manpower/suppliers/timesheets/new");
    }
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
    if (/\bcontacts?\b/.test(t)) return openNew("/address-book?vedaNew=1");
    if (/\bprojects?\b/.test(t)) return openNew("/projects/new");
    if (/\b(?:assets?|assests?|add)\s*register\b/.test(t)) return openNew("/assets/register");
    if (/\b(?:go\s*to|goto|open|show|navigate(?:\s*to)?)\s+add\s+(?:assets?|assests?)\b/.test(t)) return openNew("/assets");
    if (/\b(assets?|assests?|fixed\s*(?:assets?|assests?))\b/.test(t)) return openNew("/assets/new");
    if (/\bexpenses?\b/.test(t)) return openNew("/accounting/expenses/new");
    if (/\bincome\b/.test(t)) return openNew("/accounting/income/new");
    if (/\b(?:ap\s+)?payments?\b|\bpay\s+(?:a\s+)?(?:vendor|supplier)\b/.test(t) && !/\bpayroll\b/.test(t)) return openNew("/accounting/ap");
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
  // "open Madhavi's payroll details" / "show salary of Ravi" → one person's payroll dialog (server opens it).
  if (/\b(?:payroll|payslip|pay\s*slip|salary)\b/i.test(t)) {
    const who = t
      .replace(/\b(?:go\s*to|goto|open(?:ing)?|show(?:ing)?|view|display|edit|take\s*me(?:\s*to)?|navigate(?:\s*to)?|bring\s*(?:me\s*)?up|pull\s*up|check|see|me|the|a|an|of|for|to|on|my|our|employee|employees|staff|worker|payroll|payslip|pay\s*slip|slip|salary|details?|record|records|info|information|page|module|screen|list|management|config(?:uration)?|please|now|process|ir8a|ais|submission|employer'?s?)\b/gi, " ")
      .replace(/['\u2019]s\b/gi, " ")
      .replace(/[^\p{L}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (who.length >= 2) return null;
  }
  // "open the Amirti Tanuja payroll" / "open Amirti Tanuja employee" → record lookup, not bare page jump
  if (/\b(?:show|open|view|edit|display)\s+(?:the\s+)?[a-z0-9]{2,}(?:\s+[a-z0-9]{2,})*\s+(?:payroll|employee|customer|vendor)\b/i.test(t)
    && !/\b(?:show|open|view)\s+(?:the\s+)?(?:employee\s+payroll|payroll|employees|customers|vendors)\s*(?:page|list|module|screen|management)?$/i.test(t)) {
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
  if (/\b(?:time\s*sheets?|timeshh?e?e?ts?)\b/.test(t)) {
    return null; // handled by TIMESHEETS_UNAVAILABLE reply
  }
  if (/\b(?:vendors?|suppliers?)\b/.test(t)) {
    if (/\bquotations?\b|\bquotes?\b/.test(t)) return { path: "/manpower/suppliers/quotations" };
    if (/\bpurchase\s*orders?\b/.test(t)) return { path: "/manpower/suppliers/purchase-orders" };
    if (/\b(?:vendor\s*)?invoices?\b/.test(t)) return { path: "/manpower/suppliers/vendor-invoices" };
  }
  if (/\bcustomers?\b/.test(t)) {
    if (/\bquotations?\b|\bquotes?\b/.test(t)) return { path: "/manpower/customers/quotations" };
    if (/\bsales\s*orders?\b/.test(t)) return { path: "/manpower/customers/sales-orders" };
    if (/\b(?:tax\s*)?invoices?\b/.test(t)) return { path: "/manpower/customers/tax-invoices" };
  }
  if (/\bman\s*power(?:\s*supply)?\b/.test(t)) {
    if (/\bquotations?\b|\bquotes?\b/.test(t)) return { path: "/manpower/suppliers/quotations" };
    if (/\bpurchase\s*orders?\b/.test(t)) return { path: "/manpower/suppliers/purchase-orders" };
    if (/\bvendor\s*invoices?\b/.test(t)) return { path: "/manpower/suppliers/vendor-invoices" };
    if (/\bsales\s*orders?\b/.test(t)) return { path: "/manpower/customers/sales-orders" };
    if (/\btax\s*invoices?\b/.test(t)) return { path: "/manpower/customers/tax-invoices" };
    return { path: "/manpower/customers/quotations" };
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
  "/ai-agent-preview": "Preview",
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

/** The sidebar's name for a page (also pages added later), else the path's last word. */
function catalogLabelForPath(path: string): string {
  const clean = String(path || "").split("?")[0].replace(/\/+$/, "") || "/";
  // NAV_ROUTES labels are already qualified ("Income & Expenses Reports", not "Reports").
  const nav = NAV_ROUTES.find((r) => r.path === clean);
  if (nav) return nav.label;
  const page = CATALOG_PAGES.find((p) => p.path === clean);
  return page ? speakableLabel(page.label) : "";
}

function labelForPath(path: string): string {
  const clean = String(path || "").split("?")[0];
  return PATH_LABELS[path] || PATH_LABELS[clean] || catalogLabelForPath(clean) || labelFromPath(clean) || path;
}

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
  const _markInteracted = () => {
    _userHasInteracted = true;
    void unlockVoiceAudio("user_gesture");
  };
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

/** Wake ack chime — shared AudioContext via voice runtime (no spoken greeting). */
function playWakeChime() {
  runtimePlayWakeChime();
}

let _browserTtsResolve: (() => void) | null = null;
let _browserTtsTimeout: ReturnType<typeof setTimeout> | null = null;
let _isSpeakingTts = false;
let _lastTtsSpokenText = "";
let _lastTtsSpokenAt = 0;
let _ttsFinishedTimestamp = 0;
let abortFallback: (() => void) | undefined;
/** Post-TTS mic lock — aligned with runtime / emit echo tail. */
const MIC_ECHO_TAIL_MS = ECHO_TAIL_MS_SHARED;
const micBlocked = () =>
  _isSpeakingTts
  || isSpeakingNow()
  || Date.now() - _ttsFinishedTimestamp < MIC_ECHO_TAIL_MS;

// Default emit hooks keep module-level half-duplex flags in sync even before React mounts.
configureAssistantEmit({
  onSpeakStart: (clean) => {
    _isSpeakingTts = true;
    _lastTtsSpokenText = clean;
    _lastTtsSpokenAt = Date.now();
  },
  onSpeakEnd: () => {
    // TTS audio ended — keep speaking flag through emit's echo-tail await.
    _ttsFinishedTimestamp = Date.now();
  },
});
const SHORT_AFFIRM_ECHO_RE = /^(?:ok|okay|yes|yeah|yep|yup|sure|ready|right|got it|listening|uh huh|mm+hm+|hmm+)[.!]?$/i;
let _ttsTurnId = 0;
let _activeTtsTurnId = 0;
let _sttAbort: AbortController | null = null;

function nextTtsTurnId(): number {
  _ttsTurnId += 1;
  _activeTtsTurnId = _ttsTurnId;
  return _activeTtsTurnId;
}

function isStaleTtsTurn(id: number): boolean {
  return id !== _activeTtsTurnId;
}

function logEchoDebug(event: string, data?: Record<string, unknown>) {
  try {
    if ((typeof window !== "undefined" && (window as any).__VEDA_DEBUG__) || localStorage.getItem("vedaDebug") === "1") {
      console.info("[VEDA-ECHO]", event, data || {});
    }
  } catch {}
}

function stripTtsEcho(transcript: string, lastSpoken: string): string {
  if (!transcript) return "";
  if (!lastSpoken) return transcript.trim();

  // If TTS finished more than 6 seconds ago, don't strip
  if (_ttsFinishedTimestamp > 0 && Date.now() - _ttsFinishedTimestamp > 6000) {
    return transcript.trim();
  }

  if (currencyEcho(transcript,lastSpoken) || isEchoRun(transcript, lastSpoken)) return "";
  const cleanT = transcript.trim();
  const cleanSpoken = lastSpoken.trim().toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ");
  if (!cleanSpoken) return cleanT;

  const spokenWords = cleanSpoken.split(" ").filter(w => w.length > 1);
  if (spokenWords.length === 0) return cleanT;

  const lowerT = cleanT.toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();

  // 1. Exact or near-exact match -> completely echo
  if (lowerT === cleanSpoken) return "";

  // 2. All words in transcript are a subset of the spoken words -> completely echo.
  // Only for 3+ different words: short answers reuse the question's words ("…shall I save?" →
  // "save save", "male or female?" → "female") and erasing them made Veda ignore the user.
  const tWords = lowerT.split(" ").filter(Boolean);
  if (new Set(tWords).size >= 3 && tWords.every(w => spokenWords.includes(w))) {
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

let _activeUtterance: SpeechSynthesisUtterance | null = null;

// Removed dead legacy speakBrowser() and speakGateway() — all TTS goes through emitAssistantMessage -> speakOnce -> ai-agent-voice-runtime.ts
let _gatewayAudioEl: HTMLAudioElement | null = null;
let _ttsFetchAbort: AbortController | null = null;

function readSpeechOverride(): string | null {
  try { return localStorage.getItem("vedaSpeechLang"); } catch { return null; }
}

/** Fast wake acknowledgment — uses the company assistant name, not the login name. */
function wakeGreeting(_fullName?: string | null): string {
  // Login names ("madhuinfotech") are read oddly, and the mic heard them back as
  // a command ("Matthew"), so the assistant answered herself.
  return `Hi, ${getAssistantName()} here.`;
}

async function speakWakeGreeting(
  text: string,
  signal: AbortSignal,
): Promise<{ interrupted: boolean; answer?: string; stop?: boolean }> {
  _userHasInteracted = true;
  if (typeof window !== "undefined" && window.speechSynthesis?.paused) {
    try { window.speechSynthesis.resume(); } catch {}
  }
  const phrase = text || getWakeGreetingPhrase();
  // Single speak() path; if audio locked, speak queues + shows "Tap to enable voice"
  try {
    // The greeting is ~1 second: don't listen over it (that is where Veda heard herself).
    // The mic opens the moment it ends.
    // force: calling "Veda" again a few seconds later must still get an answer, not silence.
    return await speakAndMaybeCapture(phrase, { signal, captureAnswer: false, force: true });
  } catch (err) {
    if (err instanceof Error && err.message === "VOICE_LOCKED") {
      return { interrupted: false };
    }
    throw err;
  }
}

function isEchoOfAssistant(transcript: string, lastReply: string, spokenAt = _lastTtsSpokenAt): boolean {
  const age = spokenAt > 0 ? Date.now() - spokenAt : 99_999;
  if (spokenAt > 0 && age > 15_000 && !_isSpeakingTts) return false;
  if (overlapsSpokenText(transcript, lastReply) && age <= 15_000) return true;
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/\bi['’]m\b/g, "i am")
      .replace(/\bit['’]s\b/g, "it is")
      .replace(/\bthat['’]s\b/g, "that is")
      .replace(/\bdidn['’]t\b/g, "did not")
      .replace(/\bdon['’]t\b/g, "do not")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const t = norm(transcript);
  const r = norm(lastReply);
  if (!t) return false;

  // Mic bleed: short affirmations / crumbs right after Veda finishes speaking
  if ((_isSpeakingTts || age < 1400) && SHORT_AFFIRM_ECHO_RE.test(t)) return true;
  // Echo of validation / guided prompts (STT often re-hears these)
  if (/(?:that\s+)?(?:e\s*mail|email)\s+isn\s*t\s+valid/i.test(t)) return true;
  if (/name\s+at\s+gmail\s+dot\s+com/i.test(t) && age < 6000) return true;
  if (/say\s+it\s+again/i.test(t) && age < 6000) return true;
  if (!r) return false;

  if (currencyEcho(t, r)) return true;
  if (/^(?:\d+|no|ok|hr|it)$/.test(t)) return r.split(" ").includes(t);

  // Substring / prefix / suffix of lastSpokenText
  if (t.length >= 6 && r.includes(t)) return true;

  const tTokens = t.split(" ").filter((w) => w.length >= 2 || /^\d+$/.test(w));
  const rTokens = r.split(" ").filter((w) => w.length >= 2 || /^\d+$/.test(w));
  if (tTokens.length === 0 || rTokens.length === 0) return false;
  const rSet = new Set(rTokens);

  // Catch short cut-off echo like "135 Co." vs "You have 135 customers so far."
  if (tTokens.length <= 3) {
    const allMatchOrPrefix = tTokens.every((tok) =>
      rSet.has(tok) || rTokens.some((rw) => rw.startsWith(tok) && tok.length >= 2)
    );
    if (allMatchOrPrefix) return true;
  }

  let overlap = 0;
  for (const w of tTokens) {
    if (rSet.has(w) || rTokens.some((rw) => rw.startsWith(w) && w.length >= 3)) overlap += 1;
  }
  return overlap / tTokens.length >= 0.55;
}

const KNOWN_VEDA_ACK_RE = /^(?:ready|yes|yeah|yep|ok|okay|sure|listening|okay,?\s*stopped|done|went\s*back|(?:hi|hey|love\s+you|thank\s+you)(?:\s+[\p{L}][\p{L}\p{M}'’-]{0,39})?[, ]+i\s*(?:'?m|am)\s+(?:here|listening)|i\s*(?:'?m|am)\s+here|sorr(?:y)?|sorry[,.]?\s*i\s+didn'?t\s+quite\s+catch)[.!?]?$/iu;

function isKnownVedaEcho(text: string): boolean {
  const t = String(text || "").trim();
  if (!t) return true;
  if (KNOWN_VEDA_ACK_RE.test(t)) return true;
  const greet = getWakeGreetingPhrase();
  if (greet && t.toLowerCase().replace(/[^a-z0-9\s]/g, "").includes(
    greet.toLowerCase().replace(/[^a-z0-9\s]/g, "").slice(0, 12),
  )) return true;
  if (/(?:that\s+)?(?:e\s*mail|email)\s+isn\s*t\s+valid/i.test(t)) return true;
  return isEchoRun(t, _lastTtsSpokenText);
}

/**
 * Singleton speak path — always goes through emitAssistantMessage / runtimeSpeakText.
 * Callers that also need a chat bubble should use emitAssistantMessage({ appendChat: true }).
 */
let _lastSpokenKey = "";
let _lastSpokenAtMs = 0;

async function speak(
  text: string,
  signal?: AbortSignal,
  kind: AssistantEmitKind = "other",
  opts?: { force?: boolean; messageId?: string },
): Promise<void> {
  if (signal?.aborted) {
    voiceTimelineMark("tts_speak_aborted_before_start");
    return;
  }
  const clean = humanizeForSpeech(speakCurrency(text)).slice(0, 600);
  if (!clean) return;
  const now = Date.now();
  if (!opts?.force && !opts?.messageId && clean === _lastSpokenKey && (_isSpeakingTts || now - _lastSpokenAtMs < 6000)) {
    voiceTimelineMark("tts_speak_dedup_skipped", { textPreview: clean.slice(0, 40) });
    return;
  }
  _lastSpokenKey = clean;
  _lastSpokenAtMs = now;
  runtimeCancelSpeak("preempt_speak");
  try { window.speechSynthesis?.cancel(); } catch {}
  const turnId = nextTtsTurnId();
  _activeTtsTurnId = turnId;
  recordVoiceMetric({ kind: "tts_start", detail: clean.slice(0, 40) });
  const t0 = Date.now();
  try {
    if (opts?.messageId) {
      await speakOnce(opts.messageId, clean, { signal, kind, forceReplay: opts.force });
    } else {
      await speakAssistant(clean, { signal, kind });
    }
  } catch (err) {
    voiceTimelineMark("tts_speak_error", {
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    // speakAssistant waits the echo tail before resolving — safe to open the mic UI now.
    if (!isStaleTtsTurn(turnId)) {
      _lastSpokenAtMs = Date.now();
      _ttsFinishedTimestamp = Date.now();
      _isSpeakingTts = false;
      recordVoiceMetric({ kind: "tts_end", ms: Date.now() - t0, detail: signal?.aborted ? "aborted" : "done" });
    }
  }
}

/** Stashed barge-in command from interruptible TTS that callers did not await. */
let _pendingBargeAnswer: string | null = null;

function takePendingBargeAnswer(): string | null {
  const v = _pendingBargeAnswer;
  _pendingBargeAnswer = null;
  return v;
}

/** Guided prompts — interruptible: user can barge in; echo of Veda's own words is dropped. */
async function speakGuidedFast(text: string, signal?: AbortSignal, _kind: AssistantEmitKind = "guided_question"): Promise<void> {
  // Do not hard-truncate mid-sentence (was 80 chars) — that sounded broken/robotic.
  const clean = humanizeForSpeech(text).slice(0, 320);
  if (!clean) return;
  const r = await speakAndMaybeCapture(clean, { signal, captureAnswer: true });
  if (r.stop) _pendingBargeAnswer = "stop";
  else if (r.interrupted && r.answer) _pendingBargeAnswer = r.answer;
}

/** Replies currently being read out sentence by sentence (so an interrupt can stop all of them). */
const _activeSentenceSpeakers = new Set<{ stop: () => void }>();

/** User interrupted: drop every queued sentence, not just the one playing now. */
function stopAllSentenceSpeakers() {
  for (const sp of Array.from(_activeSentenceSpeakers)) {
    try { sp.stop(); } catch { /* ignore */ }
  }
  _activeSentenceSpeakers.clear();
}

/** Sentence-by-sentence streaming speaker for human-like low-latency voice replies. */
function createSentenceSpeaker(signal?: AbortSignal, onInterrupt?: (command: string) => void) {
  let buf = "";
  let queue = Promise.resolve();
  let spokeAny = false;
  let stopped = false;

  const enqueue = (sentence: string) => {
    const clean = humanizeForSpeech(sentence);
    if (!clean || stopped || signal?.aborted) return;
    spokeAny = true;
    queue = queue.then(async () => {
      if (stopped || signal?.aborted) return;
      if (!onInterrupt) return speak(clean, signal);
      const result = await speakAndMaybeCapture(clean, { signal, captureAnswer: true });
      if (result.interrupted) {
        stopped = true;
        onInterrupt(result.stop ? "stop" : result.answer || "");
      }
    });
  };

  const push = (chunk: string) => {
    if (stopped || signal?.aborted || !chunk) return;
    buf += chunk;
    const match = buf.match(/^([\s\S]*?[.!?\n])(?:\s+|$)([\s\S]*)$/);
    if (match && match[1].trim().length >= 12) {
      enqueue(match[1]);
      buf = match[2] || "";
    }
  };

  const stop = () => {
    stopped = true;
    buf = "";
    _activeSentenceSpeakers.delete(handle);
    cancelSpeech();
  };
  const handle = { stop };
  _activeSentenceSpeakers.add(handle);

  const flush = async () => {
    if (!stopped && !signal?.aborted && buf.trim()) {
      enqueue(buf);
      buf = "";
    }
    try {
      await queue;
    } finally {
      _activeSentenceSpeakers.delete(handle);
    }
    return spokeAny;
  };

  return { push, flush, stop, get spokeAny() { return spokeAny; } };
}

function cancelSpeech(opts?: { bargeIn?: boolean; abortStt?: boolean }) {
  if (opts?.bargeIn) {
    _activeTtsTurnId += 1; // invalidate in-flight speak() finally tails
    recordVoiceMetric({ kind: "barge_in_stop", detail: "cancelSpeech" });
  }
  runtimeCancelSpeak(opts?.bargeIn ? "barge_in" : "cancelSpeech");
  _isSpeakingTts = false;
  _ttsFinishedTimestamp = Date.now();
  try { _ttsFetchAbort?.abort(); } catch {}
  _ttsFetchAbort = null;
  if (opts?.abortStt || opts?.bargeIn) {
    try { _sttAbort?.abort(); } catch {}
    _sttAbort = null;
  }
  window.speechSynthesis?.cancel();
  _activeUtterance = null;
  _browserTtsResolve?.();
  _browserTtsResolve = null;
  if (_browserTtsTimeout) { clearTimeout(_browserTtsTimeout); _browserTtsTimeout = null; }
  if (_gatewayAudioEl) {
    try { _gatewayAudioEl.pause(); _gatewayAudioEl.currentTime = 0; _gatewayAudioEl.src = ""; } catch {}
    _gatewayAudioEl = null;
  }
}

// Chrome allows only ONE SpeechRecognition at a time. All Veda voice paths must
// go through this mutex or wake / listen / barge-in steal the mic from each other.
let _activeSpeechRec: any = null;
function killSpeechMic() {
  abortFallback?.();
  const rec = _activeSpeechRec;
  _activeSpeechRec = null;
  if (!rec) return;
  logEchoDebug("recognition abort()");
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
  return getSpeechVoicePrefs(
    typeof navigator !== "undefined" ? navigator.language : "en",
    readSpeechOverride(),
  ).stt;
}

/** Fix common Web Speech mishears for BizOne / Singapore ERP phrases. */
/** Speech-to-text repeats: "view the view the profile" → "view the profile". Same rule as the server. */
function collapseRepeatedWords(text: string): string {
  let words = String(text || "").split(/\s+/).filter(Boolean);
  const key = (ws: string[]) => ws.join(" ").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "");
  for (let changed = true; changed;) {
    changed = false;
    for (let n = 8; n >= 1 && !changed; n--) {
      for (let i = 0; i + 2 * n <= words.length; i++) {
        const a = key(words.slice(i, i + n));
        if (!a || a !== key(words.slice(i + n, i + 2 * n))) continue;
        if (n === 1 && !/^(?:the|a|an|to|of|and|open|view|show|please|can|you)$/.test(a)) continue;
        words = [...words.slice(0, i + n), ...words.slice(i + 2 * n)];
        changed = true;
        break;
      }
    }
  }
  return words.join(" ");
}

function normalizeVoiceTranscript(raw: string): string {
  let t = collapseRepeatedWords(String(raw || "").replace(/\s+/g, " ").trim());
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
    .replace(/\btransaction'?s?\b/gi, "transactions")
    .replace(/\bdelivar(?:y|ies)\b/gi, "delivery")
    .replace(/\bdelivery\s+order'?s?\b/gi, "delivery orders")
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
  const t = canonicalAssistantText(String(text || "")).trim();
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
  if (isWakeOnlyUtterance(t) || words.every(w => /^(veda|veeda|vida|vita|veta|veja|beda|vetta|weda|weeder|veeder|vader|feder|vedha|veyda|veida|beeda|bheda|hey)$/i.test(w))) {
    return true;
  }
  // Pure filler tokens only
  if (words.length === 1 && /^(um|uh|ah|oh|hmm|ha|la|na|aa|ee|the|a|an|so|and|then|please|hey|hi)$/i.test(words[0])) return true;
  if (t.replace(/\s+/g, "").length < 2) return true;
  // After stripping wake/filler, nothing left → noise
  if (!sanitizeGuidedAnswer(t)) return true;
  return false;
}

/** True when STT likely heard Veda's own question (TTS echo), not a user answer. */
function looksLikeEchoOfQuestion(answer: string, question: string): boolean {
  const a = String(answer || "").toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();
  const q = String(question || "").toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!a || !q) return false;
  if ((" " + q + " ").includes(" " + a + " ") || a === q.replace(/\s+/g, "")) return true;
  const qCore = q.replace(/\b(please|what|is|the|your|a|an)\b/g, " ").replace(/\s+/g, " ").trim();
  if (qCore && (a === qCore || a.includes(qCore) || qCore.includes(a))) return true;
  const qWords = qCore.split(/\s+/).filter(w => w.length > 1);
  const aWords = new Set(a.split(/\s+/).filter(Boolean));
  if (qWords.length >= 2 && qWords.every(w => aWords.has(w))) return true;
  // Single-word questions like "Email?" — ignore if answer is just that label
  if (qWords.length === 1 && a === qWords[0]) return true;
  return false;
}

const PAUSE_RE = /^(?:wait|hold\s+on|hang\s+on|one\s+(?:sec|second|moment)|excuse\s+me|sorry|hey\s+veda|veda)\b[.!?\s]*$/i;

/**
 * Is this transcript Veda hearing herself? Only right after (or while) she speaks, and only when it
 * repeats a continuous piece of what she said. "how many employees are active" after
 * "There are 3 employees (1 inactive, 2 active)" shares words but is the user — keep it.
 */
function isEchoRun(transcript: string, spoken: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/\bi['’]m\b/g, "i am").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const t = norm(transcript);
  const r = norm(spoken);
  if (!t || !r) return false;
  const sinceTts = _ttsFinishedTimestamp > 0 ? Date.now() - _ttsFinishedTimestamp : 99_999;
  if (!_isSpeakingTts && !isSpeakingNow() && sinceTts > 4000) return false;
  // A single word the question also contains ("female", "save") is an answer, not an echo.
  if (t === r || (t.length >= 6 && t.includes(" ") && r.includes(t))) return true;
  const n = t.split(" ").length;
  return longestSharedRun(t, r) >= Math.max(3, Math.ceil(n * 0.7));
}

/** Longest run of consecutive words that both texts share (already normalized, space-separated). */
function longestSharedRun(a: string, b: string): number {
  const x = a.split(" ").filter(Boolean);
  const y = b.split(" ").filter(Boolean);
  let best = 0;
  const prev = new Array(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    let diag = 0;
    for (let j = 1; j <= y.length; j++) {
      const tmp = prev[j];
      prev[j] = x[i - 1] === y[j - 1] ? diag + 1 : 0;
      if (prev[j] > best) best = prev[j];
      diag = tmp;
    }
  }
  return best;
}

/** The user's words in a transcript heard during playback, or "" when it is (mostly) Veda's own voice. */
function bargeInWords(transcript: string, spoken: string): string {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/\bi['’]m\b/g, "i am")
      .replace(/\bit['’]s\b/g, "it is")
      .replace(/\bthat['’]s\b/g, "that is")
      .replace(/\bdidn['’]t\b/g, "did not")
      .replace(/\bdon['’]t\b/g, "do not")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const t = norm(transcript);
  const r = norm(spoken);
  if (!t) return "";
  const shortCommand = isStopCommand(t) || PAUSE_RE.test(canonicalAssistantText(t));
  if (shortCommand) return (" " + r + " ").includes(" " + t + " ") ? "" : t;
  // Echo of her own voice comes back as a continuous piece of what she is saying.
  // A question that merely reuses her words ("how many employees are active") is the user.
  if (longestSharedRun(t, r) >= Math.max(2, Math.ceil(t.split(/\s+/).length * 0.6))) return "";
  if (t === r || (t.length >= 6 && r.includes(t))) return "";
  const spokenWords = new Set(r.split(/\s+/).filter(Boolean));
  const words = t.split(/\s+/).filter(Boolean);
  while (words.length && spokenWords.has(words[0])) words.shift();
  const fresh = words.filter(w => !spokenWords.has(w) && ![...spokenWords].some(sw => sw.length >= 3 && sw.includes(w)));
  if (!fresh.length) return "";
  // One word only counts when it is a real short reply. A single odd word is usually Veda's own
  // voice misheard ("Madhu" → "Matthew") and must never cut her off.
  if (fresh.length === 1) {
    if (/^(?:yes|yeah|yep|no|nope|ok|okay|stop|wait|cancel|next|skip|save|hello|veda|sorry|pause|quiet|enough|hold|thanks)$/.test(canonicalAssistantText(fresh[0]))
      && words.length <= 2) return words.join(" ");
    // A command that reuses her words: "add account" over "Opening Chart of Accounts". Echo of her own
    // sentence does not start with a new action verb, so this cannot be her voice.
    if (words[0] === fresh[0] && words.length >= 2 && words.length <= 5
      && /^(?:add|create|open|pick|choose|select|click|press|tap|show|new|make|record|edit|change|update|rename|search|find|go|close|delete|remove|print|download|email|send|submit)$/.test(fresh[0])) {
      return words.join(" ");
    }
    return "";
  }
  if (fresh.length >= 2 && fresh.length / Math.max(words.length, 1) >= 0.4) return words.join(" ");
  return "";
}

/** Listen while Veda speaks. Local VAD cuts TTS immediately; STT captures the utterance. */
function listenForBargeIn(spoken: string, signal: AbortSignal, onCut: () => void): Promise<string> {
  return new Promise(resolve => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    let rec: any = null;
    let heard = "";
    let cutFired = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let maxWait: ReturnType<typeof setTimeout> | undefined;
    let startTimer: ReturnType<typeof setTimeout> | undefined;
    let vad: { stop: () => void } | null = null;
    let micOwned = false;
    const fireCut = (reason: string) => {
      if (cutFired || signal.aborted) return;
      cutFired = true;
      logEchoDebug("barge-in cut", { reason });
      onCut();
      if (!maxWait) maxWait = setTimeout(finish, 8000);
    };
    const release = () => {
      clearTimeout(startTimer); clearTimeout(settle); clearTimeout(maxWait);
      try { vad?.stop(); } catch {}
      vad = null;
      if (rec && _activeSpeechRec === rec) killSpeechMic();
      if (micOwned) {
        releaseSharedMic();
        micOwned = false;
      }
    };
    const finish = () => { release(); resolve(heard); };
    signal.addEventListener("abort", () => { release(); resolve(heard); }, { once: true });

    // Local VAD on shared mic — kept warm only; STT bargeInWords triggers the cut so speaker TTS never self-aborts.
    void (async () => {
      try {
        const stream = await acquireSharedMic();
        micOwned = true;
        if (signal.aborted) {
          releaseSharedMic();
          micOwned = false;
          return;
        }
        const cfg = vadConfigForSensitivity();
        vad = startLocalVad(stream, {
          echoGuardFrom: Date.now(),
          config: { ...cfg, onsetHoldMs: Math.max(60, cfg.onsetHoldMs - 20) },
          onSpeech: () => {},
        });
      } catch {
        // VAD optional — SR path still works
      }
    })();

    if (!SR) {
      // No browser SR: wait for VAD cut then whisper briefly
      startTimer = setTimeout(() => {
        if (signal.aborted) return finish();
        if (!cutFired) {
          // Still allow whisper fallback listen without cutting if user never spoke
          finish();
        }
      }, 30_000);
      return;
    }

    const start = () => {
      if (signal.aborted) return;
      rec = new SR();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = getSpeechLang();
      claimSpeechMic(rec);
      rec.onresult = (evt: any) => {
        let text = "";
        let final = true;
        for (let i = 0; i < evt.results.length; i++) {
          text += (evt.results[i][0]?.transcript || "") + " ";
          if (!evt.results[i].isFinal) final = false;
        }
        const words = bargeInWords(normalizeVoiceTranscript(text), spoken);
        if (!words) return;
        if (!heard) {
          logEchoDebug("barge-in", { words });
          fireCut("stt");
        }
        heard = words;
        clearTimeout(settle);
        settle = setTimeout(finish, final ? 80 : 550);
      };
      rec.onerror = () => {};
      rec.onend = () => {
        if (_activeSpeechRec === rec) _activeSpeechRec = null;
        if (heard) finish();
        else if (!signal.aborted) setTimeout(start, 40);
      };
      try { rec.start(); } catch { if (_activeSpeechRec === rec) _activeSpeechRec = null; }
    };
    // Start SR immediately (0–40ms) — VAD already covers pre-STT cut.
    startTimer = setTimeout(start, 40);
  });
}

/**
 * Speak, and let the user interrupt (barge in). The mic listens during playback but drops
 * anything that matches what Veda is saying.
 * Disable with localStorage vedaBargeIn=0.
 */
async function speakAndMaybeCapture(
  text: string,
  opts?: { signal?: AbortSignal; captureAnswer?: boolean; fast?: boolean; force?: boolean },
): Promise<{ interrupted: boolean; stop?: boolean; answer?: string }> {
  const bargeDisabled = typeof window !== "undefined" && window.localStorage?.getItem("vedaBargeIn") === "0";
  // Company setting "Allow interruptions" off: she finishes every sentence.
  const canBarge = Boolean(opts?.captureAnswer) && !bargeDisabled && !opts?.signal?.aborted
    && getAssistantIdentity().allowInterruptions
    && typeof window !== "undefined" && Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  if (!canBarge) {
    await speak(text, opts?.signal, "other", { force: opts?.force });
    return { interrupted: false };
  }

  const ttsCtrl = new AbortController();
  const bargeCtrl = new AbortController();
  const onParentAbort = () => {
    ttsCtrl.abort();
    bargeCtrl.abort();
  };
  opts?.signal?.addEventListener("abort", onParentAbort, { once: true });

  let cut = false;
  let bargePromise: Promise<string> = Promise.resolve("");
  const graceTimer = setTimeout(() => {
    if (ttsCtrl.signal.aborted || bargeCtrl.signal.aborted) return;
    bargePromise = listenForBargeIn(text, bargeCtrl.signal, () => {
      cut = true;
      cancelSpeech({ bargeIn: true });
      ttsCtrl.abort();
    });
  }, 400);

  try {
    await speak(text, ttsCtrl.signal, "other", { force: opts?.force });
  } finally {
    clearTimeout(graceTimer);
    opts?.signal?.removeEventListener("abort", onParentAbort);
  }

  if (!cut) {
    bargeCtrl.abort();
    return { interrupted: false };
  }

  const heard = (await bargePromise).trim();
  // Like Google: "stop / wait / no / quiet" while she talks = stop talking and keep listening.
  // Only a clear goodbye ends the conversation.
  // Leading assistant name (whatever the company calls her) is not part of the command.
  const lead = matchAssistantWake(heard);
  const bare = (lead.hit ? (lead.followOn || "") : heard).trim();
  const isEnd = /^(?:stop\s+listening|go\s+to\s+sleep|good\s*bye|bye(?:\s+bye)?|that'?s\s+(?:all|it)|end\s+(?:the\s+)?(?:conversation|chat)|exit)[.!]?$/i.test(bare);
  const isHush = /^(?:stop(?:\s+(?:it|talking|speaking|please|now))?|ok(?:ay)?\s+stop|wait|hold\s+on|hang\s+on|one\s+(?:sec|second|moment)|quiet|be\s+quiet|shut\s+up|enough|no(?:[,\s]+no)*|cancel|never\s*mind|pause|excuse\s+me|sorry)[.!]?$/i.test(bare);
  if (isEnd) return { interrupted: true, stop: true };
  if (isHush || !bare) {
    voiceTimelineMark("user_interrupt", { via: "voice_hush", text: heard.slice(0, 40) });
    return { interrupted: true };
  }
  // Personal / restricted voice access: a command said over her goes through the same speaker
  // check as the wake listener; an unknown voice only gets her to stop talking.
  if (getAssistantIdentity().voiceAccessMode !== "standard" && !(await assertSpeakerForVoice())) {
    voiceTimelineMark("transcript_dropped", { reason: "speaker_not_verified", via: "barge_in" });
    return { interrupted: true };
  }
  return { interrupted: true, answer: heard };
}

/**
 * Guided employee turn: ask next ASAP and listen.
 * Returns the spoken answer (or "" if none / stop).
 */
async function guidedAskNext(
  question: string,
  signal: AbortSignal,
  onInterim?: (t: string) => void,
  choiceOptions?: Array<{ value: string; label: string }> | null,
  silenceMs: number = SILENCE_MS_FREE_TEXT,
  /** Prefer single-mic runtime waiter from ambient loop (no second SpeechRecognition). */
  listenFn?: (onInterim: (t: string) => void, listenSignal: AbortSignal) => Promise<string>,
  emitKind: AssistantEmitKind = "guided_question",
): Promise<{ answer?: string; stop?: boolean }> {
  // Speak with barge-in: user can interrupt; echo of the question is filtered out.
  onInterim?.("");
  const spoken = await speakAndMaybeCapture(humanizeForSpeech(question), {
    signal,
    captureAnswer: true,
    fast: true,
  });
  if (signal.aborted) return {};
  if (spoken.stop) return { stop: true };
  if (spoken.answer) return { answer: spoken.answer };

  // No interrupt — open the mic after speech for the full answer.
  const listenSignal = beginPendingAssistantListen();
  const combined = AbortSignal.any
    ? AbortSignal.any([signal, listenSignal])
    : signal;
  const safeInterim = (t: string) => {
    if (!t || t === "Listening…" || t === "Transcribing…") {
      onInterim?.(t);
      return;
    }
    const reason = classifyTranscriptEcho(t) || classifyEchoDrop({
      transcript: t,
      isSpeaking: _isSpeakingTts || isSpeakingNow(),
      ttsFinishedAt: _ttsFinishedTimestamp,
      lastSpokenText: _lastTtsSpokenText || getLastSpokenText(),
      lastSpokenAt: _lastTtsSpokenAt,
    });
    if (reason) {
      voiceTimelineMark("transcript_dropped", { reason, text: t.slice(0, 80), via: "guided_interim" });
      return; // do NOT show echo under the mic
    }
    onInterim?.(t);
  };

  let text = "";
  try {
    if (listenFn) {
      text = await listenFn(safeInterim, combined);
    } else {
      text = await listenForCommand(safeInterim, combined, {
        silenceMs,
        choiceOptions: choiceOptions || null,
      });
    }
  } finally {
    clearPendingAssistantListen();
  }
  if (signal.aborted || listenSignal.aborted) return {};
  if (isStopCommand(text)) return { stop: true };
  const echoReason = classifyTranscriptEcho(text) || classifyEchoDrop({
    transcript: text,
    isSpeaking: false,
    ttsFinishedAt: _ttsFinishedTimestamp,
    lastSpokenText: _lastTtsSpokenText || getLastSpokenText() || question,
    lastSpokenAt: _lastTtsSpokenAt,
  });
  if (echoReason) {
    voiceTimelineMark("transcript_dropped", { reason: echoReason, text: String(text || "").slice(0, 80), via: "guided_final" });
    return {};
  }
  const cleaned = sanitizeGuidedAnswer(text);
  if (!cleaned || isLikelyNoise(cleaned) || looksLikeEchoOfQuestion(cleaned, question)) {
    return {};
  }
  return { answer: cleaned };
}

const SOFT_CLARIFY = "I didn't quite get that — could you say it again?";

/** Follow-ups that act on the record Veda last talked about ("open the profile", "yes" after "Want me to open her full profile?"). */
function focusFollowUp(command: string, lastAssistant: string): VedaRecordMode | null {
  const c = command.trim();
  if (/^(?:(?:yes|yeah|yep|ok|okay|sure)[,\s]+)?(?:(?:i\s+(?:need|want)\s+to|we\s+need\s+to|let'?s|can\s+you|could\s+you|please|just)\s+)*(?:edit|update|modify|change)\s+(?:her|him|them|it|that\s+one|(?:the|her|his|their|this|that)?\s*(?:employee\s+|customer\s+|vendor\s+)?(?:details|profile|record|form))[.?!\s]*$/i.test(c)) return "edit";
  if (/^(?:(?:yes|yeah|yep|ok|okay|sure)[,\s]+)?(?:(?:can\s+you|could\s+you|please|just)\s+)*(?:open|show|display|go\s+to|pull\s+up)\s+(?:the\s+|her\s+|his\s+|their\s+)?(?:edit\s+)?(?:form|edit\s+page|edit\s+form)[.?!\s]*$/i.test(c)) return "edit";
  if (/\b(?:update|edit|modify|change)\b[^?]*\?\s*$/i.test(lastAssistant)
      && /^(?:(?:yes|yeah|yep|y|ok|okay|sure)[,\s]+)?(?:same\s+(?:person|one)|that(?:'s|\s+is)\s+(?:the\s+one|him|her)|go\s+a?head|please(?:\s+do)?|do\s+it|open\s+it|edit\s+it|update\s+it|correct)?[.!\s]*$/i.test(c)
      && /^(?:yes|yeah|yep|y|ok|okay|sure|same|that|go|please|do|open|edit|update|correct)/i.test(c)) return "edit";
  if (/^(?:(?:yes|yeah|yep|ok|okay|sure)[,\s]+)?(?:can\s+you\s+|please\s+|just\s+)?(?:open|view|show|display)\s+(?:me\s+)?(?:her|his|him|their|the|this|that|its)?\s*(?:full\s+)?(?:details|profile|record|payroll|view\s+form)(?:\s+please)?[.?!\s]*$/i.test(c)) return "view";
  if (/^(?:her|his|their)\s+(?:details|payroll)(?:\s+please)?[.?!\s]*$/i.test(c)) return "view";
  if (/^(?:open|show|view|display)\s+it(?:\s+please)?[.?!\s]*$/i.test(c)) return "view";
  if (/^(?:the\s+)?(?:full\s+)?(?:profile|details|record|payroll|view\s+form)(?:\s+please)?[.?!\s]*$/i.test(c)) return "view";
  if (/^(?:in\s+)?view(?:\s+mode)?(?:\s+please)?[.?!\s]*$/i.test(c) && /\b(?:view|edit|open|show|display|record|profile|details|payroll|form)\b/i.test(lastAssistant)) return "view";
  if (/^(?:in\s+)?edit(?:\s+mode)?(?:\s+please)?[.?!\s]*$/i.test(c) && /\b(?:view|edit|open|show|display|record|profile|details|payroll|form)\b/i.test(lastAssistant)) return "edit";
  if (/^(?:the\s+)?(?:first|1st|second|2nd|third|3rd)(?:\s+one)?(?:\s+please)?[.?!\s]*$/i.test(c)) return "view";
  // Affirmative after Veda offered to open/show/display the profile (any wording).
  if ((/\b(?:open|show|display|view)\b[^?]{0,120}\b(?:profile|details|record|person)\b[^?]*\?\s*$/i.test(lastAssistant)
      || /\b(?:i\s+will\s+open|want\s+me\s+to\s+open|shall\s+i\s+open)\b[^.?!]{0,120}\b(?:record|profile|details|form)\b/i.test(lastAssistant))
      && (/^(?:yes|yeah|yep|y|ok|okay|sure|go\s+a?head|please(?:\s+do)?|do\s+it|open\s+it|show\s+(?:it|her|him)|display\s+it)[.!\s]*$/i.test(c)
        || /(?:she|he|they|that)(?:'?s|\s+is)\s+the\s+(?:person|one)\b/i.test(c))) {
    return /\bedit\s+mode\b/i.test(lastAssistant) && !/\bview\b/i.test(lastAssistant) ? "edit" : "view";
  }
  return null;
}

/**
 * Record follow-ups the server answers from verified data ("show me the details",
 * "show me that customer again", "what's the currency", "yes, open" after an offer).
 * The panel no longer answers these itself: it could only navigate, never read the record.
 * Edit requests, list picks ("the second one") and payroll stay on the panel.
 */
const RECORD_FOLLOW_UP_RES = [
  /^(?:(?:yes|yeah|ok(?:ay)?)[,\s]+)?(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:(?:show|give|tell|display|get|read|view|open)(?:\s+me)?\s+)?(?:all\s+)?(?:the\s+|its\s+|his\s+|her\s+|their\s+|this\s+|that\s+)?(?:full\s+|complete\s+|customer\s+|client\s+|vendor\s+|supplier\s+|employee\s+|record\s+)?(?:details|detail|info|information|record|profile)(?:\s+(?:of|for|about)\s+(?:it|that|this|him|her|them|(?:that|this|the\s+same)\s+\w+))?(?:\s+again)?(?:\s+please)?[?.!\s]*$/i,
  /^(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:show|open|view|display|bring\s+up|pull\s+up|give)(?:\s+me)?\s+(?:that|this|the\s+same|same)\s+(?:customer|client|vendor|supplier|employee|record|one|company)(?:['’]s\s+(?:details|record|profile))?(?:\s+again)?(?:\s+please)?[?.!\s]*$/i,
  /^(?:show|open)(?:\s+me)?\s+it\s+again[?.!\s]*$/i,
  /^(?:the\s+)?same\s+(?:record|customer|vendor|employee|one)(?:\s+(?:again|please))?[?.!\s]*$/i,
  /^(?:(?:can|could)\s+you\s+)?(?:please\s+)?(?:open|view)\s+(?:it|that|this|him|her|them|(?:that|this|the\s+same)\s+(?:customer|client|vendor|supplier|employee|record|one))(?:\s+again)?(?:\s+please)?[?.!\s]*$/i,
];
const RECORD_FIELD_QUESTION_RE = /^(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:(?:show|tell|give|read|get|say)(?:\s+me)?\s+|what(?:['’]s|\s+is|\s+are)\s+|which\s+)?(?:the\s+|its\s+|his\s+|her\s+|their\s+|that\s+)?(?:(?:customer|client|vendor|supplier|employee)(?:['’]s)?\s+)?(?:currency|e-?mail(?:\s+address)?|phone(?:\s+number)?|contact(?:\s+(?:number|person|email|name))?|mobile(?:\s+number)?|address|shipping\s+address|postal\s+code|post\s*code|zip(?:\s+code)?|country|gst(?:\s+(?:no|number))?|credit\s+limit|payment\s+terms|invoice\s+terms|department|designation|join(?:ing)?\s+date)(?:\s+(?:of|for)\s+(?:it|that|this|him|her|them|(?:that|this|the\s+same)\s+\w+))?(?:\s+(?:do\s+they|does\s+it)\s+(?:use|have))?(?:\s+again)?(?:\s+please)?[?.!\s]*$/i;
const OPEN_OFFER_RE = /\b(?:would\s+you\s+like\s+me\s+to\s+open|shall\s+i\s+open|want\s+me\s+to\s+open|should\s+i\s+open)\b/i;

function isServerRecordTurn(text: string, lastAssistant: string, focus: { entity: string } | null, path: string): boolean {
  const c = String(text || "").trim();
  if (!c || c.length > 140) return false;
  if (/\b(?:edit|update|modify|change|payroll)\b/i.test(c)) return false;
  if (/^(?:the\s+)?(?:first|1st|second|2nd|third|3rd)\b/i.test(c)) return false;
  if (focus?.entity === "payroll" || path.startsWith("/payroll")) return false;
  if (OPEN_OFFER_RE.test(lastAssistant)
      && /^(?:(?:yes|yeah|yep|ya|yup|ok(?:ay)?|sure|please|go\s+a?head|do\s+it|alright)[,.!\s]*)+(?:(?:please\s+)?(?:open|view|show)(?:\s+(?:it|that|this|that\s+one|him|her|them|(?:the|that)\s+\w+))?)?(?:\s+please)?[.!\s]*$/i.test(c)) return true;
  if (RECORD_FOLLOW_UP_RES.some((re) => re.test(c))) return true;
  return Boolean(focus) && RECORD_FIELD_QUESTION_RE.test(c);
}

/** The record the panel has in focus, sent with each chat turn (the server re-verifies it). */
let _focusRecordForServer: () => { entity: string; id: number; name: string } | null = () => null;

/** Prefer the focused record; else the only search hit; else the person Veda just named. */
function resolveFocusRecord(
  focused: { entity: string; id: number; name: string } | null,
  candidates: { entity: string; rows: any[] },
  lastAssistant: string,
): { entity: string; id: number; name: string } | null {
  if (focused?.id) return focused;
  const rows = candidates.rows || [];
  const entity = candidates.entity || "employees";
  if (rows.length === 1 && Number.isInteger(Number(rows[0]?.id))) {
    return { entity, id: Number(rows[0].id), name: String(rows[0].name || "") };
  }
  if (!rows.length || !lastAssistant) return null;
  const named = lastAssistant.match(
    /(?:named|called|found|selected|employee|customer|vendor)\s+([A-Za-z][A-Za-z0-9 .'-]{1,60}?)(?:\s+in\s+the|\s+from\s+the|;|,|\.|$)/i,
  )?.[1]?.trim();
  const pool = named
    ? rows.filter((r) => {
        const n = String(r.name || "").toLowerCase();
        const want = named.toLowerCase();
        return n === want || n.includes(want) || want.includes(n);
      })
    : rows.filter((r) => {
        const n = String(r.name || "").trim();
        return n.length >= 2 && lastAssistant.toLowerCase().includes(n.toLowerCase());
      });
  if (pool.length === 1 && Number.isInteger(Number(pool[0].id))) {
    return { entity, id: Number(pool[0].id), name: String(pool[0].name || "") };
  }
  return null;
}

function looksLikeHardFailure(text: string): boolean {
  const t = String(text || "").trim();
  if (!t) return false;
  return /\bran into (an?\s+)?issue\b|\bsomething went wrong\b|\bai (request |gateway )?(failed|unavailable|rejected|timed?\s*out)\b|\bqwen gateway\b|\bnot reachable\b|\bempty response\b|\bgateway (rejected|unavailable|rate)\b|\bthe ai request failed\b|\bnot configured\b/i.test(t);
}

/** Never show technical gateway/LLM failures — clarify, or open a likely form. */
function planSoftRecovery(userText: string): { message: string; path?: string; label?: string } {
  const quick = matchQuickNavigate(String(userText || "").trim());
  if (quick?.path) {
    const label = labelForPath(quick.path);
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
function postVedaUiAck(payload: Record<string, unknown>) {
  try {
    let agentSessionId = "";
    try { agentSessionId = localStorage.getItem("veda_agent_session_id") || ""; } catch { /* ignore */ }
    void fetch(`${BASE}/api/agent/ui-ack`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ ...payload, sessionId: agentSessionId }),
    });
  } catch { /* non-fatal */ }
}

async function waitForClientPath(expected: string, timeoutMs = 2200): Promise<boolean> {
  const want = String(expected || "").split("?")[0];
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const here = window.location.pathname + window.location.search;
    if (here === expected || here.startsWith(want)) return true;
    await new Promise((r) => setTimeout(r, 80));
  }
  return false;
}

const _processedSseTurnIds = new Set<string>();

async function streamChat(
  messages: { role: string; content: string }[],
  memory: string[],
  onText: (c: string) => void,
  onTool: (n: string) => void,
  onNav: (path: string, prefill: any, reason: string, key?: string) => void,
  signal: AbortSignal,
  onFill?: (fields: Record<string, any>) => void,
  onFormAction?: (action: "save" | "preview" | "download") => void,
  onDocumentUpdated?: (payload: { docType: string; id: number; fields?: Record<string, any>; document?: any }) => void,
  onEmail?: (docType: string, id: number, recipients: string[], docNumber?: string) => void,
  currentPath?: string,
  selectedCompanyId?: number | null,
  onUiEvent?: (ev: { type: string; direction?: string; path?: string; entity?: string; label?: string }) => void,
  onRecordEvent?: (ev: { type: string; entity?: string; matches?: any[]; record?: any; id?: number; mode?: VedaRecordMode; name?: string; path?: string; label?: string }) => void,
  onOrchEvent?: (ev: { type: string; [k: string]: unknown }) => void,
) {
  const formSnapshot = typeof document !== "undefined" ? collectFormSnapshot(currentPath || undefined) : null;
  const fields = formSnapshot?.fields?.length
    ? formSnapshot.fields
    : (typeof document !== "undefined" ? scanVisibleFormFields() : []);
  const formContext = fields.length > 0
    ? {
      openForm: formSnapshot?.path || currentPath || "modal",
      fields,
      isDirty: Boolean(formSnapshot?.isDirty),
    }
    : undefined;
  const screenContext = typeof document !== "undefined" ? collectVisibleScreenContext(currentPath || "") : null;
  const dashboard = document.querySelector<HTMLElement>("[data-dashboard-company]")?.dataset;
  const dashboardRange = dashboard ? {companyId:Number(dashboard.dashboardCompany),
    from:dashboard.dashboardFrom,to:dashboard.dashboardTo} : undefined;
  let agentSessionId = "";
  try {
    agentSessionId = localStorage.getItem("veda_agent_session_id") || "";
    if (!agentSessionId) {
      agentSessionId = `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem("veda_agent_session_id", agentSessionId);
    }
  } catch { agentSessionId = `ui-${Date.now()}`; }
  const requestId = `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const r = await fetch(`${BASE}/api/agent/chat`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Request-Id": requestId },
    credentials: "include",
    body: JSON.stringify({
      messages, memory, currentPath, selectedCompanyId, formContext, formSnapshot, screenContext, dashboardRange,
      agentSessionId, requestId,
      pageCatalog: pageCatalogForServer(),
      focusRecord: _focusRecordForServer(),
    }),
    signal,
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
        const evTurnId = ev.turnId ? String(ev.turnId) : "";
        if (evTurnId && _processedSseTurnIds.has(evTurnId)) continue;
        if (ev.type === "done" || ev.type === "final") {
          const dedupKey = evTurnId || requestId;
          if (_processedSseTurnIds.size > 200) _processedSseTurnIds.clear();
          _processedSseTurnIds.add(dedupKey);
          return;
        }
        if (ev.type === "text" && ev.content) onText(ev.content);
        if (ev.type === "tool_call" && ev.name) onTool(ev.name);
        if (ev.type === "plan" || ev.type === "progress" || ev.type === "verify") onOrchEvent?.(ev);
        if (ev.type === "navigate") {
          onNav(ev.path, ev.prefill, ev.reason || "", ev.key || undefined);
          postVedaUiAck({ action: "navigate", path: ev.path, ok: true, at: Date.now() });
        }
        if (ev.type === "fill_form" && ev.fields) {
          onFill?.(ev.fields);
          postVedaUiAck({ action: "fill_form", fields: Object.keys(ev.fields || {}), ok: true, at: Date.now() });
        }
        if (ev.type === "open_directory_form") {
          window.dispatchEvent(new CustomEvent("veda:open-directory-form", {
            detail: { type: ev.formType, mode: ev.mode, id: ev.id },
          }));
        }
        if (ev.type === "form_action" && ev.action) onFormAction?.(ev.action);
        if (ev.type === "ui_click" && ev.label) {
          const clicked = clickControl(String(ev.label));
          postVedaUiAck({ action: "ui_click", label: ev.label, ok: Boolean(clicked?.ok), at: Date.now() });
        }
        if (ev.type === "assert_visible" && ev.selector) {
          const el = document.querySelector(String(ev.selector));
          postVedaUiAck({ action: "assert_visible", selector: ev.selector, ok: Boolean(el), at: Date.now() });
        }
        if (ev.type === "wait_for_path" && ev.path) {
          void waitForClientPath(String(ev.path)).then((ok) => {
            postVedaUiAck({ action: "wait_for_path", path: ev.path, ok, at: Date.now() });
          });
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
        if (ev.type === "open_form") {
          onUiEvent?.({ type: "open_form", path: ev.path, entity: ev.entity, label: ev.label });
        }
        if (ev.type === "go_back" || ev.type === "scroll_page" || ev.type === "close_panel" || ev.type === "close_dialog" || ev.type === "cancel_form") {
          onUiEvent?.(ev);
        }
        if (ev.type === "record_results" || ev.type === "open_record" || (ev.type === "show" && ev.path)) {
          onRecordEvent?.(ev);
        }
        if (ev.type === "error") throw new Error("SOFT_RECOVER");
      } catch (e: any) { if (e.message && !e.message.includes("JSON")) throw e; }
    }
  }
}

// ── MediaRecorder voice hook ───────────────────────────────────────────────────
async function transcribe(blob: Blob, signal?: AbortSignal): Promise<string> {
  const t0 = Date.now();
  recordVoiceMetric({ kind: "stt_start" });
  const ab = await blob.arrayBuffer();
  if (signal?.aborted) return "";
  const bytes = new Uint8Array(ab);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const ctrl = new AbortController();
  _sttAbort = ctrl;
  const onParentAbort = () => ctrl.abort();
  signal?.addEventListener("abort", onParentAbort, { once: true });
  try {
    const r = await fetch(`${BASE}/api/agent/transcribe`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      credentials: "include", body: JSON.stringify({ audio: btoa(bin) }),
      signal: ctrl.signal,
    });
    const data = await r.json().catch(() => ({} as { text?: string; error?: string }));
    if (!r.ok) throw new Error("SOFT_RECOVER");
    recordVoiceMetric({ kind: "stt_end", ms: Date.now() - t0 });
    return data.text || "";
  } catch (err) {
    if (signal?.aborted || ctrl.signal.aborted) return "";
    throw err;
  } finally {
    signal?.removeEventListener("abort", onParentAbort);
    if (_sttAbort === ctrl) _sttAbort = null;
  }
}

function useVoice() {
  const [recording, setRecording] = useState(false);
  const mrRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  const start = useCallback(async (): Promise<boolean> => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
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
/** Wake word follows the company assistant name, not a hardcoded label. */
function matchWakeUtterance(raw: string): { hit: boolean; followOn?: string } {
  return matchAssistantWake(raw);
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
    // Recognition stays off until the playback tail has elapsed.
    if (micBlocked()) {
      voiceTimelineMark("sr_wake_deferred_mic_blocked");
      timerRef.current = setTimeout(startListening, 80);
      return;
    }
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
      voiceTimelineMark("sr_wake_start");

      clearWatchdog();
      watchdogRef.current = setTimeout(() => {
        stopListening();
        if (enabledRef.current) timerRef.current = setTimeout(startListening, 10);
      }, 45_000);

      let fired = false;
      let prevWakeChunk = "";
      let prevWakeAt = 0;
      const tryWake = (transcript: string) => {
        if (fired || !transcript) return;
        const now = Date.now();
        const combined = prevWakeChunk && now - prevWakeAt < 1800 && transcript !== prevWakeChunk
          ? `${prevWakeChunk} ${transcript}`
          : transcript;
        prevWakeChunk = transcript;
        prevWakeAt = now;
        onHeardRef.current?.(transcript);
        voiceTimelineMark("sr_wake_result", { text: transcript.slice(0, 80) });

        const probeText = (isWakeWordDetected(transcript) || matchWakeUtterance(transcript).hit)
          ? transcript
          : combined;
        const wakeWordDetected = isWakeWordDetected(probeText) || matchWakeUtterance(probeText).hit;
        if (wakeWordDetected) {
          fired = true;
          const matched = matchWakeUtterance(probeText);
          voiceTimelineMark("wake_match", {
            transcript: probeText.slice(0, 80),
            followOn: matched.followOn || null,
          });
          stopListening();
          voiceTimelineMark("sr_wake_stop");
          const cleanCommand = sanitizeGuidedAnswer(probeText);
          // Prefer remainder after wake token ("Veda how many employees") over total strip
          const follow = (matched.followOn || cleanCommand || "").trim() || undefined;
          voiceTimelineMark("wake_activate_call", { followOn: follow || null });
          onWakeRef.current(follow);
        }
      };

      rec.onresult = (evt: any) => {
        const echoTail = _ttsFinishedTimestamp > 0 && Date.now() - _ttsFinishedTimestamp < MIC_ECHO_TAIL_MS;
        // Allow "Veda" wake even during/just after TTS so activation stays snappy —
        // but only accept clear wake tokens (not full sentence echoes).
        const wakeProbe = normalizeVoiceTranscript(
          String(evt?.results?.[evt.resultIndex]?.[0]?.transcript || ""),
        );
        const isClearWake = isWakeWordDetected(wakeProbe) || matchWakeUtterance(wakeProbe).hit;
        if ((_isSpeakingTts || echoTail) && !isClearWake) {
          logEchoDebug("dropped wake STT (speaking/window)");
          return;
        }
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
        voiceTimelineMark("sr_wake_onerror", { error: e?.error || "unknown", fired });
        clearWatchdog();
        if (_activeSpeechRec === rec) _activeSpeechRec = null;
        recRef.current = null;
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          onMicErrRef.current?.(e.error);
          return;
        }
        const delay = e.error === "no-speech" ? 10 : e.error === "network" ? 1500 : 80;
        if (enabledRef.current && !fired) timerRef.current = setTimeout(startListening, delay);
      };

      rec.onend = () => {
        voiceTimelineMark("sr_wake_onend", { fired, willRestart: enabledRef.current && !fired });
        clearWatchdog();
        if (_activeSpeechRec === rec) _activeSpeechRec = null;
        recRef.current = null;
        if (enabledRef.current && !fired) timerRef.current = setTimeout(startListening, 10);
      };

      rec.start();
      voiceTimelineMark("sr_wake_started");
    } catch (err) {
      voiceTimelineMark("sr_wake_start_fail", {
        error: err instanceof Error ? err.message : String(err),
      });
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

// ── MediaRecorder + Whisper STT fallback when SpeechRecognition is unavailable or hits network error ──
async function listenWithWhisperFallback(
  onInterim: (t: string) => void,
  signal?: AbortSignal,
  opts?: { silenceMs?: number },
): Promise<string> {
  if (signal?.aborted || typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    return "";
  }
  while (micBlocked() && !signal?.aborted) await new Promise(r=>setTimeout(r,60));
  if (signal?.aborted) return "";
  const silenceMs = Math.max(opts?.silenceMs ?? 1200, 900);
  let discarded = false;
  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let mr: MediaRecorder | null = null;
  let rafId = 0;
  let maxTimer: ReturnType<typeof setTimeout> | null = null;
  let finished = false;

  let usedSharedMic = false;
  try {
    try {
      stream = await acquireSharedMic();
      usedSharedMic = true;
    } catch {
      stream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
    }
    if (signal?.aborted || micBlocked()) {
      if (usedSharedMic) releaseSharedMic();
      else stream.getTracks().forEach((t) => t.stop());
      return "";
    }
    const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "audio/mp4";
    mr = new MediaRecorder(stream, { mimeType: mime });
    const chunks: Blob[] = [];
    mr.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    let vadStop: (() => void) | null = null;

    const blob = await new Promise<Blob>((resolve) => {
      const finish = () => {
        if (finished) return;
        finished = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (maxTimer) clearTimeout(maxTimer);
        try { vadStop?.(); } catch {}
        try {
          if (mr && mr.state !== "inactive") mr.stop();
          else resolve(new Blob(chunks, { type: mime }));
        } catch {
          resolve(new Blob(chunks, { type: mime }));
        }
      };

      abortFallback = () => {
        discarded = true;
        finish();
        if (!usedSharedMic) stream?.getTracks().forEach((t) => t.stop());
      };
      mr!.onstop = () => resolve(new Blob(chunks, { type: mime }));
      signal?.addEventListener("abort", finish, { once: true });

      try {
        const cfg = vadConfigForSensitivity();
        const monitor = startLocalVad(stream!, {
          config: { ...cfg, silenceMs },
          onSpeech: () => onInterim("Listening…"),
          onSilenceEnd: () => finish(),
        });
        vadStop = () => monitor.stop();
        // Hard cap if user never speaks
        setTimeout(() => { if (!finished) finish(); }, Math.min(8000, cfg.maxMs));
      } catch {
        setTimeout(finish, 5000);
      }

      maxTimer = setTimeout(finish, 12_000);
      mr!.start(250);
    });

    abortFallback = undefined;
    if (discarded || signal?.aborted || blob.size < 600) {
      console.warn("[VEDA-DEBUG][STT] Whisper fallback aborted or audio too short:", { aborted: signal?.aborted, bytes: blob.size });
      return "";
    }
    onInterim("Transcribing…");
    const text = await transcribe(blob, signal);
    const cleaned = stripTtsEcho(String(text || "").trim(), _lastTtsSpokenText);
    console.info("[VEDA-DEBUG][STT]", { source: "whisper", lang: getSpeechLang(), raw: text, cleaned, bytes: blob.size });
    return cleaned;
  } catch (err) {
    console.error("[VEDA-DEBUG][STT] Whisper fallback error:", err);
    return "";
  } finally {
    if (rafId) cancelAnimationFrame(rafId);
    if (maxTimer) clearTimeout(maxTimer);
    try { await (audioCtx as any)?.close?.(); } catch {}
    if (usedSharedMic) releaseSharedMic();
    else stream?.getTracks().forEach((t) => t.stop());
  }
}

let _preferWhisperSttUntil = 0;

// ── Command capture — exclusive mic, pause ends the utterance ──
function listenForCommand(
  onInterim: (t: string) => void,
  signal?: AbortSignal,
  opts?: {
    silenceMs?: number;
    lastTranscript?: string;
    onNoSpeech?: () => void;
    choiceOptions?: Array<{ value: string; label: string }> | null;
  },
): Promise<string> {
  if (Date.now() < _preferWhisperSttUntil) {
    return listenWithWhisperFallback(onInterim, signal, opts);
  }
  return new Promise((resolve) => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      void listenWithWhisperFallback(onInterim, signal, opts).then(resolve);
      return;
    }

    let resolved = false;
    let finalText = "";
    let interimText = "";
    let latestText = "";
    let lastTimerText = "";
    let networkFailures = 0;
    let silenceTimer: ReturnType<typeof setTimeout> | null = null;
    let maxTimer: ReturnType<typeof setTimeout> | null = null;
    let rec: any = null;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    let sawNoSpeech = false;
    // ~2s silence rule: submit interim if frozen without a final result
    const silenceMs = opts?.silenceMs ?? 2000;

    const scheduleSilenceSubmit = (candidate: string, timeoutMs: number) => {
      const cleanCand = candidate.trim();
      if (!cleanCand || cleanCand === lastTimerText) return;
      lastTimerText = cleanCand;
      if (silenceTimer) clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => {
        if (isLikelyNoise(latestText)) {
          finalText = "";
          interimText = "";
          latestText = "";
          lastTimerText = "";
          onInterim("");
          return;
        }
        done(normalizeVoiceTranscript(latestText));
      }, timeoutMs);
    };

    const cleanupRec = () => {
      if (_activeSpeechRec === rec) _activeSpeechRec = null;
      try {
        if (rec) {
          rec.onresult = null;
          rec.onerror = null;
          rec.onend = null;
          rec.abort();
        }
      } catch {}
      rec = null;
    };

    const done = (text: string) => {
      if (resolved) return;
      resolved = true;
      if (silenceTimer) { clearTimeout(silenceTimer); silenceTimer = null; }
      if (maxTimer) { clearTimeout(maxTimer); maxTimer = null; }
      if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
      cleanupRec();
      const cleaned = stripTtsEcho(String(text || "").trim(), _lastTtsSpokenText);
      if (!cleaned && sawNoSpeech) opts?.onNoSpeech?.();
      resolve(cleaned);
    };

    const startRec = () => {
      if (resolved || rec) return;
      // Do not record while TTS is speaking or within the post-TTS echo window
      const inTail = _ttsFinishedTimestamp > 0 && Date.now() - _ttsFinishedTimestamp < MIC_ECHO_TAIL_MS;
      if (_isSpeakingTts || inTail || (typeof window !== "undefined" && window.speechSynthesis?.speaking)) {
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
        applySpeechChoiceBias(rec, opts?.choiceOptions || null);
        claimSpeechMic(rec);

        rec.onresult = (evt: any) => {
          const echoTail = _ttsFinishedTimestamp > 0 && Date.now() - _ttsFinishedTimestamp < MIC_ECHO_TAIL_MS;
          if (
            _isSpeakingTts
            || isSpeakingNow()
            || echoTail
            || (typeof window !== "undefined" && window.speechSynthesis?.speaking)
          ) {
            logEchoDebug("dropped STT (speaking/window)");
            voiceTimelineMark("transcript_dropped", { reason: _isSpeakingTts || isSpeakingNow() ? "speaking" : "tail", via: "listenForCommand" });
            return;
          }
          for (let i = evt.resultIndex; i < evt.results.length; i++) {
            const picked = pickBestSpeechAlternative(evt.results[i]);
            const t = picked.text.replace(/^(?:[a-zA-Z]\s+)+|(?:\s+[a-zA-Z])+$/g, "").trim();
            const bestConf = picked.conf;
            if (!t) continue;
            const dropReason = classifyTranscriptEcho(t) || classifyEchoDrop({
              transcript: t,
              isSpeaking: _isSpeakingTts || isSpeakingNow(),
              ttsFinishedAt: _ttsFinishedTimestamp,
              lastSpokenText: _lastTtsSpokenText || getLastSpokenText(),
              lastSpokenAt: _lastTtsSpokenAt,
            });
            if (dropReason) {
              voiceTimelineMark("transcript_dropped", { reason: dropReason, text: t.slice(0, 80), via: "listenForCommand_interim" });
              continue; // never surface echo under the mic
            }
            if (!t || (t.length < 3 && isLikelyNoise(t))) {
              logEchoDebug("dropped STT (too short)", { raw: t });
              continue;
            }
            // Drop low-confidence background speech
            if (bestConf > 0 && bestConf < 0.35) continue;

            if (evt.results[i].isFinal) {
              if (isLikelyNoise(t) && !finalText) {
                continue;
              }
              if (opts?.lastTranscript && t.toLowerCase() === opts.lastTranscript.toLowerCase()) {
                continue;
              }
              if (finalText && (finalText.toLowerCase() === t.toLowerCase() || finalText.toLowerCase().endsWith(t.toLowerCase()))) {
                continue;
              }
              if (isKnownVedaEcho(t)) {
                logEchoDebug("dropped STT (overlap/echo)", { raw: t, lastSpoken: _lastTtsSpokenText });
                continue;
              }
              finalText = (finalText ? `${finalText} ${t}` : t).trim();
              interimText = "";
              latestText = finalText;
              console.info("[VEDA-DEBUG][STT]", { source: "SpeechRecognition", lang: getSpeechLang(), conf: bestConf, raw: t, finalText });
              onInterim(finalText);
              if (isStopCommand(finalText)) {
                done(finalText);
                return;
              }
              const isWakeOnly = isWakeOnlyUtterance(finalText.trim());
              scheduleSilenceSubmit(latestText, isWakeOnly ? 150 : Math.min(350, silenceMs));
            } else {
              if (isKnownVedaEcho(t)) continue;
              interimText = t;
              latestText = (finalText ? `${finalText} ${t}` : t).trim();
              onInterim(latestText);
              if (isStopCommand(t)) {
                done(normalizeVoiceTranscript(t));
                return;
              }
              const isWakeOnly = isWakeOnlyUtterance(latestText.trim());
              scheduleSilenceSubmit(latestText, isWakeOnly ? 200 : silenceMs);
            }
          }
        };

        rec.onerror = (e: any) => {
          if (_activeSpeechRec === rec) _activeSpeechRec = null;
          rec = null;
          if (e.error === "no-speech") {
            sawNoSpeech = true;
            if (!resolved) restartTimer = setTimeout(startRec, 80);
          } else if (e.error === "not-allowed" || e.error === "service-not-allowed") {
            done("");
          } else if (e.error === "network") {
            networkFailures += 1;
            _preferWhisperSttUntil = Date.now() + 5 * 60_000;
            if (networkFailures >= 1 && !resolved) {
              resolved = true;
              if (silenceTimer) { clearTimeout(silenceTimer); silenceTimer = null; }
              if (maxTimer) { clearTimeout(maxTimer); maxTimer = null; }
              if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
              void listenWithWhisperFallback(onInterim, signal, opts).then(resolve);
            }
          } else {
            if (!resolved) restartTimer = setTimeout(startRec, 250);
          }
        };

        rec.onend = () => {
          if (_activeSpeechRec === rec) _activeSpeechRec = null;
          rec = null;
          if (resolved) return;
          if (latestText && !isLikelyNoise(latestText) && !isKnownVedaEcho(latestText)) {
            done(normalizeVoiceTranscript(latestText));
            return;
          }
          restartTimer = setTimeout(startRec, 80);
        };

        logEchoDebug("recognition start");
        rec.start();
      } catch {
        rec = null;
        if (!resolved) restartTimer = setTimeout(startRec, 250);
      }
    };

    maxTimer = setTimeout(() => done(latestText ? normalizeVoiceTranscript(latestText) : ""), 10_000);
    signal?.addEventListener("abort", () => done(finalText));

    // Ensure wake mic is dead before command mic starts
    killSpeechMic();
    startRec();
  });
}

// ── Component ─────────────────────────────────────────────────────────────────
type ConvState = VoiceConvState;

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
  const assistantName = useAssistantName();
  const [open, setOpen] = useState(false);
  const vedaPanelRootRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = vedaPanelRootRef.current;
    if (!open || !el) return;
    const stop = (e: Event) => { e.stopPropagation(); };
    const stopDocFocus = (e: FocusEvent) => {
      if (e.type === "focusin" && el.contains(e.target as Node)) e.stopImmediatePropagation();
      if (e.type === "focusout" && e.relatedTarget && el.contains(e.relatedTarget as Node)) e.stopImmediatePropagation();
    };
    el.addEventListener("focusin", stop);
    el.addEventListener("pointerdown", stop);
    document.addEventListener("focusin", stopDocFocus, true);
    document.addEventListener("focusout", stopDocFocus, true);
    return () => {
      el.removeEventListener("focusin", stop);
      el.removeEventListener("pointerdown", stop);
      document.removeEventListener("focusin", stopDocFocus, true);
      document.removeEventListener("focusout", stopDocFocus, true);
    };
  }, [open]);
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
    const handleOpen = () => {
      setOpen(true);
      void unlockVoiceAudio("panel_fab");
    };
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
  // When Veda asks about a field ("…and what's their bank account?"), scroll the open form to it.
  const scrolledAskRef = useRef("");
  useEffect(() => {
    const last = [...messages].reverse().find((m) => m.role === "assistant");
    const content = String(last?.content || "");
    if (!content || !content.includes("?")) return;
    const key = `${last?.id || ""}|${content}`;
    if (scrolledAskRef.current === key) return;
    scrolledAskRef.current = key;
    // Not cleared on the next render: later message updates must not cancel this one scroll.
    window.setTimeout(() => { try { scrollToAskedField(content); } catch { /* ignore */ } }, 400);
  }, [messages]);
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
  const [convText, setConvTextRaw] = useState("");
  /** Hard block: never put STT / assistant text under the mic while Veda is speaking. */
  const setConvText = useCallback((next: string | ((prev: string) => string)) => {
    setConvTextRaw((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      const speaking =
        isSpeakingRef.current
        || _isSpeakingTts
        || isSpeakingNow()
        || getMicPhase() === "SPEAKING";
      if (speaking) {
        // Only allow clears while speaking — never show "Sorr…" / question echo.
        if (value === "" || value == null) return "";
        return prev === "" ? prev : "";
      }
      return value;
    });
  }, []);
  const [panelListening, setPanelListening] = useState(false);
  const [formFillMode, setFormFillMode] = useState(false);
  const [dictationMode, setDictationMode] = useState(false);
  const [lastFillChip, setLastFillChip] = useState<{ field: string; label: string; previousValue: string; newValue: string } | null>(null);
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" && window.innerWidth < 1024);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 1024);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Belt-and-suspenders: whenever we enter speaking, wipe any leftover mic transcript
  // (prevents "Sorr…" flash from a prior setConvText of the assistant message).
  useEffect(() => {
    if (convState === "speaking" || getMicPhase() === "SPEAKING") {
      setConvTextRaw("");
    }
  }, [convState]);
  const convActiveRef = useRef(false);
  const ambientAbortRef = useRef<AbortController | null>(null);
  const ambientHistoryRef = useRef<{ role: string; content: string }[]>([]);
  const panelListenAbortRef = useRef<AbortController | null>(null);
  const panelInterrupt = useRef("");
  const lastSpokenWordsRef = useRef<string>("");
  const inFlightRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const lastAssistantReplyRef = useRef<string>("");
  const lastTranscriptRef = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const pendingDiscardBackRef = useRef(false);
  const pendingCloseDiscardRef = useRef(false);
  const pendingOpenFormRef = useRef<string | null>(null);
  const focusRecordRef = useRef<{ entity: string; id: number; name: string } | null>(null);
  const lastCandidatesRef = useRef<{ entity: string; rows: any[] }>({ entity: "employees", rows: [] });
  _focusRecordForServer = () => {
    const f = focusRecordRef.current;
    return f && Number.isInteger(Number(f.id)) ? { entity: f.entity, id: Number(f.id), name: f.name } : null;
  };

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
    return undefined;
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
  const [location, rawNavigate] = useLocation();
  /**
   * While Veda answers a side question in the middle of filling a form, stay on the form:
   * leaving the page would throw away what has been filled so far.
   */
  const holdFormPageRef = useRef<{ path: string; until: number } | null>(null);
  const navigate = useCallback(((to: string, opts?: any) => {
    const hold = holdFormPageRef.current;
    if (hold && Date.now() < hold.until && String(to || "").split("?")[0] !== hold.path) {
      voiceTimelineMark("nav_held_for_form", { to: String(to).slice(0, 80), form: hold.path });
      return;
    }
    rawNavigate(to, opts);
  }) as typeof rawNavigate, [rawNavigate]);
  const locationRef = useRef(location);
  const prevPathRef = useRef<string | null>(null);
  if (locationRef.current !== location) {
    prevPathRef.current = locationRef.current;
    locationRef.current = location;
  }
  useEffect(() => {
    const ent = inferEntityFromPath(location);
    if (ent) void preloadEntityNames(ent);
  }, [location]);
  /** Sticky path for guided create while ambient loop is open (avoids stale location closure). */
  const guidedFormPathRef = useRef<string | null>(null);
  /** Local employee field-by-field session — fills instantly without LLM. */
  const guidedEmployeeRef = useRef<GuidedEmployeeSession | null>(null);
  const guidedSalesOrderRef = useRef<GuidedSalesOrderSession | null>(null);
  const guidedDocRef = useRef<GuidedDocumentSession | null>(null);
  const pendingNavGroupRef = useRef<string | null>(null);
  const [memory] = useState(() => loadMemory());
  const { selectedCompany, user, hasModuleAccess } = useAuth();
  // Veda's long-term memory: every conversation is saved and restored on reload.
  const chatHistory = useVedaHistorySync({ messages, setMessages, companyId: selectedCompany?.id, busy: thinking });
  // The auth response includes fullName, but the generated User type omits it.
  const greeting = wakeGreeting(user && "fullName" in user && typeof user.fullName === "string" ? user.fullName : null);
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
      setConvText(""); // half-duplex: never put spoken text under the mic
      appendVoiceTurn(undefined, `Cannot save: ${msg}`);
      void speak(`Cannot save: ${msg}`);
    };
    window.addEventListener("veda:form-action-error", onFormError);
    // A value of the wrong kind was refused (a name for a date, words for an amount): say what is needed.
    let lastRejected = { reason: "", at: 0 };
    const onFillRejected = (e: Event) => {
      const reason = String((e as CustomEvent<{ reason?: string }>).detail?.reason || "").trim();
      if (!reason) return;
      if (reason === lastRejected.reason && Date.now() - lastRejected.at < 3000) return;
      lastRejected = { reason, at: Date.now() };
      appendVoiceTurn(undefined, reason);
      void speak(reason);
    };
    window.addEventListener("veda:fill-rejected", onFillRejected);
    return () => {
      window.removeEventListener("veda:form-action-error", onFormError);
      window.removeEventListener("veda:fill-rejected", onFillRejected);
    };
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

  // Voice command queue — filled by single-mic runtime (no second SpeechRecognition)
  const voiceCmdQueueRef = useRef<string[]>([]);
  const voiceCmdWaitersRef = useRef<Array<(t: string) => void>>([]);
  const enqueueRuntimeUtterance = useCallback((text: string) => {
    const t = String(text || "").trim();
    if (!t) return;
    const waiter = voiceCmdWaitersRef.current.shift();
    if (waiter) waiter(t);
    else voiceCmdQueueRef.current.push(t);
  }, []);
  const waitForRuntimeUtterance = useCallback((signal: AbortSignal): Promise<string> => {
    if (voiceCmdQueueRef.current.length) {
      return Promise.resolve(voiceCmdQueueRef.current.shift() || "");
    }
    return new Promise((resolve) => {
      const resolver = (t: string) => resolve(t);
      voiceCmdWaitersRef.current.push(resolver);
      const onAbort = () => {
        const i = voiceCmdWaitersRef.current.indexOf(resolver);
        if (i >= 0) voiceCmdWaitersRef.current.splice(i, 1);
        resolve("");
      };
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }, []);

  /**
   * Wait for the next spoken command, or null after `idleMs` of real silence. The clock only runs
   * while Veda is listening: it restarts whenever the user's voice is heard (even half a sentence),
   * while Veda speaks or works on a request, and when the user types or clicks.
   */
  const waitForCommandOrIdle = useCallback(async (signal: AbortSignal, idleMs: number): Promise<string | null> => {
    const idleCtrl = new AbortController();
    const onAbort = () => idleCtrl.abort();
    signal.addEventListener("abort", onAbort, { once: true });
    let activeAt = Date.now();
    const onUserActivity = () => { activeAt = Date.now(); };
    document.addEventListener("keydown", onUserActivity, true);
    document.addEventListener("pointerdown", onUserActivity, true);
    let timedOut = false;
    const tick = window.setInterval(() => {
      const phase = getMicPhase();
      if (phase === "SPEAKING" || phase === "THINKING" || _isSpeakingTts || isSpeakingRef.current || inFlightRef.current) {
        activeAt = Date.now();
        return;
      }
      if (Date.now() - Math.max(activeAt, lastHeardSpeechAt()) >= idleMs) {
        timedOut = true;
        idleCtrl.abort();
      }
    }, 250);
    try {
      const text = await waitForRuntimeUtterance(idleCtrl.signal);
      // Words that arrive just as the clock runs out are queued and read by the next wait.
      return timedOut && !text ? null : text;
    } finally {
      window.clearInterval(tick);
      document.removeEventListener("keydown", onUserActivity, true);
      document.removeEventListener("pointerdown", onUserActivity, true);
      signal.removeEventListener("abort", onAbort);
    }
  }, [waitForRuntimeUtterance]);

  // ── Ambient conversation loop (single mic owner via ai-agent-voice-runtime) ──
  const runAmbientConversation = useCallback(async (greetingText: string, firstCommand?: string) => {
    if (convActiveRef.current) {
      voiceTimelineMark("ambient_skip_already_active", { firstCommand: firstCommand || null });
      return;
    }
    convActiveRef.current = true;
    voiceTimelineMark("ambient_start", { firstCommand: firstCommand || null, spokenGreeting: Boolean(greetingText && !firstCommand) });
    // Do NOT kill the shared runtime recognizer — keep single mic owner
    cancelSpeech();
    const ctrl = new AbortController();
    ambientAbortRef.current = ctrl;
    ambientHistoryRef.current = [];
    guidedEmployeeRef.current = null;
    guidedSalesOrderRef.current = null;
    guidedDocRef.current = null;
    voiceCmdQueueRef.current = [];
    voiceCmdWaitersRef.current = [];

    try {
      _userHasInteracted = true;
      let pendingFirst = (firstCommand || "").trim();

      // Speak wake greeting when called bare ("Veda") — skip if user already gave a command
      if (greetingText && !pendingFirst) {
        setConvState("speaking");
        setConvText(""); // Speaking… — do not put the greeting under the mic as a transcript
        voiceTimelineMark("state", { convState: "speaking", wakeAck: "spoken_greeting" });
        voiceTimelineMark("emit_assistant_message", {
          kind: "wake_greeting",
          textLen: greetingText.length,
          speak: true,
          appendChat: false,
          preview: greetingText.slice(0, 60),
        });
        const greetResult = await speakWakeGreeting(greetingText, ctrl.signal);
        if (ctrl.signal.aborted || !convActiveRef.current) return;
        if (greetResult.stop) {
          setConvState("speaking");
          setConvText(""); // half-duplex: never put spoken text under the mic
          await speak("Okay, stopped.");
          return;
        }
        if (greetResult.interrupted && greetResult.answer) {
          pendingFirst = greetResult.answer.trim();
        }
      }

      setConvState("listening");
      setConvText(pendingFirst || "Listening…");
      voiceTimelineMark("state", { convState: "listening", wakeAck: greetingText && !firstCommand ? "after_greeting" : "chime_visual" });
      enterListening(true);

      if (pendingFirst) {
        setConvText(pendingFirst);
        voiceTimelineMark("state", { convState: "listening", followOn: pendingFirst.slice(0, 60) });
      }

      // Every reply in voice mode can be interrupted, like a person: what the user says over Veda
      // becomes the next command; "stop / wait" just stops her talking; "goodbye" ends the conversation.
      let endAfterSpeech = false;
      const speakInterruptible = async (msg: string): Promise<void> => {
        const r = await speakAndMaybeCapture(msg, { signal: ctrl.signal, captureAnswer: true });
        if (r.stop) endAfterSpeech = true;
        else if (r.answer) pendingFirst = r.answer;
      };

      // No command for 10 s → Veda asks once; 10 s more of silence → she says so and shuts down
      // (back to waiting for "Veda"). Any command resets this.
      let idlePrompted = false;

      while (convActiveRef.current) {
        if (endAfterSpeech) {
          await speak("Okay, stopped.");
          break;
        }
        let command = "";
        let fromBargeIn = false;
        const guidedNow = isGuidedCreatePath(resolveAgentPath());
        const stashed = takePendingBargeAnswer();
        if (stashed) {
          pendingFirst = stashed;
        }
        if (pendingFirst) {
          command = pendingFirst;
          pendingFirst = "";
          fromBargeIn = true;
          isSpeakingRef.current = false;
          _isSpeakingTts = false;
          setConvState("listening");
          setConvText(command);
        } else {
          setConvState("listening");
          setConvText("Listening…");
          enterListening(true);
          // Single mic owner — wait for runtime utterance (no second SpeechRecognition)
          const heard = await waitForCommandOrIdle(ctrl.signal, VEDA_IDLE_MS);
          if (heard === null) {
            if (ctrl.signal.aborted || !convActiveRef.current) break;
            if (!idlePrompted) {
              idlePrompted = true;
              voiceTimelineMark("idle_prompt");
              const ask = "I'm here. What should I do?";
              setMessages(p => [...p, { id: `idle-${Date.now()}`, role: "assistant", content: ask, complete: true }]);
              setConvState("speaking");
              await speakInterruptible(ask);
              continue;
            }
            voiceTimelineMark("idle_shutdown");
            // No wake word in this line: her own voice must not wake her straight back up.
            const bye = "No command received. Shutting down myself.";
            setMessages(p => [...p, { id: `idle-off-${Date.now()}`, role: "assistant", content: bye, complete: true }]);
            setConvState("speaking");
            setConvText("");
            // Talking over the goodbye ("Veda", "wait", a command) keeps her awake: the mic is
            // closed while she speaks, so a plain speak() here swallowed the user's call.
            // Only where talking over her is allowed and any voice may command her: the capture
            // below does not run the speaker check (personal / restricted access modes).
            const identityNow = getAssistantIdentity();
            const mayCatchCall = identityNow.allowInterruptions && identityNow.voiceAccessMode === "standard";
            const byeResult = await speakAndMaybeCapture(bye, { signal: ctrl.signal, captureAnswer: mayCatchCall });
            if (!ctrl.signal.aborted && convActiveRef.current && !byeResult.stop && byeResult.interrupted) {
              voiceTimelineMark("idle_shutdown_cancelled", { answer: (byeResult.answer || "").slice(0, 40) });
              idlePrompted = false;
              const said = String(byeResult.answer || "").trim();
              const onlyHerName = !said || (matchWakeUtterance(said).hit && !matchWakeUtterance(said).followOn) || isWakeOnlyUtterance(said);
              if (onlyHerName) {
                // She was called by name: answer out loud so the user knows she heard.
                const ack = "I'm listening.";
                setMessages(p => [...p, { id: `idle-back-${Date.now()}`, role: "assistant", content: ack, complete: true }]);
                await speakInterruptible(ack);
              } else {
                pendingFirst = said;
              }
              continue;
            }
            break;
          }
          command = heard;
        }
        if (ctrl.signal.aborted || !convActiveRef.current) break;

        command = normalizeVoiceTranscript(command);
        // Said over Veda: the barge-in listener already removed her echo — keep every word.
        if (!fromBargeIn) command = stripTtsEcho(command, _lastTtsSpokenText);
        const sttNameFix = correctSttNameTokens(command, inferEntityFromPath(resolveAgentPath()));
        if (sttNameFix.suggestion && sttNameFix.confidence >= 0.8) {
          command = sttNameFix.text;
        }

        // Never drop a barge-in follow-up — that is how ChatGPT/Google continue mid-speech.
        if (!fromBargeIn && (isSpeakingRef.current || _isSpeakingTts)) {
          voiceTimelineMark("transcript_dropped", { reason: "while_speaking_flag", text: command.slice(0, 80) });
          continue;
        }
        if (!command.trim() || isLikelyNoise(command)) {
          // Keep listening — ignore empty / room noise / wake-only (do NOT auto-stop)
          voiceTimelineMark("transcript_dropped", { reason: "noise", text: command.slice(0, 80) });
          continue;
        }
        if (!fromBargeIn && (
          isEchoRun(command, lastAssistantReplyRef.current)
          || isEchoRun(command, _lastTtsSpokenText)
          || isKnownVedaEcho(command)
        )) {
          voiceTimelineMark("transcript_dropped", { reason: "echo_of_assistant", text: command.slice(0, 80) });
          console.info("[VEDA-DEBUG][STT] Discarded echo of assistant reply:", command);
          continue;
        }
        // Extra guard: bare ok/yes in the post-TTS window is almost always self-hearing
        {
          const sinceTts = _ttsFinishedTimestamp > 0 ? Date.now() - _ttsFinishedTimestamp : 99_999;
          if (sinceTts < 1600 && SHORT_AFFIRM_ECHO_RE.test(command.trim())) {
            voiceTimelineMark("transcript_dropped", { reason: "post_tts_affirmation", text: command.slice(0, 40), sinceTts });
            console.info("[VEDA-DEBUG][STT] Discarded post-TTS affirmation echo:", command);
            continue;
          }
        }
        const nowMs = Date.now();
        if (!shouldAcceptTranscript(command, lastTranscriptRef.current, nowMs)) {
          voiceTimelineMark("transcript_dropped", { reason: "duplicate_or_empty", text: command.slice(0, 80) });
          console.info("[VEDA-DEBUG][STT] Discarded empty/duplicate transcript:", command);
          continue;
        }
        lastTranscriptRef.current = { text: command.trim(), at: nowMs };
        idlePrompted = false;
        if (inFlightRef.current) {
          voiceTimelineMark("transcript_dropped", { reason: "in_flight", text: command.slice(0, 80) });
          console.info("[VEDA-DEBUG][LLM-REQ] Skipped concurrent request (inFlightRef active):", command);
          continue;
        }

        const wakeAgain = matchWakeUtterance(command);
        if (wakeAgain.hit && wakeAgain.followOn) {
          command = wakeAgain.followOn;
        } else if (wakeAgain.hit && !wakeAgain.followOn) {
          // Bare "Veda" during session — chime + visual only (never spoken greeting, never fill a field)
          playWakeChime();
          setConvState("listening");
          setConvText("Listening…");
          enterListening(true);
          continue;
        }

        // Strip wake/filler before any form fill ("veda EMP01" → "EMP01")
        const cleanedAnswer = sanitizeGuidedAnswer(command);
        if (guidedEmployeeRef.current || guidedSalesOrderRef.current || guidedDocRef.current || guidedNow) {
          if (!cleanedAnswer) {
            voiceTimelineMark("transcript_dropped", { reason: "guided_empty", text: command.slice(0, 80) });
            continue;
          }
          command = cleanedAnswer;
        }

        if (isStopCommand(command)) {
          cancelSpeech();
          killSpeechMic();
          setConvState("speaking");
          setConvText(""); // half-duplex: never put spoken text under the mic
          await speak("Okay, stopped.");
          break;
        }

        if (pendingCloseDiscardRef.current) {
          if (/^(?:yes|yeah|discard|confirm|go ahead|yes discard|close)[.!]?$/i.test(command.trim())) {
            pendingCloseDiscardRef.current = false;
            guidedEmployeeRef.current = null;
            guidedSalesOrderRef.current = null;
            guidedDocRef.current = null;
            guidedFormPathRef.current = null;
            const res = cancelForm(navigate, resolveAgentPath(), { confirmedDiscard: true, previousPath: prevPathRef.current });
            logNavTrace({ transcript: command, tool: "cancelForm", closedWhat: res.closedWhat, dirty: true, confirmedDiscard: true });
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            appendVoiceTurn(command, res.message, ["cancelForm"]);
            await speakGuidedFast(res.message);
            continue;
          }
          if (/^(?:no|nope|keep editing|keep|stay|cancel)[.!]?$/i.test(command.trim())) {
            pendingCloseDiscardRef.current = false;
            const keepMsg = "Okay, keep editing.";
            logNavTrace({ transcript: command, tool: "cancelForm", closedWhat: "kept_editing", dirty: true });
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            appendVoiceTurn(command, keepMsg, []);
            await speakGuidedFast(keepMsg);
            continue;
          }
          pendingCloseDiscardRef.current = false;
        }

        if (matchClosePanelCommand(command)) {
          logNavTrace({ transcript: command, tool: "closePanel", closedWhat: "veda_panel", dirty: false });
          setOpen(false);
          break;
        }

        const explicitAction = matchExplicitFormAction(command);
        if (explicitAction) {
          if (explicitAction === "close") {
            const currentPath = resolveAgentPath();
            const dirty = hasUnsavedFormChanges();
            if (findTopMostOpenDialog()) {
              const res = closeDialog();
              logNavTrace({ transcript: command, tool: "closeDialog", closedWhat: res.closedWhat, dirty });
              setConvState("speaking");
              setConvText(""); // half-duplex: never put spoken text under the mic
              appendVoiceTurn(command, res.message, ["closeDialog"]);
              await speakGuidedFast(res.message);
              continue;
            }
            if (isFormPageOpen(currentPath)) {
              const res = cancelForm(navigate, currentPath, { previousPath: prevPathRef.current });
              if (res.needsConfirm) {
                pendingCloseDiscardRef.current = true;
                logNavTrace({ transcript: command, tool: "cancelForm", closedWhat: "awaiting_discard_confirm", dirty });
                setConvState("speaking");
                setConvText(""); // half-duplex: never put spoken text under the mic
                appendVoiceTurn(command, res.message, []);
                await speakGuidedFast(res.message);
                continue;
              }
              guidedEmployeeRef.current = null;
              guidedSalesOrderRef.current = null;
              guidedDocRef.current = null;
              guidedFormPathRef.current = null;
              logNavTrace({ transcript: command, tool: "cancelForm", closedWhat: res.closedWhat, dirty });
              setConvState("speaking");
              setConvText(""); // half-duplex: never put spoken text under the mic
              appendVoiceTurn(command, res.message, ["cancelForm"]);
              await speakGuidedFast(res.message);
              continue;
            }
            const nothingMsg = "There's nothing to close.";
            logNavTrace({ transcript: command, tool: "none", closedWhat: "nothing", dirty });
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            appendVoiceTurn(command, nothingMsg, []);
            await speakGuidedFast(nothingMsg);
            continue;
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
          setConvState("speaking");
          setConvText(""); // half-duplex: never put spoken text under the mic
          ambientHistoryRef.current = [
            ...ambientHistoryRef.current,
            { role: "user", content: command },
            { role: "assistant", content: actionMsg },
          ].slice(-16);
          appendVoiceTurn(command, actionMsg, [explicitAction === "save" ? "submitCurrentForm" : explicitAction === "preview" ? "previewCurrentDocument" : explicitAction === "download" ? "downloadCurrentDocument" : explicitAction === "browseFolder" ? "browseFolder" : "formAction"]);
          await speakGuidedFast(actionMsg);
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

        // Handle pending discard-changes confirmation before openForm
        let confirmedSwitch = false;
        if (pendingOpenFormRef.current) {
          if (/^(?:yes|yeah|yep|discard|ok|okay|confirm|go\s*ahead|sure)\b/i.test(command.trim())) {
            command = pendingOpenFormRef.current;
            pendingOpenFormRef.current = null;
            confirmedSwitch = true;
          }
          if (/^(?:no|nope|cancel|stay|keep)\b/i.test(command.trim())) {
            pendingOpenFormRef.current = null;
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            await speakInterruptible("Okay, staying on this form.");
            continue;
          }
          pendingOpenFormRef.current = null;
        }

        // Handle pending discard-changes confirmation before goBack
        if (pendingDiscardBackRef.current) {
          if (/^(?:yes|yeah|yep|discard|ok|okay|confirm|go\s*ahead|sure)\b/i.test(command.trim())) {
            pendingDiscardBackRef.current = false;
            guidedEmployeeRef.current = null;
            guidedSalesOrderRef.current = null;
            guidedDocRef.current = null;
            guidedFormPathRef.current = null;
            const fromPath = resolveAgentPath();
            handleUiEvent({ type: "go_back" });
            logNavTrace({ transcript: command, intent: "navigate", tool: "goBack", args: { discard: true }, fromPath, toPath: window.location.pathname });
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            await speakInterruptible("Went back.");
            continue;
          }
          if (/^(?:no|nope|cancel|stay|keep)\b/i.test(command.trim())) {
            pendingDiscardBackRef.current = false;
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            await speakInterruptible("Okay, staying on this form.");
            continue;
          }
          pendingDiscardBackRef.current = false;
        }

        // Handle "go back" before guided form capture so user is never trapped in a form
        if (isGoBackCommand(command)) {
          const fromPath = resolveAgentPath();
          if (hasUnsavedFormChanges()) {
            pendingDiscardBackRef.current = true;
            logNavTrace({ transcript: command, intent: "navigate", tool: "goBack", args: { askDiscard: true }, fromPath, toPath: fromPath });
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            await speakInterruptible("Discard changes and go back?");
            continue;
          }
          guidedEmployeeRef.current = null;
          guidedSalesOrderRef.current = null;
          guidedDocRef.current = null;
          guidedFormPathRef.current = null;
          handleUiEvent({ type: "go_back" });
          logNavTrace({ transcript: command, intent: "navigate", tool: "goBack", args: {}, fromPath, toPath: window.location.pathname });
          setConvState("speaking");
          setConvText(""); // half-duplex: never put spoken text under the mic
          await speakInterruptible("Went back.");
          continue;
        }

        // Timesheets are browser-local only — never look up / navigate
        if (isTimesheetDataQuestion(command)) {
          const msg = "Timesheets aren't stored on the server yet, so I can't look them up";
          setConvState("speaking");
          setConvText(""); // half-duplex: never put spoken text under the mic
          appendVoiceTurn(command, msg, []);
          await speakInterruptible(msg);
          continue;
        }

        // Record follow-ups ("show me the details", "that customer again", "the currency", "yes, open"):
        // the server reads the verified record and answers with real data.
        if (!guidedEmployeeRef.current && !guidedSalesOrderRef.current && !guidedDocRef.current
            && !isGuidedCreatePath(resolveAgentPath())) {
          const lastAmbientRec = [...ambientHistoryRef.current].reverse().find(m => m.role === "assistant")?.content || "";
          if (isServerRecordTurn(command, lastAmbientRec, focusRecordRef.current, resolveAgentPath())) {
            const aid = `a-${Date.now() + 1}`;
            setMessages(p => [...p,
              { id: `u-${Date.now()}`, role: "user", content: command, fromVoice: true, complete: true },
              { id: aid, role: "assistant", content: "", toolCalls: [], fromVoice: true },
            ]);
            inFlightRef.current = true;
            enterThinking();
            const answer = await fetchServerRecordTurn(ambientHistoryRef.current, command, aid, true, ctrl.signal)
              || SOFT_CLARIFY;
            inFlightRef.current = false;
            if (ctrl.signal.aborted || !convActiveRef.current) break;
            setMessages(p => p.map(m => m.id === aid ? { ...m, content: answer, complete: true } : m));
            ambientHistoryRef.current = [
              ...ambientHistoryRef.current,
              { role: "user", content: command },
              { role: "assistant", content: answer },
            ].slice(-16);
            lastAssistantReplyRef.current = answer;
            setConvState("speaking");
            setConvText("");
            await speakInterruptible(answer);
            continue;
          }
        }

        // Focus-record follow-ups BEFORE navigation / control matching ("her details", "open it", "the first one")
        {
          const lastAmbientEarly = [...ambientHistoryRef.current].reverse().find(m => m.role === "assistant")?.content || "";
          const followEarly = focusFollowUp(command, lastAmbientEarly);
          const selectedEarly = resolveCandidateSelection(command, lastCandidatesRef.current.rows);
          const focusEarly = resolveFocusRecord(focusRecordRef.current, lastCandidatesRef.current, lastAmbientEarly)
            || (selectedEarly
              ? { entity: lastCandidatesRef.current.entity || "employees", id: selectedEarly.id, name: selectedEarly.name }
              : null);
          if (followEarly && focusEarly) {
            focusRecordRef.current = focusEarly;
            lastCandidatesRef.current.rows = [];
            handleRecordEvent({ type: "open_record", entity: focusEarly.entity, id: focusEarly.id, mode: followEarly, name: focusEarly.name });
            const openedMsg = followEarly === "edit" ? `Opening ${focusEarly.name}'s edit form.` : `Opened ${focusEarly.name}'s details.`;
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            appendVoiceTurn(command, openedMsg, ["openRecord"]);
            await speakInterruptible(openedMsg);
            continue;
          }
          if (selectedEarly && /^(?:the\s+)?(?:first|1st|second|2nd|third|3rd)(?:\s+one)?/i.test(command.trim())) {
            const ent = lastCandidatesRef.current.entity || "employees";
            focusRecordRef.current = { entity: ent, id: selectedEarly.id, name: selectedEarly.name };
            lastCandidatesRef.current.rows = [];
            handleRecordEvent({ type: "open_record", entity: ent, id: selectedEarly.id, mode: "view", name: selectedEarly.name });
            const openedMsg = `Opened ${selectedEarly.name}'s details.`;
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            appendVoiceTurn(command, openedMsg, ["openRecord"]);
            await speakInterruptible(openedMsg);
            continue;
          }
        }

        // Buttons / pop-ups on this screen ("pick from vendors", "add account", "open the form") win over
        // navigation and over guided answers, so they are clicked, never typed into a field.
        {
          const screen = await runScreenAction(command, ctrl.signal);
          if (screen.handled && screen.message) {
            appendVoiceTurn(command, screen.message, ["clickControl"]);
            setConvState("speaking");
            setConvText("");
            const spokenScreen = await speakAndMaybeCapture(screen.message, { signal: ctrl.signal, captureAnswer: true });
            if (spokenScreen.stop) break;
            if (spokenScreen.answer) pendingFirst = spokenScreen.answer;
            continue;
          }
        }

        // Sidebar menu: "open payroll" opens the dropdown and asks which page (pages listed only on request).
        {
          const folder = matchSidebarFolder(command);
          if (folder) {
            const folderMsg = openSidebarFolder(folder);
            appendVoiceTurn(command, folderMsg, []);
            setConvState("speaking");
            setConvText("");
            const spokenFolder = await speakAndMaybeCapture(folderMsg, { signal: ctrl.signal, captureAnswer: true });
            if (spokenFolder.stop) break;
            if (spokenFolder.answer) pendingFirst = spokenFolder.answer;
            continue;
          }
        }

        // Instant navigate for clear "go to / open / create …" even if a guided form was open
        const earlyQuick = matchQuickNavigate(command);
        if (earlyQuick) {
          const fromPath = resolveAgentPath();
          const quickPath = earlyQuick.path;
          const label = labelForPath(quickPath);
          const isCreateCmd = isGuidedCreatePath(quickPath);
          if (!confirmedSwitch && isCreateCmd && hasUnsavedFormChanges() && normalizeNavPath(fromPath) !== normalizeNavPath(quickPath)) {
            pendingOpenFormRef.current = command;
            const askMsg = `Discard changes and open a ${label.toLowerCase()} form?`;
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            await speakInterruptible(askMsg);
            continue;
          }
          // Let the navigation block below initialize the session and ask field one.
          guidedEmployeeRef.current = null;
          guidedSalesOrderRef.current = null;
          guidedDocRef.current = null;
        }

        // Unknown create/open form entity (e.g. "create a spaceship form") -> clarify instead of FillCurrentForm
        if (!earlyQuick && !isUiDesignRequest(command) && /^(?:can\s+you\s+|please\s+)?(?:create|add|new|open)\s+(?:a\s+|an\s+|the\s+|new\s+)?[a-z0-9\s]+\bform\b/i.test(command.trim())) {
          const clarify = "Which form should I open? For example an invoice, a customer or an employee.";
          setMessages(p => [...p, { id: `u-${Date.now()}`, role: "user", content: command, fromVoice: true }, { id: `a-${Date.now() + 1}`, role: "assistant", content: clarify, complete: true }]);
          setConvState("speaking");
          setConvText(""); // half-duplex: never put spoken text under the mic
          await speakInterruptible(clarify);
          continue;
        }

        // Picker commands / open picker / dictation must win over guided field answers
        if ((guidedEmployeeRef.current || guidedSalesOrderRef.current || guidedDocRef.current) && await tryUiControlOrPicker(command, true)) continue;

        // Start guided employee mode on demand when already on /employees/new
        if (!guidedEmployeeRef.current && /\/employees\/new/.test(resolveAgentPath()) && /^(?:fill\s+(?:the\s+)?form|guide\s+me|start\s+guided)$/i.test(command.trim())) {
          const session = createGuidedEmployeeSession();
          await prepareGuidedEmployeeSession(session);
          guidedEmployeeRef.current = session;
          const firstAsk = currentEmployeeQuestion(session);
          const firstQr = quickRepliesForCurrentAsk(session);
          setConvState("speaking");
          setConvText(""); // half-duplex: never put spoken text under the mic
          appendVoiceTurn(command, firstAsk, []);
          if (firstQr?.length) {
            setMessages((p) => {
              const next = [...p];
              for (let i = next.length - 1; i >= 0; i--) {
                if (next[i].role === "assistant") {
                  next[i] = { ...next[i], quickReplies: firstQr };
                  break;
                }
              }
              return next;
            });
          }
          await speakGuidedFast(firstAsk);
          continue;
        }

        // ── Local guided employee: fill live instantly, ask next ASAP ──
        if (guidedEmployeeRef.current && /\/employees\/new/.test(resolveAgentPath())) {
          const session = guidedEmployeeRef.current;
          setConvState("processing");
          setThinking(true);
          setConvText(""); // clear mic transcript after submit
          holdFormPageRef.current = null;
          const result = await applyGuidedEmployeeAnswer(session, command);
          if (result.nextAsk === "ASIDE_TO_AGENT") {
            holdFormPageRef.current = { path: window.location.pathname, until: Date.now() + 45_000 };
          }
          setThinking(false);
          if (result.nextAsk === "CANCEL_FORM") {
            guidedEmployeeRef.current = null;
            window.dispatchEvent(new CustomEvent("veda:cancel-form", { detail: { confirmedDiscard: true } }));
            const msg = "Okay — I've cancelled the employee form.";
            appendVoiceTurn(command, msg, ["cancelForm"]);
            setConvState("speaking");
            await speakGuidedFast(msg);
            continue;
          }
          if (result.nextAsk === "NAVIGATE_BACK") {
            window.dispatchEvent(new CustomEvent("veda:go-back"));
            const msg = "Sure — going back.";
            appendVoiceTurn(command, msg, ["goBack"]);
            setConvState("speaking");
            await speakGuidedFast(msg);
            continue;
          }
          if (result.nextAsk === "YIELD_TO_ORCHESTRATOR" || result.nextAsk === "ASIDE_TO_AGENT") {
            // YIELD: new task, leave the guided form. ASIDE: answer this request, keep filling after.
            if (result.nextAsk === "YIELD_TO_ORCHESTRATOR") guidedEmployeeRef.current = null;
            // Fall through to LLM path with the same command
          } else {
          if (result.filled && !getActiveVedaForm()) {
            window.setTimeout(() => queueVedaFormFill(result.filled!), 40);
          }
          ambientHistoryRef.current = [
            ...ambientHistoryRef.current,
            { role: "user", content: command },
            { role: "assistant", content: result.nextAsk },
          ].slice(-16);
          setMessages(p => [
            ...p,
            { id: `u-${Date.now()}-v`, role: "user", content: command, complete: true, fromVoice: true },
            { id: `a-${Date.now() + 1}-v`, role: "assistant", content: result.nextAsk, complete: true, undoChip: result.undoChip, quickReplies: result.quickReplies, toolCalls: result.filled ? ["fillCurrentForm"] : result.done ? ["submitCurrentForm"] : [], fromVoice: true },
          ]);

          if (result.done) {
            queueVedaFormAction("save");
            setConvState("speaking");
            void speakGuidedFast("Alright, saving now.");
            guidedEmployeeRef.current = null;
            continue;
          }

          setConvState("speaking");
          setConvText(""); // never show the spoken question as mic transcript
          const asked = await guidedAskNext(
            result.nextAsk,
            ctrl.signal,
            t => {
              if (t && t !== "Listening…" && (_isSpeakingTts || isSpeakingNow() || getMicPhase() === "SPEAKING")) return;
              setConvText(t);
            },
            currentGuidedChoiceOptions(session),
            guidedSilenceMs(session),
            async (_onInterim, listenSignal) => {
              setConvState("listening");
              setConvText("Listening…");
              enterListening(true);
              // Prefer single-mic runtime; abort on quick-reply tap via listenSignal
              return new Promise<string>((resolve) => {
                const onAbort = () => resolve("");
                listenSignal.addEventListener("abort", onAbort, { once: true });
                void waitForRuntimeUtterance(AbortSignal.any ? AbortSignal.any([ctrl.signal, listenSignal]) : ctrl.signal)
                  .then((t) => { listenSignal.removeEventListener("abort", onAbort); resolve(t); })
                  .catch(() => resolve(""));
              });
            },
            /did you mean/i.test(result.nextAsk)
              ? "guided_soft_confirm"
              : /please (?:choose|pick|say)|heard|closest matches|tap one/i.test(result.nextAsk)
                ? "guided_retry"
                : "guided_question",
          );
          setConvText("");
          setConvState("listening");
          if (asked.stop) {
            await speak("Okay, stopped.");
            break;
          }
          if (asked.answer) pendingFirst = asked.answer;
          continue;
          }
        }

        // ── Local guided sales order: continuous fields + live fill ──
        if (guidedSalesOrderRef.current && /\/sales-orders\/new/.test(resolveAgentPath()) && leavesGuidedForm(command)) guidedSalesOrderRef.current = null;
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
          setConvText(""); // half-duplex: no spoken text under mic
          appendVoiceTurn(command, result.nextAsk, result.filled ? ["fillCurrentForm"] : result.done ? ["submitCurrentForm"] : []);

          if (result.done) {
            queueVedaFormAction("preview");
            setConvState("speaking");
            void speakGuidedFast("Alright — saving and opening the preview.");
            guidedSalesOrderRef.current = null;
            continue;
          }

          setConvState("speaking");
          const asked = await guidedAskNext(result.nextAsk, ctrl.signal, t => { if (_isSpeakingTts || isSpeakingNow() || getMicPhase() === "SPEAKING") return; setConvText(t); });
          if (asked.stop) {
            await speak("Okay, stopped.");
            break;
          }
          if (asked.answer) pendingFirst = asked.answer;
          continue;
        }

        // ── Local guided document (PQ / PO / invoice / quotation / …) ──
        if (guidedDocRef.current && leavesGuidedForm(command)) guidedDocRef.current = null;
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
          setConvText(""); // half-duplex: no spoken text under mic
          appendVoiceTurn(command, result.nextAsk, result.filled ? ["fillCurrentForm"] : result.done ? ["submitCurrentForm"] : []);

          if (result.done) {
            dispatchVedaFormAction("save");
            setConvState("speaking");
            void speakGuidedFast("Alright, saving now.");
            guidedDocRef.current = null;
            continue;
          }

          setConvState("speaking");
          const asked = await guidedAskNext(result.nextAsk, ctrl.signal, t => { if (_isSpeakingTts || isSpeakingNow() || getMicPhase() === "SPEAKING") return; setConvText(t); });
          if (asked.stop) {
            await speak("Okay, stopped.");
            break;
          }
          if (asked.answer) pendingFirst = asked.answer;
          continue;
        }

        // Instant navigate for clear "go to / open / create …"
        const quick = earlyQuick;
        if (quick) {
          const quickPath = resolveAccessiblePath(quick.path, hasModuleAccess);
          const access = checkPathAccess(quickPath, hasModuleAccess);
          if (!access.allowed) {
            const deniedMsg = `You don't have access to ${access.label || "that module"}.`;
            logNavTrace({ transcript: command, resolver: "denied", targetPath: quickPath, label: access.label });
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            appendVoiceTurn(command, deniedMsg, []);
            await speakInterruptible(deniedMsg);
            continue;
          }
          pendingNavGroupRef.current = null;
          unlockVedaModules();
          if (quick.prefill) storeVedaPrefill(quick.prefill);
      else clearVedaFormFillQueue();
          const targetQuickPath = normalizeNavPath(quickPath);
      navigate(targetQuickPath);
      dispatchDirectoryCreateIfNeeded(targetQuickPath);
          if (isGuidedCreatePath(quickPath)) {
            guidedFormPathRef.current = quickPath;
          } else {
            guidedEmployeeRef.current = null;
            guidedSalesOrderRef.current = null;
            guidedDocRef.current = null;
            guidedFormPathRef.current = null;
          }
          setConvState("speaking");
          const label = labelForPath(quickPath);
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
            await prepareGuidedEmployeeSession(session);
            guidedEmployeeRef.current = session;
            const q = currentEmployeeQuestion(session);
            ambientHistoryRef.current = [
              { role: "user", content: "[guided employee create started]" },
              { role: "assistant", content: q },
            ];
            setConvText(""); // half-duplex: no spoken text under mic
            appendVoiceTurn(command, q);
            const firstQr = quickRepliesForCurrentAsk(session);
            if (firstQr?.length) {
              setMessages((p) => {
                const next = [...p];
                for (let i = next.length - 1; i >= 0; i--) {
                  if (next[i].role === "assistant") {
                    next[i] = { ...next[i], quickReplies: firstQr };
                    break;
                  }
                }
                return next;
              });
            }
            setConvState("speaking");
            const asked = await guidedAskNext(
              q,
              ctrl.signal,
              t => setConvText(t),
              currentGuidedChoiceOptions(session),
              guidedSilenceMs(session),
            );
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
            setConvText(""); // half-duplex: no spoken text under mic
            appendVoiceTurn(command, q, partyHint ? ["fillCurrentForm"] : []);
            setConvState("speaking");
            const asked = await guidedAskNext(q, ctrl.signal, t => { if (_isSpeakingTts || isSpeakingNow() || getMicPhase() === "SPEAKING") return; setConvText(t); });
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
            setConvText(""); // half-duplex: no spoken text under mic
            appendVoiceTurn(command, q, partyHint ? ["fillCurrentForm"] : ["navigateTo"]);
            setConvState("speaking");
            const asked = await guidedAskNext(q, ctrl.signal, t => { if (_isSpeakingTts || isSpeakingNow() || getMicPhase() === "SPEAKING") return; setConvText(t); });
            if (asked.stop) {
              await speak("Okay, stopped.");
              break;
            }
            if (asked.answer) pendingFirst = asked.answer;
            continue;
          }

          const conversationalCreate = isConversationalFormCreatePath(quickPath);
          const navMsg = (quick as any).folderReply
            ? (quick as any).folderReply
            : conversationalCreate
            ? `Opened ${label}.`
            : partyHint
            ? `Opening ${label} for ${partyHint}`
            : `Opening ${label}`;
          setConvText(navMsg);
          appendVoiceTurn(command, navMsg, ["navigateTo"]);
          setConvState("speaking");
          if (!conversationalCreate) await speakInterruptible(navMsg);
          else await new Promise(r => setTimeout(r, 80));
          await new Promise(r => setTimeout(r, isGuidedCreatePath(quickPath) ? 120 : 250));

          // Plain navigate (e.g. Open Employees) — leave Processing/THINKING immediately
          if (!(/vedaNew=1/.test(quickPath) || conversationalCreate)) {
            setWakeError(null);
            setVoiceNotice(null);
            setConvState("listening");
            setConvText("Listening…");
            enterListening(true);
            continue;
          }

          // Directory create + conversational forms (assets/projects/licenses) → LLM, not field-by-field
          if (/vedaNew=1/.test(quickPath) || conversationalCreate) {
            dispatchDirectoryCreateIfNeeded(normalizeNavPath(quickPath));
            if (conversationalCreate) {
              guidedEmployeeRef.current = null;
              guidedSalesOrderRef.current = null;
              guidedDocRef.current = null;
              guidedFormPathRef.current = quickPath;
              if (/\/assets\//.test(quickPath)) {
                window.setTimeout(() => dispatchVedaFormFill({ status: "available", condition: "new" }), 40);
              }
            }
            setConvState("processing");
            let response = "";
            try {
              const known = guidedCreateKickoffHint(quickPath, partyHint, command);
              await streamChat(
                [
                  ...ambientHistoryRef.current,
                  { role: "user", content: command },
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
                  { role: "user", content: command },
                  { role: "assistant", content: response },
                ].slice(-16);
                appendVoiceTurn(undefined, response);
                setConvState("speaking");
                setConvText(""); // half-duplex: never put spoken text under the mic
                const speakLimit = conversationalCreate ? 400 : isGuidedCreatePath(quickPath) ? 120 : 600;
                const spoken = await speakAndMaybeCapture(response.slice(0, speakLimit), {
                  signal: ctrl.signal,
                  captureAnswer: isGuidedCreatePath(quickPath) || conversationalCreate,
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

        // Group / Registry navigation fallback (handles groups, aliases, typos, unknown pages without 404)
        if (!quick && (pendingNavGroupRef.current || looksLikePageNavOnly(command))) {
          const navRes = resolveNav(command, { restrictToGroupKey: pendingNavGroupRef.current ?? undefined });
          if (navRes.type === "group") {
            window.dispatchEvent(new CustomEvent("veda:expand-sidebar-group", {
              detail: {
                groupId: navRes.group.sidebarId,
                subBranch: navRes.group.key === "manpower" ? "manpower" : navRes.group.key === "transactions" ? "general" : undefined,
              },
            }));
            pendingNavGroupRef.current = navRes.group.key;
            const visible = navRes.children.filter(c => !c.module || hasModuleAccess(c.module as any));
            const replyText = visible.length > 0
              ? (/\b(?:pages|options|items|what|which|list)\b/i.test(command) ? `${navRes.group.label} has: ${visible.map(c => c.label).join(", ")}. Which page would you like to open?` : `Opened ${navRes.group.label}. Which page would you like to open?`)
              : `You don't have access to any pages in ${navRes.group.label}.`;
            logNavTrace({ transcript: command, normalized: navRes.normalized, resolver: "group", group: navRes.group.key, location: window.location.pathname });
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            appendVoiceTurn(command, replyText, []);
            await speakInterruptible(replyText);
            continue;
          }
          if (navRes.type === "route") {
            const navEntry = accessibleNavEntry(navRes.entry, Boolean(navRes.isNew), hasModuleAccess);
            pendingNavGroupRef.current = null;
            if (navEntry.module && !hasModuleAccess(navEntry.module as any)) {
              const deniedMsg = `You don't have access to ${navEntry.label}.`;
              logNavTrace({ transcript: command, normalized: navRes.normalized, resolver: "denied", key: navEntry.key });
              setConvState("speaking");
              setConvText(""); // half-duplex: never put spoken text under the mic
              appendVoiceTurn(command, deniedMsg, []);
              await speakInterruptible(deniedMsg);
              continue;
            }
            unlockVedaModules();
            const targetPath = navRes.isNew && navEntry.newPath
              ? navEntry.newPath
              : navRes.isNew && navEntry.modalCreateType
                ? `${navEntry.path}?vedaNew=1`
                : navEntry.path;
            navigate(targetPath);
            if (navRes.isNew && (navEntry.modalCreateType === "customer" || navEntry.modalCreateType === "vendor")) {
              const modalType = navEntry.modalCreateType;
              window.setTimeout(() => window.dispatchEvent(new CustomEvent("veda:open-directory-form", { detail: { type: modalType, mode: "create" } })), 120);
            }
            const openMsg = `Opening ${navEntry.label}.`;
            logNavTrace({ transcript: command, normalized: navRes.normalized, resolver: "route", key: navEntry.key, targetPath });
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            appendVoiceTurn(command, openMsg, ["navigateTo"]);
            await speakInterruptible(openMsg);
            continue;
          }
          if (navRes.type === "ambiguous") {
            const ambMsg = `Did you mean ${navRes.options.map(c => c.label).join(" or ")}?`;
            logNavTrace({ transcript: command, normalized: navRes.normalized, resolver: "ambiguous", candidates: navRes.options.map(c => c.key) });
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            appendVoiceTurn(command, ambMsg, []);
            await speakInterruptible(ambMsg);
            continue;
          }
          if (navRes.type === "none" && looksLikePageNavOnly(command) && (focusRecordRef.current || navRes.suggestions.length > 0)) {
            const notFoundMsg = focusRecordRef.current
              ? `Do you want the details of ${focusRecordRef.current.name}?`
              : navRes.suggestions.length > 0
                ? `Did you mean ${navRes.suggestions.map(s => s.label).join(", ")}?`
                : "Which page do you mean?";
            logNavTrace({ transcript: command, normalized: navRes.normalized, resolver: "none", suggestions: navRes.suggestions.map(s => s.key) });
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            appendVoiceTurn(command, notFoundMsg, []);
            await speakInterruptible(notFoundMsg);
            continue;
          }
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

        // Resolve focusRecord / candidate selection before LLM — open profile without more questions
        let llmCommand = command;
        const selectedCand = resolveCandidateSelection(command, lastCandidatesRef.current.rows);
        const lastAmbient = [...ambientHistoryRef.current].reverse().find(m => m.role === "assistant")?.content || "";
        const followMode = focusFollowUp(command, lastAmbient);
        const focusRec = resolveFocusRecord(focusRecordRef.current, lastCandidatesRef.current, lastAmbient);
        if (followMode && focusRec) {
          focusRecordRef.current = focusRec;
          lastCandidatesRef.current.rows = [];
          handleRecordEvent({ type: "open_record", entity: focusRec.entity, id: focusRec.id, mode: followMode, name: focusRec.name });
          const openedMsg = followMode === "edit" ? `Opening ${focusRec.name}'s edit form.` : `Opened ${focusRec.name}'s details.`;
          setMessages(p => p.map(m => m.id === aid ? { ...m, content: openedMsg, complete: true, toolCalls: ["openRecord"] } : m));
          setConvState("speaking");
          setConvText(""); // half-duplex: never put spoken text under the mic
          appendVoiceTurn(command, openedMsg, ["openRecord"]);
          await speakInterruptible(openedMsg);
          continue;
        }
        if (selectedCand) {
          const ent = lastCandidatesRef.current.entity || "employees";
          focusRecordRef.current = { entity: ent, id: selectedCand.id, name: selectedCand.name };
          lastCandidatesRef.current.rows = [];
          // After an offer to open the profile, selecting a person means open — don't ask again.
          if (followMode || /\b(?:open|show|display|view)\b[^?]{0,100}\b(?:profile|details|record)\b/i.test(lastAmbient)) {
            handleRecordEvent({ type: "open_record", entity: ent, id: selectedCand.id, mode: followMode || "view", name: selectedCand.name });
            const openedMsg = `Opened ${selectedCand.name}'s details.`;
            setMessages(p => p.map(m => m.id === aid ? { ...m, content: openedMsg, complete: true, toolCalls: ["openRecord"] } : m));
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            appendVoiceTurn(command, openedMsg, ["openRecord"]);
            await speakInterruptible(openedMsg);
            continue;
          }
          llmCommand = `[Selected ${ent} record: id=${selectedCand.id}, name="${selectedCand.name}". Call openRecord(entity="${ent}", id=${selectedCand.id}, mode="view", name="${selectedCand.name}") now — do not ask to confirm.]`;
        } else if (followMode && !focusRec) {
          const askWho = "Whose profile should I open?";
          setConvState("speaking");
          setConvText(""); // half-duplex: never put spoken text under the mic
          appendVoiceTurn(command, askWho, []);
          await speakInterruptible(askWho);
          continue;
        } else if (focusRecordRef.current && /\b(?:her|him|that\s+one)\b/i.test(command)) {
          const rec = focusRecordRef.current;
          llmCommand = `${command} [Context: focused ${rec.entity} record is id=${rec.id}, name="${rec.name}". If they want the profile open, call openRecord now.]`;
        }

        const agentPath = resolveAgentPath();
        const uiHandled = await tryUiControlOrPicker(command, true);
        if (uiHandled) continue;
        if (formFillMode) {
          const filled = await tryStructuredFormFill(command);
          if (filled) continue;
        }

        let response = "";
        let didNavigate = false;
        inFlightRef.current = true;
        enterThinking();
        lastSpokenWordsRef.current = command.trim();
        // This request only: cancelled by a timeout or by the user talking again — the
        // conversation itself keeps going.
        const turnCtrl = new AbortController();
        const onConvAbort = () => turnCtrl.abort();
        ctrl.signal.addEventListener("abort", onConvAbort, { once: true });
        let stalled = false;
        let stallTimer = window.setTimeout(() => { stalled = true; turnCtrl.abort(); }, TURN_STALL_MS);
        const progress = () => {
          window.clearTimeout(stallTimer);
          stallTimer = window.setTimeout(() => { stalled = true; turnCtrl.abort(); }, TURN_STALL_MS);
        };
        // Keep listening while Veda thinks: a new request replaces the pending one.
        let saidWhileThinking = "";
        const thinkListenCtrl = new AbortController();
        const thinkListen = listenForBargeIn("", thinkListenCtrl.signal, () => {}).then((heard) => {
          const h = String(heard || "").trim();
          if (h && !turnCtrl.signal.aborted && inFlightRef.current) {
            saidWhileThinking = h;
            voiceTimelineMark("user_interrupt", { via: "voice_while_thinking", text: h.slice(0, 40) });
            turnCtrl.abort();
          }
        });
        try {
          const userContent = `${llmCommand}${guidedAnswerHint(agentPath)}`;
          console.info("[VEDA-DEBUG][LLM-REQ]", { path: "ambient_voice", agentPath, userContent, historyLen: ambientHistoryRef.current.length });
          await streamChat(
            [...ambientHistoryRef.current, { role: "user", content: userContent }],
            memory,
            chunk => {
              progress();
              response += chunk;
              setConvText(response.slice(-150));
              setMessages(p => p.map(m => m.id === aid ? { ...m, content: response } : m));
            },
            tool => {
              progress();
              setMessages(p => p.map(m => m.id === aid ? { ...m, toolCalls: [...(m.toolCalls ?? []), tool] } : m));
            },
            (path, prefill, _reason, key) => {
              const entry = key ? findNavByKey(key) : undefined;
              const target = resolveAccessiblePath(entry ? entry.path : normalizeNavPath(path), hasModuleAccess);
              const access = checkPathAccess(target, hasModuleAccess);
              if (!access.allowed) return;
              unlockVedaModules();
              storeVedaPrefill(prefill);
              navigate(target);
              logNavTrace({ transcript: command, resolver: "llm", key, targetPath: target });
              if (isGuidedCreatePath(target)) guidedFormPathRef.current = target;
              didNavigate = true;
            },
            turnCtrl.signal,
            dispatchFill,
            (action) => queueVedaFormAction(action),
            handleDocumentUpdated,
            (dt, id, recipients, docNumber) => { void handleVedaEmail(dt, id, recipients, docNumber); },
            agentPath,
            selectedCompany?.id,
            (ev) => {
              if (ev.type === "go_back" || ev.type === "open_form") didNavigate = true;
              handleUiEvent(ev);
            },
            (ev) => ev.type === "show" ? showOnScreen(ev, aid, true) : handleRecordEvent(ev, aid),
          );
          window.clearTimeout(stallTimer);
          thinkListenCtrl.abort();
          await thinkListen;
          if (saidWhileThinking) throw Object.assign(new Error("replaced"), { name: "AbortError" });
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
            setConvText(""); // half-duplex: no spoken text under mic
            appendVoiceTurn(command, q, ["navigateTo"]);
            setConvState("speaking");
            const asked = await guidedAskNext(q, ctrl.signal, t => { if (_isSpeakingTts || isSpeakingNow() || getMicPhase() === "SPEAKING") return; setConvText(t); });
            if (asked.stop) {
              await speak("Okay, stopped.");
              break;
            }
            if (asked.answer) pendingFirst = asked.answer;
            continue;
          }

          if (response || didNavigate) {
            const isHardFail = looksLikeHardFailure(response);
            if (isHardFail) console.warn("[VEDA-DEBUG][FALLBACK] ambient looksLikeHardFailure triggered:", { command, response });
            const recovery = isHardFail ? planSoftRecovery(command) : null;
            if (recovery?.path) {
              unlockVedaModules();
              navigate(normalizeNavPath(recovery.path));
            }
            const display = recovery
              ? recovery.message
              : (response || (didNavigate ? "Done." : ""));
            setMessages(p => p.map(m => m.id === aid ? { ...m, content: display, complete: true } : m));
            if (display) {
              lastAssistantReplyRef.current = display;
              ambientHistoryRef.current = [
                ...ambientHistoryRef.current,
                { role: "user", content: command },
                { role: "assistant", content: display },
              ].slice(-16);
            }
            setConvState("speaking");
            const speakLimit = isGuidedCreatePath(agentPath) ? 120 : 600;
            const speakText = display
              ? display.slice(0, speakLimit)
              : didNavigate ? "Done." : "";
            setConvText((display || (didNavigate ? "Done." : "")).slice(0, 240));

            if (speakText) {
              isSpeakingRef.current = true;
              killSpeechMic();
              try {
                const spoken = await speakAndMaybeCapture(speakText, { signal: ctrl.signal, captureAnswer: true });
                if (ctrl.signal.aborted || !convActiveRef.current) break;
                if (spoken.interrupted) {
                  setConvState("interrupted");
                  isSpeakingRef.current = false;
                  _isSpeakingTts = false;
                  if (spoken.stop) {
                    await speak("Okay, stopped.");
                    break;
                  }
                  // Continue the same conversation with whatever the user said over Veda.
                  if (spoken.answer) {
                    pendingFirst = spoken.answer;
                    setConvText(spoken.answer);
                    continue;
                  }
                  // "Wait / hold on" — pause briefly then keep listening.
                  setConvState("listening");
                  setConvText("");
                  continue;
                }
              } finally {
                isSpeakingRef.current = false;
              }
            }
          } else {
            // Empty agent reply — still acknowledge so user knows mic worked
            const fallback = "I didn't catch a clear answer. Please say that again.";
            setConvState("speaking");
            setConvText(""); // half-duplex: never put spoken text under the mic
            try {
              await speakInterruptible(fallback);
            } catch {
              setConvState("error");
            }
          }
          lastSpokenWordsRef.current = "";
        } catch (e: any) {
          lastSpokenWordsRef.current = "";
          window.clearTimeout(stallTimer);
          thinkListenCtrl.abort();
          if (ctrl.signal.aborted) break;
          // The user said something new while Veda was thinking: handle that instead.
          if (saidWhileThinking) {
            pendingFirst = saidWhileThinking;
            continue;
          }
          if (stalled) {
            const slowMsg = "Sorry, that is taking too long. Please ask me again.";
            setConvState("speaking");
            setConvText("");
            await speakInterruptible(slowMsg);
            continue;
          }
          if (e.name === "AbortError") break;
          console.error("[VEDA-DEBUG][FALLBACK] ambient streamChat catch:", { command, err: e?.message || e });
          const recovery = planSoftRecovery(command);
          const msg = /company/i.test(String(e?.message || ""))
            ? "Please select a company first, then say that again."
            : recovery.path
              ? recovery.message
              : SOFT_CLARIFY;
          if (recovery.path && !/company/i.test(String(e?.message || ""))) {
            unlockVedaModules();
            navigate(normalizeNavPath(recovery.path));
          }
          setConvText(""); // half-duplex: no spoken text under mic
          isSpeakingRef.current = true;
          try { await speakInterruptible(msg); } finally { isSpeakingRef.current = false; }
          if (ctrl.signal.aborted || !convActiveRef.current) break;
          continue;
        } finally {
          window.clearTimeout(stallTimer);
          thinkListenCtrl.abort();
          ctrl.signal.removeEventListener("abort", onConvAbort);
          inFlightRef.current = false;
          isSpeakingRef.current = false;
          // Always leave THINKING/Processing after an LLM turn so the UI can't stick
          if (convActiveRef.current && !ctrl.signal.aborted) {
            enterListening(true);
            setConvState((s) => (s === "processing" ? "listening" : s));
          }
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
      endSessionToIdle();
      startVoiceRuntime({ session: false });
      await new Promise(r => setTimeout(r, 200));
      setConvState("idle");
      setConvText("");
    }
  }, [navigate, memory, resolveAgentPath, dispatchFill, selectedCompany?.id, handleDocumentUpdated, handleVedaEmail, waitForRuntimeUtterance, waitForCommandOrIdle]);

  const activateVedaImmediately = useCallback((followOn?: string) => {
    voiceTimelineMark("activate_veda", {
      followOn: followOn || null,
      convActive: convActiveRef.current,
      convState,
      isSpeakingTts: _isSpeakingTts,
      micPhase: getMicPhase(),
      unlocked: isVoiceUnlocked(),
    });
    // Chime immediately; spoken greeting follows unless a follow-on command is already present
    playWakeChime();
    setOpen(true);
    _userHasInteracted = true;
    setConvState(followOn ? "listening" : "speaking");
    // Never put the spoken greeting under the mic as a transcript
    setConvText(followOn ? followOn : "");
    if (convActiveRef.current) {
      voiceTimelineMark("activate_restart_active_loop");
      convActiveRef.current = false;
      ambientAbortRef.current?.abort();
      cancelSpeech({ bargeIn: true });
      setTimeout(() => runAmbientConversation(followOn ? "" : greeting, followOn), 20);
      return;
    }
    runAmbientConversation(followOn ? "" : greeting, followOn);
  }, [runAmbientConversation, convState, greeting]);

  const handleWakeWord = activateVedaImmediately;
  // Lets a typed reply hand an interruption over to a voice conversation.
  const activateVedaRef = useRef(activateVedaImmediately);
  activateVedaRef.current = activateVedaImmediately;

  const stopConversation = useCallback(() => {
    convActiveRef.current = false;
    // Also end mic-button listening mode (otherwise the text box stays locked).
    panelListenAbortRef.current?.abort();
    setPanelListening(false);
    ambientAbortRef.current?.abort();
    cancelSpeech();
    endSessionToIdle();
    startVoiceRuntime({ session: false });
    setConvState("idle");
    setConvText("");
  }, []);

  const [wakeError, setWakeError] = useState<string | null>(null);
  const [voiceUnlockNeeded, setVoiceUnlockNeeded] = useState(false);
  const [voiceGettingReady, setVoiceGettingReady] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [ttsDegraded, setTtsDegraded] = useState(false);

  const wakeSupported = !!(
    typeof window !== "undefined"
    && ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
  );

  // Wire emit UI hooks (chat append + speaking mic-bar) once per mount.
  useEffect(() => {
    configureAssistantEmit({
      onSpeakStart: (clean) => {
        _isSpeakingTts = true;
        _lastTtsSpokenText = clean;
        _lastTtsSpokenAt = Date.now();
        isSpeakingRef.current = true;
        setConvState("speaking");
        setConvText("");
      },
      onSpeakEnd: () => {
        _ttsFinishedTimestamp = Date.now();
      },
      setSpeakingUi: (speaking) => {
        if (speaking) {
          setConvState("speaking");
          setConvText("");
        } else if (convActiveRef.current) {
          setConvState("listening");
          setConvText("Listening…");
        } else {
          setConvState("idle");
          setConvText("");
        }
      },
      clearMicTranscript: () => setConvText(""),
      isSpeakingRef,
      appendAssistant: (text, extras) => {
        setMessages((p) => [
          ...p,
          {
            id: `a-${Date.now()}-emit`,
            role: "assistant",
            content: text,
            complete: true,
            ...(extras || {}),
          },
        ]);
      },
    });
  }, []);

  // Single mic owner — IDLE wake listening when hands-free and not in ambient session
  useEffect(() => {
    configureVoiceRuntime({
      matchWake: matchWakeUtterance,
      onPhase: (phase) => {
        if (phase === "SPEAKING") {
          setConvState("speaking");
          setConvText(""); // never show live transcript while mic is closed
          return;
        }
        if (phase === "LISTENING" && convActiveRef.current) {
          setConvState("listening");
          setConvText((prev) => (prev && prev !== "" ? prev : "Listening…"));
        }
        if (phase === "THINKING") setConvState("processing");
      },
      onWake: (followOn) => {
        const identity = getAssistantIdentity();
        if (!identity.continuousListening && !convActiveRef.current) return;
        if (!identity.allowInterruptions && isSpeakingNow()) return;
        const run = () => {
          if (!convActiveRef.current) activateVedaImmediately(followOn);
          else if (followOn) enqueueRuntimeUtterance(followOn);
          else activateVedaImmediately(undefined);
        };
        if (identity.voiceAccessMode === "standard") run();
        else void assertSpeakerForVoice().then((ok) => {
          if (!ok) { setVoiceNotice("Unauthorized Speaker"); return; }
          setVoiceNotice("Speaker Verified");
          run();
        });
      },
      onUtterance: (text) => {
        const identity = getAssistantIdentity();
        const run = () => {
          if (convActiveRef.current) enqueueRuntimeUtterance(text);
          else activateVedaImmediately(text);
        };
        if (identity.voiceAccessMode === "standard") run();
        else void assertSpeakerForVoice().then((ok) => {
          if (!ok) { setVoiceNotice("Unauthorized Speaker"); return; }
          run();
        });
      },
      onError: (code, message) => {
        setWakeError(code);
        setVoiceNotice(message);
      },
      onNeedUnlock: (needed) => setVoiceUnlockNeeded(needed),
    }, getSpeechLang());
    setVoiceUnavailableHandler((msg) => setVoiceNotice(msg));
    setTtsDegradedHandler((degraded) => setTtsDegraded(degraded));
    const detachVis = attachVoiceVisibilityHandlers();
    return () => {
      setVoiceUnavailableHandler(null);
      setTtsDegradedHandler(null);
      detachVis();
    };
  }, [activateVedaImmediately, enqueueRuntimeUtterance]);

  useEffect(() => {
    const listeningOn = handsFree && wakeSupported && getAssistantIdentity().continuousListening;
    if (!listeningOn) {
      if (!convActiveRef.current) stopVoiceRuntime();
      return;
    }
    if (!convActiveRef.current && !panelListening) {
      startVoiceRuntime({ session: false });
    }
  }, [handsFree, wakeSupported, panelListening, convState, assistantName]);

  // Settings is recording voice samples / testing the wake word: end any conversation so nothing
  // said there becomes a command (the runtime itself stays quiet until the hold is released).
  useEffect(() => {
    const onHold = (e: Event) => {
      if (!(e as CustomEvent).detail?.hold) return;
      if (convActiveRef.current || panelListening) stopConversation();
    };
    window.addEventListener("ai-agent-mic-hold", onHold);
    return () => window.removeEventListener("ai-agent-mic-hold", onHold);
  }, [panelListening, stopConversation]);

  const toggleHandsFree = useCallback(() => {
    const next = !handsFree;
    setHandsFree(next);
    if (!next) {
      stopConversation();
      stopVoiceRuntime();
    } else {
      setWakeError(null);
      void unlockVoiceAudio("handsfree_toggle");
      startVoiceRuntime({ session: false });
    }
  }, [handsFree, stopConversation]);

  // The greeting follows the company's assistant name, which loads after sign-in: cache the
  // voice for the current one (panel open or not) so waking answers at once.
  useEffect(() => {
    void prepareWakeGreeting(greeting);
  }, [greeting]);

  // Focus + warm-up + unlock attempt when panel opened
  useEffect(() => {
    if (!open) return;
    setTimeout(() => inputRef.current?.focus(), 100);
    let cancelled = false;
    setVoiceGettingReady(true);
    void (async () => {
      await unlockVoiceAudio("panel_open");
      setVoiceUnlockNeeded(needsVoiceUnlock());
      await prepareWakeGreeting(greeting);
      const warm = await warmVoiceServices({ wakeGreeting: greeting });
      if (!cancelled) {
        setVoiceGettingReady(false);
        if (!warm.agent && !warm.tts) {
          setVoiceNotice(`${getAssistantName()} services are slow to respond — answers may take a moment`);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [open]);

  const enableVoiceTap = useCallback(async () => {
    const ok = await unlockVoiceAudio("tap_enable");
    setVoiceUnlockNeeded(!ok);
    if (ok) {
      setVoiceNotice(null);
      playWakeChime();
      setConvText("Listening…");
    }
  }, []);


  const interruptSpeechRef = useRef<(then: "listen" | "keep") => boolean>(() => false);
  const [vedaTalking, setVedaTalking] = useState(false);
  useEffect(() => subscribeSpeaking(setVedaTalking), []);
  // Esc: first stops Veda talking, then stops hands-free conversation; Alt+M wakes Veda
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (interruptSpeechRef.current("keep")) {
          e.preventDefault();
          return;
        }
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

  // Session microphone — reused by VAD / Whisper; SpeechRecognition still owns exclusive SR.
  const warmMicStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    let active = true;
    const startWarmMic = async () => {
      if (!handsFree || warmMicStreamRef.current) return;
      try {
        const stream = await acquireSharedMic();
        if (!active) {
          releaseSharedMic(true);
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
      warmMicStreamRef.current = null;
      releaseSharedMic(true);
    }

    const unlockOnGesture = () => {
      if (handsFree && !getSharedMicStream()) {
        void startWarmMic();
      }
    };
    window.addEventListener("pointerdown", unlockOnGesture, { capture: true });
    window.addEventListener("keydown", unlockOnGesture, { capture: true });

    return () => {
      active = false;
      window.removeEventListener("pointerdown", unlockOnGesture, true);
      window.removeEventListener("keydown", unlockOnGesture, true);
      warmMicStreamRef.current = null;
      releaseSharedMic(true);
    };
  }, [handsFree]);

  const history = messages.filter(m => m.content).map(m => ({ role: m.role, content: m.content }));

  const dispatchDirectoryCreateIfNeeded = useCallback((targetPath: string) => {
    if (targetPath.includes("/customers?vedaNew=1")) {
      window.setTimeout(() => window.dispatchEvent(new CustomEvent("veda:open-directory-form", { detail: { type: "customer", mode: "create" } })), 120);
    } else if (targetPath.includes("/vendors?vedaNew=1")) {
      window.setTimeout(() => window.dispatchEvent(new CustomEvent("veda:open-directory-form", { detail: { type: "vendor", mode: "create" } })), 120);
    } else if (targetPath.includes("/address-book?vedaNew=1")) {
      window.setTimeout(() => {
        const addBtn = Array.from(document.querySelectorAll<HTMLButtonElement>("main button, button"))
          .find((b) => /\badd\s+contact\b/i.test((b.textContent || "").trim()));
        addBtn?.click();
      }, 150);
    }
  }, []);

  const handleNavigate = useCallback((path: string, prefill: any, reason: string, key?: string) => {
    const entry = key ? findNavByKey(key) : undefined;
    const normalized = resolveAccessiblePath(entry ? entry.path : normalizeNavPath(path), hasModuleAccess);
    const access = checkPathAccess(normalized, hasModuleAccess);
    if (!access.allowed) {
      const deniedMsg = `You don't have access to ${access.label || "that module"}.`;
      logNavTrace({ resolver: "denied", key, targetPath: normalized });
      setMessages(p => [...p, { id: `denied-${Date.now()}`, role: "assistant", content: deniedMsg, complete: true }]);
      return;
    }
    unlockVedaModules();
    if (!prefill) clearVedaFormFillQueue();
    storeVedaPrefill(prefill);
    if (isGuidedCreatePath(normalized)) {
      guidedFormPathRef.current = normalized;
    } else {
      guidedEmployeeRef.current = null;
      guidedSalesOrderRef.current = null;
      guidedDocRef.current = null;
      guidedFormPathRef.current = null;
    }
    const label = entry?.label || PATH_LABELS[normalized] || catalogLabelForPath(normalized) || reason || normalized.split("/").filter(Boolean).map(s => s.charAt(0).toUpperCase() + s.slice(1)).join(" ");
    setMessages(p => p.map(m =>
      m.role === "assistant" && !m.complete
        ? { ...m, navigated: { path: normalized, label } }
        : m
    ));
    logNavTrace({ resolver: "llm", key, targetPath: normalized });
    navigate(normalized);
    dispatchDirectoryCreateIfNeeded(normalized);
  }, [navigate, hasModuleAccess, dispatchDirectoryCreateIfNeeded]);

  const handleUiEvent = useCallback((ev: { type: string; direction?: string; path?: string; entity?: string; label?: string; confirmedDiscard?: boolean }) => {
    if (ev.type === "open_form" && ev.path) {
      unlockVedaModules();
      const targetPath = normalizeNavPath(ev.path);
      navigate(targetPath);
      dispatchDirectoryCreateIfNeeded(targetPath);
      logNavTrace({ intent: "navigate", tool: "openForm", args: { entity: ev.entity }, resolvedRoute: ev.path, toPath: targetPath });
    } else if (ev.type === "close_dialog") {
      const res = closeDialog();
      logNavTrace({ tool: "closeDialog", closedWhat: res.closedWhat, dirty: hasUnsavedFormChanges() });
    } else if (ev.type === "cancel_form") {
      const res = cancelForm(navigate, resolveAgentPath(), { confirmedDiscard: ev.confirmedDiscard, previousPath: prevPathRef.current });
      if (res.needsConfirm) {
        pendingCloseDiscardRef.current = true;
      } else if (res.closed) {
        guidedEmployeeRef.current = null;
        guidedSalesOrderRef.current = null;
        guidedDocRef.current = null;
        guidedFormPathRef.current = null;
      }
      logNavTrace({ tool: "cancelForm", closedWhat: res.closedWhat, dirty: hasUnsavedFormChanges(), confirmedDiscard: ev.confirmedDiscard });
    } else if (ev.type === "go_back") {
      if (window.history.length > 1) {
        window.history.back();
      } else {
        navigate("/dashboard");
      }
    } else if (ev.type === "scroll_page") {
      const main = document.querySelector("main") || window;
      const top = ev.direction === "top" ? 0 : ev.direction === "bottom" ? 99999 : undefined;
      if (top !== undefined) main.scrollTo({ top, behavior: "smooth" });
      else main.scrollBy({ top: ev.direction === "up" ? -420 : 420, behavior: "smooth" });
    } else if (ev.type === "close_panel") {
      setOpen(false);
    }
  }, [navigate, resolveAgentPath]);

  const handleRecordEvent = useCallback((
    ev: { type: string; entity?: string; matches?: any[]; record?: any; id?: number; mode?: VedaRecordMode; name?: string },
    targetMsgId?: string,
  ) => {
    if (ev.type === "record_results" && Array.isArray(ev.matches)) {
      const entity = ev.entity || "employees";
      lastCandidatesRef.current = { entity, rows: ev.matches };
      if (ev.matches.length === 1) {
        focusRecordRef.current = { entity, id: ev.matches[0].id, name: ev.matches[0].name };
      }
      if (targetMsgId && ev.matches.length > 0) {
        setMessages(p => p.map(m => m.id === targetMsgId ? { ...m, recordMatches: ev.matches, recordEntity: entity } : m));
      }
    } else if (ev.type === "open_record" && ev.id) {
      const entity = ev.entity || "employees";
      const mode: VedaRecordMode = ev.mode || "view";
      if (ev.name) focusRecordRef.current = { entity, id: ev.id, name: ev.name };
      if (entity === "payroll") {
        const executed = executeVedaRecordAction({ entity: "payroll", id: ev.id, mode, name: ev.name });
        if (!executed) {
          queueVedaRecordAction({ entity: "payroll", id: ev.id, mode, name: ev.name });
          navigate("/payroll");
        }
        return;
      }
      // Prefer server-provided mode-aware path when present
      const serverPath = (ev as any).path as string | undefined;
      if (serverPath) {
        // Already on that page (e.g. the Employees list): navigating to the same URL doesn't
        // remount it, so a queued action would never run. Run it on the live page instead.
        if ((entity === "employees" || entity === "customers" || entity === "vendors")
          && window.location.pathname === serverPath
          && executeVedaRecordAction({ entity, id: ev.id, mode, name: ev.name })) {
          return;
        }
        if (entity === "customers" || entity === "vendors" || entity === "sales_persons" || entity === "address_book" || entity === "employees") {
          queueVedaRecordAction({ entity, id: ev.id, mode, name: ev.name });
        }
        navigate(serverPath);
        return;
      }
      if (mode === "edit" && entity === "employees") {
        navigate(`/employees/${ev.id}/edit`);
        return;
      }
      if (entity === "sales_orders") {
        navigate(mode === "edit" ? `/sales-orders/${ev.id}/edit` : `/sales-orders/${ev.id}`);
        return;
      }
      if (entity === "stock_items") {
        navigate(`/stock/${ev.id}/edit`);
        return;
      }
      const executed = executeVedaRecordAction({ entity, id: ev.id, mode, name: ev.name });
      if (!executed) {
        queueVedaRecordAction({ entity, id: ev.id, mode, name: ev.name });
        if (entity === "employees") navigate("/employees");
        else if (entity === "customers") navigate("/customers");
        else if (entity === "vendors") navigate("/vendors");
        else if (entity === "sales_persons") navigate("/sales-persons");
        else if (entity === "address_book") navigate("/address-book");
        else if (entity === "invoices") navigate("/invoices");
        else if (entity === "quotations") navigate(`/quotations/${ev.id}`);
        else if (entity === "purchase_orders") navigate(`/purchase-orders/${ev.id}`);
        else if (entity === "delivery_orders") navigate(`/delivery-orders/${ev.id}`);
      }
    }
  }, [navigate]);

  /** Voice: take the user to the page/record the answer is about. Typed chat: offer an Open button instead. */
  const showOnScreen = useCallback((ev: { entity?: string; id?: number; name?: string; path?: string; label?: string }, msgId: string, voice: boolean) => {
    if (!ev.path) return;
    const target: ShowTarget = { path: ev.path, label: ev.label || ev.path, entity: ev.entity, id: ev.id, name: ev.name };
    if (target.entity && target.id) focusRecordRef.current = { entity: target.entity, id: target.id, name: target.name || target.label };
    if (!voice) {
      setMessages(p => p.map(m => m.id === msgId ? { ...m, showTarget: target } : m));
      return;
    }
    unlockVedaModules();
    if (target.entity && target.id) {
      handleRecordEvent({ type: "open_record", entity: target.entity, id: target.id, mode: "view", name: target.name });
    } else if (window.location.pathname !== target.path) {
      navigate(target.path);
    }
    setMessages(p => p.map(m => m.id === msgId ? { ...m, navigated: { path: target.path, label: target.label } } : m));
  }, [handleRecordEvent, navigate]);

  /**
   * One record follow-up answered by the server from the verified record (see isServerRecordTurn).
   * Streams into message `aid`; returns the reply text ("" on failure).
   */
  const fetchServerRecordTurn = useCallback(async (
    history: { role: string; content: string }[],
    text: string,
    aid: string,
    voice: boolean,
    signal: AbortSignal,
  ): Promise<string> => {
    let full = "";
    try {
      await streamChat(
        [...history, { role: "user", content: text }],
        memory,
        (chunk) => {
          full += chunk;
          setMessages(p => p.map(m => m.id === aid ? { ...m, content: full } : m));
        },
        (tool) => setMessages(p => p.map(m => m.id === aid ? { ...m, toolCalls: [...(m.toolCalls ?? []), tool] } : m)),
        (path, prefill, reason) => handleNavigate(path, prefill, reason),
        signal,
        dispatchFill,
        (action) => queueVedaFormAction(action),
        handleDocumentUpdated,
        undefined,
        resolveAgentPath(),
        selectedCompany?.id,
        handleUiEvent,
        (ev) => ev.type === "show" ? showOnScreen(ev, aid, voice) : handleRecordEvent(ev, aid),
      );
    } catch (err) {
      if ((err as any)?.name !== "AbortError") console.warn("[veda] record follow-up failed", err);
    }
    return full.trim();
  }, [memory, handleNavigate, dispatchFill, handleDocumentUpdated, resolveAgentPath, selectedCompany?.id, handleUiEvent, showOnScreen, handleRecordEvent]);

  const tryUiControlOrPicker = useCallback(async (transcript: string, fromVoice = false): Promise<boolean> => {
    const trimmed = transcript.trim();
    if (!trimmed) return false;
    const emitReply = async (msg: string, tool = "clickControl") => {
      setMessages(p => [
        ...p,
        { id: `u-${Date.now()}`, role: "user", content: trimmed, fromVoice },
        { id: `a-${Date.now() + 1}`, role: "assistant", content: msg, complete: true, toolCalls: [tool] },
      ]);
      setInput("");
      if (fromVoice || handsFree) void speak(msg);
    };

    const pendingDest = getPendingDestructiveControl();
    if (pendingDest) {
      if (/^(?:yes|yeah|confirm|go ahead|do it)[.!]?$/i.test(trimmed)) {
        const res = clickControl(pendingDest, { confirmed: true });
        await emitReply(res.message);
        return true;
      }
      if (/^(?:no|nope|cancel|stop|don't)[.!]?$/i.test(trimmed)) {
        setPendingDestructiveControl(null);
        await emitReply("Cancelled.");
        return true;
      }
    }

    const picked = handlePickerUtterance(trimmed);
    if (picked.handled) {
      if (guidedDocRef.current || guidedSalesOrderRef.current) {
        // the directory-entry-selected listener announces the pick and asks the next field
        setMessages(p => [...p, { id: `u-${Date.now()}`, role: "user", content: trimmed, fromVoice }]);
        setInput("");
      } else {
        await emitReply(picked.message || "Selected.");
      }
      return true;
    }

    const pickerLabel = matchPickerCommand(trimmed, guidedDocPartyFromPath(resolveAgentPath()));
    if (pickerLabel) {
      const res = clickControl(pickerLabel);
      await emitReply(res.ok ? `${res.message} Say a name to select it.` : res.message);
      return true;
    }

    if (/^(?:start\s+)?dictat(?:e|ion)(?:\s+on)?[.!]?$/i.test(trimmed)) {
      blurGlobalSearchInput();
      setDictationMode(true);
      await emitReply("Dictation on.", "dictation");
      return true;
    }
    if (/^(?:stop\s+dictat(?:e|ion)|dictation\s+off)[.!]?$/i.test(trimmed)) {
      setDictationMode(false);
      await emitReply("Dictation off.", "dictation");
      return true;
    }

    if (dictationMode) {
      const active = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
      if (!active || !isElementInsideActiveForm(active) || (active.tagName !== "INPUT" && active.tagName !== "TEXTAREA")) {
        blurGlobalSearchInput();
        await emitReply("Which field should I fill?", "dictation");
        return true;
      }
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(active), "value")?.set;
      const nextVal = active.value ? `${active.value} ${trimmed}` : trimmed;
      setter?.call(active, nextVal);
      active.dispatchEvent(new Event("input", { bubbles: true }));
      await emitReply(`Dictated "${trimmed}".`, "dictation");
      return true;
    }

    return false;
  }, [dictationMode, handsFree, resolveAgentPath]);

  /**
   * Buttons and pop-ups on the current screen, by voice or text: "pick from vendors", "add account",
   * "create a new account", "open the form", "click opening balances", and
   * "open chart of accounts and create a new account" (open the page, then click its button).
   * Runs before navigation and before a guided answer, so a button command is never typed into a field.
   */
  const runScreenAction = useCallback(async (text: string, signal?: AbortSignal): Promise<{ handled: boolean; message?: string }> => {
    const afterClick = async (act: NonNullable<ReturnType<typeof findScreenAction>>, res: ReturnType<typeof clickControl>) => {
      if (res.ok && (act.reason === "create" || act.reason === "open-form")) {
        // A pop-up form opened: the page's own guided questions must not fill it.
        await new Promise(r => setTimeout(r, 350));
        if (document.querySelector('[role="dialog"]:not([data-state="closed"])')) {
          guidedEmployeeRef.current = null;
          guidedSalesOrderRef.current = null;
          guidedDocRef.current = null;
          guidedFormPathRef.current = null;
        }
      }
    };
    const split = splitOpenThenAct(text);
    if (split) {
      const quick = matchQuickNavigate(split.navText);
      if (!quick || /\/new(?:$|\?)|[?&]vedaNew=1/.test(quick.path)) return { handled: false };
      const path = resolveAccessiblePath(quick.path, hasModuleAccess);
      const access = checkPathAccess(path, hasModuleAccess);
      if (!access.allowed) return { handled: true, message: `You don't have access to ${access.label || "that page"}.` };
      unlockVedaModules();
      clearVedaFormFillQueue();
      guidedEmployeeRef.current = null;
      guidedSalesOrderRef.current = null;
      guidedDocRef.current = null;
      guidedFormPathRef.current = null;
      pendingNavGroupRef.current = null;
      const label = labelForPath(path);
      navigate(normalizeNavPath(path));
      const act = await waitForScreenAction(split.actText, 6000, signal);
      if (!act) return { handled: true, message: `Opened ${label}, but I couldn't find a button for "${split.actText}" there.` };
      const res = clickControl(act.control);
      await afterClick(act, res);
      return { handled: true, message: res.ok ? `Opened ${label}. ${screenActionReply(act, res.message)}` : res.message };
    }
    let act = findScreenAction(text);
    // A row matched by name must not hijack a page/menu name ("open payroll" vs a "Payroll Expenses" row).
    if (act?.reason === "row" && !/\d/.test(act.control.name) && (matchSidebarFolder(text) || matchQuickNavigate(text))) act = null;
    if (!act) return { handled: false };
    const res = clickControl(act.control);
    await afterClick(act, res);
    logNavTrace({ transcript: text, resolver: "screen_action", label: act.control.name, reason: act.reason, ok: res.ok });
    return { handled: true, message: res.ok ? screenActionReply(act, res.message) : res.message };
  }, [hasModuleAccess, navigate]);

  const tryStructuredFormFill = useCallback(async (transcript: string): Promise<boolean> => {
    const fields = scanVisibleFormFields();
    if (fields.length === 0) return false;
    try {
      const r = await fetch(`${BASE}/api/agent/extract-form-field`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ transcript, fields }),
      });
      if (!r.ok) return false;
      const data = await r.json().catch(() => ({ field: null, value: null }));
      if (!data?.field || !data?.value) return false;
      const applied = applyStructuredFormFill(String(data.field), String(data.value));
      if (!applied) {
        const fieldList = fields.slice(0, 6).map(f => f.label).join(", ");
        const errMsg = `I couldn't fill "${data.field}". Fields here are: ${fieldList}.`;
        setMessages(p => [...p, { id: `u-${Date.now()}`, role: "user", content: transcript, fromVoice: true }, { id: `a-${Date.now() + 1}`, role: "assistant", content: errMsg, complete: true }]);
        if (handsFree || panelListening) void speak(errMsg);
        return true;
      }
      setLastFillChip(applied);
      const confirmMsg = `Set ${applied.label} to ${applied.newValue}.`;
      setMessages(p => [...p, { id: `u-${Date.now()}`, role: "user", content: transcript, fromVoice: true }, { id: `a-${Date.now() + 1}`, role: "assistant", content: confirmMsg, complete: true, toolCalls: ["fillCurrentForm"] }]);
      if (handsFree || panelListening) void speak(confirmMsg);
      return true;
    } catch {
      return false;
    }
  }, [handsFree, panelListening]);

  const runTurn = useCallback(async (text: string, fromVoice = false) => {
    const reply = async (message: string) => {
      const result = await speakAndMaybeCapture(message, {
        signal: panelListenAbortRef.current?.signal, captureAnswer: true,
      });
      if (result.interrupted) {
        isSpeakingRef.current = false;
        _isSpeakingTts = false;
        // Empty string = pause ("wait"); keep listening. "stop" ends voice mode via mic loop.
        panelInterrupt.current = result.stop ? "stop" : (result.answer || "");
        if (result.answer) setConvText(result.answer);
      }
    };
    _userHasInteracted = true;
    text = normalizeVoiceTranscript(text);

    let answerText = text.trim();
    const pendingClose = pendingCloseDiscardRef.current;
    pendingCloseDiscardRef.current = false;
    if (pendingClose && /^(?:yes|yeah|discard|confirm|go ahead|yes discard|close)[.!]?$/i.test(answerText)) {
      guidedEmployeeRef.current = null;
      guidedSalesOrderRef.current = null;
      guidedDocRef.current = null;
      guidedFormPathRef.current = null;
      const res = cancelForm(navigate, resolveAgentPath(), { confirmedDiscard: true, previousPath: prevPathRef.current });
      logNavTrace({ transcript: answerText, tool: "cancelForm", closedWhat: res.closedWhat, dirty: true, confirmedDiscard: true });
      setMessages(p => [...p, { id: `u-${Date.now()}`, role: "user", content: answerText, fromVoice }, { id: `a-${Date.now() + 1}`, role: "assistant", content: res.message, complete: true, toolCalls: ["cancelForm"] }]);
      setInput("");
      if (fromVoice) await reply(res.message);
      else if (handsFree) void speak(res.message);
      return;
    }
    if (pendingClose && /^(?:no|nope|keep editing|keep|stay|cancel)[.!]?$/i.test(answerText)) {
      const keepMsg = "Okay, keep editing.";
      logNavTrace({ transcript: answerText, tool: "cancelForm", closedWhat: "kept_editing", dirty: true });
      setMessages(p => [...p, { id: `u-${Date.now()}`, role: "user", content: answerText, fromVoice }, { id: `a-${Date.now() + 1}`, role: "assistant", content: keepMsg, complete: true }]);
      setInput("");
      if (fromVoice) await reply(keepMsg);
      else if (handsFree) void speak(keepMsg);
      return;
    }

    if (matchClosePanelCommand(answerText)) {
      logNavTrace({ transcript: answerText, tool: "closePanel", closedWhat: "veda_panel", dirty: false });
      setInput("");
      setOpen(false);
      return;
    }

    const pendingBack = pendingDiscardBackRef.current;
    pendingDiscardBackRef.current = false;
    const discard = pendingBack && /^(?:yes|yeah|discard|confirm|go ahead|yes discard)[.!]?$/i.test(answerText);
    if (pendingBack && /^(?:no|nope|cancel|stay|keep)[.!]?$/i.test(answerText)) {
      const msg = "Okay, staying on this form.";
      setMessages(p => [...p, { id: `u-${Date.now()}`, role: "user", content: answerText, fromVoice },
        { id: `a-${Date.now()}`, role: "assistant", content: msg, complete: true }]);
      setInput("");
      if (fromVoice) await reply(msg);
      return;
    }
    const explicitAction = discard || isGoBackCommand(answerText) ? null : matchExplicitFormAction(text);
    if (explicitAction) {
      const uid = Date.now().toString();
      const aid = `asst-${uid}`;
      if (explicitAction === "close") {
        const currentPath = resolveAgentPath();
        const dirty = hasUnsavedFormChanges();
        if (findTopMostOpenDialog()) {
          const res = closeDialog();
          logNavTrace({ transcript: answerText, tool: "closeDialog", closedWhat: res.closedWhat, dirty });
          setMessages(p => [...p, { id: uid, role: "user", content: text.trim(), fromVoice }, { id: aid, role: "assistant", content: res.message, complete: true, toolCalls: ["closeDialog"] }]);
          setInput("");
          if (fromVoice) await reply(res.message);
          else if (handsFree) void speak(res.message);
          return;
        }
        if (isFormPageOpen(currentPath)) {
          const res = cancelForm(navigate, currentPath, { previousPath: prevPathRef.current });
          if (res.needsConfirm) {
            pendingCloseDiscardRef.current = true;
            logNavTrace({ transcript: answerText, tool: "cancelForm", closedWhat: "awaiting_discard_confirm", dirty });
            setMessages(p => [...p, { id: uid, role: "user", content: text.trim(), fromVoice }, { id: aid, role: "assistant", content: res.message, complete: true }]);
            setInput("");
            if (fromVoice) await reply(res.message);
            else if (handsFree) void speak(res.message);
            return;
          }
          guidedEmployeeRef.current = null;
          guidedSalesOrderRef.current = null;
          guidedDocRef.current = null;
          guidedFormPathRef.current = null;
          logNavTrace({ transcript: answerText, tool: "cancelForm", closedWhat: res.closedWhat, dirty });
          setMessages(p => [...p, { id: uid, role: "user", content: text.trim(), fromVoice }, { id: aid, role: "assistant", content: res.message, complete: true, toolCalls: ["cancelForm"] }]);
          setInput("");
          if (fromVoice) await reply(res.message);
          else if (handsFree) void speak(res.message);
          return;
        }
        const nothingMsg = "There's nothing to close.";
        logNavTrace({ transcript: answerText, tool: "none", closedWhat: "nothing", dirty });
        setMessages(p => [...p, { id: uid, role: "user", content: text.trim(), fromVoice }, { id: aid, role: "assistant", content: nothingMsg, complete: true }]);
        setInput("");
        if (fromVoice) await reply(nothingMsg);
        else if (handsFree) void speak(nothingMsg);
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
      if (fromVoice) await reply(actionMsg);
      return;
    }

    // Guided kickoff from quick-nav — skip another navigate short-circuit
    const isGuidedKickoff = /\[The .+ form is now open at /.test(text);
    if (discard || isGoBackCommand(answerText)) {
      setInput("");
      const fromPath = resolveAgentPath();
      if (!discard && hasUnsavedFormChanges()) {
        pendingDiscardBackRef.current = true;
        const msg = "Discard changes and go back?";
        setMessages(p => [...p, { id: `u-${Date.now()}`, role: "user", content: answerText, fromVoice }, { id: `a-${Date.now() + 1}`, role: "assistant", content: msg, complete: true }]);
        if (fromVoice || handsFree) void speak(msg);
        return;
      }
      guidedEmployeeRef.current = null;
      guidedSalesOrderRef.current = null;
      guidedDocRef.current = null;
      guidedFormPathRef.current = null;
      handleUiEvent({ type: "go_back" });
      logNavTrace({ transcript: answerText, intent: "navigate", tool: "goBack", args: {}, fromPath, toPath: window.location.pathname });
      const msg = "Went back.";
      setMessages(p => [...p, { id: `u-${Date.now()}`, role: "user", content: answerText, fromVoice }, { id: `a-${Date.now() + 1}`, role: "assistant", content: msg, complete: true, toolCalls: ["goBack"] }]);
      if (fromVoice || handsFree) void speak(msg);
      return;
    }

    if (isTimesheetDataQuestion(text)) {
      const msg = "Timesheets aren't stored on the server yet, so I can't look them up";
      setMessages(p => [...p,
        { id: `u-${Date.now()}`, role: "user", content: text.trim(), fromVoice },
        { id: `a-${Date.now() + 1}`, role: "assistant", content: msg, complete: true },
      ]);
      setInput("");
      if (fromVoice) await reply(msg);
      else if (handsFree) void speak(msg);
      return;
    }

    // Record follow-ups ("show me the details", "that customer again", "the currency", "yes, open"):
    // the server reads the verified record and answers with real data.
    if (!isGuidedKickoff && !guidedEmployeeRef.current && !guidedSalesOrderRef.current && !guidedDocRef.current
        && !isGuidedCreatePath(resolveAgentPath())) {
      const lastAsstRec = [...messages].reverse().find(m => m.role === "assistant" && m.content)?.content || "";
      if (isServerRecordTurn(text, lastAsstRec, focusRecordRef.current, resolveAgentPath())) {
        const uid = `u-${Date.now()}`;
        const aid = `a-${Date.now() + 1}`;
        setMessages(p => [...p,
          { id: uid, role: "user", content: text.trim(), fromVoice },
          { id: aid, role: "assistant", content: "", toolCalls: [] },
        ]);
        setInput("");
        setThinking(true);
        abortRef.current = new AbortController();
        const hist = messages.filter(m => m.content).map(m => ({ role: m.role, content: m.content }));
        const answer = await fetchServerRecordTurn(hist, text.trim(), aid, fromVoice, abortRef.current.signal)
          || SOFT_CLARIFY;
        setThinking(false);
        setMessages(p => p.map(m => m.id === aid ? { ...m, content: answer, complete: true } : m));
        if (fromVoice) await reply(answer);
        else if (handsFree) void speak(answer);
        return;
      }
    }

    // Focus-record follow-ups BEFORE navigation / control matching
    if (!isGuidedKickoff) {
      const lastAsstEarly = [...messages].reverse().find(m => m.role === "assistant" && m.content)?.content || "";
      const followEarly = focusFollowUp(text, lastAsstEarly);
      const selectedEarly = resolveCandidateSelection(text, lastCandidatesRef.current.rows);
      const focusEarly = resolveFocusRecord(focusRecordRef.current, lastCandidatesRef.current, lastAsstEarly)
        || (selectedEarly
          ? { entity: lastCandidatesRef.current.entity || "employees", id: selectedEarly.id, name: selectedEarly.name }
          : null);
      if (followEarly && focusEarly) {
        focusRecordRef.current = focusEarly;
        lastCandidatesRef.current.rows = [];
        handleRecordEvent({ type: "open_record", entity: focusEarly.entity, id: focusEarly.id, mode: followEarly, name: focusEarly.name });
        const openedMsg = followEarly === "edit" ? `Opening ${focusEarly.name}'s edit form.` : `Opened ${focusEarly.name}'s details.`;
        setMessages(p => [...p,
          { id: `u-${Date.now()}`, role: "user", content: text.trim(), fromVoice },
          { id: `a-${Date.now() + 1}`, role: "assistant", content: openedMsg, complete: true, toolCalls: ["openRecord"] },
        ]);
        setInput("");
        if (fromVoice) await reply(openedMsg);
        else if (handsFree) void speak(openedMsg);
        return;
      }
    }

    // Buttons / pop-ups on this screen win over navigation and guided answers.
    if (!isGuidedKickoff) {
      const screen = await runScreenAction(text.trim());
      if (screen.handled && screen.message) {
        setMessages(p => [...p,
          { id: `u-${Date.now()}`, role: "user", content: text.trim(), fromVoice },
          { id: `a-${Date.now() + 1}`, role: "assistant", content: screen.message!, complete: true, toolCalls: ["clickControl"] },
        ]);
        setInput("");
        if (fromVoice) await reply(screen.message);
        else if (handsFree) void speak(screen.message);
        return;
      }
    }

    // Sidebar menu: open the dropdown and ask which page (list pages only when asked).
    const folder = isGuidedKickoff ? null : matchSidebarFolder(text.trim());
    if (folder) {
      const folderMsg = openSidebarFolder(folder);
      setMessages(p => [...p,
        { id: `u-${Date.now()}`, role: "user", content: text.trim(), fromVoice },
        { id: `a-${Date.now() + 1}`, role: "assistant", content: folderMsg, complete: true },
      ]);
      setInput("");
      if (fromVoice) await reply(folderMsg);
      else if (handsFree) void speak(folderMsg);
      return;
    }

    const quick = isGuidedKickoff ? null : matchQuickNavigate(text.trim());
    if (quick) {
      quick.path = resolveAccessiblePath(quick.path, hasModuleAccess);
      const access = checkPathAccess(quick.path, hasModuleAccess);
      if (!access.allowed) {
        const deniedMsg = `You don't have access to ${access.label || "that module"}.`;
        logNavTrace({ transcript: text.trim(), resolver: "denied", targetPath: quick.path, label: access.label });
        setMessages(p => [...p, { id: `u-${Date.now()}`, role: "user", content: text.trim(), fromVoice }, { id: `a-${Date.now() + 1}`, role: "assistant", content: deniedMsg, complete: true }]);
        setInput("");
        if (fromVoice || handsFree) void speak(deniedMsg);
        return;
      }
      pendingNavGroupRef.current = null;
      unlockVedaModules();
      const quickPath = quick.path;
      const label = labelForPath(quickPath);
      const rawParty = quick.spokenParty || quick.prefill?.customerName || quick.prefill?.vendorName || quick.prefill?.name;
      const partyHint = rawParty && !looksLikeCreateOrNavPhrase(rawParty) ? rawParty : undefined;
      const uid = Date.now().toString();
      const aid = `asst-${uid}`;
      const isEmployee = /\/employees\//.test(quickPath);
      const isSalesOrder = /\/sales-orders\//.test(quickPath);
      const isDocumentCreate = isGuidedDocumentCreatePath(quickPath);

      // Start local guided sessions BEFORE navigate so the first question is never lost
      let firstAsk = "";
      let firstQuickReplies: GuidedQuickReply[] | undefined;
      if (isEmployee) {
        // Open the form first: it fills its auto Employee ID (EMP1…) which Veda then reads out instead of asking.
        navigate(normalizeNavPath(quickPath));
        const session = createGuidedEmployeeSession();
        await prepareGuidedEmployeeSession(session);
        guidedEmployeeRef.current = session;
        guidedSalesOrderRef.current = null;
        guidedDocRef.current = null;
        firstAsk = currentEmployeeQuestion(session);
        firstQuickReplies = quickRepliesForCurrentAsk(session);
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
        { id: aid, role: "assistant", content: msg, complete: true, navigated: { path: quickPath, label }, toolCalls: firstAsk ? ["navigateTo"] : ["navigateTo"], quickReplies: firstQuickReplies },
      ]);
      setInput("");
      if (quick.prefill) storeVedaPrefill(quick.prefill);
      else clearVedaFormFillQueue();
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
      const targetQuickPath = normalizeNavPath(quickPath);
      if (!(isEmployee && window.location.pathname + window.location.search === targetQuickPath)) navigate(targetQuickPath);
      dispatchDirectoryCreateIfNeeded(targetQuickPath);
      const prefill = quick.prefill;
      if (prefill) {
        window.setTimeout(() => {
          dispatchFill(prefill);
        }, 200);
      }
      if (fromVoice) await reply(firstAsk || msg);
      else if (firstAsk) void speak(firstAsk);

      // Local guided create already asked the first field above
      if (isEmployee || isSalesOrder || isDocumentCreate) {
        return;
      }

      // Directory create + conversational forms (assets/projects/licenses) → LLM
      if (/vedaNew=1/.test(quickPath) || isConversationalFormCreatePath(quickPath)) {
        if (isConversationalFormCreatePath(quickPath)) {
          guidedEmployeeRef.current = null;
          guidedSalesOrderRef.current = null;
          guidedDocRef.current = null;
          guidedFormPathRef.current = quickPath;
          if (/\/assets\//.test(quickPath)) {
            window.setTimeout(() => dispatchVedaFormFill({ status: "available", condition: "new" }), 40);
          }
        }
        const known = guidedCreateKickoffHint(quickPath, partyHint, text.trim());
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
          if ((fromVoice || handsFree) && reply) {
            const limit = isConversationalFormCreatePath(quickPath) ? 400 : isGuidedCreatePath(quickPath) ? 120 : undefined;
            const p = speak(limit ? reply.slice(0, limit) : reply);
            if (fromVoice) await p; else void p;
          }
        } catch (e: any) {
          if (e.name !== "AbortError") {
            const recovery = planSoftRecovery(text.trim());
            setMessages(p => p.map(m => m.id === gid ? { ...m, complete: true, content: recovery.message } : m));
            if (fromVoice) await reply(recovery.message);
            else if (handsFree) void speak(recovery.message);
          }
        } finally {
          setThinking(false);
          abortRef.current = null;
        }
      }
      return;
    }

    if (!isGuidedKickoff && (pendingNavGroupRef.current || looksLikePageNavOnly(text.trim()))) {
      const navRes = resolveNav(text.trim(), { restrictToGroupKey: pendingNavGroupRef.current ?? undefined });
      const navUid = Date.now().toString();
      const navAid = `asst-${navUid}`;
      if (navRes.type === "group") {
        window.dispatchEvent(new CustomEvent("veda:expand-sidebar-group", {
          detail: {
            groupId: navRes.group.sidebarId,
            subBranch: navRes.group.key === "manpower" ? "manpower" : navRes.group.key === "transactions" ? "general" : undefined,
          },
        }));
        pendingNavGroupRef.current = navRes.group.key;
        const visible = navRes.children.filter(c => !c.module || hasModuleAccess(c.module as any));
        const replyText = visible.length > 0
          ? (/\b(?:pages|options|items|what|which|list)\b/i.test(text) ? `${navRes.group.label} has: ${visible.map(c => c.label).join(", ")}. Which page would you like to open?` : `Opened ${navRes.group.label}. Which page would you like to open?`)
          : `You don't have access to any pages in ${navRes.group.label}.`;
        logNavTrace({ transcript: text.trim(), normalized: navRes.normalized, resolver: "group", group: navRes.group.key, location: window.location.pathname });
        setMessages(p => [...p, { id: navUid, role: "user", content: text.trim(), fromVoice }, { id: navAid, role: "assistant", content: replyText, complete: true }]);
        setInput("");
        if (fromVoice) await reply(replyText);
        else if (handsFree) void speak(replyText);
        return;
      }
      if (navRes.type === "route") {
        const navEntry = accessibleNavEntry(navRes.entry, Boolean(navRes.isNew), hasModuleAccess);
        pendingNavGroupRef.current = null;
        if (navEntry.module && !hasModuleAccess(navEntry.module as any)) {
          const deniedMsg = `You don't have access to ${navEntry.label}.`;
          logNavTrace({ transcript: text.trim(), normalized: navRes.normalized, resolver: "denied", key: navEntry.key });
          setMessages(p => [...p, { id: navUid, role: "user", content: text.trim(), fromVoice }, { id: navAid, role: "assistant", content: deniedMsg, complete: true }]);
          setInput("");
          if (fromVoice) await reply(deniedMsg);
          else if (handsFree) void speak(deniedMsg);
          return;
        }
        unlockVedaModules();
        const targetPath = navRes.isNew && navEntry.newPath
          ? navEntry.newPath
          : navRes.isNew && navEntry.modalCreateType
            ? `${navEntry.path}?vedaNew=1`
            : navEntry.path;
        navigate(targetPath);
        if (navRes.isNew && (navEntry.modalCreateType === "customer" || navEntry.modalCreateType === "vendor")) {
          const modalType = navEntry.modalCreateType;
          window.setTimeout(() => window.dispatchEvent(new CustomEvent("veda:open-directory-form", { detail: { type: modalType, mode: "create" } })), 120);
        }
        const openMsg = `Opening ${navEntry.label}.`;
        logNavTrace({ transcript: text.trim(), normalized: navRes.normalized, resolver: "route", key: navEntry.key, targetPath });
        setMessages(p => [...p, { id: navUid, role: "user", content: text.trim(), fromVoice }, { id: navAid, role: "assistant", content: openMsg, complete: true, navigated: { path: targetPath, label: navEntry.label }, toolCalls: ["navigateTo"] }]);
        setInput("");
        if (fromVoice) await reply(openMsg);
        else if (handsFree) void speak(openMsg);
        return;
      }
      if (navRes.type === "ambiguous") {
        const ambMsg = `Did you mean ${navRes.options.map(c => c.label).join(" or ")}?`;
        logNavTrace({ transcript: text.trim(), normalized: navRes.normalized, resolver: "ambiguous", candidates: navRes.options.map(c => c.key) });
        setMessages(p => [...p, { id: navUid, role: "user", content: text.trim(), fromVoice }, { id: navAid, role: "assistant", content: ambMsg, complete: true }]);
        setInput("");
        if (fromVoice) await reply(ambMsg);
        else if (handsFree) void speak(ambMsg);
        return;
      }
      if (navRes.type === "none" && looksLikePageNavOnly(text.trim()) && (focusRecordRef.current || navRes.suggestions.length > 0)) {
        const notFoundMsg = focusRecordRef.current
          ? `Do you want the details of ${focusRecordRef.current.name}?`
          : navRes.suggestions.length > 0
            ? `Did you mean ${navRes.suggestions.map(s => s.label).join(", ")}?`
            : "Which page do you mean?";
        logNavTrace({ transcript: text.trim(), normalized: navRes.normalized, resolver: "none", suggestions: navRes.suggestions.map(s => s.key) });
        setMessages(p => [...p, { id: navUid, role: "user", content: text.trim(), fromVoice }, { id: navAid, role: "assistant", content: notFoundMsg, complete: true }]);
        setInput("");
        if (fromVoice) await reply(notFoundMsg);
        else if (handsFree) void speak(notFoundMsg);
        return;
      }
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
      if (fromVoice) await reply(navMsg);
      return;
    }

    const lastAsst = [...messages].reverse().find(m => m.role === "assistant" && m.content)?.content || "";
    const followMode = focusFollowUp(text, lastAsst);
    const focusRec = resolveFocusRecord(focusRecordRef.current, lastCandidatesRef.current, lastAsst);
    if (followMode && focusRec) {
      const targetEntity = (focusRec.entity === "employees" && (window.location.pathname.startsWith("/payroll") || /\bpayroll\b/i.test(lastAsst)))
        ? "payroll"
        : focusRec.entity;
      focusRecordRef.current = { ...focusRec, entity: targetEntity };
      lastCandidatesRef.current.rows = [];
      handleRecordEvent({ type: "open_record", entity: targetEntity, id: focusRec.id, mode: followMode, name: focusRec.name });
      const openedMsg = followMode === "edit" ? `Opening ${focusRec.name}'s edit form.` : `Opened ${focusRec.name}'s details.`;
      setMessages(p => [...p,
        { id: uid, role: "user", content: text.trim(), fromVoice },
        { id: aid, role: "assistant", content: openedMsg, complete: true, toolCalls: ["openRecord"] },
      ]);
      setInput("");
      if (fromVoice) await reply(openedMsg);
      else if (handsFree) void speak(openedMsg);
      return;
    }
    if (followMode && !focusRec) {
      const askWho = "Whose profile should I open?";
      setMessages(p => [...p,
        { id: uid, role: "user", content: text.trim(), fromVoice },
        { id: aid, role: "assistant", content: askWho, complete: true },
      ]);
      setInput("");
      if (fromVoice) await reply(askWho);
      else if (handsFree) void speak(askWho);
      return;
    }
    // b) Match visible UI controls / active picker / explicit dictation BEFORE guided form-fill
    if (await tryUiControlOrPicker(answerText, fromVoice)) return;

    // Guided: never send wake/filler into fields — use exact cleaned user words only
    if (isGuidedCreatePath(agentPath) || guidedEmployeeRef.current || guidedSalesOrderRef.current || guidedDocRef.current) {
      const cleaned = sanitizeGuidedAnswer(answerText);
      if (!cleaned) return;
      answerText = cleaned;
    }

    // Start guided employee mode on demand when already on /employees/new
    if (!guidedEmployeeRef.current && /\/employees\/new/.test(agentPath) && /^(?:fill\s+(?:the\s+)?form|guide\s+me|start\s+guided)$/i.test(answerText)) {
      const session = createGuidedEmployeeSession();
      await prepareGuidedEmployeeSession(session);
      guidedEmployeeRef.current = session;
      const firstAsk = currentEmployeeQuestion(session);
      const firstQr = quickRepliesForCurrentAsk(session);
      setMessages(p => [...p, { id: uid, role: "user", content: answerText, fromVoice }, { id: aid, role: "assistant", content: firstAsk, complete: true, quickReplies: firstQr }]);
      setInput("");
      if (fromVoice) await reply(firstAsk);
      else if (handsFree) void speak(firstAsk);
      return;
    }

    // Local employee guided session — intent-aware fill (not active-field locked)
    if (guidedEmployeeRef.current && /\/employees/.test(agentPath)) {
      const session = guidedEmployeeRef.current;
      setThinking(true);
      setConvState("processing");
      setConvText("");
      holdFormPageRef.current = null;
      const result = await applyGuidedEmployeeAnswer(session, answerText);
      if (result.nextAsk === "ASIDE_TO_AGENT") {
        holdFormPageRef.current = { path: window.location.pathname, until: Date.now() + 45_000 };
      }
      setThinking(false);
      if (result.nextAsk === "CANCEL_FORM") {
        guidedEmployeeRef.current = null;
        window.dispatchEvent(new CustomEvent("veda:cancel-form", { detail: { confirmedDiscard: true } }));
        const msg = "Okay — I've cancelled the employee form.";
        setMessages(p => [...p, { id: uid, role: "user", content: answerText, fromVoice }, { id: aid, role: "assistant", content: msg, complete: true }]);
        setInput("");
        if (fromVoice) await reply(msg);
        else if (handsFree) void speak(msg);
        return;
      }
      if (result.nextAsk === "NAVIGATE_BACK") {
        window.dispatchEvent(new CustomEvent("veda:go-back"));
        const msg = "Sure — going back.";
        setMessages(p => [...p, { id: uid, role: "user", content: answerText, fromVoice }, { id: aid, role: "assistant", content: msg, complete: true }]);
        setInput("");
        if (fromVoice) await reply(msg);
        else if (handsFree) void speak(msg);
        return;
      }
      if (result.nextAsk === "YIELD_TO_ORCHESTRATOR" || result.nextAsk === "ASIDE_TO_AGENT") {
        // YIELD: new task, leave the guided form. ASIDE: answer this request, keep filling after.
        if (result.nextAsk === "YIELD_TO_ORCHESTRATOR") guidedEmployeeRef.current = null;
        // Fall through to orchestrator / LLM with the same utterance
      } else {
      if (result.filled && !getActiveVedaForm()) {
        window.setTimeout(() => queueVedaFormFill(result.filled!), 40);
      }
      setMessages(p => [...p,
        { id: uid, role: "user", content: answerText, fromVoice },
        { id: aid, role: "assistant", content: result.nextAsk, complete: true, undoChip: result.undoChip, quickReplies: result.quickReplies, toolCalls: result.filled ? ["fillCurrentForm"] : [] },
      ]);
      setInput("");
      if (result.done) {
        queueVedaFormAction("save");
        guidedEmployeeRef.current = null;
      }
      setConvState("speaking");
      if (fromVoice) await reply(result.nextAsk);
      else if (!result.done) await speak(result.nextAsk);
      setConvState("listening");
      setConvText("");
      return;
      }
    }

    // Local sales-order guided session — continuous ask + live fill, then preview
    if (guidedSalesOrderRef.current && leavesGuidedForm(answerText)) guidedSalesOrderRef.current = null;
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
      if (fromVoice) await reply(result.nextAsk);
      else if (!result.done) await speak(result.nextAsk);
      return;
    }

    // Local document guided session (PQ / PO / invoice / quotation / …)
    if (guidedDocRef.current && leavesGuidedForm(answerText)) guidedDocRef.current = null;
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
      if (fromVoice) await reply(result.nextAsk);
      else if (!result.done) await speak(result.nextAsk);
      return;
    }

    if (fromVoice && formFillMode) {
      const filled = await tryStructuredFormFill(answerText);
      if (filled) return;
    }
    if (!_responseGen.allowSubmit(`${fromVoice ? "v" : "t"}:${answerText}`)) {
      setThinking(false);
      return;
    }
    setMessages(p => [...p,
      { id: uid, role: "user", content: answerText, fromVoice },
      { id: aid, role: "assistant", content: "", toolCalls: [] },
    ]);
    setInput(""); setThinking(true);
    cancelSpeech();
    abortRef.current = new AbortController();
    const shouldSpeak = fromVoice || handsFree;
    const genId = _responseGen.begin();
    const speaker = shouldSpeak ? createSentenceSpeaker(abortRef.current.signal,
      fromVoice ? (command) => {
        isSpeakingRef.current = false;
        _isSpeakingTts = false;
        panelInterrupt.current = command === "stop" ? "stop" : command;
        if (command && command !== "stop") setConvText(command);
        // Stop TTS immediately. Invalidating the generation rejects stale audio/text.
        // Aborting the client SSE reader does NOT roll back committed ERP writes —
        // report actual save status from tools/ACKs, never assume cancellation.
        speaker?.stop();
        cancelSpeech({ bargeIn: true });
        _responseGen.invalidate();
        try { abortRef.current?.abort(); } catch { /* ignore */ }
      } : (command) => {
        // Typed question, spoken answer: the user talked over Veda mid-answer.
        // Stop her and carry on as a voice conversation with what they said.
        voiceTimelineMark("typed_reply_interrupted", { command: command.slice(0, 60) });
        isSpeakingRef.current = false;
        _isSpeakingTts = false;
        speaker?.stop();
        cancelSpeech({ bargeIn: true });
        _responseGen.invalidate();
        try { abortRef.current?.abort(); } catch { /* ignore */ }
        if (command && command !== "stop" && !isWakeOnlyUtterance(command.trim())) {
          window.setTimeout(() => activateVedaRef.current(command), 60);
        } else if (command !== "stop") {
          // "Veda" / "wait" — stop talking and listen.
          window.setTimeout(() => activateVedaRef.current(), 60);
        }
      }) : null;
    let full = "";
    try {
      const userContent = `${answerText}${guidedAnswerHint(agentPath)}`;
      console.info("[VEDA-DEBUG][LLM-REQ]", { path: fromVoice ? "mic_voice" : "typed_chat", agentPath, userContent, historyLen: history.length });
      await streamChat(
        [...history, { role: "user", content: userContent }],
        memory,
        chunk => {
          if (!_responseGen.isCurrent(genId)) return;
          full += chunk;
          setMessages(p => p.map(m => m.id === aid ? { ...m, content: full } : m));
          speaker?.push(chunk);
        },
        tool => {
          // Tool events may reflect already-committed ERP work — keep badges even after barge-in.
          setMessages(p => p.map(m => m.id === aid ? { ...m, toolCalls: [...(m.toolCalls ?? []), tool] } : m));
        },
        (path, prefill, reason) => {
          if (!_responseGen.isCurrent(genId)) return;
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
        handleUiEvent,
        (ev) => ev.type === "show" ? showOnScreen(ev, aid, fromVoice) : handleRecordEvent(ev, aid),
        (ev) => {
          if (ev.type === "plan" && Array.isArray(ev.steps)) {
            setMessages(p => p.map(m => m.id === aid ? { ...m, planSteps: ev.steps as Message["planSteps"] } : m));
          }
          if (ev.type === "progress" && ev.message) {
            setMessages(p => p.map(m => m.id === aid ? { ...m, progressNote: String(ev.message) } : m));
            setConvText(String(ev.message).slice(0, 120));
          }
          if (ev.type === "verify") {
            setMessages(p => p.map(m => m.id === aid ? {
              ...m,
              verified: Boolean(ev.verified),
              verifyClaim: String(ev.claim || ""),
            } : m));
          }
        },
      );
      if (looksLikeHardFailure(full) || !full.trim()) {
        console.warn("[VEDA-DEBUG][FALLBACK] send() hardFailure/empty:", { fromVoice, answerText, full });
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
        if (fromVoice || handsFree) {
          speaker?.stop();
          const p = speak(firstAsk || msg, abortRef.current?.signal);
          if (fromVoice) await p; else void p;
        }
      } else {
        const inv = full.match(/\b(INV-\d+)\b/);
        const qt = full.match(/\b(QT-\d+)\b/);
        if (inv) { setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, docRef: { number: inv[1], path: "/invoices" } } : m)); appendMemory(`Created invoice ${inv[1]}`); }
        else if (qt) { setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, docRef: { number: qt[1], path: "/quotations" } } : m)); appendMemory(`Created quotation ${qt[1]}`); }
        else { setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true } : m)); }
        if (shouldSpeak && full) {
          lastAssistantReplyRef.current = full;
          isSpeakingRef.current = true;
          const p = speaker ? speaker.flush() : speak(isGuidedCreatePath(agentPath) ? full.slice(0, 120) : full, abortRef.current?.signal);
          const doneSpeak = p.finally(() => { isSpeakingRef.current = false; });
          if (fromVoice) {
            await doneSpeak;
          } else {
            void doneSpeak;
          }
        }
      }
    } catch (e: any) {
      if (e.name === "AbortError") {
        // Barge-in aborted the stream — keep whatever text we have and continue chat.
        speaker?.stop();
        setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, content: full || m.content || "…" } : m));
      } else {
        console.error("[VEDA-DEBUG][FALLBACK] send() streamChat catch:", { fromVoice, answerText, err: e?.message || e });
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
            : recovery.path
              ? recovery.message
              : SOFT_CLARIFY;
        setMessages(p => p.map(m => m.id === aid ? {
          ...m,
          complete: true,
          content: msg,
          navigated: recovery.path && recovery.label ? { path: recovery.path, label: recovery.label } : undefined,
          toolCalls: recovery.path ? ["navigateTo"] : [],
        } : m));
        speaker?.stop();
        if (fromVoice) await reply(firstAsk || msg);
        else if (handsFree) void speak(firstAsk || msg);
      }
    } finally { isSpeakingRef.current = false; setThinking(false); abortRef.current = null; }
  }, [thinking, history, memory, handleNavigate, resolveAgentPath, dispatchFill, messages, selectedCompany?.id, handleDocumentUpdated, handleVedaEmail, navigate, handsFree, tryUiControlOrPicker, handleRecordEvent, showOnScreen, fetchServerRecordTurn]);

  const send = useCallback(async (text: string, fromVoice = false) => {
    // Sending while Veda is still talking: stop her and take the new message (don't silently ignore Enter).
    if (text.trim() && !thinking && inFlightRef.current && isSpeakingNow()) {
      interruptSpeechRef.current("keep");
      const t0 = Date.now();
      while (inFlightRef.current && Date.now() - t0 < 2000) {
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    if (!text.trim() || thinking || inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      await runTurn(text, fromVoice);
    } finally {
      // Quick actions and guided questions can return before streaming starts.
      inFlightRef.current = false;
    }
  }, [runTurn, thinking]);
  const latestSend = useRef(send);
  useEffect(() => { latestSend.current = send; }, [send]);
  const submit = () => send(input);
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); }
  };

  // Panel mic: one tap starts listening; utterance ends on pause (silence) — not tap-to-stop.
  const mic = async () => {
    if (thinking || transcribing) return;
    _userHasInteracted = true;
    // Second tap only cancels if already listening (escape hatch)
    if (panelListening || convState === "listening") {
      panelListenAbortRef.current?.abort();
      cancelSpeech();
      // A "Veda" voice conversation shows the same Listening state: the tap ends it too.
      if (convActiveRef.current) stopConversation();
      setPanelListening(false);
      setConvState("idle");
      setConvText("");
      return;
    }
    // One microphone owner. The wake-word listener (and any "Veda" conversation) must let go,
    // or the two recognizers abort each other and the mic sits on "Listening…" hearing nothing.
    // Wake listening resumes when this mic loop ends (see the runtime effect on panelListening).
    if (convActiveRef.current) stopConversation();
    stopVoiceRuntime();
    setVoiceError(null);
    setMicError(false);
    setPanelListening(true);
    setConvState("listening");
    setConvText("");
    const ctrl = new AbortController();
    panelListenAbortRef.current = ctrl;
    panelInterrupt.current = "";
    try {
      while (!ctrl.signal.aborted) {
        setConvState("listening");
        setConvText("");
        const interrupted = panelInterrupt.current;
        const t = interrupted || await listenForCommand(text => setConvText(text), ctrl.signal, {
          lastTranscript: lastSpokenWordsRef.current,
          onNoSpeech: () => setVoiceError("I didn't hear anything, tap the mic and try again"),
        });
        if (ctrl.signal.aborted) break;
        panelInterrupt.current = "";
        const trimmed = String(t || "").trim();
        if (!trimmed) {
          // Interrupted with "wait/hold on" — keep the mic open and continue chat.
          continue;
        }
        lastSpokenWordsRef.current = trimmed;
        if (/^(?:stop|exit|quit|bye|goodbye|cancel|turn\s+off\s+voice|stop\s+listening)$/i.test(trimmed)) {
          await speak("Voice mode stopped.");
          break;
        }
        if (interrupted) {
          setConvState("interrupted");
          await new Promise(r => setTimeout(r, 40));
        }
        setVoiceError(null);
        setConvState("processing");
        await latestSend.current(trimmed, true);
        lastSpokenWordsRef.current = "";
        if (ctrl.signal.aborted) break;
        await new Promise(r => setTimeout(r, 150));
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

  /**
   * Google-style interrupt: Veda stops talking immediately.
   * "listen" = then listen for what the user says next; "keep" = just stop talking.
   * Returns false when Veda was not speaking.
   */
  const interruptSpeech = (then: "listen" | "keep"): boolean => {
    const identity = getAssistantIdentity();
    if (!identity.allowInterruptions) return false;
    // Only real audio counts; a leftover "speaking" label must not swallow Esc.
    const speakingNow = isSpeakingNow();
    if (!speakingNow) return false;
    voiceTimelineMark("user_interrupt", { then, inConversation: convActiveRef.current, micLoop: !!panelListenAbortRef.current });
    recordVoiceMetric({ kind: "barge_in_stop", detail: `user_${then}` });
    stopAllSentenceSpeakers();
    cancelSpeech({ bargeIn: true });
    isSpeakingRef.current = false;
    _isSpeakingTts = false;
    const inVoiceLoop = convActiveRef.current || !!panelListenAbortRef.current;
    if (inVoiceLoop) {
      // The running voice loop opens the mic again on its own.
      setConvState("listening");
      setConvText("");
    } else if (then === "listen") {
      setConvState("idle");
      window.setTimeout(() => { void mic(); }, 80);
    } else {
      setConvState("idle");
      setConvText("");
    }
    return true;
  };
  interruptSpeechRef.current = interruptSpeech;

  const stopAudio = () => {
    window.speechSynthesis?.cancel();
    _browserTtsResolve?.();
  };
  // Clears the screen only; the conversation stays in Veda's memory on the server.
  // New chat: the old conversation moves under "Show earlier messages" — never lost.
  const clear = () => { stopAudio(); chatHistory.startNewChat(); setMessages([]); };
  const earlierButton = chatHistory.hasEarlier ? (
    <div className="flex justify-center mb-3">
      <button
        type="button"
        onClick={() => { void chatHistory.showEarlier(); }}
        className="text-xs px-3 py-1.5 rounded-full border border-border/70 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
      >
        Show earlier messages
      </button>
    </div>
  ) : null;
  const close = () => { stopAudio(); setOpen(false); };

  const panelInner = (
    <div className="flex flex-col h-full w-full overflow-hidden bg-card text-card-foreground">
      {/* Header — Clean Gemini-style */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-blue-600 via-indigo-500 to-sky-400 text-white flex items-center justify-center shadow-xs">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-foreground">{assistantName}</span>
        </div>
        <div className="flex items-center gap-1">
          {wakeSupported && (
            <button
              onClick={toggleHandsFree}
              title={
                wakeError
                  ? "Mic blocked by browser"
                  : handsFree
                  ? `Hands-free voice ON (say '${assistantName}')`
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
            {earlierButton}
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
            {earlierButton}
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

                  {msg.planSteps && msg.planSteps.length > 0 && (
                    <div className="text-[11px] text-muted-foreground space-y-0.5 rounded-md border border-border px-2 py-1.5">
                      <div className="font-medium text-foreground">Plan</div>
                      {msg.planSteps.slice(0, 4).map((s) => (
                        <div key={s.id}>• {s.title}</div>
                      ))}
                    </div>
                  )}
                  {msg.progressNote && !msg.complete && (
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      {msg.progressNote}
                    </span>
                  )}
                  {msg.complete && msg.verifyClaim && (
                    <span className={cn(
                      "text-[11px] rounded-full px-2 py-0.5 border",
                      msg.verified
                        ? "border-emerald-200 text-emerald-700 bg-emerald-50 dark:border-emerald-800 dark:text-emerald-400 dark:bg-emerald-950/30"
                        : "border-border text-muted-foreground bg-muted",
                    )}>
                      {msg.verified ? "Verified" : "Unverified"}: {msg.verifyClaim}
                    </span>
                  )}

                  {/* Navigation chip */}
                  {msg.navigated && (
                    <span className="text-xs rounded-full px-2.5 py-1 flex items-center gap-1 bg-blue-50 border border-blue-200 text-blue-700 dark:bg-blue-950/30 dark:border-blue-800 dark:text-blue-400">
                      <Navigation className="h-2.5 w-2.5" />
                      Opened {msg.navigated.label}
                    </span>
                  )}

                  {msg.showTarget && !msg.navigated && !(msg.recordMatches && msg.recordMatches.length === 1) && (
                    <button
                      type="button"
                      onClick={() => showOnScreen(msg.showTarget!, msg.id, true)}
                      className="text-xs rounded-full px-2.5 py-1 flex items-center gap-1 bg-primary text-primary-foreground hover:opacity-90"
                    >
                      <Navigation className="h-2.5 w-2.5" />
                      Open {msg.showTarget.label}
                    </button>
                  )}

                  {/* Record Result / Details Card */}
                  {msg.recordMatches && msg.recordMatches.length === 1 && (
                    <div className="w-full rounded-xl border border-border bg-card p-2.5 text-xs space-y-1 shadow-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">{msg.recordMatches[0].name}</span>
                        {msg.recordMatches[0].employeeId && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">{msg.recordMatches[0].employeeId}</span>
                        )}
                      </div>
                      <div className="text-muted-foreground space-y-0.5">
                        {(msg.recordMatches[0].department || msg.recordMatches[0].designation) && (
                          <div>{[msg.recordMatches[0].department, msg.recordMatches[0].designation].filter(Boolean).join(" · ")}</div>
                        )}
                        {(msg.recordMatches[0].joiningDate || msg.recordMatches[0].status) && (
                          <div>{[msg.recordMatches[0].joiningDate ? `Joined ${msg.recordMatches[0].joiningDate}` : "", msg.recordMatches[0].status].filter(Boolean).join(" · ")}</div>
                        )}
                        {(msg.recordMatches[0].email || msg.recordMatches[0].phone) && (
                          <div>{[msg.recordMatches[0].email, msg.recordMatches[0].phone].filter(Boolean).join(" · ")}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => handleRecordEvent({ type: "open_record", entity: msg.recordEntity || "employees", id: msg.recordMatches![0].id, mode: "view", name: msg.recordMatches![0].name })}
                          className="px-2 py-0.5 rounded bg-primary text-primary-foreground text-[11px] hover:opacity-90"
                        >
                          Open details
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRecordEvent({ type: "open_record", entity: msg.recordEntity || "employees", id: msg.recordMatches![0].id, mode: "edit", name: msg.recordMatches![0].name })}
                          className="px-2 py-0.5 rounded border border-border text-[11px] hover:bg-muted"
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  )}

                  {msg.recordMatches && msg.recordMatches.length > 1 && (
                    <div className="w-full rounded-xl border border-border bg-card p-2 text-xs space-y-1 shadow-xs">
                      {msg.recordMatches.map((row, idx) => (
                        <button
                          key={row.id}
                          type="button"
                          onClick={() => {
                            const ent = msg.recordEntity || "employees";
                            focusRecordRef.current = { entity: ent, id: row.id, name: row.name };
                            lastCandidatesRef.current.rows = [];
                            handleRecordEvent({ type: "open_record", entity: ent, id: row.id, mode: "view", name: row.name });
                          }}
                          className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-muted/70 flex items-center justify-between gap-2 transition-colors"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-foreground">{idx + 1}. {row.name}</span>
                            {(row.department || row.designation) && (
                              <span className="text-muted-foreground ml-1.5">
                                ({[row.department, row.designation].filter(Boolean).join(" · ")})
                              </span>
                            )}
                          </div>
                          {row.employeeId && (
                            <span className="font-mono text-[10px] text-muted-foreground shrink-0">{row.employeeId}</span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Risky field Undo chip */}
                  {msg.undoChip && (
                    <span className="text-xs rounded-full px-2.5 py-1 flex items-center gap-1.5 bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-300">
                      <span>{msg.undoChip.label}: <strong>{msg.undoChip.displayValue}</strong></span>
                      <button
                        type="button"
                        onClick={() => {
                          const chip = msg.undoChip!;
                          void (async () => {
                            const session = guidedEmployeeRef.current;
                            if (session) {
                              const undone = await undoGuidedChoice(session, chip);
                              setMessages((p) => [
                                ...p.map((m) => (m.id === msg.id ? { ...m, undoChip: undefined } : m)),
                                {
                                  id: `a-${Date.now()}-undo`,
                                  role: "assistant",
                                  content: undone.nextAsk,
                                  complete: true,
                                  quickReplies: undone.quickReplies,
                                },
                              ]);
                              setConvState("speaking");
                              if (handsFree) await speak(undone.nextAsk);
                              setConvState("listening");
                              return;
                            }
                            const reg = getActiveVedaForm();
                            if (reg) {
                              void reg.setValue(chip.field, chip.previousValue ?? "");
                            } else {
                              queueVedaFormFill({ [chip.field]: chip.previousValue ?? "" });
                            }
                            setMessages((p) => p.map((m) => (m.id === msg.id ? { ...m, undoChip: undefined } : m)));
                          })();
                        }}
                        className="underline font-medium hover:opacity-80"
                      >
                        Undo
                      </button>
                    </span>
                  )}

                  {/* Closed-choice quick replies (same setValue path as voice) */}
                  {msg.role === "assistant" && msg.quickReplies && msg.quickReplies.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {msg.quickReplies.map((qr) => (
                        <button
                          key={`${msg.id}-${qr.value}`}
                          type="button"
                          className="text-xs px-2.5 py-1 rounded-full border border-border bg-background hover:bg-muted font-medium"
                          onClick={() => {
                            void (async () => {
                              const session = guidedEmployeeRef.current;
                              if (!session) return;
                              // Tap cancels pending listen and any in-flight guided speech.
                              cancelPendingAssistantListen("quick_reply_tap");
                              cancelSpeech({ bargeIn: true, abortStt: true });
                              setThinking(true);
                              setConvState("processing");
                              setConvText("");
                              const result = await applyGuidedEmployeeAnswer(session, qr.value, { fromQuickReply: true });
                              setThinking(false);
                              setMessages((p) => [
                                ...p.map((m) => (m.id === msg.id ? { ...m, quickReplies: undefined } : m)),
                                { id: `u-${Date.now()}-qr`, role: "user", content: qr.label, complete: true },
                                {
                                  id: `a-${Date.now() + 1}-qr`,
                                  role: "assistant",
                                  content: result.nextAsk,
                                  complete: true,
                                  undoChip: result.undoChip,
                                  quickReplies: result.quickReplies,
                                  toolCalls: result.filled ? ["fillCurrentForm"] : [],
                                },
                              ]);
                              if (result.done) {
                                dispatchVedaFormAction("save");
                                guidedEmployeeRef.current = null;
                              }
                              setConvState("speaking");
                              if (handsFree) await speak(result.nextAsk);
                              setConvState("listening");
                              setConvText("");
                            })();
                          }}
                        >
                          {qr.label}
                        </button>
                      ))}
                    </div>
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
                      onClick={() => { cancelSpeech(); void speak(msg.content, undefined, "other", { force: true, messageId: msg.id }); }}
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
        {voiceGettingReady && (
          <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-muted border border-border text-xs text-muted-foreground">
            Getting ready…
          </div>
        )}
        {(voiceUnlockNeeded || needsVoiceUnlock()) && (
          <button
            type="button"
            onClick={() => void enableVoiceTap()}
            className="mb-2 w-full px-2.5 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium hover:bg-amber-100 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-200"
          >
            Tap to enable voice
          </button>
        )}
        {ttsDegraded && (
          <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-200">
            Voice degraded — using device speech. Replies still show as text.
          </div>
        )}
        {lastFillChip && (
          <div className="mb-2 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-primary/10 border border-primary/25 text-xs text-foreground">
            <span className="truncate font-medium">
              {lastFillChip.label}: <span className="text-primary">{lastFillChip.newValue}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                queueVedaFormFill({ [lastFillChip.field]: lastFillChip.previousValue });
                setLastFillChip(null);
              }}
              className="shrink-0 px-2 py-0.5 rounded bg-background border border-border text-[11px] font-medium hover:bg-muted"
            >
              Undo
            </button>
          </div>
        )}
        <div className={cn(
          "flex flex-col bg-muted/40 border border-border/80 rounded-2xl p-2.5 transition-all shadow-xs",
          "focus-within:ring-2 focus-within:ring-primary/25 focus-within:border-primary/40 focus-within:bg-background",
          (convState === "speaking" || getMicPhase() === "SPEAKING")
            ? "ring-2 ring-sky-400/40 border-sky-400/50 bg-sky-500/5"
            : (panelListening || convState === "listening") && "ring-2 ring-primary/40 border-primary/50 bg-primary/5"
        )}>
          <textarea
            ref={inputRef}
            value={input}
            onChange={e => {
              if (e.target.value && (vedaTalking || convState === "speaking")) {
                interruptSpeech("keep");
              }
              setInput(e.target.value);
            }}
            onKeyDown={onKey}
            placeholder={
              (vedaTalking || convState === "speaking" || getMicPhase() === "SPEAKING")
                ? "Speaking… type or talk to interrupt"
                : (panelListening || convState === "listening")
                  ? "Listening… speak then pause"
                  : `Ask ${assistantName} anything…`
            }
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
              {vedaTalking || convState === "speaking" || getMicPhase() === "SPEAKING" ? (
                <span className="flex items-center gap-1.5 text-sky-700 dark:text-sky-300 font-medium truncate">
                  <AudioWave active={true} color="bg-sky-500" />
                  <span className="truncate max-w-[170px]">{voiceStateLabel("speaking")}</span>
                </span>
              ) : panelListening || convState === "listening" || convState === "interrupted" ? (
                <span className="flex items-center gap-1.5 text-primary font-medium truncate">
                  <span className="w-2 h-2 rounded-full bg-red-500 animate-ping shrink-0" />
                  <AudioWave active={true} color="bg-primary" />
                  <span className="truncate max-w-[170px]">{convText && convText !== "Listening…" ? `"${convText}"` : voiceStateLabel(convState === "interrupted" ? "interrupted" : "listening")}</span>
                </span>
              ) : thinking || convState === "processing" ? (
                <span className="flex items-center gap-1.5 text-primary">
                  <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                  {voiceStateLabel("processing")}
                </span>
              ) : convState === "error" ? (
                <span className="text-[11px] text-destructive">{voiceStateLabel("error")}</span>
              ) : (
                <span className="text-[11px] text-muted-foreground/70">
                  {handsFree ? `Say "${assistantName}" or type` : "Press Enter to send"}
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
                  onClick={() => {
                    if (interruptSpeech("listen")) return;
                    mic();
                  }}
                  disabled={transcribing || (thinking && !(vedaTalking || convState === "speaking"))}
                  title={
                    micError
                      ? "Mic access denied"
                      : (vedaTalking || convState === "speaking")
                        ? "Tap to interrupt and talk (or just start speaking)"
                        : (panelListening || convState === "listening")
                          ? "Cancel listening"
                            : "Voice input (ends on pause)"
                  }
                  className={cn(
                    "w-7 h-7 rounded-full flex items-center justify-center transition-all",
                    micError
                      ? "bg-red-100 text-red-500 dark:bg-red-950/40"
                      : (vedaTalking || convState === "speaking")
                        ? "bg-sky-500 text-white shadow-md shadow-sky-500/30 ring-2 ring-sky-400/50"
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
          {assistantName} can make mistakes. Verify important financial info.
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
          <button
            type="button"
            onClick={() => { interruptSpeech("listen"); }}
            title={convState === "speaking" ? "Tap to interrupt" : undefined}
            className="flex flex-col text-xs max-w-[260px] text-left"
          >
            <span className="font-semibold text-primary">
              {voiceStateLabel(convState)}
            </span>
            <span className="truncate text-foreground/80">
              {convState === "speaking" ? "Tap or talk to interrupt" : (convText || "Speak your command")}
            </span>
          </button>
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
              <div ref={vedaPanelRootRef as any} data-veda-panel="true" style={{ pointerEvents: "auto" }} className="fixed inset-y-0 right-0 w-full sm:w-[360px] z-[60] pointer-events-auto flex flex-col bg-card border-l border-border shadow-2xl animate-in slide-in-from-right duration-300">
                {panelInner}
              </div>
            </>
          ) : (
            /* Desktop: Docked right sidebar (decreased width so dashboard numbers never cramp) */
            <aside
              ref={vedaPanelRootRef as any}
              data-veda-panel="true"
              aria-label={`${assistantName} AI Assistant Panel`}
              style={{ pointerEvents: "auto" }}
              className="relative z-[60] pointer-events-auto flex flex-col w-[320px] sm:w-[350px] xl:w-[370px] h-full min-h-0 max-h-full overflow-hidden shrink-0 border-l border-border bg-card shadow-sm transition-all duration-300"
            >
              {panelInner}
            </aside>
          )
        ) : (
          /* Floating window mode (user preference toggle) */
          <div data-veda-panel="true" className="fixed top-14 right-6 z-[60] pointer-events-none flex flex-col items-end">
            <div ref={vedaPanelRootRef as any} data-veda-panel="true" style={{ pointerEvents: "auto" }} className="pointer-events-auto flex flex-col w-[350px] sm:w-[380px] h-[580px] max-h-[85vh] bg-card border border-border rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
              {panelInner}
            </div>
          </div>
        )
      )}
    </>
  );
}
