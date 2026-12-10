import { useState, useRef, useEffect, useCallback } from "react";
import { currencyEcho, speakCurrency } from "@/lib/ai-agent-money";
import {
  getSpeechVoicePrefs,
  shouldAcceptTranscript,
  voiceStateLabel,
  type VoiceConvState,
} from "@/lib/ai-agent-voice";
import { cleanForSpeech } from "@/lib/ai-agent-speak-style";
import {
  beginVoiceTurnPerf,
  getActiveVoiceTraceId,
  installVoiceTimelineGlobals,
  markVoicePerfEvent,
  snapshotVoiceTurnPerf,
  voiceTimelineMark,
  voiceTimelinePrint,
} from "@/lib/ai-agent-voice-timeline";
import {
  attachVoiceVisibilityHandlers,
  cancelPendingCompletenessCheck,
  cancelSpeak as runtimeCancelSpeak,
  classifyTranscriptEcho,
  configureVoiceRuntime,
  defaultCheckUtteranceComplete,
  endSessionToIdle,
  enterListening,
  enterThinking,
  getLastSpokenText,
  getMicPhase,
  getSilenceTimeoutMs,
  isSpeakingNow,
  mergeTranscriptFragments,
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
  prefetchSpeech,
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
  PanelRightClose, Columns, Maximize2, Minimize2, Activity,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/auth-context";
import { NAV_ROUTES, findNavByKey, getParentListRoute } from "@/lib/ai-agent-nav";
import { CATALOG_PAGES, pageCatalogForServer, speakableLabel, labelFromPath, moduleForPath, visibleSidebarPaths } from "@/lib/ai-agent-page-catalog";
import { collectRichScreenContext } from "@/lib/ai-agent-screen-context";
import { markHistoryCleared, useVedaHistorySync } from "@/lib/ai-agent-history-sync";
import { queueVedaFormFill, fillVedaFormWithResult, clearVedaFormFillQueue, scanVisibleFormFields } from "@/hooks/useAiAgentFormFill";
import { getActiveVedaForm } from "@/hooks/useAiAgentForm";
import { executeVedaRecordAction, queueVedaRecordAction, type VedaRecordMode } from "@/hooks/useAiAgentActions";
import { queueVedaFormAction, dispatchVedaFormAction } from "@/hooks/useAiAgentFormActions";
import { clickControl } from "@/lib/ai-agent-ui";
import { matchAssistantWake, getAssistantIdentity, canonicalAssistantText } from "@/lib/assistant-identity";
import { useAssistantName } from "@/contexts/ai-assistant-context";
import { assertSpeakerForVoice } from "@/lib/speaker-gate";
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
import { collectFormSnapshot } from "@/lib/ai-agent-form-snapshot";
import { useToast } from "@/hooks/use-toast";

/** Page or record an answer is about (sent by the server as a "show" event). */
type ShowTarget = { path: string; label: string; entity?: string; id?: number; name?: string };

export interface PendingActionUI {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  argsHash: string;
  summary: string;
  targetLabel?: string;
  risk: string;
  expiresAt: string;
  status?: "pending" | "approving" | "rejecting" | "executed" | "rejected" | "failed";
  statusMessage?: string;
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: string[];
  complete?: boolean;
  docRef?: { number: string; path: string };
  navigated?: { path: string; label: string };
  showTarget?: ShowTarget;
  pendingActions?: PendingActionUI[];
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
function renderInlineMarkdown(text: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  let k = 0, last = 0;
  const re = /(\*\*(.+?)\*\*|\*(.+?)\*|`([^`]+?)`)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[0].startsWith("**")) {
      parts.push(<strong key={k++} className="font-semibold">{m[2]}</strong>);
    } else if (m[0].startsWith("`")) {
      parts.push(<code key={k++} className="px-1 py-0.5 rounded bg-muted/60 font-mono text-[11px]">{m[4]}</code>);
    } else {
      parts.push(<em key={k++}>{m[3]}</em>);
    }
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.length ? parts : text;
}

function parseTableRow(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|") && !trimmed.includes("-")) return false;
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed);
}

function MarkdownText({ text }: { text: string }) {
  if (!text) return null;
  const lines = text.split("\n");
  const blocks: React.ReactNode[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Detect Markdown table: header line with pipes followed by separator line (| --- | --- |)
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = parseTableRow(line);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].trim().includes("|") && !isTableSeparatorLine(lines[j])) {
        rows.push(parseTableRow(lines[j]));
        j++;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="my-1.5 overflow-x-auto max-w-full rounded-md border border-border/60 bg-background/60">
          <table className="w-full border-collapse text-left text-[11.5px]">
            <thead>
              <tr className="border-b border-border/60 bg-muted/40">
                {headers.map((h, hi) => (
                  <th key={hi} className="px-2 py-1 font-semibold whitespace-nowrap text-foreground">
                    {renderInlineMarkdown(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b border-border/40 last:border-b-0">
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-2 py-1 align-top text-foreground/90">
                      {renderInlineMarkdown(r[ci] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      i = j - 1;
      continue;
    }

    const headingMatch = line.match(/^\s*(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const cls = level === 1 ? "text-sm font-semibold mt-1" : level === 2 ? "text-[13px] font-semibold mt-1" : "text-xs font-semibold mt-0.5";
      blocks.push(
        <div key={i} className={`min-w-0 break-words [overflow-wrap:anywhere] ${cls}`}>
          {renderInlineMarkdown(headingMatch[2])}
        </div>
      );
      continue;
    }

    const isBullet = /^[\s]*[-•*]\s+/.test(line);
    const content = isBullet ? line.replace(/^[\s]*[-•*]\s+/, "") : line;
    if (!line.trim()) {
      blocks.push(<div key={i} className="h-1.5" />);
      continue;
    }
    if (isBullet) {
      blocks.push(
        <div key={i} className="flex gap-2 items-baseline min-w-0">
          <span className="shrink-0 w-1 h-1 rounded-full bg-current opacity-40 mt-[9px]" />
          <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{renderInlineMarkdown(content)}</span>
        </div>
      );
      continue;
    }
    blocks.push(
      <div key={i} className="min-w-0 break-words [overflow-wrap:anywhere]">
        {renderInlineMarkdown(line)}
      </div>
    );
  }

  return (
    <div className="space-y-1 min-w-0 max-w-full break-words [overflow-wrap:anywhere]">
      {blocks}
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
  getTimesheets: "Loading timesheets",
  createSalesOrder: "Creating sales order",
  createExpense: "Recording expense",
  createIncome: "Recording income",
  createProject: "Creating project",
  createJournalEntry: "Posting journal entry",
  deleteRecord: "Deleting record",
  selectTab: "Switching tab",
  applyFilter: "Applying filter",
  selectDropdownValue: "Selecting option",
  refreshData: "Refreshing data",
  addFormLineItem: "Adding line item",
  removeFormLineItem: "Removing line item",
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

  const friendlyMsg = titleText ? `Closed ${titleText.toLowerCase()}.` : "Closed the popup.";

  return { closed: true, message: friendlyMsg, closedWhat };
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

function logNavTrace(payload: Record<string, unknown>) {
  try {
    if ((typeof window !== "undefined" && (window as any).__VEDA_DEBUG__) || localStorage.getItem("vedaDebug") === "1") {
      console.info("[VEDA-NAV-TRACE]", payload);
    }
  } catch {}
}

/** A request with no reply text or event for this long is cancelled, so Veda never hangs. */
const TURN_STALL_MS = 25_000;

/** Voice conversation idle timings: listen actively -> ask once -> shut down cleanly after grace period. */
const VEDA_IDLE_MS = 10_000;
const VOICE_IDLE_ASK_MS = 20_000;
const VOICE_IDLE_SHUTDOWN_GRACE_MS = 10_000;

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

/**
 * Singleton speak path — always goes through emitAssistantMessage / runtimeSpeakText.
 * Callers that also need a chat bubble should use emitAssistantMessage({ appendChat: true }).
 */
let _lastSpokenKey = "";
let _lastSpokenAtMs = 0;

function stripMarkdownTablesForSpeech(text: string): string {
  if (!text) return "";
  const lines = text.split("\n");
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes("|") && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      let j = i + 2;
      while (j < lines.length && lines[j].trim().includes("|") && !isTableSeparatorLine(lines[j])) {
        j++;
      }
      i = j - 1;
      continue;
    }
    if (isTableSeparatorLine(line)) continue;
    kept.push(line.replace(/^#{1,3}\s+/, ""));
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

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
  const speakable = stripMarkdownTablesForSpeech(text);
  const clean = cleanForSpeech(speakCurrency(speakable || text)).slice(0, 1200);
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

/** Replies currently being read out sentence by sentence (so an interrupt can stop all of them). */
const _activeSentenceSpeakers = new Set<{ stop: () => void }>();

/** User interrupted: drop every queued sentence, not just the one playing now. */
function stopAllSentenceSpeakers() {
  for (const sp of Array.from(_activeSentenceSpeakers)) {
    try { sp.stop(); } catch { /* ignore */ }
  }
  _activeSentenceSpeakers.clear();
}

/** Sentence-coalesced streaming speaker for low-latency, gap-free voice replies. */
function createSentenceSpeaker(signal?: AbortSignal, onInterrupt?: (command: string) => void) {
  let buf = "";
  let queue = Promise.resolve();
  let spokeAny = false;
  let stopped = false;

  const enqueue = (sentence: string) => {
    const speakable = stripMarkdownTablesForSpeech(sentence);
    const clean = cleanForSpeech(speakCurrency(speakable));
    if (!clean || stopped || signal?.aborted) return;
    spokeAny = true;
    prefetchSpeech(clean);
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
    // Start speaking ASAP once the first full natural clause/sentence (>= 20 chars) arrives;
    // coalesce subsequent text until flush() (or >= 320 chars) and prefetch queued audio.
    if (!spokeAny) {
      const m = buf.match(/^([\s\S]{20,}?[.!?:;])(?:\s+)([\s\S]*)$/);
      if (m) {
        enqueue(m[1]);
        buf = m[2] || "";
      }
    } else if (buf.length >= 320) {
      const m = buf.match(/^([\s\S]{160,}?[.!?\n])(?:\s+)([\s\S]*)$/);
      if (m) {
        enqueue(m[1]);
        buf = m[2] || "";
      }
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
  return collapseRepeatedWords(String(raw || "").replace(/\s+/g, " ").trim());
}

/** Pick the highest-confidence SpeechRecognition alternative (no domain keyword boosting). */
function pickBestSpeechAlternative(result: SpeechRecognitionResult | any): { text: string; conf: number } {
  let bestText = "";
  let bestConf = -1;
  const n = result?.length ?? 0;
  for (let j = 0; j < n; j++) {
    const raw = String(result[j]?.transcript || "").trim();
    if (!raw) continue;
    const text = normalizeVoiceTranscript(raw);
    const conf = typeof result[j]?.confidence === "number" ? result[j].confidence : 0;
    if (!bestText || conf > bestConf) {
      bestText = text;
      bestConf = conf;
    }
  }
  return { text: bestText, conf: Math.max(0, bestConf) };
}

// Local audio barge-in stop/pause control while TTS playback is active
const HARD_STOP_RE =
  /\b(stop\s+it|stop\s+talking|quiet|cancel\s+that)\b/i;
const HARD_STOP_ONLY_RE =
  /^\s*(stop(\s+it)?)\s*[.!]?\s*$/i;

function isStopCommand(text: string) {
  const t = canonicalAssistantText(String(text || "")).trim();
  if (!t) return false;
  return HARD_STOP_ONLY_RE.test(t) || HARD_STOP_RE.test(t);
}

/** Ignore empty audio or pure filler sounds so legitimate user utterances reach the AI model. */
function isLikelyNoise(text: string): boolean {
  const t = String(text || "").trim().toLowerCase();
  if (!t) return true;
  if (/\d/.test(t) || /@/.test(t)) return false;
  const words = t.split(/\s+/).filter(Boolean);
  if (isWakeOnlyUtterance(t)) return true;
  if (words.length === 1 && /^(um|uh|ah|oh|hmm|ha|eh)$/i.test(words[0])) return true;
  if (t.replace(/\s+/g, "").length < 2) return true;
  return false;
}

const PAUSE_RE = /^(?:wait|hold\s+on|hang\s+on|one\s+(?:sec|second|moment)|excuse\s+me|sorry)\b[.!?\s]*$/i;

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
  // One word during playback counts only when it is a local audio stop control.
  if (fresh.length === 1) {
    if (isStopCommand(fresh[0]) && words.length <= 2) return words.join(" ");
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
          config: { ...cfg, onsetHoldMs: Math.max(120, cfg.onsetHoldMs) },
          onSpeech: () => {
            logEchoDebug("barge-in vad energy detected");
            fireCut("vad");
          },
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
        settle = setTimeout(finish, final ? 280 : 900);
      };
      rec.onerror = () => {};
      rec.onend = () => {
        if (_activeSpeechRec === rec) _activeSpeechRec = null;
        if (heard) finish();
        else if (!signal.aborted) setTimeout(start, 40);
      };
      try { rec.start(); } catch { if (_activeSpeechRec === rec) _activeSpeechRec = null; }
    };
    // Start SR immediately (0ms) so the opening words of an interruption aren't lost.
    start();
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
  }, 120);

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
  const isEnd = /^(?:stop\s+listening|go\s+to\s+sleep|good\s*bye|bye(?:\s+bye)?|end\s+(?:the\s+)?(?:conversation|chat))[.!]?$/i.test(bare);
  const isHush = /^(?:stop(?:\s+(?:it|talking|speaking))?|quiet|be\s+quiet|mute)[.!]?$/i.test(bare);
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

/** The record the panel has in focus, sent with each chat turn (the server re-verifies it). */
let _focusRecordForServer: () => { entity: string; id: number; name: string } | null = () => null;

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
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
}

const _processedSseTurnIds = new Set<string>();
const _processedSseEventIds = new Set<string>();

async function streamChat(
  messages: { role: string; content: string; toolCalls?: string[] }[],
  memory: string[],
  onText: (c: string) => void,
  onTool: (n: string) => void,
  onNav: (path: string, prefill: any, reason: string, key?: string) => boolean | Promise<boolean> | void,
  signal: AbortSignal,
  onFill?: (fields: Record<string, any>) => any,
  onFormAction?: (action: "save" | "preview" | "download") => boolean | void,
  onDocumentUpdated?: (payload: { docType: string; id: number; fields?: Record<string, any>; document?: any }) => void,
  onEmail?: (docType: string, id: number, recipients: string[], docNumber?: string) => void,
  currentPath?: string,
  selectedCompanyId?: number | null,
  onUiEvent?: (ev: {
    type: string;
    direction?: string;
    path?: string;
    entity?: string;
    label?: string;
    confirmedDiscard?: boolean;
    query?: string;
    status?: string;
    clear?: boolean;
    field?: string;
    value?: string;
    item?: Record<string, unknown>;
    index?: number;
    description?: string;
  }) => void,
  onRecordEvent?: (ev: { type: string; entity?: string; matches?: any[]; record?: any; id?: number; mode?: VedaRecordMode; name?: string; path?: string; label?: string }) => void,
  onOrchEvent?: (ev: { type: string; [k: string]: unknown }) => void,
  onTextDelta?: (delta: string) => void,
  onPendingAction?: (action: PendingActionUI) => void,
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
  const screenContext = typeof document !== "undefined" ? collectRichScreenContext(currentPath || "") : null;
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
  const traceId = getActiveVoiceTraceId();
  markVoicePerfEvent("chat_req");
  const r = await fetch(`${BASE}/api/agent/chat`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Request-Id": requestId, "X-Trace-Id": traceId },
    credentials: "include",
    body: JSON.stringify({
      messages, memory, currentPath, selectedCompanyId, formContext, formSnapshot, screenContext, dashboardRange,
      agentSessionId, requestId, traceId,
      pageCatalog: pageCatalogForServer(),
      focusRecord: _focusRecordForServer(),
    }),
    signal,
  });
  if (!r.ok) {
    const errJson = await r.json().catch(() => ({} as { error?: string; message?: string }));
    throw new Error(errJson?.error || errJson?.message || `AI request failed (HTTP ${r.status}).`);
  }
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
        const evId = ev.eventId ? String(ev.eventId) : "";
        if (evTurnId && _processedSseTurnIds.has(evTurnId)) continue;
        if (evId) {
          if (_processedSseEventIds.has(evId)) continue;
          _processedSseEventIds.add(evId);
          if (_processedSseEventIds.size > 1000) {
            const firstEv = _processedSseEventIds.values().next().value;
            if (firstEv) _processedSseEventIds.delete(firstEv);
          }
        }
        if (ev.type === "done" || ev.type === "final") {
          const dedupKey = evTurnId || requestId;
          if (_processedSseTurnIds.size > 200) _processedSseTurnIds.clear();
          _processedSseTurnIds.add(dedupKey);
          return;
        }
        if (ev.type === "text_delta" && ev.delta) {
          markVoicePerfEvent("first_token");
          onTextDelta?.(String(ev.delta));
        }
        if (ev.type === "text" && ev.content) onText(ev.content);
        if (ev.type === "tool_call" && ev.name) onTool(ev.name);
        if (ev.type === "pending_action" && ev.action) onPendingAction?.(ev.action as PendingActionUI);
        if (ev.type === "plan" || ev.type === "progress" || ev.type === "verify") onOrchEvent?.(ev);
        if (ev.type === "navigate") {
          const beforePath = window.location.pathname || "/";
          void Promise.resolve(onNav(ev.path, ev.prefill, ev.reason || "", ev.key || undefined)).then((allowed) => {
            if (allowed === false) {
              postVedaUiAck({
                action: "navigate",
                path: ev.path,
                before: beforePath,
                after: beforePath,
                verified: false,
                ok: false,
                at: Date.now(),
              });
              return;
            }
            void waitForClientPath(String(ev.path || ""), 1400).then((reached) => {
              const afterPath = window.location.pathname || ev.path;
              postVedaUiAck({
                action: "navigate",
                path: afterPath,
                before: beforePath,
                after: afterPath,
                verified: reached,
                ok: reached,
                at: Date.now(),
              });
            });
          });
        }
        if (ev.type === "fill_form" && ev.fields) {
          void Promise.resolve(onFill?.(ev.fields)).then((fillRes: any) => {
            const errs = Array.isArray(fillRes?.errors) ? fillRes.errors : [];
            const filled = Array.isArray(fillRes?.filled) ? fillRes.filled : Object.keys(ev.fields || {});
            const ok = fillRes?.verified !== undefined ? Boolean(fillRes.verified) : (errs.length === 0 && filled.length > 0);
            postVedaUiAck({
              action: "fill_form",
              fields: filled,
              before: fillRes?.before,
              after: fillRes?.after,
              verified: ok,
              errors: errs,
              ok,
              at: Date.now(),
            });
          });
        }
        if (ev.type === "open_directory_form") {
          window.dispatchEvent(new CustomEvent("veda:open-directory-form", {
            detail: { type: ev.formType, mode: ev.mode, id: ev.id },
          }));
        }
        if (ev.type === "form_action" && ev.action) {
          const beforePath = window.location.pathname || "/";
          const triggered = onFormAction?.(ev.action);
          const ok = triggered !== false;
          window.setTimeout(() => {
            postVedaUiAck({
              action: "form_action",
              ok,
              verified: ok,
              before: beforePath,
              after: window.location.pathname || beforePath,
              path: window.location.pathname || beforePath,
              ...(ok ? {} : { errors: [{ field: ev.action, reason: `no_${ev.action}_button_available` }] }),
              at: Date.now(),
            });
          }, 220);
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
        if (
          ev.type === "go_back" || ev.type === "scroll_page" || ev.type === "close_panel"
          || ev.type === "close_dialog" || ev.type === "cancel_form"
          || ev.type === "select_tab" || ev.type === "apply_filter"
          || ev.type === "select_dropdown" || ev.type === "refresh_data"
          || ev.type === "add_line_item" || ev.type === "remove_line_item"
        ) {
          onUiEvent?.(ev);
        }
        if (ev.type === "record_results" || (ev.type === "show" && ev.path)) {
          onRecordEvent?.(ev);
        }
        if (ev.type === "open_record") {
          const beforePath = window.location.pathname || "/";
          const beforeDialogs = document.querySelectorAll('[role="dialog"]:not([data-veda-panel]), [aria-modal="true"]:not([data-veda-panel])').length;
          onRecordEvent?.(ev);
          void (async () => {
            const deadline = Date.now() + 1200;
            let verified = false;
            let afterPath = beforePath;
            while (Date.now() < deadline) {
              await new Promise((r) => setTimeout(r, 30));
              afterPath = window.location.pathname || "/";
              const afterDialogs = document.querySelectorAll('[role="dialog"]:not([data-veda-panel]), [aria-modal="true"]:not([data-veda-panel])').length;
              const modalOpened = afterDialogs > beforeDialogs || afterDialogs > 0;
              const routeChanged = afterPath !== beforePath || Boolean(ev.path && afterPath.startsWith(String(ev.path).split("?")[0]));
              if (modalOpened || routeChanged) {
                verified = true;
                break;
              }
            }
            postVedaUiAck({
              action: "open_record",
              ok: verified,
              verified,
              before: beforePath,
              after: afterPath,
              path: afterPath,
              at: Date.now(),
            });
          })();
        }
        if (ev.type === "error") throw new Error(String(ev.error || ev.message || "The AI service could not complete this request."));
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
    const langOverride = readSpeechOverride();
    const r = await fetch(`${BASE}/api/agent/transcribe`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Trace-Id": getActiveVoiceTraceId() },
      credentials: "include", body: JSON.stringify({ audio: btoa(bin), ...(langOverride ? { language: langOverride } : {}) }),
      signal: ctrl.signal,
    });
    const data = await r.json().catch(() => ({} as { text?: string; error?: string; engine?: string }));
    if (!r.ok) throw new Error(data?.error || "Speech transcription service is unavailable.");
    recordVoiceMetric({ kind: "stt_end", ms: Date.now() - t0 });
    const rawText = String(data.text || "");
    if (rawText.trim()) {
      void fetch(`${BASE}/api/agent/stt-wer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sttRaw: rawText,
          engine: data?.engine || "server_stt",
          route: typeof window !== "undefined" ? window.location.pathname : null,
        }),
      }).catch(() => {});
    }
    return rawText;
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

        const probeText = matchWakeUtterance(transcript).hit
          ? transcript
          : combined;
        const matched = matchWakeUtterance(probeText);
        if (matched.hit) {
          fired = true;
          voiceTimelineMark("wake_match", {
            transcript: probeText.slice(0, 80),
            followOn: matched.followOn || null,
          });
          stopListening();
          voiceTimelineMark("sr_wake_stop");
          const follow = (matched.followOn || "").trim() || undefined;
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
        const isClearWake = matchWakeUtterance(wakeProbe).hit;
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
  opts?: { silenceMs?: number; maxWaitMs?: number },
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
        setTimeout(() => { if (!finished) finish(); }, Math.min(opts?.maxWaitMs ?? 8000, cfg.maxMs));
      } catch {
        setTimeout(finish, opts?.maxWaitMs ?? 5000);
      }

      maxTimer = setTimeout(finish, opts?.maxWaitMs ?? 12_000);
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
    maxWaitMs?: number;
    silentOnIdle?: boolean;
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
    // Configurable silence window (~1100ms) + speculative parallel LLM completeness check (0ms extra wait for complete phrases)
    const silenceMs = opts?.silenceMs ?? getSilenceTimeoutMs();
    let extendedOnce = false;
    let lastCheckedSnap = "";

    const scheduleSilenceSubmit = (candidate: string, timeoutMs: number) => {
      const cleanCand = candidate.trim();
      if (!cleanCand || cleanCand === lastTimerText) return;
      lastTimerText = cleanCand;
      cancelPendingCompletenessCheck();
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
        const snap = latestText.trim();
        if (!extendedOnce && lastCheckedSnap !== snap && !isWakeOnlyUtterance(snap) && !isStopCommand(snap)) {
          extendedOnce = true;
          lastCheckedSnap = snap;
          void defaultCheckUtteranceComplete(snap, signal).then((complete) => {
            if (resolved) return;
            if (!complete && latestText.trim() === snap) {
              silenceTimer = setTimeout(() => {
                if (!resolved) done(normalizeVoiceTranscript(latestText));
              }, 750);
            } else if (latestText.trim() === snap) {
              done(normalizeVoiceTranscript(latestText));
            }
          });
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
      markVoicePerfEvent("speech_end");
      if (silenceTimer) { clearTimeout(silenceTimer); silenceTimer = null; }
      if (maxTimer) { clearTimeout(maxTimer); maxTimer = null; }
      if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
      cleanupRec();
      const cleaned = stripTtsEcho(String(text || "").trim(), _lastTtsSpokenText);
      if (!cleaned && sawNoSpeech && !opts?.silentOnIdle) opts?.onNoSpeech?.();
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
        beginVoiceTurnPerf();
        rec = new SR();
        // continuous helps capture full "create quotation for Acme Systems" phrases
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = getSpeechLang();
        rec.maxAlternatives = 5;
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
            markVoicePerfEvent("speech_start");
            markVoicePerfEvent("first_interim");

            if (evt.results[i].isFinal) {
              markVoicePerfEvent("final_transcript");
              if (isLikelyNoise(t) && !finalText) {
                continue;
              }
              if (opts?.lastTranscript && t.toLowerCase() === opts.lastTranscript.toLowerCase()) {
                continue;
              }
              if (finalText && (finalText.toLowerCase() === t.toLowerCase() || finalText.toLowerCase().endsWith(t.toLowerCase()))) {
                continue;
              }
              if (isEchoRun(t, _lastTtsSpokenText)) {
                logEchoDebug("dropped STT (overlap/echo)", { raw: t, lastSpoken: _lastTtsSpokenText });
                continue;
              }
              finalText = mergeTranscriptFragments(finalText, t);
              interimText = "";
              latestText = finalText;
              extendedOnce = false;
              console.info("[AI-AGENT][STT]", { source: "SpeechRecognition", lang: getSpeechLang(), conf: bestConf, raw: t, finalText });
              onInterim(finalText);
              if (isStopCommand(finalText)) {
                done(finalText);
                return;
              }
              const isWakeOnly = isWakeOnlyUtterance(finalText.trim());
              scheduleSilenceSubmit(latestText, isWakeOnly ? 180 : silenceMs);
            } else {
              if (isEchoRun(t, _lastTtsSpokenText)) continue;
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
          if (latestText && !isLikelyNoise(latestText) && !isEchoRun(latestText, _lastTtsSpokenText)) {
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

    maxTimer = setTimeout(() => done(latestText ? normalizeVoiceTranscript(latestText) : ""), opts?.maxWaitMs ?? 10_000);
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
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagData, setDiagData] = useState<any>(null);
  const loadDiagnostics = useCallback(async () => {
    try {
      const r = await fetch(`${BASE}/api/agent/diagnostics`, { credentials: "include" });
      if (r.ok) setDiagData(await r.json());
    } catch { /* ignore */ }
  }, []);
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
  const modelTurnRef = useRef<(
    text: string,
    fromVoice: boolean,
    history?: Array<{ role: string; content: string }>,
  ) => Promise<void>>(async () => {});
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
  const pendingNavGroupRef = useRef<string | null>(null);
  const [memory] = useState(() => loadMemory());
  const { selectedCompany, user, hasModuleAccess } = useAuth();
  const chatHistory = useVedaHistorySync({ messages, setMessages, companyId: selectedCompany?.id, busy: thinking });
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const resolveAgentPath = useCallback(() => {
    return locationRef.current || location;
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
    return () => {
      window.removeEventListener("veda:form-action-error", onFormError);
    };
  }, [appendVoiceTurn]);

  const dispatchFill = useCallback(async (fields: Record<string, any>) => {
    const activeForm = getActiveVedaForm();
    if (activeForm && fields && typeof fields === "object") {
      const prevAll = (activeForm.getValues() || {}) as Record<string, unknown>;
      const beforeMap: Record<string, unknown> = {};
      const filled: string[] = [];
      const errors: Array<{ field: string; reason: string; expectedType?: string; validOptions?: string[] }> = [];
      for (const [k, v] of Object.entries(fields)) {
        const meta = activeForm.fields.find(
          (f) => f.name === k || f.label.toLowerCase() === k.toLowerCase(),
        );
        const key = meta ? meta.name : k;
        beforeMap[key] = prevAll[key] ?? null;
        const res = await activeForm.setValue(key, v);
        if (res.ok) filled.push(key);
        else errors.push({ field: key, reason: res.error || "validation_failed", expectedType: res.expectedType, validOptions: res.validOptions });
      }
      await new Promise((r) => setTimeout(r, 40));
      const nextAll = (activeForm.getValues() || {}) as Record<string, unknown>;
      const afterMap: Record<string, unknown> = {};
      for (const k of filled) afterMap[k] = nextAll[k] ?? null;
      const verified = errors.length === 0 && filled.length > 0 && filled.every((k) => {
        const expected = String(fields[k] ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
        const actual = String(afterMap[k] ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
        if (!expected) return true;
        if (!actual) return false;
        if (actual === expected) return true;
        const expTokens = expected.split(/\s+/);
        const actTokens = actual.split(/\s+/);
        return expTokens.every((t) => actTokens.includes(t));
      });
      return { filled, missed: errors.map((e) => e.field), errors, before: beforeMap, after: afterMap, verified };
    }
    return await fillVedaFormWithResult(fields);
  }, []);

  const handleDocumentUpdated = useCallback((payload: { docType: string; id: number; fields?: Record<string, any>; document?: any }) => {
    applyVedaDocumentCache(queryClient, payload);
  }, [queryClient]);

  const handleVedaEmail = useCallback(async (
    docType: string,
    id: number,
    recipients: string[] = [],
    docNumber?: string,
  ) => {
    const safeRecipients = Array.isArray(recipients) ? recipients.map(String).filter(Boolean) : [];
    if (!id || safeRecipients.length === 0) {
      toast({
        title: "Email not sent",
        description: "Missing document ID or recipient email address.",
        variant: "destructive",
      });
      return;
    }
    const typed = (["inv", "qt", "po", "do"].includes(docType) ? docType : "po") as VedaEmailDocType;
    toast({
      title: "Sending email…",
      description: `Preparing ${docNumber || "document"} PDF for ${safeRecipients.join(", ")}`,
    });
    const result = await vedaAutoSendDocumentEmail({
      docType: typed,
      id,
      recipients: safeRecipients,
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
  const runAmbientConversation = useCallback(async (_unusedGreeting: string, firstCommand?: string) => {
    if (convActiveRef.current) {
      voiceTimelineMark("ambient_skip_already_active", { firstCommand: firstCommand || null });
      return;
    }
    convActiveRef.current = true;
    voiceTimelineMark("ambient_start", { firstCommand: firstCommand || null, spokenGreeting: false });
    cancelSpeech();
    const ctrl = new AbortController();
    ambientAbortRef.current = ctrl;
    ambientHistoryRef.current = [];
    voiceCmdQueueRef.current = [];
    voiceCmdWaitersRef.current = [];

    try {
      _userHasInteracted = true;
      let pendingFirst = (firstCommand || "").trim();

      if (!pendingFirst) {
        setConvState("speaking");
        setConvText("");
        voiceTimelineMark("state", { convState: "speaking", wakeAck: "ready_tts" });
        await speak("Ready", ctrl.signal, "wake_greeting", { force: true });
        if (ctrl.signal.aborted || !convActiveRef.current) return;
      }

      setConvState("listening");
      setConvText(pendingFirst || "Listening…");
      voiceTimelineMark("state", { convState: "listening", wakeAck: pendingFirst ? "none" : "ready_spoken" });
      enterListening(true);

      if (pendingFirst) {
        setConvText(pendingFirst);
        voiceTimelineMark("state", { convState: "listening", followOn: pendingFirst.slice(0, 60) });
      }

      while (convActiveRef.current) {
        let command = "";
        let fromBargeIn = false;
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
          let heard = await waitForCommandOrIdle(ctrl.signal, VOICE_IDLE_ASK_MS);
          if (heard === null && !ctrl.signal.aborted && convActiveRef.current) {
            // Ask once before shutting down
            const checkIn = "Are you still there? Do you need anything else?";
            setConvState("speaking");
            setConvText("");
            await speak(checkIn, ctrl.signal, "other", { force: true });
            if (ctrl.signal.aborted || !convActiveRef.current) break;
            setConvState("listening");
            setConvText("Listening…");
            enterListening(true);
            heard = await waitForCommandOrIdle(ctrl.signal, VOICE_IDLE_SHUTDOWN_GRACE_MS);
          }
          if (heard === null) {
            voiceTimelineMark("idle_shutdown");
            break;
          }
          command = heard;
        }
        if (ctrl.signal.aborted || !convActiveRef.current) break;

        command = normalizeVoiceTranscript(command);
        if (!fromBargeIn) command = stripTtsEcho(command, _lastTtsSpokenText);

        if (!fromBargeIn && (isSpeakingRef.current || _isSpeakingTts)) {
          voiceTimelineMark("transcript_dropped", { reason: "while_speaking_flag", text: command.slice(0, 80) });
          continue;
        }
        if (!command.trim() || isLikelyNoise(command)) {
          voiceTimelineMark("transcript_dropped", { reason: "noise", text: command.slice(0, 80) });
          continue;
        }
        if (!fromBargeIn && (
          isEchoRun(command, lastAssistantReplyRef.current)
          || isEchoRun(command, _lastTtsSpokenText)
        )) {
          voiceTimelineMark("transcript_dropped", { reason: "echo_of_assistant", text: command.slice(0, 80) });
          continue;
        }
        {
          const sinceTts = _ttsFinishedTimestamp > 0 ? Date.now() - _ttsFinishedTimestamp : 99_999;
          if (sinceTts < 1600 && SHORT_AFFIRM_ECHO_RE.test(command.trim())) {
            voiceTimelineMark("transcript_dropped", { reason: "post_tts_affirmation", text: command.slice(0, 40), sinceTts });
            continue;
          }
        }
        const nowMs = Date.now();
        if (!shouldAcceptTranscript(command, lastTranscriptRef.current, nowMs)) {
          voiceTimelineMark("transcript_dropped", { reason: "duplicate_or_empty", text: command.slice(0, 80) });
          continue;
        }
        lastTranscriptRef.current = { text: command.trim(), at: nowMs };
        if (inFlightRef.current) {
          enqueueRuntimeUtterance(command);
          await new Promise((r) => setTimeout(r, 25));
          continue;
        }

        const wakeAgain = matchWakeUtterance(command);
        if (wakeAgain.hit && wakeAgain.followOn) {
          command = wakeAgain.followOn;
        } else if (wakeAgain.hit && !wakeAgain.followOn) {
          playWakeChime();
          setConvState("listening");
          setConvText("Listening…");
          enterListening(true);
          continue;
        }

        inFlightRef.current = true;
        try {
          await modelTurnRef.current(command, true, ambientHistoryRef.current);
        } finally {
          inFlightRef.current = false;
        }
        if (ctrl.signal.aborted || !convActiveRef.current) break;
      }
    } finally {
      convActiveRef.current = false;
      ambientAbortRef.current = null;
      cancelSpeech();
      endSessionToIdle();
      startVoiceRuntime({ session: false });
      await new Promise(r => setTimeout(r, 200));
      setConvState("idle");
      setConvText("");
    }
  }, [waitForCommandOrIdle]);

  const activateVedaImmediately = useCallback((followOn?: string) => {
    voiceTimelineMark("activate_veda", {
      followOn: followOn || null,
      convActive: convActiveRef.current,
      convState,
      isSpeakingTts: _isSpeakingTts,
      micPhase: getMicPhase(),
      unlocked: isVoiceUnlocked(),
    });
    playWakeChime();
    setOpen(true);
    _userHasInteracted = true;
    setConvState("listening");
    setConvText(followOn || "Listening…");
    if (convActiveRef.current) {
      voiceTimelineMark("activate_restart_active_loop");
      convActiveRef.current = false;
      ambientAbortRef.current?.abort();
      cancelSpeech({ bargeIn: true });
      setTimeout(() => runAmbientConversation("", followOn), 20);
      return;
    }
    runAmbientConversation("", followOn);
  }, [runAmbientConversation, convState]);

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
      onInterim: (live) => {
        if (convActiveRef.current && live) setConvText(live.slice(-140));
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

  // Focus + warm-up + unlock attempt when panel opened
  useEffect(() => {
    if (!open) return;
    setTimeout(() => inputRef.current?.focus(), 100);
    let cancelled = false;
    setVoiceGettingReady(true);
    void (async () => {
      await unlockVoiceAudio("panel_open");
      setVoiceUnlockNeeded(needsVoiceUnlock());
      const warm = await warmVoiceServices({ wakeGreeting: "Ready" });
      void prepareWakeGreeting("Ready");
      if (!cancelled) {
        setVoiceGettingReady(false);
        if (!warm.agent && !warm.tts) {
          setVoiceNotice("AI voice services are slow to respond — answers may take a moment");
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

  const history = messages.filter(m => m.content).map(m => ({
    role: m.role,
    content: m.content,
    ...(m.role === "assistant" && m.toolCalls?.length ? { toolCalls: m.toolCalls } : {}),
  }));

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

  const handleNavigate = useCallback((path: string, prefill: any, reason: string, key?: string): boolean => {
    const entry = key ? findNavByKey(key) : undefined;
    const normalized = resolveAccessiblePath(entry ? entry.path : normalizeNavPath(path), hasModuleAccess);
    const access = checkPathAccess(normalized, hasModuleAccess);
    if (!access.allowed) {
      const deniedMsg = `You don't have access to ${access.label || "that module"}.`;
      logNavTrace({ resolver: "denied", key, targetPath: normalized });
      setMessages(p => [...p, { id: `denied-${Date.now()}`, role: "assistant", content: deniedMsg, complete: true }]);
      return false;
    }
    unlockVedaModules();
    if (!prefill) clearVedaFormFillQueue();
    storeVedaPrefill(prefill);
    const label = entry?.label || PATH_LABELS[normalized] || catalogLabelForPath(normalized) || reason || normalized.split("/").filter(Boolean).map(s => s.charAt(0).toUpperCase() + s.slice(1)).join(" ");
    setMessages(p => p.map(m =>
      m.role === "assistant" && !m.complete
        ? { ...m, navigated: { path: normalized, label } }
        : m
    ));
    logNavTrace({ resolver: "llm", key, targetPath: normalized });
    navigate(normalized);
    dispatchDirectoryCreateIfNeeded(normalized);
    return true;
  }, [navigate, hasModuleAccess, dispatchDirectoryCreateIfNeeded]);

  const handleUiEvent = useCallback((ev: {
    type: string;
    direction?: string;
    path?: string;
    entity?: string;
    label?: string;
    confirmedDiscard?: boolean;
    query?: string;
    status?: string;
    clear?: boolean;
    field?: string;
    value?: string;
    item?: Record<string, unknown>;
    index?: number;
    description?: string;
  }) => {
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
      }
      logNavTrace({ tool: "cancelForm", closedWhat: res.closedWhat, dirty: hasUnsavedFormChanges(), confirmedDiscard: ev.confirmedDiscard });
    } else if (ev.type === "go_back") {
      if (window.history.length > 1) {
        window.history.back();
      } else {
        navigate("/dashboard");
      }
      setTimeout(() => {
        postVedaUiAck({ action: "go_back", ok: true, path: window.location.pathname, at: Date.now() });
      }, 120);
    } else if (ev.type === "scroll_page") {
      const main = document.querySelector("main") || window;
      const top = ev.direction === "top" ? 0 : ev.direction === "bottom" ? 99999 : undefined;
      if (top !== undefined) main.scrollTo({ top, behavior: "smooth" });
      else main.scrollBy({ top: ev.direction === "up" ? -420 : 420, behavior: "smooth" });
    } else if (ev.type === "close_panel") {
      setOpen(false);
    } else if (ev.type === "select_tab" && ev.label) {
      const target = ev.label.trim().toLowerCase();
      const tabs = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"], button[data-state], nav a, nav button'));
      const tab = tabs.find((el) => {
        if (el.closest("[data-veda-panel]")) return false;
        const txt = (el.textContent || "").trim().toLowerCase();
        return txt === target || txt.includes(target);
      });
      tab?.click();
    } else if (ev.type === "apply_filter") {
      if (ev.clear) {
        const searchInputs = Array.from(document.querySelectorAll<HTMLInputElement>('main input[type="search"], main input[placeholder*="Search" i]'));
        for (const inp of searchInputs) {
          const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(inp), "value")?.set;
          setter?.call(inp, "");
          inp.dispatchEvent(new Event("input", { bubbles: true }));
        }
      } else {
        if (ev.query) {
          const searchInp = document.querySelector<HTMLInputElement>('main input[type="search"], main input[placeholder*="Search" i]');
          if (searchInp) {
            const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(searchInp), "value")?.set;
            setter?.call(searchInp, ev.query);
            searchInp.dispatchEvent(new Event("input", { bubbles: true }));
          }
        }
        if (ev.status) {
          queueVedaFormFill({ status: ev.status });
        }
      }
    } else if (ev.type === "select_dropdown" && ev.field && ev.value !== undefined) {
      void dispatchFill({ [ev.field]: ev.value }).then((fillRes: any) => {
        const errs = Array.isArray(fillRes?.errors) ? fillRes.errors : [];
        const verified = fillRes?.verified !== undefined ? Boolean(fillRes.verified) : (errs.length === 0);
        postVedaUiAck({
          action: "select_dropdown",
          field: ev.field,
          ok: verified,
          verified,
          before: fillRes?.before,
          after: fillRes?.after,
          errors: errs,
          at: Date.now(),
        });
      });
    } else if (ev.type === "refresh_data") {
      void queryClient.invalidateQueries();
    } else if (ev.type === "add_line_item" && ev.item) {
      window.dispatchEvent(new CustomEvent("veda:add-line-item", { detail: ev.item }));
    } else if (ev.type === "remove_line_item") {
      window.dispatchEvent(new CustomEvent("veda:remove-line-item", { detail: { index: ev.index, description: ev.description } }));
    }
  }, [navigate, resolveAgentPath, dispatchDirectoryCreateIfNeeded, queryClient]);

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
      if (entity === "stock_items" && mode === "view" && window.location.pathname.startsWith("/stock")) {
        if (executeVedaRecordAction({ entity: "stock_items", id: ev.id, mode, name: ev.name })) {
          return;
        }
      }
      if (serverPath) {
        // Already on that page (e.g. the Employees/Assets/Stock list): navigating to the same URL doesn't
        // remount it, so a queued action would never run. Run it on the live page instead.
        if ((entity === "employees" || entity === "customers" || entity === "vendors" || entity === "assets" || entity === "stock_items" || entity === "ir8a_employers")
          && window.location.pathname === serverPath
          && executeVedaRecordAction({ entity, id: ev.id, mode, name: ev.name })) {
          return;
        }
        if (entity === "customers" || entity === "vendors" || entity === "sales_persons" || entity === "address_book" || entity === "employees" || entity === "assets" || entity === "stock_items" || entity === "ir8a_employers") {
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

  /** Offer an optional Open button for single-record lookups without auto-navigating on data queries. */
  const showOnScreen = useCallback((ev: { entity?: string; id?: number; name?: string; path?: string; label?: string }, msgId: string, _voice: boolean) => {
    if (!ev.path) return;
    const target: ShowTarget = { path: ev.path, label: ev.label || ev.path, entity: ev.entity, id: ev.id, name: ev.name };
    if (target.entity && target.id) focusRecordRef.current = { entity: target.entity, id: target.id, name: target.name || target.label };
    setMessages(p => p.map(m => m.id === msgId ? { ...m, showTarget: target } : m));
  }, []);

  const respondToPendingAction = useCallback(async (msgId: string, action: PendingActionUI, decision: "approve" | "reject") => {
    setMessages(p => p.map(m => m.id === msgId
      ? {
          ...m,
          pendingActions: (m.pendingActions || []).map(a =>
            a.id === action.id ? { ...a, status: decision === "approve" ? "approving" : "rejecting" } : a
          ),
        }
      : m));
    try {
      const r = await fetch(`${BASE}/api/agent/pending-actions/${encodeURIComponent(action.id)}/respond`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ decision, argsHash: action.argsHash }),
      });
      const data = await r.json().catch(() => ({} as any));
      if (!r.ok) {
        const msg = data?.error || data?.message || `Action ${decision} failed (${r.status}).`;
        setMessages(p => p.map(m => m.id === msgId
          ? {
              ...m,
              pendingActions: (m.pendingActions || []).map(a =>
                a.id === action.id ? { ...a, status: "failed", statusMessage: msg } : a
              ),
            }
          : m));
        return;
      }
      const nextStatus: PendingActionUI["status"] = data.status === "executed"
        ? "executed"
        : data.status === "rejected"
          ? "rejected"
          : "failed";
      const resultObj = (data.result && typeof data.result === "object") ? data.result : null;
      const statusMsg = nextStatus === "rejected"
        ? "Cancelled — action rejected by user."
        : String(resultObj?.error || resultObj?.message || "Approved and executed.");
      setMessages(p => p.map(m => m.id === msgId
        ? {
            ...m,
            pendingActions: (m.pendingActions || []).map(a =>
              a.id === action.id ? { ...a, status: nextStatus, statusMessage: statusMsg } : a
            ),
          }
        : m));
      if (nextStatus === "executed" && resultObj) {
        if (resultObj._navigate) handleNavigate(resultObj._navigate.path, resultObj._navigate.prefill, resultObj._navigate.reason || "");
        else if (typeof resultObj.navigatePath === "string" && resultObj.navigatePath) handleNavigate(resultObj.navigatePath, null, resultObj.docNumber || "");
        if (resultObj._formAction?.action) dispatchVedaFormAction(resultObj._formAction.action);
        if (resultObj._openRecord) handleRecordEvent({ type: "open_record", ...resultObj._openRecord });
        if (resultObj._triggerEmail) {
          const emailPayload = typeof resultObj._triggerEmail === "object" && resultObj._triggerEmail !== null
            ? resultObj._triggerEmail
            : resultObj;
          void handleVedaEmail(
            String(emailPayload.docType || "inv"),
            Number(emailPayload.id),
            Array.isArray(emailPayload.recipients) ? emailPayload.recipients : [],
            emailPayload.docNumber ? String(emailPayload.docNumber) : undefined,
          );
        }
        if (resultObj._documentUpdated) handleDocumentUpdated(resultObj._documentUpdated);
        void queryClient.invalidateQueries();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to submit approval.";
      setMessages(p => p.map(m => m.id === msgId
        ? {
            ...m,
            pendingActions: (m.pendingActions || []).map(a =>
              a.id === action.id ? { ...a, status: "failed", statusMessage: msg } : a
            ),
          }
        : m));
    }
  }, [handleNavigate, handleRecordEvent, handleVedaEmail, handleDocumentUpdated, queryClient]);

  const runTurn = useCallback(async (
    text: string,
    fromVoice = false,
    historyOverride?: Array<{ role: string; content: string; toolCalls?: string[] }>,
  ) => {
    const modelText = normalizeVoiceTranscript(text).trim();
    if (!modelText) return;

    _userHasInteracted = true;
    const uid = `u-${Date.now()}`;
    const aid = `a-${Date.now() + 1}`;
    const turnHistory = historyOverride || history;
    setMessages(p => [
      ...p,
      { id: uid, role: "user", content: modelText, fromVoice },
      { id: aid, role: "assistant", content: "", toolCalls: [] },
    ]);
    setInput("");
    setThinking(true);
    if (fromVoice) setConvState("processing");
    cancelSpeech();
    abortRef.current = new AbortController();
    let streamedText = "";
    let finalResponse = "";
    const voiceReplyWanted = fromVoice || handsFree;
    const sentenceSpeaker = voiceReplyWanted
      ? createSentenceSpeaker(
          abortRef.current.signal,
          fromVoice && convActiveRef.current
            ? (interruptCmd) => {
                if (!interruptCmd || interruptCmd === "stop") return;
                enqueueRuntimeUtterance(interruptCmd);
              }
            : undefined,
        )
      : null;
    try {
      await streamChat(
        [...turnHistory.filter(m => m.content), { role: "user", content: modelText }],
        memory,
        chunk => {
          finalResponse = chunk;
          setMessages(p => p.map(m => m.id === aid ? { ...m, content: finalResponse } : m));
          if (fromVoice) setConvText(finalResponse.slice(-150));
        },
        tool => setMessages(p => p.map(m => m.id === aid ? { ...m, toolCalls: [...(m.toolCalls ?? []), tool] } : m)),
        (path, prefill, reason, key) => handleNavigate(path, prefill, reason, key),
        abortRef.current.signal,
        dispatchFill,
        action => dispatchVedaFormAction(action),
        handleDocumentUpdated,
        (docType, id, recipients, docNumber) => {
          void handleVedaEmail(docType, id, recipients, docNumber);
        },
        resolveAgentPath(),
        selectedCompany?.id,
        handleUiEvent,
        event => event.type === "show" ? showOnScreen(event, aid, fromVoice) : handleRecordEvent(event, aid),
        event => {
          if (event.type === "plan" && Array.isArray(event.steps)) {
            setMessages(p => p.map(m => m.id === aid ? { ...m, planSteps: event.steps as Message["planSteps"] } : m));
          }
          if (event.type === "progress" && event.message) {
            setMessages(p => p.map(m => m.id === aid ? { ...m, progressNote: String(event.message) } : m));
          }
          if (event.type === "verify") {
            setMessages(p => p.map(m => m.id === aid ? {
              ...m,
              verified: Boolean(event.verified),
              verifyClaim: String(event.claim || ""),
            } : m));
          }
        },
        delta => {
          streamedText += delta;
          if (!finalResponse) {
            setMessages(p => p.map(m => m.id === aid ? { ...m, content: streamedText } : m));
            if (fromVoice) setConvText(streamedText.slice(-150));
          }
          if (sentenceSpeaker) {
            setThinking(false);
            sentenceSpeaker.push(delta);
          }
        },
        action => {
          setMessages(p => p.map(m => m.id === aid ? {
            ...m,
            pendingActions: [...(m.pendingActions ?? []), { ...action, status: "pending" }],
          } : m));
        },
      );
      const reply = (finalResponse || streamedText).trim();
      setMessages(p => p.map(m => m.id === aid
        ? { ...m, complete: true, content: reply || m.content || "The AI service returned no response." }
        : m));
      ambientHistoryRef.current = [
        ...turnHistory.filter(m => m.content),
        { role: "user", content: modelText },
        ...(reply ? [{ role: "assistant", content: reply }] : []),
      ].slice(-16);
      // Clear Thinking before TTS playback begins so Thinking and Speaking never overlap.
      setThinking(false);
      if (reply) {
        lastAssistantReplyRef.current = reply;
        if (sentenceSpeaker) {
          if (!sentenceSpeaker.spokeAny) {
            sentenceSpeaker.push(reply);
          }
          await sentenceSpeaker.flush();
          markVoicePerfEvent("audio_play_end");
          const snap = snapshotVoiceTurnPerf();
          if (snap) {
            void fetch(`${BASE}/api/agent/voice-telemetry`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ traceId: snap.traceId, metrics: snap }),
            }).catch(() => {});
          }
        }
      }
    } catch (error) {
      sentenceSpeaker?.stop();
      setThinking(false);
      if (!(error instanceof Error && error.name === "AbortError")) {
        console.error("[assistant] model request failed:", error);
        const failure = error instanceof Error && error.message
          ? error.message
          : "The AI service could not complete the request. Please check provider configuration and try again.";
        const reply = (finalResponse || streamedText).trim();
        setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, content: reply || failure } : m));
        if (fromVoice || handsFree) await speak(reply || failure);
      } else {
        const reply = (finalResponse || streamedText).trim();
        setMessages(p => p.map(m => m.id === aid ? { ...m, complete: true, content: reply || m.content } : m));
      }
    } finally {
      setThinking(false);
      if (fromVoice && convActiveRef.current) {
        setConvText("");
        setConvState("listening");
      }
      abortRef.current = null;
    }

    return;

  }, [history, memory, handleNavigate, resolveAgentPath, dispatchFill, selectedCompany?.id, handleDocumentUpdated, handleVedaEmail, handsFree, handleUiEvent, handleRecordEvent, showOnScreen]);
  modelTurnRef.current = runTurn;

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

  // Panel mic: unlocks audio on tap, stays listening across turns, asks once on idle timeout, then shuts down cleanly.
  const mic = async () => {
    if (thinking || transcribing) return;
    _userHasInteracted = true;
    void unlockVoiceAudio("mic_tap");
    // Second tap only cancels if already listening (escape hatch)
    if (panelListening || convState === "listening") {
      panelListenAbortRef.current?.abort();
      cancelSpeech();
      // A voice conversation shows the same Listening state: the tap ends it too.
      if (convActiveRef.current) stopConversation();
      setPanelListening(false);
      setConvState("idle");
      setConvText("");
      return;
    }
    // One microphone owner. The wake-word listener (and any active conversation) must let go,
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
    let askedIdle = false;
    try {
      while (!ctrl.signal.aborted) {
        setConvState("listening");
        setConvText("");
        const interrupted = panelInterrupt.current;
        const t = interrupted || await listenForCommand(text => setConvText(text), ctrl.signal, {
          lastTranscript: lastSpokenWordsRef.current,
          maxWaitMs: askedIdle ? VOICE_IDLE_SHUTDOWN_GRACE_MS : VOICE_IDLE_ASK_MS,
          silentOnIdle: true,
        });
        if (ctrl.signal.aborted) break;
        panelInterrupt.current = "";
        const trimmed = String(t || "").trim();
        if (!trimmed) {
          if (!askedIdle) {
            askedIdle = true;
            const checkIn = "Are you still there? Do you need anything else?";
            appendVoiceTurn(undefined, checkIn);
            setConvState("speaking");
            setConvText("");
            await speak(checkIn, ctrl.signal, "other", { force: true });
            continue;
          }
          // Still no voice command after asking -> shut down cleanly to idle
          break;
        }
        askedIdle = false;
        if (isStopCommand(trimmed)) {
          break;
        }
        lastSpokenWordsRef.current = trimmed;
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
            onClick={() => {
              const next = !diagOpen;
              setDiagOpen(next);
              if (next) void loadDiagnostics();
            }}
            title="AI Performance Diagnostics"
            className={cn(
              "w-7 h-7 flex items-center justify-center rounded-lg transition-colors",
              diagOpen
                ? "text-primary bg-primary/10"
                : "text-muted-foreground hover:text-foreground hover:bg-muted",
            )}
          >
            <Activity className="h-3.5 w-3.5" />
          </button>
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

      {/* Optional Developer Performance Diagnostics */}
      {diagOpen && (
        <div className="px-3 py-2 border-b border-border bg-muted/40 text-[11px] space-y-1 shrink-0">
          <div className="flex items-center justify-between font-medium text-foreground">
            <span>Model: {diagData?.configuredModel || "—"}</span>
            <button
              type="button"
              onClick={() => void loadDiagnostics()}
              className="text-[10px] px-1.5 py-0.5 rounded bg-background border border-border hover:bg-muted"
            >
              Refresh
            </button>
          </div>
          {diagData?.summary ? (
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-muted-foreground">
              <span>STT: {diagData.sttEngine || "browser"}</span>
              <span>Active/Cancel: {diagData.activeRequests ?? 0}/{diagData.cancelledCount ?? 0}</span>
              <span>Median: {diagData.summary.medianMs ?? "—"} ms</span>
              <span>P95: {diagData.summary.p95Ms ?? "—"} ms</span>
              <span>TTFT Med: {diagData.summary.ttftMedianMs ?? "—"} ms</span>
              <span>TTS Med: {diagData.ttsMedianMs ?? "—"} ms</span>
              <span>Tools/Msg: {diagData.totalToolCalls ?? 0}/{diagData.totalModelCalls ?? 0}</span>
              <span>Timeouts: {diagData.timeoutCount ?? 0}</span>
            </div>
          ) : (
            <div className="text-muted-foreground">Loading telemetry…</div>
          )}
        </div>
      )}

      {/* Content */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto overflow-x-hidden min-h-0 px-4 py-4">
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
                "flex gap-2.5 min-w-0",
                msg.role === "user" ? "justify-end" : "justify-start",
              )}>
                {msg.role === "assistant" && (
                  <div className="shrink-0 w-6 h-6 rounded-lg bg-gradient-to-tr from-blue-600 via-indigo-500 to-sky-400 text-white flex items-center justify-center mt-0.5 shadow-xs">
                    <Sparkles className="h-3 w-3" />
                  </div>
                )}

                <div className={cn(
                  "flex flex-col gap-1.5 min-w-0",
                  msg.role === "user" ? "items-end max-w-[80%]" : "items-start max-w-[85%]",
                )}>
                  {/* Tool badges */}
                  {msg.toolCalls && msg.toolCalls.length > 0 && (
                    <div className="flex flex-wrap gap-1 max-w-full min-w-0">
                      {msg.toolCalls.map((tc, i) => {
                        const done = !!msg.complete;
                        const icon = done
                          ? <CheckCircle2 className="h-2.5 w-2.5 text-emerald-500" />
                          : tc === "getFinancialStats" ? <BarChart2 className="h-2.5 w-2.5" />
                          : tc === "navigateTo" ? <Navigation className="h-2.5 w-2.5" />
                          : <Loader2 className="h-2.5 w-2.5 animate-spin" />;
                        return (
                          <span key={i} className={cn(
                            "text-xs rounded-full px-2 py-0.5 flex items-center gap-1 border max-w-full min-w-0",
                            done
                              ? "bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-400"
                              : "bg-muted border-border text-muted-foreground",
                          )}>
                            {icon}
                            <span className="truncate">{done ? (TOOL_LABELS[tc] || tc) : "Working…"}</span>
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

                  {/* Pending Consequential Action Approval Cards */}
                  {msg.pendingActions && msg.pendingActions.length > 0 && (
                    <div className="w-full space-y-2 my-1">
                      {msg.pendingActions.map((act) => {
                        const isPending = !act.status || act.status === "pending";
                        const busy = act.status === "approving" || act.status === "rejecting";
                        return (
                          <div key={act.id} className="rounded-xl border border-amber-300/70 bg-amber-50/70 dark:border-amber-700/60 dark:bg-amber-950/30 p-2.5 text-xs space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-foreground">Approval required: {TOOL_LABELS[act.tool] || act.tool}</span>
                              <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-200/60 dark:bg-amber-800/60 text-amber-900 dark:text-amber-200">
                                {act.risk}
                              </span>
                            </div>
                            <div className="text-foreground/90">{act.summary}</div>
                            {act.statusMessage && (
                              <div className={cn("text-[11px]", act.status === "executed" ? "text-emerald-700 dark:text-emerald-400" : act.status === "failed" ? "text-destructive" : "text-muted-foreground")}>
                                {act.statusMessage}
                              </div>
                            )}
                            {(isPending || busy) && (
                              <div className="flex items-center gap-2 pt-0.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void respondToPendingAction(msg.id, act, "approve")}
                                  className="px-2.5 py-1 rounded-md bg-primary text-primary-foreground text-[11px] font-medium hover:opacity-90 disabled:opacity-50"
                                >
                                  {act.status === "approving" ? "Executing…" : "Approve & Execute"}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void respondToPendingAction(msg.id, act, "reject")}
                                  className="px-2.5 py-1 rounded-md border border-border bg-background text-[11px] font-medium hover:bg-muted disabled:opacity-50"
                                >
                                  {act.status === "rejecting" ? "Cancelling…" : "Reject"}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Bubble */}
                  {(msg.content || msg.role === "assistant") && (
                    <div className={cn(
                      "text-sm leading-relaxed max-w-full min-w-0 overflow-hidden break-words [overflow-wrap:anywhere]",
                      msg.role === "user"
                        ? "bg-primary text-primary-foreground px-3.5 py-2.5 rounded-2xl rounded-tr-sm"
                        : "text-foreground bg-muted/30 px-3.5 py-2.5 rounded-2xl rounded-tl-sm border border-border/40",
                    )}>
                      {msg.content ? (
                        <MarkdownText text={msg.content} />
                      ) : msg.complete ? (
                        <span className="text-muted-foreground">The AI service returned no response.</span>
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

            {/* Assistant Thinking / Processing (mutually exclusive with Listening and Speaking) */}
            {(thinking || convState === "processing") && !panelListening && convState !== "listening" && !vedaTalking && convState !== "speaking" && getMicPhase() !== "SPEAKING" && (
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
