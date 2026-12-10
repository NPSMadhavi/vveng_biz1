/**
 * Short-lived store for client UI action acknowledgements.
 * Used so the orchestrator does not claim click/fill/navigate success without ACK.
 */
export type UiAck = {
  action: string;
  ok: boolean;
  path?: string;
  label?: string;
  selector?: string;
  fields?: string[];
  before?: unknown;
  after?: unknown;
  verified?: boolean;
  alreadyThere?: boolean;
  errors?: Array<{ field?: string; reason: string; expectedType?: string; validOptions?: string[] }>;
  at: number;
  sessionId?: string;
  companyId?: number | string;
  userId?: number | string;
};

const MAX_AGE_MS = 60_000;
const store = new Map<string, UiAck[]>();

function keyOf(input: { companyId?: number | string; userId?: number | string; sessionId?: string }): string {
  return `${input.companyId ?? 0}:${input.userId ?? 0}:${input.sessionId || "anon"}`;
}

function prune(list: UiAck[]): UiAck[] {
  const now = Date.now();
  return list.filter((a) => now - a.at < MAX_AGE_MS);
}

export function recordUiAck(ack: UiAck): void {
  const key = keyOf(ack);
  const next = prune([...(store.get(key) || []), ack]).slice(-40);
  store.set(key, next);
}

export function latestUiAck(
  scope: { companyId?: number | string; userId?: number | string; sessionId?: string },
  action?: string,
): UiAck | null {
  const list = prune(store.get(keyOf(scope)) || []);
  store.set(keyOf(scope), list);
  for (let i = list.length - 1; i >= 0; i--) {
    if (!action || list[i].action === action) return list[i];
  }
  return null;
}

/** Wait briefly for a matching ACK after a directive is emitted. */
export async function awaitUiAck(
  scope: { companyId?: number | string; userId?: number | string; sessionId?: string },
  action: string,
  opts?: { timeoutMs?: number; match?: (ack: UiAck) => boolean },
): Promise<UiAck | null> {
  const timeoutMs = opts?.timeoutMs ?? 2500;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ack = latestUiAck(scope, action);
    if (ack && ack.at >= start - 200 && (!opts?.match || opts.match(ack))) return ack;
    await new Promise((r) => setTimeout(r, 80));
  }
  return null;
}
