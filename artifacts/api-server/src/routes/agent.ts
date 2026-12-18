import { quickRead, verifiedQuickAnswer } from "../lib/ai-agent-quick-read.js";
import { Router, type IRouter } from "express";
import { appPagesPromptBlock, findCreateForm, matchAppRoute, sanitizeAppRoutes, sanitizePageCatalog, sanitizeScreenControls, screenControlsPromptLine, enginePagesPrompt, type ClientPage, type ClientRoute } from "../lib/ai-agent-page-catalog.js";
import express from "express";
import {
  db, invoicesTable, quotationsTable, customersTable, stockItemsTable,
  settingsTable, purchaseOrdersTable, vendorsTable, deliveryOrdersTable,
  vendorInvoicesTable, grnTable, creditNotesTable, debitNotesTable, salesOrdersTable, pool,
} from "@workspace/db";
import { eq, and, ilike, or, desc, SQL, ne, sql } from "drizzle-orm";
import { guardModelText, unavailable } from "../lib/ai-agent-metric-answer.js";
import { hideAppPaths, pageNameLookup } from "../lib/ai-agent-hide-paths.js";
import { NO_FIELDS_ERROR, normalizeFillFields } from "../lib/ai-agent-fill-args.js";
import { showForTool, type ShowTarget } from "../lib/ai-agent-show.js";
import {
  DATA_ENTITIES,
  executeCountRecords,
  executeQueryMetric,
  executeListRecords,
  executeGetRecord,
  executeSearchRecords,
} from "../lib/ai-agent-data-tools.js";
import { buildAgentSystemPrompt, buildGatewayCompactSystemPrompt, buildGatewayQaSystemPrompt, buildVedaGrounding, buildVedaLiveContextBlock, buildVedaSystemPrompt } from "../lib/ai-agent-system-prompt.js";
import { readVedaTextConfig, vedaAgentName, vedaGatewayConfig, vedaTimezone } from "../lib/ai-agent-config.js";
import { canonicalAssistantText, getCompanyAssistant, isRemovedSpeakingVoice, type AssistantConfig } from "../lib/ai-assistant.js";
import { fuzzyRankRecords, stripNameQueryFiller } from "../lib/ai-agent-name-search.js";
import { openai, getAssistantChat } from "@workspace/integrations-openai-ai-server";
import {
  getTtsBreakerState,
  isTtsCircuitOpen,
  ensureGatewayModel,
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
  openRecordPath,
  scopeEntityToCurrentPath,
} from "../lib/ai-agent-entity-registry.js";
import { canAccessEntity, loadCompanyTxnMode } from "../lib/ai-agent-access.js";
import { customerReceivablesForName } from "../lib/ai-agent-customer-ar.js";
import { focusPromptLine, parseFocusHint, resolveFocus } from "../lib/ai-agent-record-focus.js";
import { createBlockedByOpenForm, createBlockedMessage } from "../lib/ai-agent-form-targets.js";
import { createAgentRun } from "../lib/agent-engine-client.js";
import { sanitizeMenu, sanitizeMetrics, sanitizeScreen, sanitizeSections, screenAfterLoad, screenIntentFor, screenOutcome } from "../lib/ai-agent-screen-check.js";
import {
  brainMessage,
  brainOwner,
  brainTools,
  claimsChange,
  promisesAction,
  actNowMessage,
  wordsNowMessage,
  freshAnswerMessage,
  BrainTurnSuperseded,
  claimBrainTurn,
  releaseBrainTurn,
  driveBrainTurn,
  savePendingBrainRun,
  takePendingBrainRun,
  toolSucceeded,
  vedaBrainEnabled,
} from "../lib/ai-agent-brain.js";
import { READ_ONLY_TOOL_NAMES, changesStoredData } from "../lib/ai-agent-tool-registry.js";
import { isMemoryTool, memoryTools, runMemoryTool } from "../lib/ai-agent-memory-tools.js";
import {
  engineHistoryFromMessages, earlierMessagesLine,
  engineSessionId,
} from "../lib/ai-agent-agent-route.js";
import { speechToText, ensureCompatibleFormat } from "@workspace/integrations-openai-ai-server/audio";
import { nextDocNumber } from "../lib/running-numbers.js";
import { adjustItemStockInWarehouse, resolveWarehouseId } from "../lib/inventory-service.js";
import { recordStockPurchasePrice } from "../lib/stock-purchase-price.js";
import { matchesItem, summarizeSalesHistory, type HistoryDoc, type StockFact } from "../lib/ai-agent-sales-history.js";
import {
  authorizeTool,
  filterTools,
  hasModuleAccess,
  hasPermission,
  loadAgentAuthContext,
  permissionContextBlock,
  type AgentAuthContext,
} from "../lib/agent-rbac.js";
import { rememberTurnAsync } from "../lib/ai-agent-memory-vectors.js";
import { listConversation, saveConversationMessages } from "../lib/ai-agent-conversation-log.js";
import { VedaOrchestrator } from "../lib/ai-agent-orchestrator.js";
import { recordUiAck, awaitUiAck, latestUiAck, waitForSaveAck, type UiAck } from "../lib/ai-agent-ui-ack.js";
import { normalizeDateArgs } from "../lib/ai-agent-date-args.js";
import { asksToSaveNow, hasSaveAccess, rememberSaveAccess, restoreSaveAccess, shouldSaveInsteadOfAsking, saveNowMessage, setSaveAccess, turnPreApproval } from "../lib/ai-agent-save-access.js";
import { interruptedContextLine } from "../lib/ai-agent-interrupt.js";
import { sanitizeScrollDetail, scrollTargetFor } from "../lib/ai-agent-scroll-target.js";
import { saveStopReason, stopReasonFor, type StepResult } from "../lib/ai-agent-stop-reason.js";
import {
  checkPageAction, clearFileWindow, isConfirmImportLabel, isConfirmImportText,
  noteFileWindow, notePageAction, opensFileWindow, pageActionForLabel,
} from "../lib/ai-agent-page-action-guard.js";
import { capturePageScreenshot, assertSelectorOnUrl } from "../lib/ai-agent-browser-verify.js";
import { selectToolsForTurn, turnTextForToolSelection } from "../lib/ai-agent-tool-select.js";
import { claimsDataChange, isReadOnlyTool } from "../lib/ai-agent-verify.js";
import { resolveEmailArgs } from "../lib/ai-agent-email-target.js";
import { stepLabelFor } from "../lib/ai-agent-step-label.js";
import { dedupeReplySentences, emptyReplyText, hasNoWords, honestReply, reasonFromUser, repeatsEarlierReply, replyNotYetSaid, VOID_REASON_NEEDED, type TurnStep } from "../lib/ai-agent-turn-reply.js";
import { asksConfirmation, confirmedQuestion, coveredByYes, doItNowMessage, isPlainYes, questionBeforeLatestUser, yesToChoice, yesToChoiceMessage, newMessageNote } from "../lib/ai-agent-confirm-loop.js";
import { confirmedRename, matchesRename, renameProposal } from "../lib/ai-agent-confirm-loop.js";
import { falseFieldClaims, fieldTruthMessage } from "../lib/ai-agent-form-truth.js";
import { BULK_FILL_TOOL, BULK_STEP_NO_QUESTIONS, BULK_STEP_TOOLS, bulkFillState, bulkFillStepMessage, bulkFillSummary, bulkFillTargets, dropAnythingElse, pageName, saveBulkFillState, unfinishedBulkFillLine } from "../lib/ai-agent-bulk-fill.js";
import { batchStillPending, finishBatchMessage, itemsLeft, pendingBatchFromQuestion, type BatchCall, type PendingBatch } from "../lib/ai-agent-pending-batch.js";
import { isEmailAddress, normalizeEmailAddress } from "../lib/ai-agent-email-address.js";
import {
  syncFormSessionFromClient,
  formatFormSessionForPrompt,
  type ClientFormSnapshot,
} from "../lib/ai-agent-form-session.js";
import { AGENT_TOOLS } from "../lib/ai-agent-catalog.js";
import { isOrganizationTool, organizationView, runOrganizationTool } from "../lib/ai-agent-organization-tools.js";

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



const TIMESHEETS_UNAVAILABLE = "Timesheets aren't stored on the server yet, so I can't look them up";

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
  try { return (await getCompanyAssistant(companyId)).agentName || vedaAgentName(); } catch { return vedaAgentName(); }
}

/** Same screen: same path, ignoring query string, trailing slash and case. */
function samePagePath(a: unknown, b: unknown): boolean {
  const norm = (p: unknown) => String(p ?? "").split(/[?#]/)[0].replace(/\/+$/, "").toLowerCase() || "/";
  return typeof a === "string" && a.startsWith("/") && norm(a) === norm(b);
}

async function executeTool(
  name: string,
  args: any,
  companyId: number,
  userId: number,
  auth: AgentAuthContext,
  currentPath?: string,
  turn?: {
    screenState?: () => unknown;
    settledScreenState?: () => Promise<unknown>;
    userText?: () => string;
    /** The user's recent messages, newest last (a void reason must come from them). */
    userTexts?: () => string[];
    /** The app's own page list and routes, sent by the browser this turn. */
    pages?: ClientPage[];
    routes?: ClientRoute[];
    /** "label|row" of clicks the browser could not do this turn: the same click is not sent again. */
    failedClicks?: Set<string>;
    submittedThisTurn?: boolean;
  },
): Promise<any> {
  const denied = authorizeTool(auth, name, args || {}, currentPath);
  if (denied) return denied;

  // The screen as the browser last reported it: read, never guessed.
  if (name === "getScreenState") {
    if (turn?.settledScreenState) return turn.settledScreenState();
    return turn?.screenState ? turn.screenState() : { ok: false, reason: "screen_not_reported" };
  }

  if (looksLikeTimesheetsRequest(name, args, currentPath)) {
    return { error: TIMESHEETS_UNAVAILABLE, denied: true, reason: "timesheets_local_only" };
  }

  // "Open X" while the user is already on X: nothing to open. Say so, as a person would,
  // instead of reloading the page and announcing it again.
  if (name === "navigateTo" && currentPath && !args?.__checkedSamePage) {
    const result = await executeTool(name, { ...(args || {}), __checkedSamePage: true }, companyId, userId, auth, currentPath, turn);
    if (result?._navigate && !result.prefill && samePagePath(result.path, currentPath)) {
      return {
        alreadyThere: true,
        path: result.path,
        note: "The user is already on this page, so nothing was opened. If they asked for more than opening it (create, fill, save, find…), carry on with that now in this turn without asking. Only if they just asked to open it: tell them briefly they are already here and ask what they want to do on it.",
      };
    }
    return result;
  }

  // Projects > Organizations & Sites (company-scoped; access already checked above)
  if (isOrganizationTool(name)) return runOrganizationTool(name, args || {}, companyId);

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
          const names = [...new Set(fromPos.map((r: { vendorName?: string | null }) => r.vendorName).filter(Boolean))];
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

    case "getSalesHistory": {
      // Facts for suggestions: what this company quoted and invoiced, to whom, at what price, with
      // cost and stock. Only the documents this user may view; the model decides what to suggest.
      const customer = String(args.customerName || args.customer || "").trim();
      const item = String(args.item || args.itemName || "").trim();
      const months = Math.min(Math.max(Number(args.months) || 12, 1), 36);
      const since = new Date(Date.now() - months * 31 * 86_400_000);
      const seeQuotes = hasPermission(auth, "quotations", "view");
      const seeInvoices = hasPermission(auth, "invoices", "view");
      if (!seeQuotes && !seeInvoices) {
        return { error: "You don't have access to quotations or invoices.", denied: true };
      }
      const pick = async (kind: HistoryDoc["kind"], t: any, numberCol: string): Promise<HistoryDoc[]> => {
        const rows = await db.select({
          number: t[numberCol], customerName: t.customerName, issueDate: t.issueDate, createdAt: t.createdAt,
          status: t.status, currency: t.currency, paymentTerms: t.paymentTerms, items: t.items,
        }).from(t).where(and(
          eq(t.companyId, companyId), eq(t.isDeleted, 0), sql`${t.createdAt} >= ${since.toISOString()}`,
          ...(customer ? [tokenOr(t.customerName, customer)] : []),
        )).orderBy(desc(t.createdAt)).limit(200);
        return rows.map((r: any) => ({
          kind, number: String(r.number || ""), customerName: String(r.customerName || ""),
          date: String(r.issueDate || (r.createdAt ? new Date(r.createdAt).toISOString() : "")).slice(0, 10),
          status: String(r.status || ""), currency: String(r.currency || ""), paymentTerms: r.paymentTerms, items: r.items,
        }));
      };
      const docs = [
        ...(seeQuotes ? await pick("quotation", quotationsTable, "qtNumber") : []),
        ...(seeInvoices ? await pick("invoice", invoicesTable, "invNumber") : []),
      ];
      // List price, cost and stock for the items found (only with item-master access).
      let stock: StockFact[] = [];
      if (hasPermission(auth, "stock_items", "view")) {
        const rows = await db.select({
          code: stockItemsTable.code, name: stockItemsTable.name, unitPrice: stockItemsTable.unitPrice,
          purchasePrice: stockItemsTable.purchasePrice, stockQty: stockItemsTable.stockQty, uom: stockItemsTable.uom,
        }).from(stockItemsTable).where(and(
          eq(stockItemsTable.companyId, companyId),
          ...(item ? [or(tokenOr(stockItemsTable.name, item), tokenOr(stockItemsTable.code, item)) as SQL] : []),
        )).limit(item ? 10 : 500);
        stock = rows.map((r: any) => ({
          code: String(r.code || ""), name: String(r.name || ""), listPrice: Number(r.unitPrice) || 0,
          cost: Number(r.purchasePrice) || 0, inStock: Number(r.stockQty) || 0, uom: String(r.uom || ""),
        })).filter((s) => !item || matchesItem({ item: s.name, partNumber: s.code }, item));
      }
      return {
        period: `last ${months} months`,
        ...(customer ? { customer } : {}),
        ...(item ? { item } : {}),
        ...(!seeQuotes ? { notIncluded: "quotations (no access)" } : !seeInvoices ? { notIncluded: "invoices (no access)" } : {}),
        ...summarizeSalesHistory(docs, { item: item || undefined, stock }),
      };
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
      return await executeQueryMetric(String(args.metric || ""), args.period,
        { ...(args.filters || {}), ...(args.byMonth === true ? { byMonth: true } : {}) }, companyId, auth);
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
      const rawEntity = scopeEntityToCurrentPath(String(args.entity || "employees").trim(), currentPath);
      const id = Number(args.id);
      const mode = String(args.mode || "view");
      if (!Number.isInteger(id) || id <= 0) return { error: "Valid numeric record id is required." };
      const { txnMode } = await loadCompanyTxnMode(companyId);
      const access = canAccessEntity(auth, rawEntity, txnMode);
      if (!access.allowed) {
        return { error: access.error, denied: true, reason: access.reason, txnMode };
      }
      const entity = mode === "payslip" && access.entity.key === "employees" ? "payroll" : access.entity.key;
      // Verify the record exists to avoid wrong-id / wrong-entity opens (e.g. 404s).
      try {
        const cfg = DATA_ENTITIES[entity] || (entity === "payroll" ? DATA_ENTITIES["employees"] : null);
        const table = cfg?.table;
        if (table) {
          const exists = await pool.query(
            `SELECT id FROM ${table} WHERE id = $1 AND company_id = $2${cfg?.softDelete ? " AND COALESCE(is_deleted, 0) = 0" : ""} LIMIT 1`,
            [id, companyId],
          );
          if (!exists.rows[0]) {
            return { error: `No ${entity} record found with id ${id} for this company. Use searchRecords/getRecord for entity "${entity}" to get the correct id, then retry.` , notFound: true, entity, id };
          }
        }
      } catch {
        // If verification fails (unknown table etc.), fall through to navigation attempt.
      }
      const path = openRecordPath(entity, id, txnMode, mode === "edit" ? "edit" : "view");
      return { _openRecord: true, entity, id, mode, name: String(args.name || ""), path, txnMode };
    }

    case "searchRecords": {
      const scopedEntity = args.entity
        ? scopeEntityToCurrentPath(String(args.entity), currentPath)
        : scopeEntityToCurrentPath("", currentPath) || undefined;
      return await executeSearchRecords(String(args.query || ""), scopedEntity, companyId, auth);
    }

    case "getFinancialStats": {
      return executeQueryMetric("profit_loss", args.period, args.filters, companyId, auth);
    }

    case "fillCurrentForm": {
      // Any shape the model sent (object, JSON text, list of key/value, flat): see veda-fill-args.
      const fields = normalizeFillFields(args);
      if (Object.keys(fields).length === 0) return { error: NO_FIELDS_ERROR, filled: false };
      for (const [k, v] of Object.entries(fields)) {
        if (typeof v === "string") {
          fields[k] = v.replace(/\s*\[(?:GUIDED|CONVERSATIONAL)[^\]]*\][\s\S]*$/i, "").trim();
        }
      }
      // Dates go to the browser as YYYY-MM-DD ("20 July 2026", "20-07-2026", spoken dates).
      Object.assign(fields, normalizeDateArgs(fields));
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
      // Common field aliases from natural language.
      if (fields.notes && !fields.termsAndConditions) fields.termsAndConditions = String(fields.notes);
      if (fields.termsAndConditions && !fields.notes) fields.notes = String(fields.termsAndConditions);
      if (fields.additionalInformation && !fields.notes) {
        fields.notes = String(fields.additionalInformation);
        fields.termsAndConditions = String(fields.additionalInformation);
        delete fields.additionalInformation;
      }
      if (fields.additional_information && !fields.notes) {
        fields.notes = String(fields.additional_information);
        fields.termsAndConditions = String(fields.additional_information);
        delete fields.additional_information;
      }
      if (fields.cost !== undefined && fields.purchaseValue === undefined) fields.purchaseValue = fields.cost;
      if (fields.purchaseValue !== undefined && fields.cost === undefined) fields.cost = fields.purchaseValue;
      if (turn) turn.submittedThisTurn = false;
      return { _fillForm: true, fields, summary: args.summary };
    }

    case "submitCurrentForm": {
      if (turn?.submittedThisTurn) {
        return {
          ok: false,
          error: "duplicate_submit",
          note: "This form was already submitted in this turn. Report the save result or validation errors instead of submitting again.",
        };
      }
      if (turn) turn.submittedThisTurn = true;
      return { _formAction: true, action: "save", summary: args.summary, _turn: turn };
    }

    case "previewCurrentDocument": {
      return { _formAction: true, action: "preview", summary: args.summary };
    }

    case "downloadCurrentDocument": {
      return { _formAction: true, action: "download", summary: args.summary };
    }

    case "fillAllPagesWithDummyData": {
      // The chat turn runs this job itself (Agent Engine path); without the engine it cannot.
      return { ok: false, error: "Filling every page needs the Agent Engine. Fill one form at a time instead." };
    }

    case "setSaveAccess": {
      // "Don't ask me, just save" (allow true) or "ask me before saving again" (allow false).
      const allow = args.allow !== false && String(args.allow).toLowerCase() !== "false";
      const grant = setSaveAccess(brainOwner(companyId, userId), allow);
      return {
        _saveAccess: true,
        ok: true,
        saveWithoutAsking: grant.allow,
        until: grant.until ? new Date(grant.until).toISOString() : null,
        note: grant.allow
          ? "From now on save, create and post without asking. Void, send and organization changes still ask; delete stays off."
          : "Saving asks for approval again.",
      };
    }

    case "pageAction": {
      let action = String(args.action || "").toLowerCase();
      if (!["export", "import", "print", "confirm_import"].includes(action)) return { error: "action must be export, import, print or confirm_import." };
      const format = ["excel", "csv", "pdf"].includes(String(args.format || "").toLowerCase()) ? String(args.format).toLowerCase() : undefined;
      const label = String(args.label || "").replace(/\s+/g, " ").trim().slice(0, 60) || undefined;
      // Export only the rows matching this text: the page's own search box is filled first.
      const search = action === "export" ? String(args.search || "").replace(/\s+/g, " ").trim().slice(0, 60) || undefined : undefined;
      const owner = brainOwner(companyId, userId);
      // "Click Import" / "import them" with rows staged: add those rows; never a second import or a
      // "done a moment ago" refusal (the window was opened by the import just before).
      if (action === "import" && String(args.source || "").toLowerCase() !== "sample" && isConfirmImportText(turn?.userText?.() || "")) {
        action = "confirm_import";
      }
      if (action === "confirm_import") {
        clearFileWindow(owner);
        return { _pageAction: true, action, summary: args.summary || "Importing the rows ready in the import window" };
      }
      // Only what the user asked now: not again for an e-mail request, not twice in a row.
      // Import from the page's built-in sample file: no file window opens.
      const source = action === "import" && String(args.source || "").toLowerCase() === "sample" ? "sample" : undefined;
      const kind = source ? `${action}:${source}` : action;
      const check = checkPageAction(owner, kind, format, String(currentPath || ""), turn?.userText?.() || "", Date.now(), search);
      if (!check.ok) return { error: check.error, notRun: true, note: check.note };
      if (action === "import" && !source) noteFileWindow(owner);
      return {
        _pageAction: true, action, format, ...(source ? { source } : {}), ...(label ? { label } : {}), ...(search ? { search } : {}),
        // Noted as done only once the browser confirms it (a menu left open is not an export).
        _done: { owner, kind, format, path: String(currentPath || ""), search },
        summary: args.summary || (source ? "Loading the sample file into the import preview" : `${action[0].toUpperCase()}${action.slice(1)}${format ? ` (${format})` : ""}`),
      };
    }

    case "clickControl":
    case "clickUiControl": {
      const label = String(args.name || args.label || "").trim();
      if (!label) return { error: "name is required (the on-screen button or link text)." };
      // "Upload Statement" / "Import" open the computer's file window: "open" next is about it.
      // "Import (3)" / "Import" said as "click import" while rows are staged: the import window's own
      // confirm, pressed and checked like pageAction confirm_import (not a new file window).
      if (isConfirmImportLabel(label) || (/^import$/i.test(label) && isConfirmImportText(turn?.userText?.() || ""))) {
        return executeTool("pageAction", { action: "confirm_import", summary: args.summary }, companyId, userId, auth, currentPath, turn);
      }
      // The page's Export / Print button: pressed by pageAction, which also picks the file type in
      // its menu and reports what the page said. A plain click only opened the menu, and "clicked
      // Export" was told as a download that never came.
      const pageKind = pageActionForLabel(label);
      if (pageKind && !String(args.row || "").trim()) {
        return executeTool("pageAction", { action: pageKind.action, label, ...(pageKind.format ? { format: pageKind.format } : {}), summary: args.summary }, companyId, userId, auth, currentPath, turn);
      }
      if (opensFileWindow(label)) noteFileWindow(brainOwner(companyId, userId));
      if (turn?.submittedThisTurn && /\b(?:save|submit|update|create)\b/i.test(label)) {
        return {
          ok: false,
          error: "already_submitted",
          note: "submitCurrentForm already triggered Save in this turn. Do NOT click the Save button again with clickUiControl.",
        };
      }
      // "Payslip" / "Edit" in a table: the row it belongs to (an employee name, a document number).
      const row = String(args.row || "").trim();
      // A click the browser could not do is not tried again unchanged (the Warehouses "Edit" loop).
      // Pressing the same button again after it worked ("Add Row" for a second line) is allowed.
      if (turn?.failedClicks?.has(clickKey(label, row))) {
        return {
          ok: false,
          error: "click_already_failed",
          note: "This click already failed in this turn. Read the screen with getScreenState and pick a control (and row) that is there, or tell the user what is missing.",
        };
      }
      return { _uiClick: true, label, ...(row ? { row } : {}), summary: args.summary || `Clicking ${label}` };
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
      if (turn?.submittedThisTurn) {
        return {
          ok: false,
          error: "already_saved_this_turn",
          note: "A form was already saved in this turn. Do NOT open another form unless the user explicitly asked to create another record.",
        };
      }
      // The New form path the model chose from the App pages list the browser sent this turn.
      const pages = turn?.pages || [];
      const hit = findCreateForm(String(args.path || args.entity || ""), pages);
      if (!hit?.newPath) {
        return {
          ok: false,
          error: "unknown_form",
          note: "Not a New form of any page in the App pages list. Pick the [New: …] path of the page whose record the user wants to create, or say this page has no New form.",
          newForms: pages.filter((p) => p.newPath).map((p) => ({ page: p.label, path: p.newPath })),
        };
      }
      // That New form is the one on screen: opening it again would clear what was filled in
      // (sales order of 2026-12-16: "save it now" reopened the form three times).
      if (sameAddress(hit.newPath, String(currentPath || ""))) {
        return {
          ok: false,
          error: "form_already_open",
          note: "This New form is already open on screen with what was filled in. Do not open it again: fill what is missing, or save it with submitCurrentForm.",
        };
      }
      const denied = authorizeTool(auth, "navigateTo", { path: hit.newPath.split("?")[0] });
      if (denied) return denied;
      return { _openForm: true, entity: hit.label, path: hit.newPath, label: `New ${hit.label}` };
    }

    case "goBack": {
      return { _goBack: true };
    }

    case "scrollPage": {
      // "Scroll up from the sidebar" scrolls the left menu, not the page.
      const direction = ["up", "down", "top", "bottom"].includes(String(args.direction)) ? String(args.direction) : "down";
      return { _scrollPage: true, direction, target: scrollTargetFor(args.target, turn?.userText?.() || "") };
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
      // The path the model chose from the App pages list. Checked against the app's own router and
      // the user's sidebar (sent by the browser this turn).
      const pages = turn?.pages || [];
      const routes = turn?.routes || [];
      let navPath = String(args.path || "").trim();
      if (navPath && !navPath.startsWith("/")) navPath = `/${navPath}`;
      const bare = navPath.split("?")[0].replace(/\/+$/, "") || "/";
      const route = navPath ? matchAppRoute(navPath, routes, pages) : null;
      const shown = !pages.length || pages.some((p) => {
        const base = p.path.replace(/\/+$/, "") || "/";
        return bare === base || bare.startsWith(`${base}/`) || (p.newPath && bare === p.newPath.split("?")[0]);
      });
      if (!navPath || (!route && routes.length) || !shown) {
        // Fallback: resolve by page label / path hint (e.g. "payroll", "stock items").
        const hint = String(args.path || args.reason || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        const hintTokens = hint.split(/\s+/).filter(Boolean);
        const scorePage = (p: { path: string; label?: string; group?: string; newPath?: string }) => {
          const labelAndPath = `${p.label || ""} ${p.path}`.toLowerCase();
          const groupHay = `${p.group || ""}`.toLowerCase();
          let score = 0;
          for (const t of hintTokens) {
            if (!t) continue;
            if (labelAndPath.includes(t)) score += 4;
            else if (t.endsWith("s") && labelAndPath.includes(t.slice(0, -1))) score += 2;
            else if (labelAndPath.includes(t + "s")) score += 2;
            else if (groupHay.includes(t)) score += 0.5;
          }
          // Prefer exact-ish label match
          const labelNorm = String(p.label || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
          if (labelNorm && (labelNorm === hint || hint === labelNorm.replace(/s$/, "") || labelNorm.replace(/s$/, "") === hint)) score += 12;
          if (bare !== "/" && p.path.toLowerCase().includes(bare.toLowerCase())) score += 6;
          return score;
        };
        let best: { path: string; label?: string; score: number } | null = null;
        for (const p of pages) {
          const s = scorePage(p);
          if (s > 0 && (!best || s > best.score)) best = { path: p.path, label: p.label, score: s };
        }
        if (best && best.score >= 2) {
          const resolvedPath = best.path;
          const allowed = matchAppRoute(resolvedPath, routes, pages) || !routes.length;
          if (allowed) {
            return { _navigate: true, key: null, path: resolvedPath, prefill: args.prefill || null, reason: args.reason || best.label || "" , resolvedFrom: String(args.path || "") };
          }
        }
        return {
          ok: false,
          error: "unknown_page",
          note: "No such page for this user. Choose a path from the App pages list in your context (or a record page under one of them); if none fits, tell the user.",
          availablePages: pages.slice(0, 30).map((p) => ({ path: p.path, label: p.label, group: p.group })),
        };
      }
      return { _navigate: true, key: null, path: navPath, prefill: args.prefill || null, reason: args.reason || "" };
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
      // The reason is the user's, never one the model made up: ask them for it first.
      if (!reasonFromUser(String(args.reason ?? ""), turn?.userTexts?.() ?? [])) {
        return { error: VOID_REASON_NEEDED, needsReason: true };
      }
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
      // "Send email" on a document's page means that document; no recipient means ask, never guess.
      const target = resolveEmailArgs(args || {}, String(currentPath || ""));
      if (!target.ok) return { error: target.error, notRun: true, note: target.note };
      args = target.args;
      if (!args.confirmed && !args.userConfirmed) {
        const to = (Array.isArray(args.recipients) ? args.recipients : [args.recipients]).map(normalizeEmailAddress).filter(Boolean);
        return {
          needsConfirmation: true,
          message: `Send ${args.docNumber || "this document"} by email${to.length ? ` to ${to.join(", ")}` : ""}? Say yes to confirm.`,
        };
      }
      const { docType, docNumber } = args;
      // Voice and typing slips ("isayipavankumar3 gmailx") become real addresses; anything still not an
      // address is refused, so the user is asked again instead of mail going to a guess.
      const raw = Array.isArray(args.recipients) ? args.recipients : (args.recipients ? [args.recipients] : []);
      const list = [...new Set(raw.map(normalizeEmailAddress).filter(Boolean))] as string[];
      if (list.length === 0) {
        return { error: "At least one recipient email is required." };
      }
      if (!list.every(isEmailAddress)) {
        return { error: "One or more recipient addresses look invalid. Ask the user for a valid email." };
      }
      const pathMap: Record<string, string> = {
        inv: "invoices", qt: "quotations", po: "purchase-orders", do: "delivery-orders",
        cn: "credit-notes", dn: "debit-notes",
      };
      const tableMap: Record<string, any> = {
        inv: invoicesTable, qt: quotationsTable, po: purchaseOrdersTable, do: deliveryOrdersTable,
        cn: creditNotesTable, dn: debitNotesTable,
      };
      const numberCol: Record<string, string> = {
        inv: "invNumber", qt: "qtNumber", po: "poNumber", do: "doNumber", cn: "cnNumber", dn: "dnNumber",
      };
      const tbl = tableMap[docType];
      if (!tbl) return { error: `Unknown docType: ${docType}` };
      // The model often knows only the number ("CN2"): find the id from it.
      let id = Number(args.id) || 0;
      if (!id && docNumber) {
        const [found] = await db.select({ id: tbl.id }).from(tbl)
          .where(and(eq(tbl.companyId, companyId), ilike(tbl[numberCol[docType]], String(docNumber).trim()),
            ...(tbl.isDeleted ? [eq(tbl.isDeleted, 0)] : [])));
        id = found?.id || 0;
      }
      if (!id) return { error: `I couldn't find ${docNumber || "that document"}. Check the number.` };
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

/** What she says: no tool names, JSON or app addresses ("/employees/new", "?vedaNew=1"); pages by name. */
function sanitizeSpokenReply(text: string, nameOf?: (path: string) => string | undefined): string {
  // Only a JSON object or code (a tool call written as text): nothing to say.
  if (hasNoWords(text)) return "";
  return hideAppPaths(String(text || ""), nameOf)
    .replace(/\b(?:fillCurrentForm|FillCurrentForm|submitCurrentForm|closeCurrentForm|openDirectoryForm|navigateTo|goBack|getFinancialStats|clickUiControl|scrollPage|closePanel)\b[^.;\n]*[.;]?/g, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\{[\s\S]*"(?:tool_calls|name|arguments)"[\s\S]*\}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}


function clipSystemPrompt(text: string, max = vedaGatewayConfig().systemPromptMaxChars): string {
  const t = String(text || "").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}\n\n[System prompt truncated for gateway size.]`;
}


function gatewayQaSystemPrompt(assistantName = vedaAgentName()): string {
  return buildGatewayQaSystemPrompt(assistantName);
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

/** Key of one click: the control and the row it was asked in. */
function clickKey(label: string, row: string): string {
  return `${label.trim().toLowerCase()}|${row.trim().toLowerCase()}`;
}

/** Same page address, ignoring a trailing slash and the order of its options. */
function sameAddress(a: string, b: string): boolean {
  const norm = (p: string) => {
    const [path, query = ""] = String(p || "").split("?");
    const opts = query.split("&").filter(Boolean).sort().join("&");
    return `${(path || "/").replace(/\/+$/, "") || "/"}?${opts}`;
  };
  return Boolean(a && b) && norm(a) === norm(b);
}

export async function emitExecutedTool(
  res: any,
  tc: GatewayToolCall,
  toolResult: any,
  chatMessages: any[],
  ackScope?: { companyId?: number | string; userId?: number | string; sessionId?: string },
  opts?: { verifyScreen?: boolean; failedClicks?: Set<string> },
): Promise<void> {
  // Agent brain: after a UI action, look at what the screen really shows before reporting it done.
  const uiStart = Date.now();
  const savedOrganization = toolResult?._navigate && toolResult.updated && toolResult.organization
    ? { updated: true, previousName: toolResult.previousName, organization: toolResult.organization }
    : null;
  let saveReport: UiAck | null | undefined;
  const screenIntent = opts?.verifyScreen && ackScope ? screenIntentFor(toolResult) : null;
  if (toolResult?.denied) {
    chatMessages.push({
      role: "tool",
      tool_call_id: tc.id,
      name: tc.function.name,
      content: JSON.stringify({ error: toolResult.error, denied: true }),
    });
    return;
  }

  // A specific line for the steps list ('Clicking "Import"', "Loading sample CSV"), not just the tool.
  const stepLabel = stepLabelFor(tc.function.name, tc.function.arguments);
  res.write(`data: ${JSON.stringify({ type: "tool_call", name: tc.function.name, ...(stepLabel ? { label: stepLabel } : {}) })}\n\n`);

  if (toolResult && toolResult._saveAccess) {
    // The panel shows "Saving without asking" with a button to turn it off.
    res.write(`data: ${JSON.stringify({ type: "save_access", allow: Boolean(toolResult.saveWithoutAsking) })}\n\n`);
    const { _saveAccess: _flag, ...rest } = toolResult;
    toolResult = rest;
  }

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
    // The browser scrolls the page, the sidebar menu or the dialog, and says whether it really moved.
    res.write(`data: ${JSON.stringify({ type: "scroll_page", direction: toolResult.direction, target: toolResult.target })}\n\n`);
    const ack = ackScope ? await awaitUiAck(ackScope, "scroll_page", { timeoutMs: 1500 }) : null;
    const detail = (ack?.detail || {}) as Record<string, unknown>;
    toolResult = ack
      ? {
        ok: ack.ok,
        target: toolResult.target,
        scrolled: toolResult.direction,
        moved: Boolean(detail.moved),
        atTop: Boolean(detail.atTop),
        atBottom: Boolean(detail.atBottom),
        note: String(detail.note || ""),
        ...(ack.ok ? {} : { error: String(detail.note || "Nothing to scroll there.") }),
      }
      : { scrolled: toolResult.direction, target: toolResult.target, note: "Scroll sent; the page did not confirm it." };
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
    const actionId = crypto.randomUUID();
    res.write(`data: ${JSON.stringify({
      type: "form_action", actionId,
      action: toolResult.action,
      summary: toolResult.summary,
    })}\n\n`);
    if (toolResult.action === "save" && ackScope) {
      saveReport = await waitForSaveAck(ackScope, actionId, uiStart);
    }
    const ack = saveReport;
    const saveCheck = ack?.screen?.saveCheck;
    if (toolResult._turn && saveCheck && saveCheck.saved === false) {
      toolResult._turn.submittedThisTurn = false;
    }
    toolResult = {
      triggered: true,
      ...(saveReport === null ? { ok: false, error: "Save outcome unknown. Check the record before retrying." } : {}),
      action: toolResult.action,
      summary: toolResult.summary,
      ...(saveCheck ? { saveCheck } : {}),
      ...(ack?.screen?.path ? { pathAfterSave: ack.screen.path } : {}),
    };
  }

  if (toolResult && toolResult._uiClick) {
    res.write(`data: ${JSON.stringify({
      type: "ui_click",
      label: toolResult.label,
      ...(toolResult.row ? { row: toolResult.row } : {}),
      summary: toolResult.summary,
    })}\n\n`);
    const ack = ackScope
      ? await awaitUiAck(ackScope, "ui_click", { match: (a) => a.label === toolResult.label || !toolResult.label })
      : null;
    if (!ack || !ack.ok) {
      opts?.failedClicks?.add(clickKey(String(toolResult.label || ""), String(toolResult.row || "")));
      toolResult = {
        ok: false,
        clicked: false,
        label: toolResult.label,
        ...(toolResult.row ? { row: toolResult.row } : {}),
        error: !ack ? "No browser confirmation. The action may have run. Inspect the screen before doing anything else. Do not repeat the click."
          : String((ack.detail as any)?.note || `Control "${toolResult.label}" could not be clicked. Do not repeat the same click.`),
      };
    } else {
      toolResult = {
        triggered: true,
        clicked: toolResult.label,
        ...(toolResult.row ? { row: toolResult.row } : {}),
        summary: toolResult.summary,
        acked: true,
        buttonsAfterClick: sanitizeScreenControls(ack.detail).buttons,
        message: `Clicked ${toolResult.label}. Verify the result before claiming completion.`,
      };
    }
  }

  if (toolResult && toolResult._pageAction) {
    // The browser presses the page's own Export / Import / Print button and reports what it did.
    res.write(`data: ${JSON.stringify({ type: "page_action", action: toolResult.action, format: toolResult.format || null, source: toolResult.source || null, label: toolResult.label || null, search: toolResult.search || null })}\n\n`);
    // Confirming an import waits for the page's own answer (window closes, "3 imported").
    const ack = ackScope ? await awaitUiAck(ackScope, "page_action", { timeoutMs: toolResult.action === "confirm_import" ? 9000 : toolResult.action === "export" ? 8000 : 4000 }) : null;
    const detail = (ack?.detail || {}) as Record<string, unknown>;
    // An export counts as done only when the page said so ("Export successful"); then "export it"
    // again a moment later is a repeat. Unconfirmed or failed ones may be retried at once.
    const done = toolResult._done;
    if (done && ack?.ok && (toolResult.action !== "export" || detail.result)) {
      notePageAction(done.owner, done.kind, done.format, done.path, Date.now(), done.search);
    }
    toolResult = ack
      ? {
        ok: ack.ok,
        action: toolResult.action,
        ...(toolResult.format ? { format: toolResult.format } : {}),
        ...(toolResult.source ? { source: toolResult.source } : {}),
        pressed: Array.isArray(detail.clicked) ? detail.clicked : [],
        ...(Array.isArray(detail.available) ? { buttonsOnThisPage: detail.available } : {}),
        ...(Array.isArray(detail.choices) && detail.choices.length ? { askWhich: detail.choices } : {}),
        ...(detail.result ? { screenShowed: String(detail.result) } : {}),
        note: String(detail.note || ""),
        ...(ack.ok ? {} : { error: String(detail.note || `This page has no ${toolResult.action} button.`) }),
      }
      : { error: `The page did not confirm the ${toolResult.action}; it may not have happened.` };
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
    const requestId = crypto.randomUUID();
    res.write(`data: ${JSON.stringify({
      type: "trigger_email",
      requestId,
      docType: toolResult.docType,
      id: toolResult.id,
      docNumber: toolResult.docNumber,
      recipients: toolResult.recipients,
    })}\n\n`);
    const receipt = ackScope ? await awaitUiAck(ackScope, "trigger_email", {
      timeoutMs: 20000, match: a => a.label === requestId,
    }) : null;
    if (receipt?.ok) res.write(`data: ${JSON.stringify({
      type: "navigate",
      path: toolResult.navigatePath,
      prefill: null,
      reason: toolResult.docNumber || `Document ${toolResult.id}`,
    })}\n\n`);
    toolResult = receipt?.ok ? {
      triggered: true,
      autoSend: true,
      recipients: toolResult.recipients,
      message: "Email accepted by the send service.",
    } : {
      ok: false,
      error: "Email submission could not be confirmed. Do not retry automatically. Check sent status first.",
    };
  }

  if (toolResult && toolResult._navigate) {
    const navPath = toolResult.path;
    res.write(`data: ${JSON.stringify({
      type: "navigate",
      ...(savedOrganization ? { expectedId: Number(savedOrganization.organization.id), actionId: tc.id } : {}),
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
    const ignoredPath = typeof toolResult.ignoredPath === "string" ? toolResult.ignoredPath : "";
    toolResult = {
      navigated: true,
      path: toolResult.path,
      // The page that actually opened is `path`; a path that was asked for but not used is named,
      // so the reply never claims more than this.
      ...(ignoredPath ? {
        notOpened: ignoredPath,
        note: `Opened ${toolResult.path}, not ${ignoredPath}. For a page under it, call again with the full path (e.g. ${toolResult.path}${ignoredPath}).`,
      } : {}),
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

  if (screenIntent && ackScope && toolResult && typeof toolResult === "object") {
    // The browser reports the settled screen (page, heading, dialog, form) after acting.
    // A fill opens dropdowns one by one before the browser reports; give it longer.
    // A fill opens dropdowns one by one; a save waits for the form to close or show why it did not.
    const ack = saveReport !== undefined ? saveReport : await awaitUiAck(ackScope, "screen", {
      timeoutMs: screenIntent.editsForm ? 10000 : 4000, since: uiStart,
      ...(savedOrganization ? { match: (a: UiAck) => a.actionId === tc.id } : {}),
    });
    const screen = ack?.screen ?? null;
    const outcome = screenOutcome(screenIntent, screen);
    toolResult = {
      ...toolResult,
      screen: screen ?? "not reported by the browser",
      ...(outcome.confirmed === false
        ? {
          ok: false,
          error: outcome.note,
          ...(outcome.problems ? { problems: outcome.problems } : {}),
          ...("opened" in toolResult ? { opened: false } : {}),
          ...("navigated" in toolResult ? { navigated: false } : {}),
          ...("openedRecord" in toolResult ? { openedRecord: false } : {}),
        }
        : {}),
    };
  }

  // Saved, created or deleted something: the page shows stale data until it refetches.
  // A failed browser transition must never cause the engine to repeat a committed edit.
  if (savedOrganization) {
    const selected = toolResult.screen?.selectedRecord;
    const pageConfirmed = Boolean(toolResult.acked && toolResult.navigated && toolResult.screen?.path &&
      toolResult.screen.path.split("?")[0] === toolResult.path.split("?")[0] && !toolResult.screen.loading);
    toolResult = {
      ...savedOrganization,
      display: {
        path: toolResult.path,
        pageConfirmed,
        recordConfirmed: pageConfirmed && selected?.id === Number(savedOrganization.organization.id)
          && selected.name === savedOrganization.organization.name,
        ...(toolResult.error ? { error: toolResult.error } : {}),
      },
    };
  }
  if (changesStoredData(tc.function.name) && !isMemoryTool(tc.function.name) && toolSucceeded(toolResult)) {
    res.write(`data: ${JSON.stringify({ type: "data_changed", tool: tc.function.name })}

`);
  }

  chatMessages.push({
    role: "tool",
    tool_call_id: tc.id,
    name: tc.function.name,
    content: JSON.stringify(toolResult),
  });
}

const _recentChatUtterances = new Map<string, number>();

router.post("/agent/chat", async (req: any, res: any): Promise<void> => {
  if (!requireAuth(req, res)) return;
  // Old panels send a "ping" to warm the model when they open. It is not a request from the user:
  // running it made a full turn on the one model, which threw away the user's cached prompt and
  // queued beside (or, one turn at a time, replaced) their real command.
  if (req.body?.warm === true) { res.status(204).end(); return; }

  const { messages, memory, currentPath, selectedCompanyId, formContext, screenContext, formSnapshot, agentSessionId, requestId: bodyRequestId } = req.body;
  const pageCatalog = sanitizePageCatalog(req.body?.pageCatalog);
  // Page names for any address the model writes in a reply (addresses stay in tool calls).
  const pageNameOf = pageNameLookup(pageCatalog);
  const appRoutes = sanitizeAppRoutes(req.body?.appRoutes);
  // Tabs and buttons the user can see now (from the panel): a name on screen means that control.
  const screenControls = sanitizeScreenControls(req.body?.screenControls);
  const companyId = req.session.companyId;
  if (selectedCompanyId != null && Number(selectedCompanyId) !== companyId) {
    res.status(403).json({ error: "Company selection changed. Refresh the page." });
    return;
  }
  if (!companyId) { res.status(400).json({ error: "No company selected." }); return; }

  const userId = req.session.userId!;
  // "Saving without asking" survives a server restart: it is kept in the login session too.
  restoreSaveAccess(brainOwner(companyId, userId), req.session.vedaSaveAccessUntil);
  const auth = await loadAgentAuthContext(req, companyId);
  const allowedTools = filterTools(AGENT_TOOLS, auth);
  const viewer = {...auth, isAdmin:!!req.session.isAdmin};

  if (!Array.isArray(messages)) { res.status(400).json({ error: "messages must be an array" }); return; }
  // The panel now restores past conversations; the model only needs the recent turns.
  // Older conversations reach the model through Veda's long-term memory recall (memoryBlock).
  const recentTurns = messages.slice(-20);

  res.setHeader("Content-Type", "text/event-stream");
  // no-transform: Apache (mod_deflate on Plesk) must not compress, and so hold back, the stream.
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  // Proxies (nginx on Plesk) must pass events through at once: the browser acts on them mid-turn
  // and reports the screen back while the server waits.
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  // An opening comment past common proxy buffer sizes pushes the stream open, and a comment every
  // few seconds keeps it moving while the model thinks. Comments (": …") are ignored by the client.
  res.write(`: stream open ${" ".repeat(2048)}\n\n`);
  const keepAlive = setInterval(() => {
    if (!res.writableEnded) res.write(": ping\n\n");
  }, 5000);
  res.on("close", () => clearInterval(keepAlive));
  // The browser cancelled this turn (the user talked over her) or left: run nothing more for it.
  let clientGone = false;
  // Aborted when the browser cancels this request (the user talked over her) or leaves: the engine
  // or gateway call in flight is closed at once, so the model on the GPU server stops generating and
  // the next turn is not left waiting behind it.
  const turnAbort = new AbortController();
  res.on("close", () => {
    if (res.writableEnded) return;
    clientGone = true;
    turnAbort.abort();
  });

  // Page or record the answer is about; the panel opens it in voice mode and offers a button in typed chat.
  let show: ShowTarget | null = null;
  let screenMoved = false;
  const writeShow = () => {
    if (show && !screenMoved) res.write(`data: ${JSON.stringify({type:"show", ...show})}\n\n`);
  };
  // The company's own assistant name (Settings → AI Assistant). Loaded once, before any fast path.
  let assistantConfig: Pick<AssistantConfig, "agentName" | "aliases"> = { agentName: vedaAgentName(), aliases: [] };
  try {
    const cfg = await getCompanyAssistant(companyId);
    assistantConfig = { agentName: cfg.agentName || vedaAgentName(), aliases: cfg.aliases || [] };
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
    rememberSaveAccess(req.session, brainOwner(companyId, userId));
    res.write(`data: ${JSON.stringify({ type: "done", turnId })}\n\n`);
  };
  const normQuestion = question.toLowerCase().replace(/\s+/g, " ").trim();
  // Per browser session: the same words from another computer are a new request, not a repeat.
  const uttKey = `${String(agentSessionId || req.sessionID || userId)}::${normQuestion}`;
  const uttNow = Date.now();
  if (normQuestion && _recentChatUtterances.has(uttKey) && uttNow - (_recentChatUtterances.get(uttKey) || 0) < 2000) {
    // Same words twice within 2 s from this session: the first request answers. Say so clearly
    // (the panel treats it like a superseded turn) instead of ending with nothing.
    res.write(`data: ${JSON.stringify({ type: "duplicate", turnId, message: "Already working on that request." })}\n\n`);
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
  const sendAnswer = (said:string, tools: string[] = []) => {
    const content = dedupeReplySentences(hideAppPaths(said, pageNameOf));
    if (content && content !== unavailable) rememberFast(content, tools);
    for (const name of tools) {
      res.write(`data: ${JSON.stringify({ type: "tool_call", name })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ type: "text", content, turnId })}\n\n`);
    if (content !== unavailable) writeShow();
    emitDoneOnce();
    res.end();
  };
  // Complex turns use the engine or the gateway with full conversation context.
  const brainOn = vedaBrainEnabled();
  // The record the conversation is about: the panel's hint, re-read with company + access checks.
  const metricOwner = JSON.stringify([companyId, userId, agentSessionId || req.sessionID]);
  const lastMetric = (req.session as any).vedaLastMetric;
  delete (req.session as any).vedaLastMetric;
  // Remember the question only. Every repeat must recheck permissions and read fresh amounts.
  const explainMetric = /^(?:why|how did you calculate (?:that|it)|(?:but )?(?:here|dashboard|the dashboard) (?:is )?show(?:s|ing) (?:about )?[$\d,. ]+(?:something)?)[?!.]*$/.test(normQuestion);
  const repeatMetric = lastMetric?.owner === metricOwner && Date.now() - lastMetric.at < 300_000 &&
    (explainMetric || /^(?:same|latest|refresh|check again|same again|try again)[?!.]*$/.test(normQuestion));
  const readQuestion = repeatMetric ? lastMetric.question : question;
  const candidate = brainOn ? quickRead(readQuestion, pageCatalog, DATA_ENTITIES, {
    currentPath: String(currentPath || ""),
    editing: Boolean(formContext?.openForm || formSnapshot?.isDirty || screenContext?.dialog || screenContext?.formOpen),
    controls: [...screenControls.tabs, ...screenControls.buttons],
    pending: Boolean(req.session.vedaBrainPending?.status === "awaiting_approval" || req.session.vedaPendingBatch),
  }) : null;
  const quick = candidate && allowedTools.some(t => t.function?.name === candidate.name) ? candidate : null;
  const focusLookup = quick ? null : resolveFocus(parseFocusHint(req.body?.focusRecord), messages, viewer).catch(() => null);
  const safeArgs = (tc: GatewayToolCall) => {
    try { return JSON.parse(tc.function.arguments || "{}"); } catch { return {}; }
  };
  // The page a navigateTo opened this turn (for "Opening <page>." instead of an instruction).
  let navigatedPath = "";
  const noteTool = (name: string, args: any, result: any) => {
    if (name === "navigateTo" && toolSucceeded(result)) navigatedPath = String(result?.path || args?.path || "");
    const target = showForTool(name, args, result);
    if (target === "moved") screenMoved = true;
    else if (target) show = target;
  };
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
  const [{ memoryBlock }, verifiedFocusRaw] = await Promise.all([orch.begin(question, {quickRead: !!quick}), focusLookup]);
  const verifiedFocus = verifiedFocusRaw && !("denied" in verifiedFocusRaw) ? verifiedFocusRaw : null;
  if (clientGone) return;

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
  // The open form's state goes to the model as context; it decides what the user's words mean.
  const formSessionBlock = formatFormSessionForPrompt(activeFormSession);

  // getScreenState: the browser's newest after-action report from this turn, else the screen it sent
  // with the message. Both come from the browser itself; nothing here infers the page.
  const turnStartedAt = Date.now();
  const pageActionsNow: string[] = Array.isArray(req.body?.pageActions)
    ? req.body.pageActions.slice(0, 20).map((a: unknown) => String(a ?? "").replace(/\s+/g, " ").trim().slice(0, 50)).filter(Boolean)
    : [];
  const sectionsNow = sanitizeSections(req.body?.pageSections);
  const menuNow = sanitizeMenu(req.body?.openMenu);
  // The figures on the page's cards (dashboard totals): before, a page with no table and no form
  // read as empty, so "read the dashboard" had no amounts and the reply was refused.
  const metricsNow = sanitizeMetrics(req.body?.pageMetrics);
  const screenState = () => {
    const ack = latestUiAck({ companyId, userId, sessionId: String(agentSessionId || "") }, "screen");
    if (ack?.screen && ack.at >= turnStartedAt) return { ok: true, source: "after_last_action", ...ack.screen };
    return {
      ok: true,
      source: "start_of_turn",
      path: String(currentPath || ""),
      title: String(screenContext?.pageTitle || req.body?.pageTitle || ""),
      dialog: screenContext?.openDialog || req.body?.openDialog || null,
      openForm: formContext?.openForm || null,
      fields: Array.isArray(formContext?.fields) ? formContext.fields.slice(0, 60) : [],
      // The Import / Export / Print / Email buttons this page shows: "import" means this page's.
      actions: pageActionsNow,
      // Rows the page adds (Create Payroll "Earnings": each payhead and its amount, counted).
      ...(sectionsNow.length ? { sections: sectionsNow } : {}),
      ...(menuNow ? { menu: menuNow } : {}),
      ...(metricsNow ? { metrics: metricsNow } : {}),
      screen: screenContext && typeof screenContext === "object"
        ? { ...screenContext, ...(typeof screenContext.visibleText === "string" ? { visibleText: screenContext.visibleText.slice(0, 4000) } : {}) }
        : null,
    };
  };
  // A page opened this turn may have reported itself before its data loaded: look once more.
  const ackScope = { companyId, userId, sessionId: String(agentSessionId || "") };
  const settledScreenState = () => screenAfterLoad(
    screenState as () => { loading?: boolean },
    (since, ms) => awaitUiAck(ackScope, "screen", { timeoutMs: ms, since, match: (a) => a.screen?.loading !== true }),
  );
  // The user's latest words, for tools that must only do what was asked now (pageAction).
  const userTexts = (messages as any[]).filter((m) => m?.role === "user").slice(-6).map((m) => String(m?.content ?? ""));
  const turnCtx = {
    screenState,
    settledScreenState,
    userText: () => String(latestUserText || ""),
    userTexts: () => userTexts,
    pages: pageCatalog,
    routes: appRoutes,
    failedClicks: new Set<string>(),
  };
  const runTool = async (name: string, args: any, opts?: { preApproved?: boolean }) => {
    const result = await orch.wrapExecuteTool(name, args || {},
      (n, a) => executeTool(n, a, companyId, userId, auth, currentPath, turnCtx), opts);
    if (name === "updateOrganization" && result?.updated && result.organization && toolSucceeded(result)
        && !formSnapshot?.isDirty && !formContext?.isDirty && !screenContext?.dialog && !clientGone) {
      const view = organizationView(result.organization.id, result.organization.name);
      if (view && !authorizeTool(auth, "navigateTo", { path: view.path.split("?")[0] })) {
        return { ...result, ...view };
      }
    }
    return result;
  };

  const extraPages = appPagesPromptBlock(pageCatalog);
  const systemPrompt = buildAgentSystemPrompt({
    assistantName,
    companyId,
    permissionContext: permissionContextBlock(auth),
    currentPath: String(currentPath || ""),
    extraPages,
    today,
    memoryBlock,
  });

  function gatewayCompactSystemPrompt(
    companyId: number,
    currentPath: string,
    today: string,
    allowedTools: any[],
    memoryBlock: string,
  ): string {
    return buildGatewayCompactSystemPrompt({
      assistantName,
      companyId,
      currentPath,
      today,
      toolCatalog: toolCatalogForPrompt(allowedTools),
      memoryBlock,
      formSessionBlock,
      appPages: extraPages,
    });
  }

  const assistant = getAssistantChat();
  const latestUserText = [...messages].reverse().find((m: any) => m?.role === "user")?.content || "";
  // Every tool, the same on each request (cached by the model server). VEDA_TOOL_SELECTION=on sends
  // only the tools this turn needs instead (core + matched modules), fixed for the whole run.
  const turnTools = selectToolsForTurn([...allowedTools, ...memoryTools()], {
    currentText: String(latestUserText || ""),
    text: turnTextForToolSelection(messages),
    paths: [String(currentPath || ""), String(formContext?.openForm || "")],
  });
  // Every tool this user may use, on every turn: the model decides what the words mean, so no
  // keyword classifier may hide tools from it ("hello, change gender to male" still needs them).
  const toolsForTurn = String(latestUserText).trim() ? allowedTools : [];
  const gatewayNeedsTools = assistant.gateway && toolsForTurn.length > 0;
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
    timezone: vedaTimezone(),
  })}${formSessionBlock}${focusPromptLine(verifiedFocus)}`;
  // The user cut off her last reply (barge-in): answer the new message directly.
  // Cut off last turn: finish its unfinished request first when the new message carries on with it.
  const interruptedLine = interruptedContextLine(req.body?.previousInterrupted, messages);
  const gatewaySystemBase = assistant.gateway
    ? clipSystemPrompt(
      gatewayNeedsTools
        ? `${liveCtxPrompt}\n\n${gatewayCompactSystemPrompt(companyId, String(currentPath || ""), today, toolsForTurn, memoryBlock)}${formCtxLine}\n- For "go back" / "back", ALWAYS call goBack() — NEVER closeDialog, cancelForm, or closePanel.\n- Use closeDialog for popups/pickers, cancelForm for leaving a form page, and closePanel ONLY when the user names ${assistantName}, the panel, or chat.\n- NEVER mention tool names, JSON, or arguments in your reply to the user.`
        : gatewayQaSystemPrompt(assistantName),
      vedaGatewayConfig().systemPromptGatewayChars,
    )
    : `${liveCtxPrompt}\n\n${systemPrompt}`;
  const gatewaySystem = gatewaySystemBase;
  const chatMessages: any[] = [
    {
      role: "system",
      content: interruptedLine ? [gatewaySystem, interruptedLine].join("\n\n") : gatewaySystem,
    },
    ...recentTurns,
  ];

  // What the reply's amounts may come from: today, the conversation, this turn's tool results, and
  // the live screen (the open form's values). Without the screen, reading a filled form back
  // ("Monthly Salary 6500, Annual Salary 78000.00") was refused as made-up amounts.
  const screenGrounding = () => {
    try { return JSON.stringify(screenState()); } catch { return ""; }
  };
  const grounding = () => [today, ...recentTurns.map((m: any) => String(m?.content ?? "")),
    ...chatMessages.filter(m => m.role === "tool").map(m => String(m.content ?? "")),
    screenGrounding()].join(" ");
  // The amount check, logged when it refuses a reply (so a wrong refusal can be traced).
  const guardReply = (text: string) => {
    const out = guardModelText(text, grounding());
    if (out === unavailable && text && text !== unavailable) {
      req.log?.warn?.({ text: text.slice(0, 200) }, "[veda] reply refused: an amount is not in the tool results or on screen");
    }
    return out;
  };
  let executedAnyTool = false;
  // Fallback gateway loop (engine off or failed): what its tools really did, for its last word.
  const fallbackSteps: TurnStep[] = [];
  const fallbackChanged = { screen: false, stored: false };
  const noteFallbackStep = (name: string, result: unknown) => {
    const sent = chatMessages[chatMessages.length - 1];
    let content: unknown = sent?.role === "tool" ? sent.content : result;
    if (typeof content === "string") { try { content = JSON.parse(content); } catch { /* keep text */ } }
    const ok = toolSucceeded(result) && toolSucceeded(content);
    const errOf = (v: any) => (v && typeof v === "object" ? String(v.error || v.message || "") : "");
    fallbackSteps.push({ tool: name, ok, error: ok ? undefined : (errOf(result) || errOf(content) || undefined) });
    if (ok && !READ_ONLY_TOOL_NAMES.has(name) && !isMemoryTool(name)) fallbackChanged.screen = true;
    if (ok && !isReadOnlyTool(name) && !isMemoryTool(name)) fallbackChanged.stored = true;
  };
  const fallbackReply = (text: string) => honestReply(text, fallbackChanged, brainMessage("notChanged"));
  let emittedText = false;
  let spokenForMemory = "";
  const toolsForMemory: string[] = [];
  try {
    if (assistant.gateway) {
      // VEDA_BRAIN=engine: the Agent Engine plans the whole turn; tools still run here as this user.
      // Off by default. On any engine failure the turn falls through to the existing path below.
      if (brainOn && String(latestUserText).trim()) {
        const requestId = String(bodyRequestId || req.headers["x-request-id"] || turnId);
        const sessionId = engineSessionId(companyId, userId, agentSessionId);
        const owner = brainOwner(companyId, userId);
        // Saves that run without the approval question this turn: save access, or the message
        // itself says to save / create / post ("create organization Prem Sai and save it").
        const turnApproves = turnPreApproval(owner, String(latestUserText));
        // "Dummy data on every page": the model calls fillAllPagesWithDummyData when that is what the
        // user means. Once it ran (the user approved it, or save access is on), each page's open, fill
        // and save is part of that one approved job.
        const bulk = { request: null as null | { resume: boolean }, approved: false };
        // The job itself (two dozen records) runs unasked only when this message says to save; save
        // access left on from earlier does not start it (the model once called it on "why did you
        // create duplicates?"): then the user is asked once.
        const approves = (name: string) => name === BULK_FILL_TOOL ? asksToSaveNow(String(latestUserText))
          : turnApproves(name) || (bulk.approved && BULK_STEP_TOOLS.has(name));
        // "yes" to Veda's own "Shall I send INV13, QT13, PO30 and DO10 …?": that is the approval. If the
        // engine asks it again this turn, the yes answers it (every item at once) instead of the user.
        // The items that question named (kept in the session too, in case the chat history lost it).
        const sessionBatch = (req.session as any)?.vedaPendingBatch as PendingBatch | undefined;
        let yesTo = confirmedQuestion(messages, String(latestUserText));
        const rename = confirmedRename((req.session as any)?.vedaRename, owner, sessionId, yesTo, String(latestUserText));
        if (req.session) delete (req.session as any).vedaRename;
        let usedRename = false;
        if (!yesTo && isPlainYes(String(latestUserText)) && batchStillPending(sessionBatch)) yesTo = sessionBatch.question;
        const yesBatch: PendingBatch | null = yesTo
          ? (pendingBatchFromQuestion(yesTo) || (batchStillPending(sessionBatch) ? sessionBatch : null))
          : null;
        if (yesTo && req.session) delete (req.session as any).vedaPendingBatch;
        // This turn's tool calls, to see which of the approved items are done.
        const batchCalls: BatchCall[] = [];
        // The run the engine paused for the user (a question or an approval) carries on with this
        // message; the model decides whether the message answers it or starts something new.
        const pending = takePendingBrainRun(req.session, owner);
        // One turn at a time per user: a newer message (or the browser leaving) stops this one from
        // running tools or asking the engine for more. Two at once on one model slow both badly.
        // Scoped to this browser session (agent session id), so the same user on another computer
        // or tab never cancels it.
        const turnScope = agentSessionId ? sessionId : `sid:${String(req.sessionID || "")}`;
        const turnIsNewest = claimBrainTurn(owner, turnScope);
        const releaseTurn = () => releaseBrainTurn(owner, turnScope, turnIsNewest);
        res.on("finish", releaseTurn);
        res.on("close", releaseTurn);
        let browserLeft = false;
        res.on("close", () => { if (!res.writableEnded) browserLeft = true; });
        const isCurrent = () => turnIsNewest() && !browserLeft;
        // Set when a tool that acts (changes data or the screen, not a read or memory) succeeded this turn.
        let changedData = false;
        // Set when a tool that can change stored data (send, save, submit, create…) succeeded.
        // Opening, showing or navigating does not: "Sending INV11 now" after only opening it is false.
        let changedStoredData = false;
        // Every step's result this turn, for "why did it stop?" on the next one.
        const stepResults: StepResult[] = [];
        try {
          // A session-bound rename already has exact arguments. Never replay a write
          // through the engine if the response or screen acknowledgement fails.
          if (rename && pending?.status !== "awaiting_approval" && isCurrent()) {
            const proposal = renameProposal(rename.question);
            if (!proposal || proposal.after !== rename.name) throw new Error("Invalid rename confirmation");
            const name = "updateOrganization";
            const args = { id: rename.id, name: rename.name, expectedName: proposal.before };
            executedAnyTool = true;
            const result = await runTool(name, args, { preApproved: true });
            if (!isCurrent()) return;
            noteTool(name, args, result);
            const ok = result?.updated && toolSucceeded(result)
              && Number(result.organization?.id) === rename.id && result.organization?.name === rename.name;
            const text = ok ? `Renamed “${result.previousName}” to “${rename.name}”.`
              : result?.denied ? "You don't have permission to rename this organization."
              : "I couldn't verify the rename. Check the organization's current name before trying again.";
            if (ok) {
              await emitExecutedTool(res, { id: crypto.randomUUID(), type: "function",
                function: { name, arguments: JSON.stringify(args) } }, result, chatMessages, ackScope, { verifyScreen: true });
              if (!isCurrent()) return;
            }
            res.write(`data: ${JSON.stringify({ type: "text", content: text, requestId, sessionId, turnId })}\n\n`);
            await orch.finish(text, [name]);
            if (ok) writeShow();
            emitDoneOnce();
            res.end();
            return;
          }
          // The same executor enforces the registry, tenant and role checks.
          // A count never navigates away from the user's current form.
          if (quick && pending?.status !== "awaiting_approval" && isCurrent()) {
            if (quick.name === "queryMetric") {
              (req.session as any).vedaLastMetric = { owner: metricOwner, question: readQuestion, at: Date.now() };
            }
            const result = await runTool(quick.name, quick.args);
            if (!isCurrent()) return;
            let evidence = result;
            if (quick.name === "navigateTo" && result?._navigate && result.path === quick.args.path) {
              executedAnyTool = true;
              const tc: GatewayToolCall = { id: crypto.randomUUID(), type: "function",
                function: { name: quick.name, arguments: JSON.stringify(quick.args) } };
              await emitExecutedTool(res, tc, result, chatMessages, ackScope, {verifyScreen:true});
              if (!isCurrent()) return;
              const last = chatMessages.at(-1);
              evidence = last?.role === "tool" ? JSON.parse(String(last.content)) : null;
            }
            const answer = verifiedQuickAnswer(quick, evidence);
            if (answer || executedAnyTool || result?.denied || quick.name === "queryMetric") {
              if (!answer && quick.name === "queryMetric" && !result?.denied) {
                req.log?.warn?.({ requestId, ...quick.args, error: result?.error }, "[veda] unverified metric");
              }
              let text = answer || (result?.denied ? "You don't have access to that."
                : quick.name === "queryMetric" ? "I couldn't verify that total for the requested period. Check the active financial year and date range."
                : "I couldn't verify that the page opened.");
              if (answer && quick.name === "queryMetric") {
                const range = req.body.dashboardRange;
                if (range?.companyId === companyId && [range.from, range.to].every(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
                    && (range.from !== result.from || range.to !== result.to)) {
                  text += " Your dashboard covers " + range.from + " to " + range.to + ".";
                }
                if (explainMetric) {
                  text += result.basis === "cash"
                    ? " I used posted cash and bank entries plus drafts for that period."
                    : " I used " + result.definition + ".";
                  if (quick.args.metric === "profit_loss") text += " Net profit is income minus expenses.";
                }
              }
              res.write(`data: ${JSON.stringify({ type: "text", content: text, requestId, sessionId, turnId })}\n\n`);
              await orch.finish(text, [quick.name]);
              emitDoneOnce();
              res.end();
              return;
            }
          }
          const drive = (turnMessage: string, turnRequestId: string, turnPending: typeof pending) => driveBrainTurn({
            owner,
            message: turnMessage,
            pending: turnPending,
            requestId: turnRequestId,
            isCurrent,
            signal: turnAbort.signal,
            autoApprove: (names, calls) => {
              if (rename) {
                if (usedRename || changedStoredData || !matchesRename(rename, calls)) return false;
                usedRename = true;
                return true;
              }
              return names.every((n) => approves(n) || (!renameProposal(yesTo) && coveredByYes(yesTo, n)));
            },
            start: () => createAgentRun({
              owner,
              message: turnMessage,
              // BizOne knowledge, without the old ask-first contract: the engine asks the user for
              // approval itself when the model calls a tool. Only what is the same on every request goes
              // here, so the engine's model server can cache it with the tools (much faster turns).
              systemPrompt: clipSystemPrompt(
                [
                  buildVedaGrounding({ assistantName }),
                  // Engine-only rules (config/veda/engine-guidance.md): act through tools; the app asks for approval.
                  readVedaTextConfig("engine-guidance.md"),
                ].filter(Boolean).join("\n\n"),
                vedaGatewayConfig().systemPromptClipChars,
              ),
              // What is true for this request only: the screen, the open form, memory, today.
              context: clipSystemPrompt(
                [
                  enginePagesPrompt(pageCatalog),
                  `${buildVedaLiveContextBlock({
                    companyId,
                    assistantName,
                    userRole: String(req.session?.userRole || (auth.isAdmin ? "admin" : "user")),
                    currentPath: String(currentPath || ""),
                    openForm: formContext || null,
                    includeFieldMetadata: true,
                    screenContext: screenContext || null,
                    today,
                    timezone: vedaTimezone(),
                  })}${formSessionBlock}${focusPromptLine(verifiedFocus)}`,
                  screenControlsPromptLine(screenControls), memoryBlock, interruptedLine,
                  unfinishedBulkFillLine(owner),
                  earlierMessagesLine(messages),
                  hasSaveAccess(owner)
                    ? "SAVE ACCESS IS ON: the user said not to ask before saving. Never ask \"shall I save?\" or for permission: fill the form, save it, then say in one sentence what was saved. Ask only for a value you cannot work out (and first try the field's listed options)."
                    : "",
                ].filter(Boolean).join("\n\n"),
                vedaGatewayConfig().systemPromptClipChars,
              ),
              history: engineHistoryFromMessages(messages, 12),
              sessionId,
              requestId: turnRequestId,
              signal: turnAbort.signal,
              liveContext: {
                companyName: String(req.body?.companyName || screenContext?.companyName || ""),
                userRole: String(req.session?.userRole || (auth.isAdmin ? "admin" : "user")),
                currentPath: String(currentPath || "/dashboard"),
                pageTitle: String(req.body?.pageTitle || screenContext?.pageTitle || ""),
                today,
              },
              // BizOne tools this user may use, plus long-term memory (brain path only).
              tools: brainTools(turnTools.tools, { preApproved: approves }),
              // The company's own name for its assistant (Settings > AI Assistant).
              agentName: assistantName,
            }),
            execute: async (call) => {
              if (call.name === BULK_FILL_TOOL) {
                // The app walks the pages after this run (below); the engine only runs this call once
                // the user approved it or save access is on.
                bulk.request = { resume: call.arguments?.resume === true };
                bulk.approved = true;
                stepResults.push({ tool: call.name, ok: true, denied: false });
                return { ok: true, content: { ok: true, started: true, note: "The app now opens, fills and saves every page one after another and reports the result itself. Reply only that you are starting; ask nothing." } };
              }
              // createVendor with the vendor form open on screen (and not left this turn): a second record.
              const formOnScreen = !navigatedPath && (formContext?.fields?.length || 0) >= 3 ? formContext?.openForm : null;
              const sameForm = createBlockedByOpenForm(call.name, formOnScreen);
              if (sameForm) {
                const error = createBlockedMessage(sameForm, call.name);
                stepResults.push({ tool: call.name, ok: false, error, denied: false });
                return { ok: false, content: { error } };
              }
              const args: Record<string, any> = { ...call.arguments };
              // The user approved this exact call, or said "don't ask, just save" (save access):
              // tools that wait for an explicit confirmation can proceed.
              const approved = call.approved || approves(call.name);
              if (approved) { args.confirmed = true; args.userConfirmed = true; }
              const tc: GatewayToolCall = {
                id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(args) },
              };
              let toolResult: any;
              try {
                toolResult = isMemoryTool(call.name)
                  ? await runMemoryTool(call.name, args, { companyId, userId, sessionId: String(agentSessionId || "") })
                  : await runTool(call.name, args, { preApproved: approved });
              } catch (e: any) {
                toolResult = { error: e?.message || "Tool execution failed" };
              }
              executedAnyTool = true;
              toolsForMemory.push(call.name);
              noteTool(call.name, args, toolResult);
              // Streams UI actions (open record, navigate, fill form) and records the model-facing result.
              // The browser files its screen reports under its own session id (not the engine's).
              await emitExecutedTool(res, tc, toolResult, chatMessages,
                { companyId, userId, sessionId: String(agentSessionId || "") }, { verifyScreen: true, failedClicks: turnCtx.failedClicks });
              const sent = chatMessages[chatMessages.length - 1];
              let content: unknown = sent?.role === "tool" ? sent.content : toolResult;
              if (typeof content === "string") { try { content = JSON.parse(content); } catch { /* keep text */ } }
              // Done only if the tool worked AND (for UI actions) the screen shows it.
              const ok = toolSucceeded(toolResult) && toolSucceeded(content);
              if (ok && changesStoredData(call.name) && !isMemoryTool(call.name)) {
                changedData = true;
                changedStoredData = true;
              }
              const errOf = (v: any) => (v && typeof v === "object" ? String(v.error || v.message || "") : "");
              batchCalls.push({ name: call.name, args, result: content, ok });
              stepResults.push({
                tool: call.name, ok,
                error: ok ? undefined : (errOf(toolResult) || errOf(content) || undefined),
                denied: Boolean(toolResult?.denied || (content as any)?.denied),
              });
              return { ok, content };
            },
          });
          // The user's words go to the model as they were said; it decides what they mean.
          // "yes" to her "Do you mean X or something else?": the model is told it means X, so it acts.
          // Not for an approval the engine is waiting on (a save or send): that "yes" goes to it as it is.
          const choiceYes = yesTo || pending?.status === "awaiting_approval" ? "" : yesToChoice(messages, String(latestUserText));
          // Any other message after earlier conversation is answered on its own ("total bank balance"
          // after invoice talk got the invoice reply again), or as the answer to her last question when
          // it is one ("apex", "200"). Her question is NOT quoted to the model: quoted, it made her ask
          // it again in reply to a new request (the one-turn lag in the accounting test). Not a yes to a
          // save or send, and not an approval the engine is waiting on: those go exactly as said.
          const hadConversation = (messages as any[]).some((m) => m?.role === "assistant" && String(m?.content ?? "").trim());
          const asSaid = Boolean(yesTo) || pending?.status === "awaiting_approval" || !hadConversation;
          let outcome = await drive(
            rename && pending?.status !== "awaiting_approval"
              ? doItNowMessage(rename.question) + " Organization ID: " + rename.id
              : choiceYes ? yesToChoiceMessage(choiceYes)
              : asSaid ? String(latestUserText)
              : newMessageNote(String(latestUserText)),
            requestId, pending);
          // The model chose fillAllPagesWithDummyData: one page after another (open, fill, save),
          // progress kept per user, one summary at the end.
          const bulkFill = bulk.request !== null;
          if (bulk.request) {
            const targets = bulkFillTargets(pageCatalog);
            const state = bulkFillState(owner, bulk.request.resume);
            state.total = targets.length;
            const todo = targets.filter((f) => !state.done.includes(f.entity));
            let last: Awaited<ReturnType<typeof drive>> | null = null;
            let stopped = false;
            for (const f of todo) {
              if (!isCurrent()) { stopped = true; break; }
              const before = stepResults.length;
              try {
                last = await drive(bulkFillStepMessage(f, state.done.length + state.failed.length + 1, targets.length), `${requestId}-bulk-${f.entity}`, null);
              } catch (e) {
                if (e instanceof BrainTurnSuperseded) { saveBulkFillState(owner, state); throw e; }
                state.failed.push({ entity: f.entity, label: pageName(f), reason: String((e as any)?.message || "error").slice(0, 80) });
                saveBulkFillState(owner, state);
                continue;
              }
              // The step asked the user something anyway ("What GST number should I enter?"): pass
              // back the user's own instruction not to ask, once.
              if (last.kind === "ask" && isCurrent()) {
                try {
                  last = await drive(BULK_STEP_NO_QUESTIONS, `${requestId}-bulk-${f.entity}-noask`, last.pending);
                } catch (e) {
                  if (e instanceof BrainTurnSuperseded) { saveBulkFillState(owner, state); throw e; }
                }
              }
              const steps = stepResults.slice(before);
              if (steps.some((st) => st.tool === "submitCurrentForm" && st.ok)) state.done.push(f.entity);
              else {
                const why = steps.find((st) => !st.ok && st.error)?.error || (last.kind === "ask" ? "it needed an answer" : "not saved");
                state.failed.push({ entity: f.entity, label: pageName(f), reason: String(why).slice(0, 80) });
              }
              saveBulkFillState(owner, state);
            }
            const summary = bulkFillSummary(state, targets.length, stopped);
            outcome = { kind: "answer", status: "completed", text: summary, view: (last?.view || outcome.view) as any };
          }
          // "I will navigate to Projects" with no tool behind it: nothing happened on screen.
          // Send the model back once to act (a fresh request id; the engine dedupes by it).
          // "Sending INV11 now" after only opening it: the send never ran. Same: send it back once to act
          // (a send still asks the user through the engine's approval question).
          if (outcome.kind === "answer" && !bulkFill && ((!changedData && promisesAction(outcome.text))
            || (!changedStoredData && claimsDataChange(outcome.text)))) {
            req.log?.warn?.({ requestId, text: outcome.text.slice(0, 160) }, "[veda-brain] action promised without a tool; asking the model to act");
            outcome = await drive(actNowMessage(String(latestUserText), outcome.text), `${requestId}-act`, null);
          }
          // A reply with no words (a tool call written as text: {"path":"…","prefill":{}}) was shown as
          // that text, or as nothing, which the panel reported as "I can't reach the AI right now".
          // Send the model back once to act through the tool and answer in words.
          // Not after a save: doing the request again could save it twice.
          if (!bulkFill && !changedStoredData && (outcome.kind === "answer" || outcome.kind === "ask") && hasNoWords(outcome.text)) {
            req.log?.warn?.({ requestId, text: String(outcome.text || "").slice(0, 160) }, "[veda-brain] reply had no words; asking the model to act and answer");
            outcome = await drive(wordsNowMessage(String(latestUserText), String(outcome.text || "")), `${requestId}-words`, null);
          }
          // A reply with no lookup this turn that only rewords an earlier reply, to a message about
          // something else ("total bank balance" → "no pending tax invoices…"): answer this message.
          if (!bulkFill && outcome.kind === "answer" && stepResults.length === 0) {
            const earlier = (messages as any[]).filter((m) => m?.role === "assistant" && typeof m.content === "string").slice(-3).map((m) => String(m.content));
            if (repeatsEarlierReply(outcome.text, String(latestUserText), earlier)) {
              req.log?.warn?.({ requestId, text: outcome.text.slice(0, 160) }, "[veda-brain] reply repeated an earlier one; asking for a fresh answer");
              outcome = await drive(freshAnswerMessage(String(latestUserText), outcome.text), `${requestId}-fresh`, null);
            }
          }
          // The user said yes, yet the reply asks the same kind of question again with nothing done:
          // send the model back once to act on that yes (the send then runs; it is not asked again).
          if (yesTo && !executedAnyTool && asksConfirmation(outcome.text)
            && (outcome.kind === "answer" || outcome.status === "awaiting_input")) {
            req.log?.warn?.({ requestId, text: outcome.text.slice(0, 160) }, "[veda-brain] asked again after the user's yes; acting on it");
            outcome = await drive(doItNowMessage(yesTo), `${requestId}-yes`, null);
          }
          // The yes approved several items (INV13, QT13, PO30, DO10) and only some went out: finish
          // the rest one after another, never ask again (at most twice more, then report as it is).
          for (let pass = 0; yesBatch && pass < 2 && outcome.kind !== "ask"; pass++) {
            const left = itemsLeft(yesBatch, batchCalls);
            if (!left.length || left.length === yesBatch.items.length && !asksConfirmation(outcome.text) && !executedAnyTool) break;
            req.log?.warn?.({ requestId, left }, "[veda-brain] approved items still not done; finishing them");
            outcome = await drive(finishBatchMessage(yesBatch, left), `${requestId}-batch${pass}`, null);
          }
          // "Shall I save it?" although the user said not to ask (save access is on): save, don't ask.
          if (shouldSaveInsteadOfAsking(outcome, hasSaveAccess(owner))) {
            req.log?.warn?.({ requestId, text: outcome.text.slice(0, 160) }, "[veda-brain] asked to save with save access on; saving");
            outcome = await drive(saveNowMessage(String(latestUserText)), `${requestId}-save`, null);
          }
          // "Mobile Allowance is required" / "Basic Salary is blank" while the live form shows it optional
          // or filled: send the model back once with what the form really shows.
          {
            const ack = latestUiAck({ companyId, userId, sessionId: String(agentSessionId || "") }, "screen");
            const herePath = String(currentPath || "").split("?")[0];
            const fresh = ack?.screen?.fields && Date.now() - ack.at < 5 * 60_000
              && (ack.at >= turnStartedAt || !herePath || !ack.screen.path || ack.screen.path === herePath);
            const claims = fresh && !bulkFill && (outcome.kind === "answer" || outcome.status === "awaiting_input")
              ? falseFieldClaims(outcome.text, ack!.screen!.fields) : [];
            if (claims.length) {
              req.log?.warn?.({ requestId, claims }, "[veda-brain] reply contradicts the live form; correcting");
              outcome = await drive(fieldTruthMessage(String(latestUserText), claims), `${requestId}-truth`, null);
            }
          }
          saveStopReason(req.session, stopReasonFor(String(latestUserText), String(outcome.status || ""), stepResults));
          const asking = outcome.kind === "ask";
          if (outcome.kind === "ask") savePendingBrainRun(req.session, outcome.pending);
          let text = asking
            ? sanitizeSpokenReply(outcome.text, pageNameOf) || brainMessage("askFallback")
            : guardReply(sanitizeSpokenReply(dropAnythingElse(outcome.text), pageNameOf)) || emptyReplyText(stepResults, brainMessage("doneFallback") || "Done.");
          // Never end a turn without a word: the panel takes silence for "I can't reach the AI".
          if (!text) text = brainMessage("noWords") || "Sorry, I didn't get that one done. Could you say it again?";
          // "Shall I send INV13, QT13, PO30 and DO10 …?": keep the items, so the next "yes" does all of them.
          {
            const asked = asksConfirmation(text) ? pendingBatchFromQuestion(text) : null;
            if (req.session) {
              if (asked) (req.session as any).vedaPendingBatch = asked;
              else if (!yesTo) delete (req.session as any).vedaPendingBatch;
            }
          }
          // "I've updated / saved / renamed…" with no change tool behind it this turn is not true.
          const notChanged = brainMessage("notChanged");
          if (text && notChanged && !changedData && promisesAction(text)) {
            req.log?.warn?.({ requestId, text: text.slice(0, 160) }, "[veda-brain] action still only promised");
            text = notChanged;
          }
          if (text && notChanged && !changedData && claimsChange(text)) {
            req.log?.warn?.({ requestId, tools: toolsForMemory, text: text.slice(0, 160) }, "[veda-brain] change claimed without a change tool");
            text = notChanged;
          }
          if (text && notChanged && !changedStoredData && claimsDataChange(text)) {
            req.log?.warn?.({ requestId, tools: toolsForMemory, text: text.slice(0, 160) }, "[veda-brain] data change claimed without a tool that changes data");
            text = notChanged;
          }
          req.log?.info?.({ requestId, status: outcome.status, tools: toolsForMemory }, "[veda-brain] turn");
          text = dedupeReplySentences(text);
          // Bind a conversational question to one server-verified organization. A real
          // pending engine approval already has its own immutable arguments.
          const proposal = !changedStoredData && outcome.status !== "awaiting_approval"
            && /\borgani[sz]ations?\b/i.test(userTexts.join(" ")) && renameProposal(text);
          if (proposal && req.session && userTexts.some(t => t.toLowerCase().includes(proposal.after.toLowerCase()))
              && !authorizeTool(auth, "findOrganizations", {})) {
            const matches = await pool.query(
              "SELECT id FROM asset_organizations WHERE company_id = $1 AND lower(name) = lower($2) LIMIT 2",
              [companyId, proposal.before],
            ).catch(() => null);
            if (!isCurrent()) return;
            const id = Number(matches?.rows[0]?.id);
            if (matches?.rows.length === 1 && Number.isSafeInteger(id) && id > 0 &&
                !authorizeTool(auth, "updateOrganization", { id, name: proposal.after })) {
              (req.session as any).vedaRename = { owner, sessionId, at: Date.now(), question: text, id, name: proposal.after };
            }
          }
          if (text) {
            emittedText = true;
            res.write(`data: ${JSON.stringify({ type: "text", content: text, requestId, sessionId, turnId, status: outcome.status })}\n\n`);
          }
          await orch.finish(text, [...new Set([...toolsForMemory, ...orch.run.toolsUsed])]);
          if (emittedText && !asking) writeShow();
          emitDoneOnce();
          res.end();
          return;
        } catch (brainErr: any) {
          if (brainErr instanceof BrainTurnSuperseded) {
            // The user has moved on; the newer turn answers. Nothing to say here, and no fallback.
            req.log?.info?.({ requestId, browserLeft }, "[veda-brain] turn superseded");
            if (!browserLeft) res.write(`data: ${JSON.stringify({ type: "superseded", turnId })}\n\n`);
            await orch.finish("", orch.run.toolsUsed);
            emitDoneOnce();
            if (!res.writableEnded) res.end();
            return;
          }
          if (pending) savePendingBrainRun(req.session, pending); // keep their pause; the engine may come back
          req.log?.warn?.({ err: brainErr?.message, code: brainErr?.code, status: brainErr?.status, engine: String(process.env.AGENT_ENGINE_URL || "").split("?")[0], requestId }, "[veda-brain] failed");
          if (executedAnyTool) {
            // Tools already ran this turn; replaying the turn on another path could repeat them.
            saveStopReason(req.session, stopReasonFor(String(latestUserText), "failed", stepResults));
            emittedText = true;
            const lost = brainMessage("lostConnection");
            res.write(`data: ${JSON.stringify(lost ? { type: "text", content: lost, turnId } : { type: "error", message: publicAiError(brainErr) })}\n\n`);
            await orch.finish("", orch.run.toolsUsed);
            emitDoneOnce();
            res.end();
            return;
          }
          // Nothing ran yet: fall through to the existing path.
        }
      }
      const gwCfg = vedaGatewayConfig();
      const saidThisTurn: string[] = [];
      for (let iteration = 0; iteration < gwCfg.maxToolIterations; iteration++) {
        if (clientGone) { req.log?.info?.({ iteration }, "[veda] turn cancelled by the client; stopping"); break; }
        const parts = splitGatewayPrompt(chatMessages);
        console.info("[VEDA-DEBUG][LLM-REQ]", { iteration, gatewayNeedsTools, userText: String(latestUserText).slice(0, 120), msgLen: parts.message.length, sysLen: parts.systemPrompt.length });
        const reply = await vedaChat(parts.message, {
          systemPrompt: clipSystemPrompt(parts.systemPrompt, gwCfg.systemPromptClipChars),
          timeoutMs: gatewayNeedsTools ? gwCfg.toolTimeoutMs : gwCfg.chatTimeoutMs,
          signal: turnAbort.signal,
        });
        console.info("[VEDA-DEBUG][LLM-RAW]", { iteration, reply: reply.slice(0, 400) });
        const { toolCalls, spoken: rawSpoken } = parseGatewayAssistantReply(reply);
        const spoken = guardReply(sanitizeSpokenReply(rawSpoken, pageNameOf));
        if (process.env.VEDA_DEBUG === "1") {
          console.info("[VEDA-TRACE]", { toolCalls: toolCalls.map(t => t.function.name), spoken });
        }
        if (toolCalls.length === 0) {
          // The closing words, minus any sentence already said with a tool call this turn.
          const said = replyNotYetSaid(fallbackReply(spoken), saidThisTurn);
          const last = said || (!emittedText ? (emptyReplyText(fallbackSteps) || brainMessage("noWords")) : "");
          if (last) {
            emittedText = true;
            spokenForMemory = last;
            res.write(`data: ${JSON.stringify({ type: "text", content: last })}\n\n`);
          }
          break;
        }

        chatMessages.push({
          role: "assistant",
          content: spoken || null,
          tool_calls: toolCalls,
        });
        const fresh = spoken ? replyNotYetSaid(spoken, saidThisTurn) : "";
        if (fresh) {
          emittedText = true;
          spokenForMemory = fresh;
          saidThisTurn.push(fresh);
          res.write(`data: ${JSON.stringify({ type: "text", content: fresh })}\n\n`);
        }

        const allReadOnly = toolCalls.length > 1 && toolCalls.every((tc) => READ_ONLY_TOOL_NAMES.has(tc.function.name));
        const runOne = async (tc: GatewayToolCall) => {
          let toolResult: any;
          // Cancelled mid-turn: never change a form or data for a request the user has replaced.
          if (clientGone) return { tc, toolResult: { ok: false, error: "Cancelled: the user interrupted this request." } };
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
          // The screen must show it (a save closes the form): same check as the engine path.
          await emitExecutedTool(res, tc, toolResult, chatMessages, {
            companyId, userId, sessionId: String(agentSessionId || ""),
          }, { verifyScreen: true });
          noteFallbackStep(tc.function.name, toolResult);
        }
      }
    } else {
      for (let iteration = 0; iteration < vedaGatewayConfig().maxToolIterations; iteration++) {
        const stream = await assistant.client.chat.completions.create({
          model: assistant.model || (assistant.gateway ? await ensureGatewayModel() : ""),
          max_completion_tokens: vedaGatewayConfig().maxCompletionTokens,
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
        if (calls.length === 0) {
          if (fullContent) return sendAnswer(fallbackReply(guardReply(fullContent)), toolsForMemory);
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
          // The screen must show it (a save closes the form): same check as the engine path.
          await emitExecutedTool(res, tc, toolResult, chatMessages, {
            companyId, userId, sessionId: String(agentSessionId || ""),
          }, { verifyScreen: true });
          noteFallbackStep(tc.function.name, toolResult);
        }
      }
    }
  } catch (e: any) {
    console.warn("[VEDA-DEBUG][FALLBACK] /agent/chat catch:", sanitizeGatewayError(e));
    // Where it broke: the gateway, llama-server behind it, or the tunnel (address, status, cause).
    req.log?.warn?.({ err: sanitizeGatewayError(e), status: e?.status, code: e?.code, kind: e?.kind, url: e?.url ? String(e.url).split("?")[0] : undefined, cause: e?.rootCause }, "assistant chat failed");
    // Never claim "Done." for the model: say only that it could not be reached.
    if (!emittedText) {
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

/** What the browser reports after pressing a page's Export / Import / Print: short strings only. */
function sanitizePageActionDetail(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const list = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n).map((x) => String(x).slice(0, 60)).filter(Boolean) : undefined);
  return {
    clicked: list(r.clicked, 4) || [],
    ...(list(r.available, 25) ? { available: list(r.available, 25) } : {}),
    ...(list(r.choices, 24) ? { choices: list(r.choices, 24) } : {}),
    ...(r.result ? { result: String(r.result).slice(0, 400) } : {}),
    note: String(r.note || "").slice(0, 400),
  };
}

router.post("/agent/ui-ack", async (req: any, res: any): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const body = req.body || {};
  // A voice control the browser handled itself ("stop", "close the panel"): logged, not stored.
  // The browser saw a file window open (any Upload / Import, clicked by the user or the assistant),
  // or close again (file chosen / cancelled).
  if (body.action === "file_window") {
    if (req.session.companyId) {
      const owner = brainOwner(req.session.companyId, req.session.userId);
      if (body.open) noteFileWindow(owner); else clearFileWindow(owner);
    }
    res.json({ ok: true });
    return;
  }
  if (body.action === "voice_control") {
    req.log?.info?.({ control: String(body.control || "").slice(0, 20), text: String(body.text || "").slice(0, 80) }, "[veda-control]");
    res.json({ ok: true });
    return;
  }
  recordUiAck({
    action: String(body.action || ""),
    after: body.action === "screen" ? String(body.after || "").slice(0, 48) : undefined,
    actionId: body.action === "screen" ? String(body.actionId || "").slice(0, 64) : undefined,
    ok: Boolean(body.ok),
    path: body.path ? String(body.path) : undefined,
    label: body.label ? String(body.label) : undefined,
    selector: body.selector ? String(body.selector) : undefined,
    fields: Array.isArray(body.fields) ? body.fields.map(String) : undefined,
    screen: body.action === "screen" ? sanitizeScreen(body.screen) : undefined,
    detail: body.action === "page_action" ? sanitizePageActionDetail(body.detail)
      : body.action === "scroll_page" ? sanitizeScrollDetail(body.detail)
      // Why a click failed ("Payslip is in 3 rows; rows shown: …"), so the model can name the row.
      : body.action === "ui_click" ? (body.ok ? sanitizeScreenControls(body.detail)
        : { note: String(body.detail?.note || "").slice(0, 600) }) : undefined,
    // Server time: the browser's clock may differ from this server's.
    at: Date.now(),
    sessionId: String(body.sessionId || body.agentSessionId || ""),
    companyId: req.session.companyId,
    userId: req.session.userId,
  });
  res.json({ ok: true });
});

// The panel's "Saving without asking" badge: read it, or turn it off ("Ask again").
router.get("/agent/save-access", (req: any, res: any): void => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const owner = brainOwner(req.session.companyId, req.session.userId);
  restoreSaveAccess(owner, req.session.vedaSaveAccessUntil);
  res.json({ saveWithoutAsking: hasSaveAccess(owner) });
});
router.post("/agent/save-access", (req: any, res: any): void => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const owner = brainOwner(req.session.companyId, req.session.userId);
  const grant = setSaveAccess(owner, req.body?.allow === true);
  rememberSaveAccess(req.session, owner);
  res.json({ saveWithoutAsking: grant.allow });
});

const STT_MIN_AUDIO_BYTES = 2048;

router.post("/agent/transcribe", async (req: any, res: any): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const { audio } = req.body;
  if (!audio) { res.status(400).json({ error: "audio (base64) is required" }); return; }
  const buffer = Buffer.from(String(audio), "base64");
  // Empty or a click (under ~2 KB): nothing to read; never a GPU turn or an error.
  if (buffer.length < STT_MIN_AUDIO_BYTES) { res.json({ text: "", skipped: "too_small" }); return; }
  try {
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
    // Busy or briefly down (or timed out): 503 so the browser retries once; anything else 500.
    const retry = Boolean(e?.sttRetryable) || e?.name === "AbortError";
    res.status(retry ? 503 : 500).json({ error: isVedaGatewayConfigured() ? publicAiError(e) : e.message, retryable: retry });
  }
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

  const gwCfg = vedaGatewayConfig();
  const prepared = prepareSpeechChunks(String(text).slice(0, gwCfg.ttsMaxChars), language);
  const chunks = prepared.chunks.slice(0, gwCfg.ttsMaxChunks);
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
  // A removed voice (Nicole), e.g. from a page open since before it was removed: the default one.
  const pinnedVoice = String((!isRemovedSpeakingVoice(voice) && voice) || process.env.VEDA_TTS_VOICE || gwCfg.ttsDefaultVoice);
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
            timeoutMs: gwCfg.ttsTimeoutMs,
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
      model: gwCfg.ttsModel,
      voice: gwCfg.ttsOpenaiVoice,
      input: chunks.map((c) => c.text).join(" ").slice(0, gwCfg.ttsMaxInputChars),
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
