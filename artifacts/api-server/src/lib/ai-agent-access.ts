/**
 * Company txn mode loader + re-exports of pure canAccessEntity policy.
 * Never trust client-sent txnMode. Mode comes from getProductTxnMode() only
 * until companies.transaction_mode is added when General is re-enabled.
 */
import { pool } from "@workspace/db";
import { getProductTxnMode, type ProductTxnMode } from "./product-txn-mode.ts";
import { canAccessEntity, type CanAccessResult } from "./ai-agent-access-policy.js";
import type { AgentAuthContext } from "./agent-rbac.js";

export { canAccessEntity, accessErrorMessage, type CanAccessResult, type AccessFailReason } from "./ai-agent-access-policy.js";

type CompanyTxnRow = {
  id: number;
  business_type: string | null;
};

/**
 * Code path:
 *   session.companyId (validates company exists)
 *     → getProductTxnMode()  // shared constant with shell; currently always "manpower"
 *     → canAccessEntity(auth, entity, txnMode)
 */
export async function loadCompanyTxnMode(companyId: number): Promise<{ txnMode: ProductTxnMode; company: CompanyTxnRow | null }> {
  const txnMode = getProductTxnMode();
  if (!Number.isSafeInteger(companyId) || companyId <= 0) {
    return { txnMode, company: null };
  }
  try {
    const { rows } = await pool.query(
      `SELECT c.id, c.business_type
       FROM companies c
       WHERE c.id = $1
         AND COALESCE(c.is_deleted, 0) = 0
       LIMIT 1`,
      [companyId],
    );
    const row = (rows[0] as CompanyTxnRow | undefined) || null;
    return { txnMode, company: row };
  } catch {
    return { txnMode, company: null };
  }
}

export async function canAccessEntityForCompany(
  auth: AgentAuthContext,
  entityKey: string,
): Promise<CanAccessResult> {
  const { txnMode } = await loadCompanyTxnMode(auth.companyId);
  return canAccessEntity(auth, entityKey, txnMode);
}
