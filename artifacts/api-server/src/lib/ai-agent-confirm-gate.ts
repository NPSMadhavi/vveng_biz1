/**
 * Confirmation gate for tools that save, submit, delete, post or send (config tools.requiresApproval).
 *
 * Enforced in code without reading the user's words: the first call of such a tool in a turn is
 * refused with a structured reason and remembered for this session. The model then asks the user;
 * only a call of the same tool in a LATER turn (after the user has spoken) runs. Whether the user's
 * reply meant "yes" is the model's decision, never a keyword match here.
 */

export type ConfirmScope = { companyId: number; userId: number; sessionId?: string };

type Pending = { tool: string; requestId: string; at: number };

const PENDING_TTL_MS = 10 * 60_000;
const pending = new Map<string, Pending>();

function key(s: ConfirmScope): string {
  return `${s.companyId}:${s.userId}:${s.sessionId || "-"}`;
}

export type GateResult =
  | { allowed: true }
  | { allowed: false; refusal: { ok: false; reason: "needs_confirmation"; tool: string; message: string } };

/**
 * Decide whether a consequential tool call may run now.
 * requestId identifies the current user turn; a confirmation must come from a different turn.
 */
export function checkConfirmation(scope: ConfirmScope, tool: string, requestId: string, now = Date.now()): GateResult {
  const k = key(scope);
  const p = pending.get(k);
  if (p && p.tool === tool && p.requestId !== requestId && now - p.at <= PENDING_TTL_MS) {
    pending.delete(k);
    return { allowed: true };
  }
  pending.set(k, { tool, requestId, at: now });
  return {
    allowed: false,
    refusal: {
      ok: false,
      reason: "needs_confirmation",
      tool,
      message: `Ask the user to confirm before ${tool} runs; call it again only after they agree.`,
    },
  };
}

/** Forget a pending confirmation (tests, or the session ending). */
export function clearConfirmation(scope: ConfirmScope): void {
  pending.delete(key(scope));
}
