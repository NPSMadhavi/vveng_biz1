import { useEffect, useRef } from "react";

export type VedaRecordMode = "view" | "edit" | "payslip" | "credentials";

/**
 * Page handlers Veda can call. A handler may return `false` to say "not ready yet"
 * (e.g. the page's data is still loading); a queued action is then retried.
 */
type Handler = (id: number, name?: string) => boolean | void;

export interface VedaPageActions {
  viewEmployee?: Handler;
  editEmployee?: Handler;
  credentialsEmployee?: Handler;
  documentEmployee?: Handler;
  viewPayroll?: Handler;
  editPayroll?: Handler;
  payslipPayroll?: Handler;
  viewCustomer?: Handler;
  editCustomer?: Handler;
  viewVendor?: Handler;
  editVendor?: Handler;
  viewAsset?: Handler;
  editAsset?: Handler;
  viewStockItem?: Handler;
  editStockItem?: Handler;
  viewEmployer?: Handler;
  editEmployer?: Handler;
}

export interface PendingRecordAction {
  entity: string;
  id: number;
  mode: VedaRecordMode;
  name?: string;
}

// The mounted page's live handlers (a ref, so only handlers the page really has count).
let _activeRef: { current: VedaPageActions } | null = null;
let _pendingAction: PendingRecordAction | null = null;

const RETRY_MS = 250;
const RETRY_LIMIT_MS = 10_000;

export function getActiveVedaActions(): VedaPageActions | null {
  return _activeRef?.current ?? null;
}

export function queueVedaRecordAction(action: PendingRecordAction) {
  _pendingAction = action;
}

function handlerFor(reg: VedaPageActions, action: PendingRecordAction): Handler | undefined {
  if (action.entity === "employees") {
    if (action.mode === "view") return reg.viewEmployee;
    if (action.mode === "edit") return reg.editEmployee;
    if (action.mode === "credentials") return reg.credentialsEmployee;
    if (action.mode === "payslip") return reg.documentEmployee;
  }
  if (action.entity === "payroll") {
    if (action.mode === "edit" && reg.editPayroll) return reg.editPayroll;
    if (action.mode === "payslip" && reg.payslipPayroll) return reg.payslipPayroll;
    return reg.viewPayroll;
  }
  if (action.entity === "customers") return action.mode === "edit" ? reg.editCustomer : reg.viewCustomer;
  if (action.entity === "vendors") return action.mode === "edit" ? reg.editVendor : reg.viewVendor;
  if (action.entity === "assets") return action.mode === "edit" ? reg.editAsset : reg.viewAsset;
  if (action.entity === "stock_items") return action.mode === "edit" ? reg.editStockItem : reg.viewStockItem;
  if (action.entity === "employers") return action.mode === "edit" ? reg.editEmployer : reg.viewEmployer;
  return undefined;
}

/**
 * Run the action on the current page. Returns false when this page can't handle it
 * (the caller then navigates to the right page and queues it).
 */
export function executeVedaRecordAction(action: PendingRecordAction): boolean {
  const reg = _activeRef?.current;
  if (!reg) return false;
  const handler = handlerFor(reg, action);
  if (!handler) return false;
  if (handler(action.id, action.name) === false) {
    // The page is right but still loading: keep trying briefly.
    retryUntilReady(action, Date.now());
  }
  return true;
}

function retryUntilReady(action: PendingRecordAction, startedAt: number) {
  window.setTimeout(() => {
    const reg = _activeRef?.current;
    const handler = reg ? handlerFor(reg, action) : undefined;
    if (!handler) return;
    if (handler(action.id, action.name) === false && Date.now() - startedAt < RETRY_LIMIT_MS) {
      retryUntilReady(action, startedAt);
    }
  }, RETRY_MS);
}

export function useAiAgentActions(actions: VedaPageActions) {
  const ref = useRef(actions);
  ref.current = actions;

  useEffect(() => {
    const myRef = ref;
    _activeRef = myRef;

    if (_pendingAction) {
      const pending = _pendingAction;
      _pendingAction = null;
      window.setTimeout(() => {
        executeVedaRecordAction(pending);
      }, 60);
    }

    return () => {
      if (_activeRef === myRef) {
        _activeRef = null;
      }
    };
  }, []);
}
