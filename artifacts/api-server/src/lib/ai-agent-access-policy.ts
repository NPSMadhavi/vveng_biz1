/**
 * Pure access policy (no DB). loadCompanyTxnMode lives in ai-agent-access.ts.
 */
import { hasModuleAccess, type AgentAuthContext } from "./agent-rbac.js";
import {
  accessErrorMessage,
  canNavigateEntity,
  getEntity,
  SHELL_VISIBILITY,
  type AccessFailReason,
  type EntityRegistryEntry,
  type TxnMode,
} from "./ai-agent-entity-registry.js";

export type { AccessFailReason };
export { accessErrorMessage };

export type CanAccessResult =
  | { allowed: true; entity: EntityRegistryEntry; txnMode: TxnMode; label: string }
  | { allowed: false; reason: AccessFailReason; label: string; error: string; txnMode: TxnMode };

/**
 * canAccessEntity(user, company, entity) —
 * module visible in the shell for this company's mode AND hasModuleAccess.
 * @param opts.forNavigate when true, inventory shell-hidden blocks (default true for nav/open).
 *   Count/list/get/search pass forNavigate:false so inventory stays readable while hidden in shell.
 */
export function canAccessEntity(
  auth: AgentAuthContext,
  entityKey: string,
  txnMode: TxnMode,
  shell = SHELL_VISIBILITY,
  opts?: { forNavigate?: boolean },
): CanAccessResult {
  const entity = getEntity(entityKey);
  const label = entity?.label || String(entityKey || "that module");
  if (!entity) {
    return { allowed: false, reason: "unknown_entity", label, error: accessErrorMessage(label, "unknown_entity"), txnMode };
  }

  const forNavigate = opts?.forNavigate !== false;
  if (forNavigate) {
    const nav = canNavigateEntity(entity, (m) => hasModuleAccess(auth, m), txnMode, shell);
    if (!nav.allowed) {
      const reason: AccessFailReason =
        nav.reason?.startsWith("no_module:") ? "permission" : "hidden";
      return {
        allowed: false,
        reason,
        label: entity.label,
        error: accessErrorMessage(entity.label, reason),
        txnMode,
      };
    }
  } else if (!hasModuleAccess(auth, entity.module)) {
    return {
      allowed: false,
      reason: "permission",
      label: entity.label,
      error: accessErrorMessage(entity.label, "permission"),
      txnMode,
    };
  }
  if (!hasModuleAccess(auth, entity.module)) {
    return {
      allowed: false,
      reason: "permission",
      label: entity.label,
      error: accessErrorMessage(entity.label, "permission"),
      txnMode,
    };
  }
  return { allowed: true, entity, txnMode, label: entity.label };
}
