/**
 * Short-lived store for client UI action acknowledgements.
 * Used so the orchestrator does not claim click/fill/navigate success without ACK.
 */
import type { ScreenInfo } from "./ai-agent-screen-check.js";
export type UiAck = {
  action: string;
  after?: string;
  actionId?: string;
  ok: boolean;
  path?: string;
  label?: string;
  selector?: string;
  fields?: string[];
  /** action "screen": what the browser really shows after a UI action. */
  screen?: ScreenInfo | null;
  /** action "page_action": what was pressed, or the buttons the page has when nothing fitted. */
  detail?: Record<string, unknown>;
  /** Server receive time (browser clocks can differ from the server's). */
  at: number;
  sessionId?: string;
  companyId?: number | string;
  userId?: number | string;
};

const MAX_AGE_MS = 60_000;
const store = new Map<string, UiAck[]>();

const listeners = new Map<string, Set<(ack: UiAck) => void>>();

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
  listeners.get(key)?.forEach(notify => notify(ack));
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
  opts?: { timeoutMs?: number; match?: (ack: UiAck) => boolean; since?: number },
): Promise<UiAck | null> {
  const timeoutMs = opts?.timeoutMs ?? 2500;
  const start = Date.now();
  // Acks recorded after `since` (default: just before this call) count.
  const since = opts?.since ?? start - 200;
  const key = keyOf(scope);
  const matches = (ack: UiAck) => ack.action === action && ack.at >= since && (!opts?.match || opts.match(ack));
  // The browser can send both action and screen acknowledgements in one burst.
  // Find the newest matching report even if a different screen event followed.
  const existing = prune(store.get(key) || []).reverse().find(matches);
  if (existing) return existing;
  if (timeoutMs <= 0) return null;
  return new Promise((resolve, reject) => {
    const pending = listeners.get(key) ?? new Set<(ack: UiAck) => void>();
    const cleanup = () => {
      clearTimeout(timer);
      pending.delete(notify);
      if (!pending.size) listeners.delete(key);
    };
    const notify = (ack: UiAck) => {
      try {
        if (!matches(ack)) return;
        cleanup();
        resolve(ack);
      } catch (err) {
        cleanup();
        reject(err);
      }
    };
    const timer = setTimeout(() => { cleanup(); resolve(null); }, timeoutMs);
    pending.add(notify);
    listeners.set(key, pending);
  });
}

/** Only the save report for this action can complete a pending save. Older
 * panels send the event name and result but do not echo the correlation id. */
export function waitForSaveAck(scope: Pick<UiAck, "companyId" | "userId" | "sessionId">,
  actionId: string, since: number, timeoutMs = 10_000) {
  return awaitUiAck(scope, "screen", {
    timeoutMs, since,
    match: ack => ack.after === "form_action" && !!ack.screen?.saveCheck &&
      (ack.actionId === actionId || !ack.actionId),
  });
}
