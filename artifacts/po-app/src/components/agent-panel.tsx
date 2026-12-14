import { navChipLabel } from "@/lib/ai-agent-nav-label";
import { useState, useRef, useEffect, useCallback } from "react";
import { currencyEcho, speakCurrency } from "@/lib/ai-agent-money";
import {
  getSpeechVoicePrefs,
  shouldAcceptTranscript,
  voiceStateLabel,
  type VoiceConvState,
} from "@/lib/ai-agent-voice";
import { humanizeForSpeech } from "@/lib/ai-agent-speak-style";
import { runScroll, type ScrollDirection, type ScrollTarget } from "@/lib/ai-agent-scroll";
import { FILE_PICKER_HINT, installFilePickerWatch, isDanglingFragment, fixCommonSlips, isFilePickerFollowUp, writeSpokenEmails } from "@/lib/ai-agent-voice-text";
import { matchVoiceControl, logVoiceControl } from "@/lib/voice-controls";
import {
  installVoiceTimelineGlobals,
  voiceTimelineMark,
} from "@/lib/ai-agent-voice-timeline";
import {
  attachVoiceVisibilityHandlers,
  cancelSpeak as runtimeCancelSpeak,
  holdSpeakForBargeIn,
  resumeHeldSpeak,
  setBargeListenerActive,
  classifyTranscriptEcho,
  configureVoiceRuntime,
  clearPendingSpeech,
  endSessionToIdle,
  enterListening,
  releaseSpeaking,
  getLastSpokenText,
  getMicPhase,
  isSpeakingNow,
  subscribeSpeaking,
  isVoiceUnlocked,
  needsVoiceUnlock,
  playWakeChime as runtimePlayWakeChime,
  setTtsDegradedHandler,
  setVoiceUnavailableHandler,
  startVoiceRuntime,
  stopVoiceRuntime,
  stopIdleVoiceListening,
  unlockVoiceAudio,
  warmVoiceServices,
  prepareWakeGreeting,
  getWakeGreetingPhrase,
  lastHeardSpeechAt,
} from "@/lib/ai-agent-voice-runtime";
import {
  cancelPendingAssistantListen,
  configureAssistantEmit,
  speakAssistant,
  speakOnce,
  type AssistantEmitKind,
} from "@/lib/ai-agent-assistant-emit";
import {
  classifyEchoDrop,
  ECHO_TAIL_MS as ECHO_TAIL_MS_SHARED,
  isRepeatOfRecentSpeech,
  isPieceOfRecentSpeech,
  isWakeOnlyUtterance,
  overlapsSpokenText,
} from "@/lib/ai-agent-echo-guard";
import { isDuplicateNotice, lateTurnEventAllowed } from "@/lib/ai-agent-turn-guard";

installVoiceTimelineGlobals();
// Any file window (Upload Statement, Import…) arms the "open = pick the file yourself" answer;
// the server is told too, so it answers the same way. Installed once per page load.
if (typeof document !== "undefined" && !(window as any).__vedaFilePickerWatch) {
  (window as any).__vedaFilePickerWatch = installFilePickerWatch(document, (open) => {
    try {
      void fetch(`${import.meta.env.BASE_URL.replace(/\/$/, "")}/api/agent/ui-ack`, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ action: "file_window", open }),
      }).catch(() => { /* the browser-side check still works */ });
    } catch { /* ignore */ }
  });
}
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
  BargeInGate,
  sttUploadDecision,
  sttRetryable,
  STT_TIMEOUT_MS,
  bargeInCutPlan,
  bargeInDelivery,
  evaluateBargeInFrame,
  newBargeInVadState,
  isLikelyEcho,
  sttCutAllowed,
  repeatsOwnCommand,
  isSilentReply,
  speakingWatchdogMs,
  replyWaitLimitMs,
  worthInterruptingThinking,
  adaptiveEndpointMs,
  ENDPOINT_CUT_OFF_MS,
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
  Square, Navigation, X, CheckCircle2, Plus, Radio,
  PanelRightClose, Columns, MicOff, ChevronDown,
} from "lucide-react";
import { completedStepsSummary, groupedSteps, liveStepStatus, userInitial } from "@/lib/ai-agent-tool-steps";
import { historyForServer } from "@/lib/ai-agent-turn-history";
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/auth-context";
import { NAV_ROUTES, findNavByKey, getParentListRoute, navPathAccess } from "@/lib/ai-agent-nav";
import { CATALOG_PAGES, matchesAppRoute, pageCatalogForServer, speakableLabel, moduleForPath, visibleSidebarPaths } from "@/lib/ai-agent-page-catalog";
import {
  collectVisibleScreenContext,
  inferEntityFromPath,
  preloadEntityNames,
} from "@/lib/ai-agent-stt-names";
import { useVedaHistorySync } from "@/lib/ai-agent-history-sync";
import { queueVedaFormFill, clearVedaFormFillQueue, waitForVedaFormFill, recentFillProblems, scanVisibleFormFields, scrollToAskedField } from "@/hooks/useAiAgentFormFill";
import { getActiveVedaForm } from "@/hooks/useAiAgentForm";
import { executeVedaRecordAction, queueVedaRecordAction, type VedaRecordMode } from "@/hooks/useAiAgentActions";
import { queueVedaFormAction, dispatchVedaFormAction } from "@/hooks/useAiAgentFormActions";
import {
  clickControl,
  findOpenDialogRoot as findTopMostOpenDialog,
  setPendingDestructiveControl,
} from "@/lib/ai-agent-ui";
import { matchAssistantWake, getAssistantIdentity, getAssistantName, canonicalAssistantText, standbyMessage } from "@/lib/assistant-identity";
import { useAssistantName } from "@/contexts/ai-assistant-context";
import { joinReplyChunk } from "@/lib/ai-agent-reply-join";
import { wakeWhileActive } from "@/lib/ai-agent-standby-repair";
import { idleCheckIn } from "@/lib/ai-agent-idle-checkin";
import { settledConvState, settleMessage } from "@/lib/ai-agent-status-settle";
import {
  isGuidedCreatePath,
  sanitizeGuidedAnswer,
  isWakeWordDetected,
} from "@/lib/ai-agent-optimistic-fill";
import { applySpeechChoiceBias } from "@/lib/ai-agent-choice-resolve";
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
import { VEDA_EMAIL_DOC_TYPES, vedaAutoSendDocumentEmail, type VedaEmailDocType } from "@/lib/ai-agent-send-email";
import { collectFormSnapshot } from "@/lib/ai-agent-form-snapshot";
import { describeScreen, openMenu, settledScreen, visibleSections } from "@/lib/ai-agent-screen-report";
import { judgeSave, SAVE_CHECK_MAX_MS } from "@/lib/ai-agent-save-check";
import { runPageAction, visiblePageActions, type PageActionFormat, type PageActionKind } from "@/lib/ai-agent-page-action";
import { useToast } from "@/hooks/use-toast";

/** Page or record an answer is about (sent by the server as a "show" event). */
type ShowTarget = { path: string; label: string; entity?: string; id?: number; name?: string };

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: string[];
  /** The server's specific line for each step ('Clicking "Import"'), "" when it sent none. */
  stepLabels?: string[];
  complete?: boolean;
  docRef?: { number: string; path: string };
  navigated?: { path: string; label: string };
  showTarget?: ShowTarget;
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
  /** A quiet status line in the log ("Ignored voice (speaker did not match)"); never sent to the model. */
  notice?: boolean;
  /** The user cut this reply off (barge-in): shown as "Interrupted", sent as the interrupted marker. */
  interrupted?: boolean;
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
  clickUiControl: "Clicking a button",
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


const checkPathAccess = navPathAccess;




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






function matchClosePanelCommand(text: string): boolean {
  return matchVoiceControl(text, ["closePanel"]) === "closePanel";
}


async function closeDialog(): Promise<{ closed: boolean; message: string; closedWhat?: string }> {
  setPendingDestructiveControl(null);
  const top = findTopMostOpenDialog();
  if (!top) return { closed: false, message: "There's nothing to close." };
  const title = top.querySelector("h1, h2, h3, [data-slot='dialog-title']")?.textContent?.trim() || "popup";
  const isClosed = () => !top.isConnected || top.getAttribute("data-state") === "closed" || top.getClientRects().length === 0;
  const closeButton = Array.from(top.querySelectorAll<HTMLButtonElement>("button")).find((button) => {
    if (button.matches(':disabled, [aria-disabled="true"]') || !button.getClientRects().length) return false;
    return /^(?:close|cancel|dismiss)$/i.test((button.getAttribute("aria-label") || button.textContent || "").trim());
  });
  if (closeButton) {
    closeButton.click();
    await new Promise((resolve) => window.setTimeout(resolve, 80));
  }
  if (!isClosed() && findTopMostOpenDialog() === top) {
    const active = document.activeElement;
    (active && top.contains(active) ? active : top).dispatchEvent(new KeyboardEvent("keydown", {
      key: "Escape", code: "Escape", bubbles: true, cancelable: true,
    }));
  }
  for (let attempt = 0; attempt < 10 && !isClosed(); attempt++) {
    await new Promise((resolve) => window.setTimeout(resolve, 30));
  }
  return isClosed()
    ? { closed: true, message: "Closed " + title + ".", closedWhat: title }
    : { closed: false, message: "I couldn't close " + title + ". Check whether it is asking for confirmation." };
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


/** Developer mode (localStorage vedaDebug = "1" or window.__VEDA_DEBUG__): shows internals in chat. */
function vedaDebugOn(): boolean {
  try {
    return Boolean((typeof window !== "undefined" && (window as any).__VEDA_DEBUG__) || localStorage.getItem("vedaDebug") === "1");
  } catch {
    return false;
  }
}

function logNavTrace(payload: Record<string, unknown>) {
  try {
    if ((typeof window !== "undefined" && (window as any).__VEDA_DEBUG__) || localStorage.getItem("vedaDebug") === "1") {
      console.info("[VEDA-NAV-TRACE]", payload);
    }
  } catch {}
}

/** Voice conversation: silence this long → "What should I do?"; the same again → shut down. */
const VEDA_IDLE_MS = 10_000;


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
  "/projects": "Project Vouchers",
  "/projects/organizations-sites": "Projects",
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
  if (docType === "cn" || docType === "dn") {
    // Credit / Debit Notes pages read their own query keys: refetch them so Status / Sent To update.
    void queryClient.invalidateQueries({ queryKey: [docType === "cn" ? "credit-notes" : "debit-notes"] });
    return;
  }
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

// Removed dead legacy speakBrowser() and speakGateway() — all TTS goes through emitAssistantMessage -> speakOnce -> veda-voice-runtime.ts
let _gatewayAudioEl: HTMLAudioElement | null = null;
let _ttsFetchAbort: AbortController | null = null;

function readSpeechOverride(): string | null {
  try { return localStorage.getItem("vedaSpeechLang"); } catch { return null; }
}


/**
 * Fast wake acknowledgment. No login name (read oddly, and heard back as a command) and no
 * assistant name: hearing "Maya" in her own voice could wake her again.
 */
function wakeGreeting(_fullName?: string | null): string {
  return "Hi! How can I help you?";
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

const KNOWN_VEDA_ACK_RE = /^(?:ready|listening|okay,?\s*stopped|done|went\s*back|(?:hi|hey|love\s+you|thank\s+you)(?:\s+[\p{L}][\p{L}\p{M}'’-]{0,39})?[, ]+i\s*(?:'?m|am)\s+(?:here|listening)|i\s*(?:'?m|am)\s+here|sorr(?:y)?|sorry[,.]?\s*i\s+didn'?t\s+quite\s+catch)[.!?]?$/iu;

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
function createSentenceSpeaker(
  signal?: AbortSignal,
  onInterrupt?: (command: string) => void,
  // Called the moment the user is confirmed talking over her (before their sentence is finished):
  // the turn stops its request at once so nothing more runs on the server for it.
  onCut?: () => void,
  // The request this reply answers (filtered out of what the listener hears).
  ownCommand?: string,
) {
  let buf = "";
  let queue = Promise.resolve();
  let spokeAny = false;
  let stopped = false;
  // ONE listener for the whole reply. A new recogniser per sentence spent most of each short
  // sentence starting up and dropped words said across sentence boundaries, so talking over
  // Veda often did nothing and she kept speaking.
  let spokenSoFar = "";
  let bargeCtrl: AbortController | null = null;
  let interruptHandled = false;
  // Set once the user starts talking over her: resolves after what they said has been handed on.
  let capture: Promise<void> | null = null;
  // The user's words are being captured after a cut: stopping must not drop them.
  let cutting = false;

  const startBargeListener = () => {
    if (bargeCtrl || !onInterrupt || !bargeInAllowed(signal)) return;
    const ctrl = new AbortController();
    bargeCtrl = ctrl;
    // The turn ending stops the listener, except when the user's own barge-in cancelled it: then
    // the listener must keep capturing their words (they are the next command).
    signal?.addEventListener("abort", () => { if (!cutting) ctrl.abort(); }, { once: true });
    setBargeListenerActive(true);
    ctrl.signal.addEventListener("abort", () => setBargeListenerActive(false), { once: true });
    let cut = false;
    // Assigned right below, before any speech event can call the cut handler.
    let handled: Promise<void> | null = null;
    const plan = bargeInCutPlan();
    const heardPromise = listenForBargeIn(() => spokenSoFar || lastSpokenForEcho(), ctrl.signal, () => {
      // Words that are not her own: she stops talking now (no network wait).
      cut = true;
      cutting = true;
      stopped = true;
      capture = handled;
      cancelSpeech({ bargeIn: true });
      if (plan.cancelRequestNow) { try { onCut?.(); } catch { /* ignore */ } }
    }, {
      // Before she has said anything (still working on it), "okay" / "hmm" does not stop the request.
      accept: (words) => Boolean(spokenSoFar) || worthInterruptingThinking(words),
      ownCommand,
    });
    handled = heardPromise.then(async (heard) => {
      // Listener done (interrupt captured or reply over): let the normal listener have the mic.
      setBargeListenerActive(false);
      // Not signal.aborted: the barge-in itself cancels the turn, and its words must still go on.
      if (bargeInDelivery({ cut, heard, alreadyHandled: interruptHandled }) === "ignore") { cutting = false; return; }
      interruptHandled = true;
      const result = await interpretBargeIn(heard.trim());
      onInterrupt(result.stop ? "stop" : result.answer || "");
    });
  };
  const stopBargeListener = () => {
    try { bargeCtrl?.abort(); } catch { /* ignore */ }
  };

  const enqueue = (sentence: string) => {
    const clean = humanizeForSpeech(sentence);
    if (!clean || stopped || signal?.aborted) return;
    spokeAny = true;
    spokenSoFar = `${spokenSoFar} ${clean}`.trim().slice(-2000);
    startBargeListener();
    queue = queue.then(async () => {
      if (stopped || signal?.aborted) return;
      await speak(clean, signal);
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
    // Called from the interrupt handler too: the listener has already captured what they said.
    if (!interruptHandled && !cutting) stopBargeListener();
    cancelSpeech();
  };
  /** The user cut in: wait until their words are handed on (bounded), instead of dropping them. */
  const waitForInterrupt = async (): Promise<boolean> => {
    if (!capture) return false;
    await Promise.race([capture, new Promise<void>((r) => setTimeout(r, ENDPOINT_CUT_OFF_MS + 8000))]);
    return true;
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
      // They talked over her: the reply is over only once their words are handed on. The listener
      // waits for them to finish their sentence, so without this the caller read the interrupt
      // before it existed and their words were lost (voice conversation went deaf after replies).
      if (capture) {
        await Promise.race([capture, new Promise<void>((r) => setTimeout(r, ENDPOINT_CUT_OFF_MS + 8000))]);
      }
    } finally {
      _activeSentenceSpeakers.delete(handle);
      // Reply finished: hand the mic back to the normal listener (unless an interrupt is being captured).
      if (!stopped) stopBargeListener();
    }
    return spokeAny;
  };

  // listenNow: open the barge-in listener while she is still working on the request.
  return { push, flush, stop, waitForInterrupt, listenNow: startBargeListener, get spokeAny() { return spokeAny; }, get interrupting() { return cutting; } };
}

/** Her last spoken line, for telling her own voice apart from the user's while she is between sentences. */
function lastSpokenForEcho(): string {
  return _lastTtsSpokenText || getLastSpokenText() || "";
}

/** "voice" while a spoken turn is being sent; else "text". */
let _turnInputMode: "voice" | "text" = "text";

/** Set when the user cut her off; the next request tells the server so (veda interrupted marker). */
let _previousInterrupted = false;
function notePreviousInterrupted(): void { _previousInterrupted = true; }
function takePreviousInterrupted(): boolean {
  const v = _previousInterrupted;
  _previousInterrupted = false;
  return v;
}

function cancelSpeech(opts?: { bargeIn?: boolean; abortStt?: boolean }) {
  const wasSpeaking = _isSpeakingTts || isSpeakingNow();
  if (opts?.bargeIn) {
    _activeTtsTurnId += 1; // invalidate in-flight speak() finally tails
    recordVoiceMetric({ kind: "barge_in_stop", detail: "cancelSpeech" });
  }
  runtimeCancelSpeak(opts?.bargeIn ? "barge_in" : "cancelSpeech");
  _isSpeakingTts = false;
  if (wasSpeaking) _ttsFinishedTimestamp = Date.now();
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

/** Tidy the transcript (spacing, words heard twice). The words are left as heard: the model
 *  works out mishearings ("cotations", "pairol") from the screen and the conversation. */
function normalizeVoiceTranscript(raw: string): string {
  // Addresses first: spelled letters ("p r e e m") must not be collapsed as repeated words.
  return collapseRepeatedWords(writeSpokenEmails(fixCommonSlips(String(raw || "").replace(/\s+/g, " ").trim())));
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
    alts.push({ text, conf, score });
  }
  if (!alts.length) return { text: "", conf: 0 };
  alts.sort((a, b) => b.score - a.score || b.conf - a.conf);
  return { text: alts[0].text, conf: alts[0].conf };
}

// Only clear stop intents — do NOT match "thank you" / "done" / "close" (causes false auto-stop)
function isStopCommand(text: string) {
  return matchVoiceControl(text, ["stop"]) === "stop";
}

function isPauseCommand(text: string) {
  return matchVoiceControl(text, ["pause"]) === "pause";
}

function isShutdownCommand(text: string): boolean {
  return matchVoiceControl(text, ["shutdown"]) === "shutdown";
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
  const shortCommand = isShutdownCommand(t) || isStopCommand(t) || isPauseCommand(t) || matchVoiceControl(t, ["interrupt"]) === "interrupt";
  if (shortCommand) return (" " + r + " ").includes(" " + t + " ") ? "" : t;
  if ((" " + r + " ").includes(" " + t + " ")) return "";
  const spokenWords = new Set(r.split(/\s+/).filter(Boolean));
  const heardWords = t.split(/\s+/).filter(Boolean);
  const words = [...heardWords];
  while (words.length && spokenWords.has(words[0])) words.shift();
  // Commands often repeat the account or record name just spoken by Veda.
  if (words.length >= 2 && /^(?:add|create|open|expand|collapse|pick|choose|select|click|press|tap|show|new|make|record|edit|change|update|rename|search|find|go|close|delete|remove|print|download|email|send|submit)$/.test(words[0])) {
    return words.join(" ");
  }
  if (longestSharedRun(t, r) >= Math.max(2, Math.ceil(heardWords.length * 0.6))) return "";
  const fresh = words.filter(w => !spokenWords.has(w) && ![...spokenWords].some(sw => sw.length >= 3 && sw.includes(w)));
  if (!fresh.length) return "";
  // One word only counts when it is a real short reply. A single odd word is usually Veda's own
  // voice misheard ("Madhu" → "Matthew") and must never cut her off.
  if (fresh.length === 1) {
    if (/^(?:yes|yeah|yep|no|nope|ok|okay|stop|wait|cancel|next|skip|save|hello|veda|sorry|pause|quiet|enough|hold|thanks)$/.test(canonicalAssistantText(fresh[0]))
      && words.length <= 2) return words.join(" ");
    return "";
  }
  if (fresh.length >= 2 && fresh.length / Math.max(words.length, 1) >= 0.4) return words.join(" ");
  return "";
}

/** Pause every way she may be talking (runtime audio, this panel's audio, device voice). */
function holdAllSpeech(): boolean {
  let held = holdSpeakForBargeIn();
  try { if (_gatewayAudioEl && !_gatewayAudioEl.paused) { _gatewayAudioEl.pause(); held = true; } } catch { /* ignore */ }
  return held;
}
function resumeAllSpeech(): void {
  resumeHeldSpeak();
  try { if (_gatewayAudioEl?.paused && _gatewayAudioEl.src) void _gatewayAudioEl.play().catch(() => { /* ignore */ }); } catch { /* ignore */ }
}

/**
 * Speech energy on the (echo-cancelled) mic while she talks: pause her within a frame.
 * Returns a stop function. Does nothing where Web Audio or the mic stream is unavailable
 * (speech-to-text still cuts her off then, a little later).
 */
/** What the energy meter saw: is it running, and when did it last hear sustained speech. */
type BargeInMeter = { active: boolean; lastOnsetAt: number };

function watchBargeInEnergy(gate: BargeInGate, signal: AbortSignal, onHold: () => void, onResume: () => void, meter?: BargeInMeter): () => void {
  let stopped = false;
  let raf = 0;
  let ctx: AudioContext | null = null;
  let acquired = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (raf) cancelAnimationFrame(raf);
    try { void ctx?.close(); } catch { /* ignore */ }
    if (acquired) releaseSharedMic();
  };
  const run = (stream: MediaStream) => {
    if (stopped || signal.aborted) { stop(); return; }
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.2;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const startedAt = Date.now();
      let vad = newBargeInVadState();
      if (meter) meter.active = true;
      const tick = () => {
        if (stopped || signal.aborted) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
        const now = Date.now();
        const r = evaluateBargeInFrame(vad, Math.sqrt(sum / data.length), now, startedAt);
        vad = r.state;
        if (r.onset && meter) meter.lastOnsetAt = now;
        if (r.onset && gate.onset(now, isSpeakingNow() || _isSpeakingTts) === "hold") onHold();
        if (gate.tick(now) === "resume") onResume();
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    } catch { /* no Web Audio: STT path only */ }
  };
  const shared = getSharedMicStream();
  if (shared) run(shared);
  else if (typeof navigator !== "undefined" && "mediaDevices" in navigator && typeof navigator.mediaDevices?.getUserMedia === "function") {
    void acquireSharedMic().then((s) => { acquired = true; run(s); }).catch(() => { /* STT path only */ });
  }
  return stop;
}

/**
 * Listen while Veda speaks (or works on a request). Speech energy pauses her at once; she stops
 * for good when speech-to-text hears words that are not her own; otherwise she resumes.
 * accept: extra filter for the words (e.g. "okay" while she is thinking does not stop the request).
 */
function listenForBargeIn(
  spokenText: string | (() => string),
  signal: AbortSignal,
  onCut: () => void,
  opts?: {
    accept?: (words: string) => boolean;
    // The request the user just sent: the listener that opens while she works re-hears its end.
    ownCommand?: string;
  },
): Promise<string> {
  const spokenNow = () => (typeof spokenText === "function" ? spokenText() : spokenText);
  return new Promise(resolve => {
    const gate = new BargeInGate();
    const listenStartedAt = Date.now();
    const meter: BargeInMeter = { active: false, lastOnsetAt: 0 };
    const stopEnergy = watchBargeInEnergy(gate, signal,
      () => { if (holdAllSpeech()) logEchoDebug("barge-in hold", {}); },
      () => { logEchoDebug("barge-in resume (not the user)", {}); resumeAllSpeech(); },
      meter);
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    let rec: any = null;
    let heard = "";
    let cutFired = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let maxWait: ReturnType<typeof setTimeout> | undefined;
    let startTimer: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    let lastWordsAt = 0;
    // The user may still be talking: wait for their pause, not the first word.
    // Adaptive: a finished-sounding sentence ends sooner than one that trails off ("open the").
    const pauseMs = () => adaptiveEndpointMs(heard);
    const maxCheck = () => {
      if (heard && Date.now() - lastWordsAt < pauseMs()) maxWait = setTimeout(maxCheck, pauseMs());
      else finish();
    };
    const fireCut = (reason: string) => {
      if (cutFired || signal.aborted) return;
      cutFired = true;
      gate.words();
      logEchoDebug("barge-in cut", { reason });
      onCut();
      if (!maxWait) maxWait = setTimeout(maxCheck, Math.max(2500, pauseMs() * 2));
    };
    const release = () => {
      clearTimeout(startTimer); clearTimeout(settle); clearTimeout(maxWait);
      // Paused on a sound that never became words: carry on speaking.
      if (gate.isHeld && !cutFired && !signal.aborted) resumeAllSpeech();
      stopEnergy();
      if (rec && _activeSpeechRec === rec) killSpeechMic();
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      signal.removeEventListener("abort", finish);
      release();
      resolve(heard);
    };
    if (!SR || signal.aborted) { stopEnergy(); return finish(); }
    signal.addEventListener("abort", finish, { once: true });

    const start = () => {
      if (signal.aborted || finished) return;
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
        const raw = normalizeVoiceTranscript(text);
        // Her own reply coming back through the speaker is never an interruption.
        if (isLikelyEcho(raw, spokenNow())) return;
        // Any line she said in the last seconds (a notice, the previous reply) coming back.
        if (isRepeatOfRecentSpeech(raw) || isPieceOfRecentSpeech(raw)) return;
        // The end of their own request, heard again by a listener that just opened.
        if (!heard && opts?.ownCommand && repeatsOwnCommand(raw, opts.ownCommand)) return;
        const words = bargeInWords(raw, spokenNow());
        if (!words) return;
        // Words alone never cut her off: the mic must have heard someone talk (250 ms of speech
        // energy since the listener opened). Otherwise it is her voice, a speaker click, or noise.
        if (!heard && !sttCutAllowed({ energyActive: meter.active, lastOnsetAt: meter.lastOnsetAt, now: Date.now(), startedAt: listenStartedAt })) {
          logEchoDebug("barge-in words ignored: no sustained speech", { words });
          return;
        }
        if (!heard && opts?.accept && !opts.accept(words)) return;
        if (heard === words && !final) return;
        // Words that are not her own: stop her now.
        if (!heard) {
          logEchoDebug("barge-in", { words });
          fireCut("stt");
        }
        heard = words;
        lastWordsAt = Date.now();
        clearTimeout(settle);
        // Stop/pause act at once; anything else waits for the user's own pause.
        settle = setTimeout(finish, isPauseCommand(words) || isStopCommand(words) ? 150 : adaptiveEndpointMs(words));
      };
      rec.onerror = (event: { error?: string }) => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") finish();
      };
      rec.onend = () => {
        if (_activeSpeechRec === rec) _activeSpeechRec = null;
        if (heard) finish();
        else if (!signal.aborted && !finished) startTimer = setTimeout(start, 40);
      };
      try { rec.start(); } catch {
        if (_activeSpeechRec === rec) _activeSpeechRec = null;
        startTimer = setTimeout(start, 80);
      }
    };
    start();
  });
}

/**
 * Speak, and let the user interrupt (barge in). The mic listens during playback but drops
 * anything that matches what Veda is saying.
 * Disable with localStorage vedaBargeIn=0.
 */
/** May the user talk over Veda right now? (company "Allow interruptions", browser support, opt-out). */
function bargeInAllowed(signal?: AbortSignal): boolean {
  if (typeof window === "undefined" || signal?.aborted) return false;
  if (window.localStorage?.getItem("vedaBargeIn") === "0") return false;
  return getAssistantIdentity().allowInterruptions
    && Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

/** What the user said over Veda: end the conversation, just hush, or a new command. */
async function interpretBargeIn(heard: string): Promise<{ interrupted: true; stop?: boolean; answer?: string }> {
  if (isShutdownCommand(heard)) {
    logVoiceControl("shutdown", heard);
    window.dispatchEvent(new Event("veda:shutdown"));
    return { interrupted: true, stop: true };
  }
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
  return { interrupted: true, answer: heard };
}

async function speakAndMaybeCapture(
  text: string,
  opts?: { signal?: AbortSignal; captureAnswer?: boolean; fast?: boolean; force?: boolean },
): Promise<{ interrupted: boolean; stop?: boolean; answer?: string }> {
  const canBarge = Boolean(opts?.captureAnswer) && bargeInAllowed(opts?.signal);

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
  }, 40);

  let heard = "";
  try {
    await speak(text, ttsCtrl.signal, "other", { force: opts?.force });
    if (cut) heard = (await bargePromise).trim();
    else bargeCtrl.abort();
  } finally {
    clearTimeout(graceTimer);
    bargeCtrl.abort();
    opts?.signal?.removeEventListener("abort", onParentAbort);
  }
  if (!cut || opts?.signal?.aborted) return { interrupted: cut };
  return interpretBargeIn(heard);
}


const AI_UNREACHABLE = "I can't reach the AI right now.";




/** The record the panel has in focus, sent with each chat turn (the server re-verifies it). */
let _focusRecordForServer: () => { entity: string; id: number; name: string } | null = () => null;


// ── SSE stream ────────────────────────────────────────────────────────────────
/** UI events after which the screen may look different: the server is told what it now shows. */
/** Longest wait for a newly opened page to finish loading its data before it is reported. */
const POST_NAV_SETTLE_MS = 2000;

const SCREEN_CHANGING_EVENTS = new Set([
  "navigate", "open_form", "open_directory_form", "go_back", "close_dialog", "cancel_form",
  "ui_click", "fill_form", "form_action", "open_record", "page_action",
]);

/** Labels of the enabled buttons in the open dialog, else the page (not the Veda panel). */
function visibleButtonLabels(): string[] {
  if (typeof document === "undefined") return [];
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]'));
  const root = dialogs[dialogs.length - 1] || document.querySelector("main") || document.body;
  const seen = new Set<string>();
  for (const b of Array.from(root.querySelectorAll<HTMLElement>('button, [role="button"], a[role="tab"], [role="tab"]'))) {
    if ((b as HTMLButtonElement).disabled || b.closest("[data-veda-panel]")) continue;
    if (!b.offsetParent && b.getClientRects().length === 0) continue;
    const label = (b.getAttribute("aria-label") || b.innerText || "").replace(/\s+/g, " ").trim();
    if (label && label.length <= 40) seen.add(label);
    if (seen.size >= 30) break;
  }
  return [...seen];
}

/**
 * The tabs the user can see ("Email", "AI Assistant" on Settings), sent with every message: "open AI
 * Assistant" there means that tab, and the server can switch to it at once.
 */
function visibleTabLabels(): string[] {
  if (typeof document === "undefined") return [];
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]'));
  const root = dialogs[dialogs.length - 1] || document.querySelector("main") || document.body;
  const seen = new Set<string>();
  for (const t of Array.from(root.querySelectorAll<HTMLElement>('[role="tab"]'))) {
    if (t.closest("[data-veda-panel]") || t.getAttribute("aria-disabled") === "true") continue;
    if (!t.offsetParent && t.getClientRects().length === 0) continue;
    const label = (t.getAttribute("aria-label") || t.innerText || "").replace(/\s+/g, " ").trim();
    if (label && label.length <= 40) seen.add(label);
    if (seen.size >= 30) break;
  }
  return [...seen];
}

/** Toasts on screen now (Radix or Sonner), never Veda's own panel. */
function visibleToasts(): Array<{ text: string; error?: boolean }> {
  if (typeof document === "undefined") return [];
  return Array.from(document.querySelectorAll<HTMLElement>('[data-sonner-toast], li[role="status"][data-state="open"], [data-radix-toast-viewport] li[data-state="open"]'))
    .filter((el) => !el.closest("[data-veda-panel]"))
    .map((el) => ({
      text: String(el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 160),
      error: el.getAttribute("data-type") === "error" || /\bdestructive\b/.test(el.className || ""),
    }))
    .filter((t, i, all) => t.text && all.findIndex((x) => x.text === t.text) === i);
}

/**
 * After Save is clicked: watch until the save shows its result (form closed, moved off the create
 * screen, a success or error message) or SAVE_CHECK_MAX_MS passes. A form still open is reported
 * as NOT saved, with what blocks it (errors shown, required fields still empty).
 */
async function waitForSaveResult(before: { path: string; dialog: string | null; formOpen: boolean }) {
  const end = Date.now() + SAVE_CHECK_MAX_MS;
  const seen = new Map<string, { text: string; error?: boolean }>();
  let after = describeScreen();
  for (;;) {
    await new Promise((r) => setTimeout(r, 250));
    after = describeScreen();
    for (const t of visibleToasts()) seen.set(t.text, t);
    const quick = judgeSave({ before, after, toasts: [...seen.values()], fieldErrors: after.fieldErrors });
    if (quick.saved || quick.blockers?.length || Date.now() >= end) break;
  }
  const emptyRequired = after.formOpen
    ? scanVisibleFormFields().filter((f) => f.required && !String(f.value ?? "").trim()).map((f) => f.label || f.name).slice(0, 12)
    : [];
  return judgeSave({ before, after, toasts: [...seen.values()], fieldErrors: after.fieldErrors, emptyRequired });
}

function reportScreenAfter(eventType: string, action?: string) {
  const startedAt = Date.now();
  // Save: look before the click lands, then wait for the result (not just a settled screen).
  const saving = eventType === "form_action" && action === "save";
  const before = saving ? describeScreen() : null;
  const saveCheckP = before ? waitForSaveResult(before).catch(() => null) : Promise.resolve(null);
  // A fill opens dropdowns one by one: report the screen once it has finished, with what did not take.
  const filling = eventType === "fill_form" ? waitForVedaFormFill() : Promise.resolve();
  // A page change loads its data after the heading shows: give it up to POST_NAV_SETTLE_MS.
  const maxMs = eventType === "navigate" || eventType === "go_back" || eventType === "open_record" ? POST_NAV_SETTLE_MS : 1800;
  const send = (screen: Awaited<ReturnType<typeof settledScreen>>, saveCheck: Awaited<typeof saveCheckP>) => {
    const fillProblems = eventType === "fill_form" ? recentFillProblems(startedAt) : [];
    // The fields (with their current values and choices) and buttons the user can see: the model
    // reads these to decide its next step instead of code guessing it.
    const fields = scanVisibleFormFields().map((f) => ({
      key: f.name, label: f.label, type: f.type, value: f.value ?? "",
      ...(f.options?.length ? { options: f.options } : {}),
      ...(f.required ? { required: true } : {}),
    }));
    // A list page's table (headings and rows), so "open Employers and read it" works in one request.
    const table = collectVisibleScreenContext(window.location.pathname);
    postVedaUiAck({
      action: "screen", ok: true, after: eventType, at: Date.now(),
      screen: {
        ...screen,
        ...(fields.length ? { fields } : {}),
        ...(table?.visibleRows?.length ? { table: { columns: table.columns || [], rows: table.visibleRows.slice(0, 30) } } : {}),
        buttons: visibleButtonLabels(),
        ...(fillProblems.length ? { fillProblems } : {}),
        ...(saveCheck ? { saveCheck } : {}),
      },
    });
  };
  void filling.then(() => saveCheckP).then(async (saveCheck) => {
    const screen = await settledScreen(maxMs);
    send(screen, saveCheck);
    // Still loading at the limit: report again once it has finished, so the server's second look
    // (getScreenState) reads the numbers instead of the empty cards.
    if (screen.loading) send(await settledScreen(POST_NAV_SETTLE_MS), saveCheck);
  }).catch(() => { /* non-fatal: the server then says the screen was not confirmed */ });
}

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

/**
 * A step she has finished while she is still writing her reply ("Opened Organizations & Sites"):
 * shown in place of "Thinking…" so the page and the chat agree. For a page, its heading once it
 * has rendered.
 */
function announceStepDone(text: string | null, path?: string): void {
  const send = (t: string) => window.dispatchEvent(new CustomEvent("veda:step-done", { detail: { text: t } }));
  if (text) { send(text); return; }
  void (async () => {
    if (path) await waitForClientPath(path);
    const screen = await settledScreen(1200, 200);
    send(screen.title ? `Opened ${screen.title}` : "Opened the page");
  })();
}

const _processedSseTurnIds = new Set<string>();

/** No data from the server for this long: the turn ends with a message instead of hanging. */
const STREAM_IDLE_MS = 200_000;

async function streamChat(
  messages: { role: string; content: string }[],
  memory: string[],
  onText: (c: string) => void,
  onTool: (n: string, label?: string) => void,
  onNav: (path: string, prefill: any, reason: string, key?: string) => void,
  signal: AbortSignal,
  onFill?: (fields: Record<string, any>) => void,
  onFormAction?: (action: "save" | "preview" | "download") => void,
  onDocumentUpdated?: (payload: { docType: string; id: number; fields?: Record<string, any>; document?: any }) => void,
  onEmail?: (docType: string, id: number, recipients: string[], docNumber?: string) => void,
  currentPath?: string,
  selectedCompanyId?: number | null,
  onUiEvent?: (ev: { type: string; direction?: string; target?: string; path?: string; entity?: string; label?: string }) => void,
  onRecordEvent?: (ev: { type: string; entity?: string; matches?: any[]; record?: any; id?: number; mode?: VedaRecordMode; name?: string; path?: string; label?: string }) => void,
  onOrchEvent?: (ev: { type: string; [k: string]: unknown }) => void,
): Promise<"superseded" | void> {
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
      // What this page offers (Import / Export / Print / Email), so "import" acts on this page.
      pageActions: typeof document !== "undefined" ? visiblePageActions() : [],
      // Sections the page adds rows to (Create Payroll "Earnings"), and a dropdown open now.
      pageSections: typeof document !== "undefined" ? visibleSections() : [],
      openMenu: typeof document !== "undefined" ? openMenu() : null,
      agentSessionId, requestId,
      // The user cut off her last reply: she answers the new message directly.
      previousInterrupted: takePreviousInterrupted(),
      inputMode: _turnInputMode,
      pageCatalog: pageCatalogForServer(),
      // Tabs and buttons on screen now, so a name on screen is read as that control.
      screenControls: { tabs: visibleTabLabels(), buttons: visibleButtonLabels() },
      focusRecord: _focusRecordForServer(),
    }),
    signal,
  });
  if (!r.ok) { await r.json().catch(() => ({})); throw new Error("SOFT_RECOVER"); }
  const reader = r.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  // A form the assistant submitted is saved by the page; refetch once the turn is over.
  let submittedForm = false;
  const refreshIfSubmitted = () => {
    if (submittedForm) window.dispatchEvent(new CustomEvent("veda:data-changed", { detail: { tool: "submitCurrentForm" } }));
  };
  // Never wait forever (server stuck, connection half-open): after STREAM_IDLE_MS with no real
  // event (the server's ": ping" keep-alives do not count) the turn ends with a clear message.
  let lastEventAt = Date.now();
  const readWithIdleLimit = () => new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
    const timer = setTimeout(() => {
      try { void reader.cancel(); } catch { /* ignore */ }
      reject(new Error("STREAM_STALLED"));
    }, Math.max(1000, STREAM_IDLE_MS - (Date.now() - lastEventAt)));
    reader.read().then((r) => { clearTimeout(timer); resolve(r); }, (e) => { clearTimeout(timer); reject(e); });
  });
  while (true) {
    const { done, value } = await readWithIdleLimit();
    if (done) { refreshIfSubmitted(); break; }
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n"); buf = lines.pop() ?? "";
    for (const line of lines) {
      // Cancelled (the user talked over her): nothing more from this turn may touch the screen.
      if (signal.aborted) { refreshIfSubmitted(); return; }
      if (!line.startsWith("data: ")) continue;
      lastEventAt = Date.now();
      try {
        const ev = JSON.parse(line.slice(6));
        const evTurnId = ev.turnId ? String(ev.turnId) : "";
        if (evTurnId && _processedSseTurnIds.has(evTurnId)) continue;
        if (ev.type === "done" || ev.type === "final") {
          const dedupKey = evTurnId || requestId;
          if (_processedSseTurnIds.size > 200) _processedSseTurnIds.clear();
          _processedSseTurnIds.add(dedupKey);
          refreshIfSubmitted();
          return;
        }
        // A newer message from this user took over on the server: this turn ends with no reply.
        if (ev.type === "superseded") { refreshIfSubmitted(); return "superseded"; }
        // The same words were just sent from this session: the first request answers this.
        if (ev.type === "duplicate") { refreshIfSubmitted(); return "superseded"; }
        if (ev.type === "text" && ev.content) onText(ev.content);
        if (ev.type === "tool_call" && ev.name) {
          onTool(ev.name, typeof ev.label === "string" ? ev.label : undefined);
          if (ev.name === "submitCurrentForm") submittedForm = true;
          // Organizations & Sites page refreshes its lists (it listens for this).
          if (ev.name === "updateOrganization" || ev.name === "updateSite" || ev.name === "updateSiteLevel") {
            window.dispatchEvent(new CustomEvent("veda:organizations-changed"));
          }
        }
        // The assistant saved, created or deleted something: pages refetch what they show.
        if (ev.type === "data_changed") window.dispatchEvent(new CustomEvent("veda:data-changed", { detail: { tool: ev.tool } }));
        if (ev.type === "plan" || ev.type === "progress" || ev.type === "verify") onOrchEvent?.(ev);
        if (ev.type === "navigate") {
          onNav(ev.path, ev.prefill, ev.reason || "", ev.key || undefined);
          postVedaUiAck({ action: "navigate", path: ev.path, ok: true, at: Date.now() });
          announceStepDone(null, String(ev.path || ""));
        }
        if (ev.type === "open_form") announceStepDone(ev.label ? `Opened ${ev.label}` : null, ev.path ? String(ev.path) : undefined);
        if (ev.type === "open_record") announceStepDone(ev.name ? `Opened ${ev.name}` : null, ev.path ? String(ev.path) : undefined);
        if (ev.type === "go_back") announceStepDone(null);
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
        if (ev.type === "save_access") {
          window.dispatchEvent(new CustomEvent("veda:save-access", { detail: { allow: Boolean(ev.allow) } }));
        }
        if (ev.type === "page_action" && ev.action) {
          // The page's own Export / Import / Print button; the server waits for what really happened.
          void runPageAction(ev.action as PageActionKind, (ev.format || undefined) as PageActionFormat | undefined, ev.source === "sample" ? "sample" : undefined, ev.label ? String(ev.label) : undefined)
            .then((r) => postVedaUiAck({ action: "page_action", ok: r.ok, detail: r, at: Date.now() }))
            .catch(() => postVedaUiAck({ action: "page_action", ok: false, detail: { clicked: [], note: "The page action failed in the browser." }, at: Date.now() }));
        }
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
        // After acting on the screen, report what it really shows (any page, any form).
        if (SCREEN_CHANGING_EVENTS.has(ev.type)) reportScreenAfter(ev.type, ev.action ? String(ev.action) : undefined);
        if (ev.type === "error") throw new Error("SOFT_RECOVER");
      } catch (e: any) { if (e.message && !e.message.includes("JSON")) throw e; }
    }
  }
}

// ── MediaRecorder voice hook ───────────────────────────────────────────────────
async function transcribe(
  blob: Blob,
  signal?: AbortSignal,
  clip?: { durationMs?: number; heardSpeech?: boolean },
): Promise<string> {
  // Empty, ultra-short or silent recordings never go to Whisper (they only take a GPU turn).
  const decision = sttUploadDecision({ bytes: blob.size, ...clip });
  if (!decision.send) {
    voiceTimelineMark("stt_skipped", { reason: decision.reason, bytes: blob.size, ms: clip?.durationMs ?? null });
    return "";
  }
  const t0 = Date.now();
  recordVoiceMetric({ kind: "stt_start" });
  const ab = await blob.arrayBuffer();
  if (signal?.aborted) return "";
  const bytes = new Uint8Array(ab);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const body = JSON.stringify({ audio: btoa(bin) });
  // Each attempt has its own timeout; a busy or restarting STT server gets exactly one retry.
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    _sttAbort = ctrl;
    const onParentAbort = () => ctrl.abort();
    signal?.addEventListener("abort", onParentAbort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, STT_TIMEOUT_MS);
    try {
      const r = await fetch(`${BASE}/api/agent/transcribe`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        credentials: "include", body, signal: ctrl.signal,
      });
      const data = await r.json().catch(() => ({} as { text?: string; error?: string }));
      if (r.ok) {
        recordVoiceMetric({ kind: "stt_end", ms: Date.now() - t0 });
        return data.text || "";
      }
      if (attempt === 0 && sttRetryable({ status: r.status })) {
        voiceTimelineMark("stt_retry", { status: r.status });
        await new Promise((res) => setTimeout(res, 400));
        continue;
      }
      throw new Error("SOFT_RECOVER");
    } catch (err) {
      if (signal?.aborted) return "";
      const network = err instanceof TypeError;
      if (attempt === 0 && (timedOut || network)) {
        voiceTimelineMark("stt_retry", { timedOut, network });
        continue;
      }
      if (timedOut) throw new Error("SOFT_RECOVER");
      throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onParentAbort);
      if (_sttAbort === ctrl) _sttAbort = null;
    }
  }
  return "";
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
  // No live words to judge by: wait the longer adaptive pause so a sentence is not cut off.
  const silenceMs = opts?.silenceMs ?? ENDPOINT_CUT_OFF_MS;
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
    // What the speech detector saw, so silent or ultra-short clips are not sent to Whisper.
    let heardSpeech: boolean | undefined;
    let recordStartedAt = 0;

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
          onSpeech: () => { heardSpeech = true; onInterim("Listening…"); },
          onSilenceEnd: () => finish(),
        });
        vadStop = () => monitor.stop();
        if (heardSpeech === undefined) heardSpeech = false;
        // Hard cap if user never speaks
        setTimeout(() => { if (!finished) finish(); }, Math.min(8000, cfg.maxMs));
      } catch {
        setTimeout(finish, 5000);
      }

      maxTimer = setTimeout(finish, 12_000);
      recordStartedAt = Date.now();
      mr!.start(250);
    });

    abortFallback = undefined;
    if (discarded || signal?.aborted || blob.size < 600) {
      console.warn("[VEDA-DEBUG][STT] Whisper fallback aborted or audio too short:", { aborted: signal?.aborted, bytes: blob.size });
      return "";
    }
    onInterim("Transcribing…");
    const text = await transcribe(blob, signal, { durationMs: recordStartedAt ? Date.now() - recordStartedAt : undefined, heardSpeech });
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
    // Submit after the user's pause, adapted to what they said: ~0.9 s when it sounds complete,
    // ~1.3 s when it trails off ("open the", "send to"). A "final" browser result is only a breath.
    const silenceFor = (text: string) => opts?.silenceMs ?? adaptiveEndpointMs(text);
    const wakeOnlyMs = 700;
    let lastHeardAt = 0;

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
      const cleaned = String(text || "").trim();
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
          lastHeardAt = Date.now();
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
              if (isStopCommand(finalText) || isPauseCommand(finalText) || isShutdownCommand(finalText)) {
                done(finalText);
                return;
              }
              const isWakeOnly = isWakeOnlyUtterance(finalText.trim());
              scheduleSilenceSubmit(latestText, isWakeOnly ? wakeOnlyMs : silenceFor(latestText));
            } else {
              if (isKnownVedaEcho(t)) continue;
              interimText = t;
              latestText = (finalText ? `${finalText} ${t}` : t).trim();
              onInterim(latestText);
              if (isStopCommand(t) || isPauseCommand(t) || isShutdownCommand(t)) {
                done(normalizeVoiceTranscript(t));
                return;
              }
              const isWakeOnly = isWakeOnlyUtterance(latestText.trim());
              scheduleSilenceSubmit(latestText, isWakeOnly ? wakeOnlyMs : silenceFor(latestText));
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

    // Never cut someone off mid-sentence: past 10s, keep listening while words still arrive.
    const maxCheck = () => {
      if (latestText && Date.now() - lastHeardAt < ENDPOINT_CUT_OFF_MS) { maxTimer = setTimeout(maxCheck, ENDPOINT_CUT_OFF_MS); return; }
      done(latestText ? normalizeVoiceTranscript(latestText) : "");
    };
    maxTimer = setTimeout(maxCheck, 10_000);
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
  // Latest messages for voice callbacks ("repeat that" reads the last reply only when asked).
  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;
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
  // What she has already done in this turn ("Opened Payroll"), shown instead of "Thinking…".
  const [stepDone, setStepDone] = useState<string | null>(null);
  // "Don't ask me, just save": the server holds it; the panel shows it with a way to turn it off.
  const [saveWithoutAsking, setSaveWithoutAsking] = useState(false);
  useEffect(() => {
    const onAccess = (e: Event) => setSaveWithoutAsking(Boolean((e as CustomEvent).detail?.allow));
    window.addEventListener("veda:save-access", onAccess);
    void fetch(`${BASE}/api/agent/save-access`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) setSaveWithoutAsking(Boolean(d.saveWithoutAsking)); })
      .catch(() => undefined);
    return () => window.removeEventListener("veda:save-access", onAccess);
  }, []);
  const askBeforeSavingAgain = useCallback(() => {
    setSaveWithoutAsking(false);
    void fetch(`${BASE}/api/agent/save-access`, {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ allow: false }),
    }).catch(() => undefined);
  }, []);
  const [transcribing, setTranscribing] = useState(false);
  const [micError, setMicError] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  // Always-on hands-free: wake word "Veda" works without opening the chat panel.
  // Chat panel opens ONLY when the user clicks the Veda icon.
  const [handsFree, setHandsFree] = useState(true);
  const shutdownRef = useRef(false);
  // Ambient conversation state machine
  const [convState, setConvState] = useState<ConvState>("idle");
  const convStateRef = useRef<ConvState>("idle");
  convStateRef.current = convState;
  const replyPending = thinking || convState === "processing";
  useEffect(() => {
    const onStep = (e: Event) => setStepDone(String((e as CustomEvent).detail?.text || "") || null);
    window.addEventListener("veda:step-done", onStep);
    return () => window.removeEventListener("veda:step-done", onStep);
  }, []);
  // A new turn starts clean; a finished one leaves nothing behind.
  useEffect(() => { if (!replyPending) setStepDone(null); }, [replyPending]);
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
  /** When the running turn started (a hung one is noticed when her name is called). */
  const inFlightSinceRef = useRef(0);
  // Watchdog: the working bubble ("✓ Opened …" + spinner, or "Thinking…") with no turn in flight and
  // nothing playing settles within 3 s, whatever left it on.
  useEffect(() => {
    if (convState !== "processing" || thinking) return;
    const timer = window.setTimeout(() => {
      const settled = settledConvState({
        convState: convStateRef.current, turnBusy: inFlightRef.current,
        speaking: isSpeakingRef.current || _isSpeakingTts, convActive: convActiveRef.current,
      });
      if (settled) {
        voiceTimelineMark("status_settled", { to: settled });
        setConvState(settled);
      }
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [convState, thinking]);
  /** Which conversation loop is current: an older loop's cleanup must not end a newer one. */
  const loopGenRef = useRef(0);
  /** Last time the conversation loop moved (started, listened, finished a turn). */
  const loopProgressAtRef = useRef(0);
  /** runTurn (defined further down), so the voice loop can hand a turn to the agent engine. */
  const runTurnRef = useRef<((text: string, fromVoice?: boolean) => Promise<void>) | null>(null);
  const isSpeakingRef = useRef(false);
  const [vedaTalking, setVedaTalking] = useState(false);
  useEffect(() => subscribeSpeaking(setVedaTalking), []);
  // "Speaking…" shows for any of these; the safety net below watches all of them.
  const speakingShown = convState === "speaking" || vedaTalking;
  // "Speaking…" safety net: it never stays up without sound. Nothing playing for 1.5 s → back to
  // Listening (or idle). Still "playing" past the line's length (a clip or device voice that
  // never reported its end) → stop it and reset.
  useEffect(() => {
    if (!speakingShown) return;
    const began = Date.now();
    let quietSince = 0;
    const reset = (why: string) => {
      voiceTimelineMark("speaking_watchdog_reset", { why });
      isSpeakingRef.current = false;
      _isSpeakingTts = false;
      // The runtime's own SPEAKING phase too: while it stays, the mic cannot restart.
      releaseSpeaking(`watchdog:${why}`);
      setVedaTalking(false);
      setConvState(convActiveRef.current ? "listening" : "idle");
      setConvText(convActiveRef.current ? "Listening…" : "");
      // Between turns, open the conversation mic again (a running turn hands it back itself).
      if (convActiveRef.current && !inFlightRef.current) enterListening(true);
    };
    const timer = window.setInterval(() => {
      const now = Date.now();
      const playing = isSpeakingNow() || _isSpeakingTts || isSpeakingRef.current
        || Boolean(window.speechSynthesis?.speaking);
      if (playing) quietSince = 0;
      else if (!quietSince) quietSince = now;
      if (quietSince && now - quietSince >= 1500 && now - began >= 1500) {
        reset("nothing_playing");
        return;
      }
      const lineStarted = Math.max(began, _lastTtsSpokenAt || 0);
      if (playing && now - lineStarted > speakingWatchdogMs(_lastTtsSpokenText) + ECHO_TAIL_MS_SHARED) {
        runtimeCancelSpeak("speaking_watchdog");
        try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
        reset("over_time");
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [speakingShown]);
  /** She has stopped talking (finished, failed or cancelled): drop "Speaking…" and reopen the mic. */
  const releaseSpeakingUi = useCallback((why: string) => {
    if (isSpeakingNow() || isSpeakingRef.current || Boolean(window.speechSynthesis?.speaking)) return;
    _isSpeakingTts = false;
    releaseSpeaking(why);
    setVedaTalking(false);
    if (convStateRef.current !== "speaking") return;
    voiceTimelineMark("speaking_ui_released", { why });
    setConvState(convActiveRef.current ? "listening" : "idle");
    setConvText(convActiveRef.current ? "Listening…" : "");
  }, []);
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
  const pendingNavGroupRef = useRef<string | null>(null);
  const [memory] = useState(() => loadMemory());
  const { selectedCompany, user, hasModuleAccess, isAdmin } = useAuth();
  // The user's own initial on their chat bubbles ("U" when the name is unknown).
  const myInitial = userInitial(user?.username);
  // Which replies have their "Completed N steps" list opened (for checking what she did).
  const [expandedSteps, setExpandedSteps] = useState<Set<string>>(() => new Set());
  const toggleSteps = useCallback((id: string) => {
    setExpandedSteps((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);
  // Veda's long-term memory: every conversation is saved and restored on reload.
  const chatHistory = useVedaHistorySync({ messages, setMessages, companyId: selectedCompany?.id, busy: thinking });
  // The auth response includes fullName, but the generated User type omits it.
  const greeting = wakeGreeting(user && "fullName" in user && typeof user.fullName === "string" ? user.fullName : null);
  const queryClient = useQueryClient();
  // After the assistant changes stored data, refetch what is on screen (no manual refresh needed).
  useEffect(() => {
    const refresh = () => { void queryClient.invalidateQueries(); };
    window.addEventListener("veda:data-changed", refresh);
    return () => window.removeEventListener("veda:data-changed", refresh);
  }, [queryClient]);
  const { toast } = useToast();

  const resolveAgentPath = useCallback(() => {
    return guidedFormPathRef.current || locationRef.current || location;
  }, [location]);


  // Fill refusals and save errors are not spoken here: they go back to the model with the screen
  // report (reportScreenAfter), and the model says what is needed in its own words.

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
    if (!(VEDA_EMAIL_DOC_TYPES as readonly string[]).includes(docType)) {
      // Never send a different kind of document than the one asked for.
      toast({ title: "Email not sent", description: `${assistantName} can't email this kind of document (${docType}).`, variant: "destructive" });
      return;
    }
    const typed = docType as VedaEmailDocType;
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
  }, [assistantName, queryClient, selectedCompany, toast]);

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

  // ── Ambient conversation loop (single mic owner via veda-voice-runtime) ──
  const runAmbientConversation = useCallback(async (greetingText: string, firstCommand?: string) => {
    if (convActiveRef.current) {
      voiceTimelineMark("ambient_skip_already_active", { firstCommand: firstCommand || null });
      return;
    }
    convActiveRef.current = true;
    const loopGen = ++loopGenRef.current;
    loopProgressAtRef.current = Date.now();
    voiceTimelineMark("ambient_start", { firstCommand: firstCommand || null, spokenGreeting: Boolean(greetingText && !firstCommand) });
    // Do NOT kill the shared runtime recognizer — keep single mic owner
    cancelSpeech();
    const ctrl = new AbortController();
    ambientAbortRef.current = ctrl;
    ambientHistoryRef.current = [];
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
      // Quiet rounds waited through without a word while her question or a form is still open.
      let quietRounds = 0;
      // "Open the." cut off before its object: held and joined with what the user says next.
      let heldFragment = "";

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
          loopProgressAtRef.current = Date.now();
          const heard = await waitForCommandOrIdle(ctrl.signal, VEDA_IDLE_MS);
          loopProgressAtRef.current = Date.now();
          if (heard === null) {
            if (ctrl.signal.aborted || !convActiveRef.current) break;
            if (heldFragment) {
              // Only part of a request came through: ask for the rest once, calmly.
              const ask = `I only caught "${heldFragment.replace(/[.,!?]+$/, "")}". What did you want?`;
              heldFragment = "";
              setMessages(p => [...p, { id: `fragment-${Date.now()}`, role: "assistant", content: ask, complete: true }]);
              setConvState("speaking");
              await speakInterruptible(ask);
              continue;
            }
            // A question she asked, or a form still open: keep listening quietly; the check-in is
            // only for a finished task (it came right after "Which employee should we use?").
            const lastReply = [...messagesRef.current].reverse().find((m) => m.role === "assistant" && m.content)?.content || "";
            let formOpenNow = false;
            try { formOpenNow = describeScreen().formOpen; } catch { /* no screen */ }
            const idle = idleCheckIn({ lastAssistant: lastReply, formOpen: formOpenNow, quietRounds });
            voiceTimelineMark("idle_decision", { idle, quietRounds, formOpen: formOpenNow });
            if (idle === "keep_listening") {
              quietRounds++;
              continue;
            }
            // Still quiet: stand by without a word. She keeps listening for her name (the loop
            // ends and the wake-word listener takes over); nothing is said about shutting down.
            voiceTimelineMark("idle_standby");
            setMessages(p => [...p, {
              id: `idle-standby-${Date.now()}`, role: "assistant", complete: true,
              content: standbyMessage(),
            }]);
            break;
          }
          command = heard;
          quietRounds = 0;
        }
        if (isShutdownCommand(command)) {
          logVoiceControl("shutdown", command);
          window.dispatchEvent(new Event("veda:shutdown"));
          break;
        }
        if (isPauseCommand(command)) {
          logVoiceControl("pause", command);
          cancelSpeech();
          setConvState("listening");
          setConvText("Listening…");
          enterListening(true);
          continue;
        }
        if (ctrl.signal.aborted || !convActiveRef.current) break;

        command = normalizeVoiceTranscript(command);

        if (!command.trim() || isLikelyNoise(command)) {
          // Keep listening — ignore empty / room noise / wake-only (do NOT auto-stop)
          voiceTimelineMark("transcript_dropped", { reason: "noise", text: command.slice(0, 80) });
          continue;
        }
        // Her own words heard back ("I'm here, what should I do?") — on every path, barge-in included.
        // Caught while she was speaking: any piece of her line, from its middle too
        // ("fy20 262028 showing total income"), is her own voice.
        if (isRepeatOfRecentSpeech(command) || (fromBargeIn && isPieceOfRecentSpeech(command))) {
          voiceTimelineMark("transcript_dropped", { reason: "repeat_of_own_speech", text: command.slice(0, 80) });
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
        const nowMs = Date.now();
        if (!shouldAcceptTranscript(command, lastTranscriptRef.current, nowMs)) {
          voiceTimelineMark("transcript_dropped", { reason: "duplicate_or_empty", text: command.slice(0, 80) });
          console.info("[VEDA-DEBUG][STT] Discarded empty/duplicate transcript:", command);
          continue;
        }
        lastTranscriptRef.current = { text: command.trim(), at: nowMs };
        if (!heldFragment && isFilePickerFollowUp(command, nowMs)) {
          // "Open" / "select it" just after Import opened the computer's file window: only the
          // person can pick there, so say how instead of holding it as a cut-off request.
          voiceTimelineMark("file_picker_hint", { text: command.slice(0, 40) });
          setMessages(p => [...p,
            { id: `picker-u-${nowMs}`, role: "user", content: command, fromVoice: true },
            { id: `picker-${nowMs}`, role: "assistant", content: FILE_PICKER_HINT, complete: true }]);
          setConvState("speaking");
          await speakInterruptible(FILE_PICKER_HINT);
          continue;
        }
        if (heldFragment) {
          command = `${heldFragment.replace(/[.,!?]+$/, "")} ${command}`;
          heldFragment = "";
        } else if (isDanglingFragment(command)) {
          heldFragment = command;
          voiceTimelineMark("fragment_held", { text: command.slice(0, 40) });
          setConvState("listening");
          setConvText(`${command.replace(/[.,!?]+$/, "")}…`);
          continue;
        }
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

        if (isStopCommand(command)) {
          logVoiceControl("stop", command);
          cancelSpeech();
          killSpeechMic();
          setConvState("speaking");
          setConvText(""); // half-duplex: never put spoken text under the mic
          await speak("Okay, stopped.");
          break;
        }

        if (matchClosePanelCommand(command)) {
          logVoiceControl("closePanel", command);
          logNavTrace({ transcript: command, tool: "closePanel", closedWhat: "veda_panel", dirty: false });
          setOpen(false);
          break;
        }

        // Every utterance goes to the model with the conversation and the screen; it decides what
        // the words mean ("change it" after her question means what it meant). No browser shortcuts.
        setConvState("processing");
        setConvText("");
        panelInterrupt.current = "";
        inFlightRef.current = true;
        inFlightSinceRef.current = Date.now();
        try {
          await runTurnRef.current?.(command, true);
        } finally {
          inFlightRef.current = false;
        }
        // The user talked over her answer: "stop" ends, anything else is the next command.
        const barge = panelInterrupt.current;
        panelInterrupt.current = "";
        if (barge === "stop") break;
        if (barge) pendingFirst = barge;
      }

    } finally {
      // A wake restarted the conversation meanwhile: that newer loop owns the mic and the state now.
      // This cleanup used to end it ~200 ms after it began, so the wake seemed to do nothing.
      if (loopGen === loopGenRef.current) {
        convActiveRef.current = false;
        ambientAbortRef.current = null;
        guidedFormPathRef.current = null;
        cancelSpeech();
        if (!shutdownRef.current) {
          endSessionToIdle();
          startVoiceRuntime({ session: false });
        }
        await new Promise(r => setTimeout(r, 200));
        if (loopGen === loopGenRef.current && !convActiveRef.current) {
          setConvState("idle");
          setConvText("");
        }
      } else {
        voiceTimelineMark("ambient_old_loop_ended", { loopGen, current: loopGenRef.current });
      }
    }
  }, [navigate, memory, resolveAgentPath, dispatchFill, selectedCompany?.id, handleDocumentUpdated, handleVedaEmail, waitForRuntimeUtterance, waitForCommandOrIdle]);

  const activateVedaImmediately = useCallback((followOn?: string, acknowledgedByRuntime = false) => {
    if (shutdownRef.current) return;
    voiceTimelineMark("activate_veda", {
      followOn: followOn || null,
      convActive: convActiveRef.current,
      convState,
      isSpeakingTts: _isSpeakingTts,
      micPhase: getMicPhase(),
      unlocked: isVoiceUnlocked(),
    });
    if (!acknowledgedByRuntime) playWakeChime();
    setOpen(true);
    _userHasInteracted = true;
    clearPendingSpeech();
    // Keep the mic open after the wake chime so a command can follow immediately.
    const greetingText = followOn || acknowledgedByRuntime ? "" : greeting;
    setConvState(greetingText ? "speaking" : "listening");
    setConvText(followOn || (greetingText ? "" : "Listening…"));
    if (convActiveRef.current) {
      voiceTimelineMark("activate_restart_active_loop");
      convActiveRef.current = false;
      ambientAbortRef.current?.abort();
      cancelSpeech({ bargeIn: true });
      setTimeout(() => runAmbientConversation(greetingText, followOn), 20);
      return;
    }
    runAmbientConversation(greetingText, followOn);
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

  const shutdownAssistant = useCallback(() => {
    shutdownRef.current = true;
    convActiveRef.current = false;
    _responseGen.invalidate();
    ambientAbortRef.current?.abort();
    panelListenAbortRef.current?.abort();
    abortRef.current?.abort();
    stopAllSentenceSpeakers();
    cancelSpeech({ abortStt: true });
    killSpeechMic();
    stopVoiceRuntime();
    clearPendingSpeech();
    takePendingBargeAnswer();
    setPendingDestructiveControl(null);
    pendingCloseDiscardRef.current = false;
    pendingDiscardBackRef.current = false;
    setHandsFree(false);
    setPanelListening(false);
    setThinking(false);
    setConvState("idle");
    setConvText("");
    setOpen(false);
  }, []);
  useEffect(() => {
    window.addEventListener("veda:shutdown", shutdownAssistant);
    return () => window.removeEventListener("veda:shutdown", shutdownAssistant);
  }, [shutdownAssistant]);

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
    // The runtime goes to THINKING as soon as it hands over an utterance, and THINKING blocks
    // the mic from restarting. A voice that is not acted on must hand the mic back, or the
    // assistant stops hearing anyone.
    const resumeAfterRejectedVoice = () => {
      if (convActiveRef.current) enterListening(true);
      else endSessionToIdle();
    };
    configureVoiceRuntime({
      matchWake: matchWakeUtterance,
      // A turn running (or her voice playing): THINKING is real; otherwise a stuck one is undone.
      isTurnBusy: () => inFlightRef.current || isSpeakingRef.current,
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
        // Voice finished outside a conversation: never leave "Speaking…" up, nor the working
        // spinner once nothing is running (THINKING → IDLE left "processing" on for good).
        if (phase === "IDLE" || phase === "LISTENING") {
          setConvState((s) => (s === "speaking" && !isSpeakingRef.current && !_isSpeakingTts
            ? (convActiveRef.current ? "listening" : "idle")
            : settledConvState({
              convState: s, turnBusy: inFlightRef.current,
              speaking: isSpeakingRef.current || _isSpeakingTts, convActive: convActiveRef.current,
            }) || s));
        }
      },
      onWake: (followOn) => {
        const identity = getAssistantIdentity();
        if (!identity.continuousListening && !convActiveRef.current) {
          resumeAfterRejectedVoice();
          return;
        }
        if (!identity.allowInterruptions && isSpeakingNow()) return;
        const run = (command = followOn) => {
          if (!convActiveRef.current) { activateVedaImmediately(command, true); return; }
          if (command) { enqueueRuntimeUtterance(command); return; }
          // Her name again while a conversation is marked active: answer it unless she is busy.
          // A loop that stopped listening (a lost or hung turn) is started afresh; before, every
          // later wake was dropped here until a reload.
          const what = wakeWhileActive({
            waitingForSpeech: voiceCmdWaitersRef.current.length > 0,
            turnBusyForMs: inFlightRef.current ? Date.now() - inFlightSinceRef.current : 0,
            speaking: isSpeakingRef.current || _isSpeakingTts,
            quietForMs: Date.now() - loopProgressAtRef.current,
          });
          voiceTimelineMark("wake_while_active", { what });
          if (what === "restart") {
            // A hung request is dropped so the fresh conversation is not blocked behind it.
            if (inFlightRef.current) { try { abortRef.current?.abort(); } catch { /* ignore */ } inFlightRef.current = false; }
            activateVedaImmediately(undefined, true);
          } else if (what === "ack") enterListening(true);
        };
        // No speaker check: her name (with or without a command) runs straight away.
        if (followOn) setVoiceNotice(null);
        run();
      },
      onUtterance: (text) => {
        const run = () => {
          if (convActiveRef.current) enqueueRuntimeUtterance(text);
          else activateVedaImmediately(text);
        };
        setVoiceNotice(null);
        run();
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
      if (!convActiveRef.current) stopIdleVoiceListening();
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
    window.addEventListener("veda-mic-hold", onHold);
    return () => window.removeEventListener("veda-mic-hold", onHold);
  }, [panelListening, stopConversation]);

  const toggleHandsFree = useCallback(() => {
    const next = !handsFree;
    setHandsFree(next);
    if (!next) {
      stopConversation();
      stopVoiceRuntime();
    } else {
      shutdownRef.current = false;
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

  // Cut-off replies stay in (as the interrupted marker), so the model still sees the unfinished request.
  const history = historyForServer(messages);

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
    const requested = path && normalizeNavPath(path);
    const normalized = resolveAccessiblePath(requested && matchesAppRoute(requested) ? requested : entry?.path || requested, hasModuleAccess);
    if (!matchesAppRoute(normalized)) {
      const missing = "I couldn't find that page in BizOne.";
      setMessages(p => isDuplicateNotice(p, missing) ? p : [...p, { id: `missing-page-${Date.now()}`, role: "assistant", content: missing, complete: true }]);
      return;
    }
    const access = checkPathAccess(normalized, hasModuleAccess);
    if (!access.allowed) {
      const deniedMsg = `You don't have access to ${access.label || "that module"}.`;
      logNavTrace({ resolver: "denied", key, targetPath: normalized });
      setMessages(p => isDuplicateNotice(p, deniedMsg) ? p : [...p, { id: `denied-${Date.now()}`, role: "assistant", content: deniedMsg, complete: true }]);
      return;
    }
    unlockVedaModules();
    if (!prefill) clearVedaFormFillQueue();
    storeVedaPrefill(prefill);
    if (isGuidedCreatePath(normalized)) {
      guidedFormPathRef.current = normalized;
    } else {
      guidedFormPathRef.current = null;
    }
    const label = entry?.label || PATH_LABELS[normalized] || catalogLabelForPath(normalized) || navChipLabel(reason) || normalized.split("/").filter(Boolean).map(s => s.charAt(0).toUpperCase() + s.slice(1)).join(" ");
    setMessages(p => p.map(m =>
      m.role === "assistant" && !m.complete
        ? { ...m, navigated: { path: normalized, label } }
        : m
    ));
    logNavTrace({ resolver: "llm", key, targetPath: normalized });
    navigate(normalized);
    dispatchDirectoryCreateIfNeeded(normalized);
  }, [navigate, hasModuleAccess, dispatchDirectoryCreateIfNeeded]);

  const handleUiEvent = useCallback(async (ev: { type: string; direction?: string; target?: string; path?: string; entity?: string; label?: string; confirmedDiscard?: boolean }) => {
    if (ev.type === "open_form" && ev.path) {
      unlockVedaModules();
      const targetPath = normalizeNavPath(ev.path);
      if (!matchesAppRoute(targetPath) || !checkPathAccess(targetPath, hasModuleAccess).allowed) return;
      navigate(targetPath);
      dispatchDirectoryCreateIfNeeded(targetPath);
      logNavTrace({ intent: "navigate", tool: "openForm", args: { entity: ev.entity }, resolvedRoute: ev.path, toPath: targetPath });
    } else if (ev.type === "close_dialog") {
      const res = await closeDialog();
      logNavTrace({ tool: "closeDialog", closedWhat: res.closedWhat, dirty: hasUnsavedFormChanges() });
    } else if (ev.type === "cancel_form") {
      const res = cancelForm(navigate, resolveAgentPath(), { confirmedDiscard: ev.confirmedDiscard, previousPath: prevPathRef.current });
      if (res.needsConfirm) {
        pendingCloseDiscardRef.current = true;
      } else if (res.closed) {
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
      // The page, the left menu, or an open dialog — and report whether it really moved.
      const target = (["main", "sidebar", "modal"].includes(String(ev.target)) ? ev.target : "main") as ScrollTarget;
      const direction = (["up", "down", "top", "bottom"].includes(String(ev.direction)) ? ev.direction : "down") as ScrollDirection;
      const r = runScroll(target, direction);
      postVedaUiAck({ action: "scroll_page", ok: r.ok, detail: r, at: Date.now() });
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
        if ((entity === "employees" || entity === "customers" || entity === "vendors" || entity === "employers")
          && window.location.pathname === serverPath
          && executeVedaRecordAction({ entity, id: ev.id, mode, name: ev.name })) {
          return;
        }
        if (entity === "customers" || entity === "vendors" || entity === "sales_persons" || entity === "address_book" || entity === "employees" || entity === "employers") {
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







  const runTurn = useCallback(async (text: string, fromVoice = false) => {
    const reply = async (message: string) => {
      const result = await speakAndMaybeCapture(message, {
        signal: panelListenAbortRef.current?.signal, captureAnswer: true,
      });
      if (result.interrupted) {
        isSpeakingRef.current = false;
        _isSpeakingTts = false;
        if (!fromVoice) {
          if (result.answer || !result.stop) activateVedaRef.current(result.answer, true);
          return;
        }
        // Empty string = pause ("wait"); keep listening. "stop" ends voice mode via mic loop.
        panelInterrupt.current = result.stop ? "stop" : (result.answer || "");
        if (result.answer) setConvText(result.answer);
      }
    };
    _userHasInteracted = true;
    text = normalizeVoiceTranscript(text);

    let answerText = text.trim();
    // First of all: "open" / "select it" right after a file window opened is about that window
    // (typed, mic button or voice loop alike) — never a cut-off request for the model to guess at.
    if (isFilePickerFollowUp(answerText)) {
      voiceTimelineMark("file_picker_hint", { text: answerText.slice(0, 40), via: fromVoice ? "voice" : "typed" });
      setInput("");
      const at = Date.now();
      setMessages(p => [...p,
        { id: `picker-u-${at}`, role: "user", content: answerText, fromVoice },
        { id: `picker-${at}`, role: "assistant", content: FILE_PICKER_HINT, complete: true }]);
      if (fromVoice || handsFree) await speak(FILE_PICKER_HINT);
      return;
    }
    if (isShutdownCommand(answerText)) {
      logVoiceControl("shutdown", answerText);
      setInput("");
      shutdownAssistant();
      return;
    }
    if (isPauseCommand(answerText)) {
      logVoiceControl("pause", answerText);
      setInput("");
      stopAllSentenceSpeakers();
      cancelSpeech({ bargeIn: true });
      if (!panelListenAbortRef.current && !convActiveRef.current) activateVedaRef.current(undefined, true);
      else if (convActiveRef.current) enterListening(true);
      return;
    }

    if (matchClosePanelCommand(answerText)) {
      logVoiceControl("closePanel", answerText);
      logNavTrace({ transcript: answerText, tool: "closePanel", closedWhat: "veda_panel", dirty: false });
      setInput("");
      setOpen(false);
      return;
    }

    const uid = Date.now().toString();
    const aid = `asst-${uid}`;
    const agentPath = resolveAgentPath();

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
      },
      // The moment their words are confirmed (not when their sentence ends): stop this turn's
      // request so the server runs nothing more for it, drop its late screen actions, and show
      // Listening while they finish speaking.
      () => {
        voiceTimelineMark("barge_in_cut_turn", { thinking: !full });
        notePreviousInterrupted();
        isSpeakingRef.current = false;
        _isSpeakingTts = false;
        _responseGen.invalidate();
        try { abortRef.current?.abort(); } catch { /* ignore */ }
        setConvState("listening");
        setConvText("Listening…");
      }, answerText) : null;
    // Voice turns: the user may talk over her while she is still working, not only while she speaks.
    if (fromVoice) speaker?.listenNow();
    let full = "";
    // This turn's own abort signal: a newer turn replaces abortRef, so check this one.
    const turnSignal = abortRef.current.signal;
    const turnLive = () => lateTurnEventAllowed({ current: _responseGen.isCurrent(genId), aborted: turnSignal.aborted });
    try {
      // The user's words go to the model unchanged; form rules live in config/veda/engine-guidance.md.
      const userContent = answerText;
      console.info("[VEDA-DEBUG][LLM-REQ]", { path: fromVoice ? "mic_voice" : "typed_chat", agentPath, userContent, historyLen: history.length });
      _turnInputMode = fromVoice ? "voice" : "text";
      const streamStatus = await streamChat(
        [...history, { role: "user", content: userContent }],
        memory,
        chunk => {
          // Interrupted or replaced: late chunks of this run are dropped.
          if (!turnLive()) return;
          const joined = joinReplyChunk(full, chunk);
          if (!joined.added) return;
          full = joined.full;
          setMessages(p => p.map(m => m.id === aid ? { ...m, content: full } : m));
          speaker?.push(joined.added);
        },
        (tool, label) => {
          // Tool events may reflect already-committed ERP work — keep badges even after barge-in.
          setMessages(p => p.map(m => m.id === aid
            ? { ...m, toolCalls: [...(m.toolCalls ?? []), tool], stepLabels: [...(m.stepLabels ?? (m.toolCalls ?? []).map(() => "")), label || ""] }
            : m));
        },
        (path, prefill, reason) => {
          if (!turnLive()) {
            voiceTimelineMark("late_turn_event_dropped", { kind: "navigate", path: String(path || "").slice(0, 60) });
            return;
          }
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
        // Interrupted or replaced: a late page change, record view or status line of this run is
        // dropped too (it used to open a page or add a bubble after "Interrupted").
        (ev) => {
          if (!turnLive()) {
            voiceTimelineMark("late_turn_event_dropped", { kind: `ui:${ev.type}` });
            return;
          }
          return handleUiEvent(ev);
        },
        (ev) => {
          if (!turnLive()) {
            voiceTimelineMark("late_turn_event_dropped", { kind: `record:${ev.type}` });
            return;
          }
          return ev.type === "show" ? showOnScreen(ev, aid, fromVoice) : handleRecordEvent(ev, aid);
        },
        (ev) => {
          if (!turnLive()) return;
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
      // They cut in: hand their words on before this turn ends (the voice loop runs them next).
      if (speaker?.interrupting) await speaker.waitForInterrupt();
      if (!full.trim() && (streamStatus === "superseded" || !turnLive())) {
        // The user spoke again before she answered: the newer turn answers. This one stays as a quiet
        // "Interrupted" (and as the interrupted marker in the history, so its request is not lost).
        setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, interrupted: true, content: "" } : m));
      } else if (!full.trim()) {
        // No words came back from the model: say so plainly; never guess a form to open instead.
        console.warn("[VEDA-DEBUG][FALLBACK] send() empty reply:", { fromVoice, answerText });
        const msg = AI_UNREACHABLE;
        setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, content: msg } : m));
        if (fromVoice || handsFree) {
          speaker?.stop();
          const p = speak(msg, abortRef.current?.signal);
          if (fromVoice) await p; else void p;
        }
      } else {
        const inv = full.match(/\b(INV-\d+)\b/);
        const qt = full.match(/\b(QT-\d+)\b/);
        if (inv) { setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, docRef: { number: inv[1], path: "/invoices" } } : m)); appendMemory(`Created invoice ${inv[1]}`); }
        else if (qt) { setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, docRef: { number: qt[1], path: "/quotations" } } : m)); appendMemory(`Created quotation ${qt[1]}`); }
        else {
          // Cut off after she had started answering: keep her words, marked as interrupted.
          const cutOff = streamStatus === "superseded" || !turnLive();
          setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, ...(cutOff ? { interrupted: true } : {}) } : m));
        }
        if (shouldSpeak && !isSilentReply(full) && turnLive()) {
          lastAssistantReplyRef.current = full;
          isSpeakingRef.current = true;
          const p = speaker ? speaker.flush() : speak(isGuidedCreatePath(agentPath) ? full.slice(0, 120) : full, abortRef.current?.signal);
          const doneSpeak = p.finally(() => {
            isSpeakingRef.current = false;
            // Spoken (or failed / cancelled): hand the mic back now, not after the watchdog.
            releaseSpeakingUi("reply_spoken");
          });
          if (fromVoice) {
            // Bounded: a reply whose audio never reports its end must not hold the voice loop
            // (and the "Speaking…" bar) forever. Past the limit, stop her and listen again.
            let timer: ReturnType<typeof setTimeout> | undefined;
            const limit = replyWaitLimitMs(full, ENDPOINT_CUT_OFF_MS + 8000);
            const finished = await Promise.race([
              doneSpeak.then(() => true, () => true),
              new Promise<boolean>((r) => { timer = setTimeout(() => r(false), limit); }),
            ]);
            clearTimeout(timer);
            if (!finished) {
              voiceTimelineMark("reply_speak_timeout", { ms: limit });
              cancelSpeech();
              releaseSpeakingUi("reply_speak_timeout");
            }
          } else {
            void doneSpeak;
          }
        }
      }
    } catch (e: any) {
      if (e.name === "AbortError" || !turnLive()) {
        // Barge-in aborted the stream — keep whatever text we have and continue chat.
        // Their words are still being captured: wait for them (the voice loop takes them next).
        if (!(await speaker?.waitForInterrupt())) speaker?.stop();
        // Never a bare "…": a quiet "Interrupted", and the interrupted marker in the history.
        setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, interrupted: true, content: full || m.content || "" } : m));
      } else {
        // The model could not be reached: say so, and nothing else (no guessing what was meant).
        console.error("[VEDA-DEBUG][FALLBACK] send() streamChat catch:", { fromVoice, answerText, err: e?.message || e });
        const msg = AI_UNREACHABLE;
        setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, content: msg } : m));
        speaker?.stop();
        if (fromVoice) await reply(msg);
        else if (handsFree) void speak(msg);
      }
    } finally {
      // The thinking-time listener must not outlive a turn that ended without speaking.
      if (fromVoice && speaker && !speaker.interrupting) speaker.stop();
      isSpeakingRef.current = false; setThinking(false); abortRef.current = null;
      // Turn complete: nothing left playing → never leave "Speaking…" up or the mic closed.
      releaseSpeakingUi("turn_complete");
      // Ended (answered, failed or cut off): its step line and the working bubble stop spinning.
      setMessages(p => p.map(m => settleMessage(m, aid)));
      const settled = settledConvState({
        convState: convStateRef.current, turnBusy: false,
        speaking: isSpeakingNow() || _isSpeakingTts, convActive: convActiveRef.current,
      });
      if (settled) setConvState(settled);
    }
  }, [thinking, history, memory, handleNavigate, resolveAgentPath, dispatchFill, messages, selectedCompany?.id, handleDocumentUpdated, handleVedaEmail, navigate, handsFree, handleRecordEvent, showOnScreen]);
  runTurnRef.current = runTurn;

  const send = useCallback(async (text: string, fromVoice = false) => {
    // Sending while Veda is still talking: stop her and take the new message (don't silently ignore Enter).
    if (text.trim() && !thinking && inFlightRef.current && isSpeakingNow()) {
      interruptSpeechRef.current("keep");
      const t0 = Date.now();
      while (inFlightRef.current && Date.now() - t0 < 2000) {
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    if (!text.trim() || (!isShutdownCommand(text) && (thinking || inFlightRef.current))) return;
    inFlightRef.current = true;
        inFlightSinceRef.current = Date.now();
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
        const interrupted = panelInterrupt.current || takePendingBargeAnswer();
        const t = interrupted || await listenForCommand(text => setConvText(text), ctrl.signal, {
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
        if (isShutdownCommand(trimmed)) {
          logVoiceControl("shutdown", trimmed);
          shutdownAssistant();
          break;
        }
        if (!interrupted && isPauseCommand(trimmed)) {
          cancelSpeech({ bargeIn: true });
          continue;
        }
        if ((interrupted && trimmed === "stop") || isStopCommand(trimmed)) {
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
            {messages.map(msg => msg.notice ? (
              <div key={msg.id} className="flex justify-center" data-veda-notice="true">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] text-slate-500">
                  <MicOff className="h-3 w-3" /> {msg.content}
                </span>
              </div>
            ) : (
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
                  {/* Internal steps: one live status while working, one collapsible summary after. */}
                  {msg.toolCalls && msg.toolCalls.length > 0 && (msg.complete || !thinking ? (
                    <div className="flex flex-col items-start gap-1" data-veda-steps="done">
                      <button
                        type="button"
                        onClick={() => toggleSteps(msg.id)}
                        aria-expanded={expandedSteps.has(msg.id)}
                        className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                        {completedStepsSummary(msg.toolCalls.length)}
                        <ChevronDown className={cn("h-3 w-3 transition-transform", expandedSteps.has(msg.id) && "rotate-180")} />
                      </button>
                      {expandedSteps.has(msg.id) && (
                        <ol className="ml-1.5 space-y-0.5 border-l border-border pl-2.5 text-[11px] text-muted-foreground">
                          {/* Identical steps in a row show once, with a count ("Reading the screen (×3)"). */}
                          {groupedSteps(msg.toolCalls, msg.stepLabels, TOOL_LABELS).map((step, i) => (
                            <li key={i} title={step.tool}>{step.text}</li>
                          ))}
                        </ol>
                      )}
                    </div>
                  ) : !msg.progressNote && (
                    <span className="flex items-center gap-1 text-[11px] text-muted-foreground" data-veda-steps="live">
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      {liveStepStatus(msg.toolCalls, TOOL_LABELS, msg.stepLabels)}
                    </span>
                  ))}

                  {/* Plan and Verified are for developers (vedaDebug = 1); end users see only the reply and actions. */}
                  {vedaDebugOn() && msg.planSteps && msg.planSteps.length > 0 && (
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
                  {vedaDebugOn() && msg.complete && msg.verifyClaim && (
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

                  {/* Bubble */}
                  {(msg.content || msg.role === "assistant") && (
                    <div className={cn(
                      "text-sm leading-relaxed",
                      msg.role === "user"
                        ? "bg-primary text-primary-foreground px-3.5 py-2.5 rounded-2xl rounded-tr-sm"
                        : "text-foreground bg-muted/30 px-3.5 py-2.5 rounded-2xl rounded-tl-sm border border-border/40",
                    )}>
                      {msg.content ? (
                        <>
                          <MarkdownText text={msg.content} />
                          {msg.interrupted && (
                            <span className="mt-1 block text-[11px] italic text-muted-foreground" data-veda-interrupted="true">Interrupted</span>
                          )}
                        </>
                      ) : msg.interrupted ? (
                        <span className="text-[11px] italic text-muted-foreground" data-veda-interrupted="true">Interrupted</span>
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
                  <div
                    className="shrink-0 w-6 h-6 rounded-lg bg-muted text-foreground/60 flex items-center justify-center text-xs font-bold mt-0.5"
                    title={user?.username || undefined}
                    aria-hidden="true"
                  >
                    {myInitial}
                  </div>
                )}
              </div>
            ))}

            {saveWithoutAsking && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
                <span>Saving without asking (void, send and delete still ask or stay off)</span>
                <button type="button" className="font-medium underline underline-offset-2" onClick={askBeforeSavingAgain}>
                  Ask again
                </button>
              </div>
            )}

            {/* Assistant Thinking / Processing (fallback indicator before response stream) */}
            {(thinking || convState === "processing") && !panelListening && convState !== "listening" && (
              <div className="flex justify-start gap-2.5 animate-in fade-in duration-200">
                <div className="shrink-0 w-6 h-6 rounded-lg bg-gradient-to-tr from-blue-600 via-indigo-500 to-sky-400 text-white flex items-center justify-center mt-0.5 shadow-xs">
                  <Sparkles className="h-3.5 w-3.5 animate-spin text-white" />
                </div>
                <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl rounded-tl-sm bg-muted/40 border border-border/50 text-foreground text-sm">
                  {stepDone ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      <span className="text-xs text-foreground font-medium">{stepDone}</span>
                      <Loader2 className="h-3 w-3 animate-spin text-muted-foreground shrink-0" aria-label="Replying" />
                    </>
                  ) : (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                      <span className="text-xs text-muted-foreground font-medium">Thinking…</span>
                    </>
                  )}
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
