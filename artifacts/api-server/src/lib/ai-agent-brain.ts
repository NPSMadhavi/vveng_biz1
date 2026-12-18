/**
 * VEDA_BRAIN=engine: the AI Agent Engine plans each turn; BizOne executes tools.
 *
 * The engine (Python, /api/v2/agent/runs) reads the conversation, decides which
 * tools to use, checks real results and decides what to do next. Every tool
 * still runs here, as the logged-in user, through the same executor, RBAC and
 * orchestrator checks as before. The engine never touches the database.
 *
 * A run can pause for the user (approval of a consequential action, or a
 * question). That pause is kept in the user's session, so their next message
 * continues the same run instead of starting over.
 *
 * Off unless VEDA_BRAIN=engine and AGENT_ENGINE_URL / AGENT_ENGINE_API_KEY are set.
 */
import { isNewRequestWhilePending } from "./ai-agent-confirm-loop.js";
import {
  AgentEngineError,
  AgentRunConflict,
  continueAgentRun,
  isAgentEngineConfigured,
  type AgentRunView,
} from "./agent-engine-client.js";
import { getVedaRuntimeConfig } from "./ai-agent-config.js";
import { vedaToolMeta } from "./ai-agent-tool-registry.js";

type BrainMessageKey = "askFallback" | "tooManySteps" | "lostConnection" | "doneFallback" | "notChanged" | "noWords";

/** Her reply only repeated an earlier one: send the model back once to answer this message itself. */
export function freshAnswerMessage(userText: string, reply: string): string {
  const nudge = String(getVedaRuntimeConfig().brain?.messages?.freshAnswer || "").trim()
    || "Your reply \"{reply}\" repeats what you said for an earlier message and does not answer this one. Answer this message itself: look up what it asks now with the right tool (or read the screen), and reply from that result.";
  return `${userText}\n\n(${nudge.replace("{reply}", reply.slice(0, 200))})`;
}

/** User-facing fallback wording lives in config/veda/agent-config.json ("brain.messages"). */
export function brainMessage(key: BrainMessageKey): string {
  return String(getVedaRuntimeConfig().brain?.messages?.[key] || "").trim();
}

/**
 * True when the reply says a change was made ("I've updated…", "it has been saved").
 * Used only when no change tool succeeded this turn, so the claim cannot be true.
 * The pattern is config "brain.changeClaimPattern"; without it this check is off.
 */
export function claimsChange(text: string): boolean {
  const pattern = String(getVedaRuntimeConfig().brain?.changeClaimPattern || "").trim();
  if (!pattern) return false;
  try {
    return new RegExp(pattern, "i").test(String(text || "").replace(/[’`]/g, "'")); // "I’ll" as "I'll"
  } catch {
    return false;
  }
}

/**
 * True when the reply announces an action instead of doing it ("I will navigate to Projects",
 * "Let me open that"). Used only when no tool ran this turn: the model is sent back once to act.
 * The pattern is config "brain.actionPromisePattern"; without it this check is off.
 */
export function promisesAction(text: string): boolean {
  const pattern = String(getVedaRuntimeConfig().brain?.actionPromisePattern || "").trim();
  if (!pattern) return false;
  try {
    return new RegExp(pattern, "i").test(String(text || "").replace(/[’`]/g, "'")); // "I’ll" as "I'll"
  } catch {
    return false;
  }
}

/** What the model is told when it announced an action but called no tool. */
export function actNowMessage(userText: string, reply: string): string {
  const nudge = String(getVedaRuntimeConfig().brain?.messages?.actNow || "").trim()
    || "You replied \"{reply}\" but called no tool, so nothing happened. Do it now by calling the right tool, or say plainly that you can't.";
  return `${userText}\n\n(${nudge.replace("{reply}", reply.slice(0, 200))})`;
}

/** The model answered with no words (a tool call written as text, or nothing): send it back once to act and answer. */
export function wordsNowMessage(userText: string, reply: string): string {
  const nudge = String(getVedaRuntimeConfig().brain?.messages?.wordsNow || "").trim()
    || "Your reply \"{reply}\" had no words for the user, so nothing was shown. To act, call the tool itself (never write the call as text). Then answer the user in plain words.";
  return `${userText}\n\n(${nudge.replace("{reply}", reply.slice(0, 200))})`;
}

function brainMaxRounds(): number {
  const n = Number(getVedaRuntimeConfig().brain?.maxToolRounds);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 50) : 12;
}

export function vedaBrainEnabled(): boolean {
  return (process.env.VEDA_BRAIN || "").trim().toLowerCase() === "engine" && isAgentEngineConfigured();
}

/** Runs belong to one user in one company; the engine refuses to continue them for anyone else. */
export function brainOwner(companyId: number | string, userId: number | string): string {
  return `bizone:${companyId}:${userId}`;
}

/** Tools with their safety metadata. The engine strips x_veda before the model sees them. */
export function brainTools<T extends { function: { name: string } }>(
  tools: readonly T[],
  opts?: { preApproved?: (name: string) => boolean },
): Array<T & { x_veda: ReturnType<typeof vedaToolMeta> }> {
  return tools.map((t) => ({ ...t, x_veda: vedaToolMeta(t.function.name, opts) }));
}

export type PendingBrainRun = { runId: string; pendingId: string; status: string; owner: string; at: number };

// Shorter than the engine's run lifetime (AGENT_RUN_TTL_SEC, 30 min by default).
const PENDING_TTL_MS = 25 * 60_000;
const SESSION_KEY = "vedaBrainPending";

export function takePendingBrainRun(session: any, owner: string): PendingBrainRun | null {
  const p = session?.[SESSION_KEY] as PendingBrainRun | undefined;
  if (session) delete session[SESSION_KEY];
  if (!p || p.owner !== owner || Date.now() - Number(p.at || 0) > PENDING_TTL_MS) return null;
  return p;
}

export function savePendingBrainRun(session: any, pending: PendingBrainRun): void {
  if (session) session[SESSION_KEY] = pending;
}

export type BrainToolCall = { id: string; name: string; arguments: Record<string, unknown>; approved: boolean };
export type BrainExecutor = (call: BrainToolCall) => Promise<{ ok: boolean; content: unknown }>;

export type BrainOutcome =
  | { kind: "answer"; status: string; text: string; view: AgentRunView }
  | { kind: "ask"; status: string; text: string; pending: PendingBrainRun; view: AgentRunView };

type ContinueFn = typeof continueAgentRun;

/** A newer turn from the same user took over (or their browser left): this one stops quietly. */
export class BrainTurnSuperseded extends Error {
  constructor() {
    super("superseded by a newer turn");
    this.name = "BrainTurnSuperseded";
  }
}

/**
 * One turn at a time per user session (browser tab / agent session), not per user. Two turns at
 * once from the same tab (her own voice heard as a second command, a double send) take turns on
 * the one model and each throws away what the other had ready: the newest wins there. The same
 * user working from another computer or tab has their own session and never cancels this one
 * (that is what made repeated calls from a second system stop answering).
 * A turn not released within TURN_STALE_MS is dropped from the table, so nothing is left behind.
 */
export const TURN_STALE_MS = 60_000;
const CURRENT_TURN = new Map<string, { mine: symbol; at: number }>();

export function brainTurnKey(owner: string, session?: string | null): string {
  const s = String(session || "").trim().slice(0, 160);
  return s ? `${owner}#${s}` : owner;
}

function sweepStaleTurns(now: number): void {
  for (const [key, t] of CURRENT_TURN) {
    if (now - t.at > TURN_STALE_MS) CURRENT_TURN.delete(key);
  }
}

export function claimBrainTurn(owner: string, session?: string | null, now = Date.now()): () => boolean {
  sweepStaleTurns(now);
  const key = brainTurnKey(owner, session);
  const mine = Symbol(key);
  CURRENT_TURN.set(key, { mine, at: now });
  // Still current while no newer turn of this session took over (a stale sweep alone does not
  // stop a turn that is still running: it only clears what was left behind).
  return () => {
    const t = CURRENT_TURN.get(key);
    return !t || t.mine === mine;
  };
}

/** The turn finished (answered, failed or superseded): free its session slot. */
export function releaseBrainTurn(owner: string, session: string | null | undefined, isCurrent: () => boolean): void {
  const key = brainTurnKey(owner, session);
  if (isCurrent() && CURRENT_TURN.has(key)) CURRENT_TURN.delete(key);
}

/** Turns still registered (for tests and diagnostics). */
export function activeBrainTurns(now = Date.now()): number {
  sweepStaleTurns(now);
  return CURRENT_TURN.size;
}

/**
 * One chat turn: continue the user's paused run with what they just said, or
 * start a new one; execute every tool the engine asks for; stop when the run
 * finishes or needs the user.
 */
export async function driveBrainTurn(input: DriveInput): Promise<BrainOutcome> {
  try {
    return await driveBrainTurnInner(input);
  } catch (e) {
    // Cancelled mid-call (the user talked over her or left): stop quietly, never fall back.
    if (input.signal?.aborted && !(e instanceof BrainTurnSuperseded)) throw new BrainTurnSuperseded();
    throw e;
  }
}

type DriveInput = {
  owner: string;
  message: string;
  pending: PendingBrainRun | null;
  requestId: string;
  start: () => Promise<AgentRunView>;
  execute: BrainExecutor;
  maxRounds?: number;
  continueRun?: ContinueFn;
  /**
   * The user said "don't ask, just save" (save access): an approval the engine asks for is answered
   * yes here when every call waiting is covered. Tools that always ask (void, send…) still reach the user.
   */
  autoApprove?: (toolNames: string[], calls: NonNullable<AgentRunView["approval_for"]>) => boolean;
  /** False once a newer turn took over: then no tool runs and the engine is asked for nothing more. */
  isCurrent?: () => boolean;
  /**
   * Aborted when the browser cancels the request (barge-in) or leaves: the engine call in flight is
   * closed at once (its model stops generating) and no further tool runs.
   */
  signal?: AbortSignal;
};

async function driveBrainTurnInner(input: DriveInput): Promise<BrainOutcome> {
  const baseCont = input.continueRun ?? continueAgentRun;
  const cont: ContinueFn = (runId, params) => baseCont(runId, { ...params, ...(input.signal ? { signal: input.signal } : {}) });
  const stillMine = () => {
    if (input.signal?.aborted) throw new BrainTurnSuperseded();
    if (input.isCurrent && !input.isCurrent()) throw new BrainTurnSuperseded();
  };
  let view: AgentRunView;
  // Her last reply was a question (awaiting_input): what they say now starts a new run. The
  // conversation, her question included, goes with it, so the model decides whether it answers the
  // question or asks something new. Carrying the old run on made her answer the previous question
  // ("What is our total income?" got a reply about tax filings) and could leave the turn with no reply.
  // A waiting approval (save, send) carries on, unless the user moved on to something else.
  if (input.pending && (input.pending.status !== "awaiting_approval" || isNewRequestWhilePending(input.pending.status, input.message))) {
    view = await input.start();
  } else if (input.pending) {
    try {
      view = await cont(input.pending.runId, {
        owner: input.owner, pendingId: input.pending.pendingId,
        userInput: input.message, requestId: input.requestId,
      });
    } catch (e) {
      // Expired, finished or already answered: treat what they said as a new request.
      const stale = e instanceof AgentRunConflict
        || (e instanceof AgentEngineError && (e.status === 404 || e.status === 422));
      if (!stale) throw e;
      view = await input.start();
    }
  } else {
    view = await input.start();
  }

  const maxRounds = input.maxRounds ?? brainMaxRounds();
  for (let round = 0; round < maxRounds; round++) {
    const waiting = (view.approval_for || []).map((c) => c.name);
    if (view.status === "awaiting_approval" && waiting.length && input.autoApprove?.(waiting, view.approval_for || [])) {
      stillMine();
      try {
        view = await cont(view.run_id, {
          owner: input.owner, pendingId: String(view.pending_id), approved: true, requestId: input.requestId,
        });
      } catch (e) {
        if (!(e instanceof AgentRunConflict)) throw e;
        view = e.view;
      }
      continue;
    }
    if (view.status !== "awaiting_tool_execution") break;
    const results: Array<{ id: string; ok: boolean; content: unknown }> = [];
    for (const call of view.tool_calls || []) {
      stillMine(); // the user has moved on: do not act on the screen or the data for an old request
      let out: { ok: boolean; content: unknown };
      try {
        out = await input.execute({
          id: call.id, name: call.name, arguments: call.arguments || {}, approved: Boolean(call.approved),
        });
      } catch (e: any) {
        out = { ok: false, content: { error: String(e?.message || "Tool execution failed").slice(0, 300) } };
      }
      results.push({ id: call.id, ...out });
    }
    stillMine();
    try {
      view = await cont(view.run_id, {
        owner: input.owner, pendingId: String(view.pending_id), toolResults: results, requestId: input.requestId,
      });
    } catch (e) {
      if (!(e instanceof AgentRunConflict)) throw e;
      view = e.view; // this step was already applied; carry on from where the run is
    }
  }

  if (view.status === "awaiting_approval" || view.status === "awaiting_input") {
    return {
      kind: "ask",
      status: view.status,
      text: String(view.question || "").trim() || brainMessage("askFallback"),
      pending: { runId: view.run_id, pendingId: String(view.pending_id), status: view.status, owner: input.owner, at: Date.now() },
      view,
    };
  }
  if (view.status === "awaiting_tool_execution") {
    return { kind: "answer", status: "partial", text: brainMessage("tooManySteps"), view };
  }
  return { kind: "answer", status: view.status, text: String(view.response || "").trim(), view };
}

/** Did the tool actually do what was asked? Denials, errors and pending confirmations are not success. */
export function toolSucceeded(result: any): boolean {
  return !(result?.error || result?.denied || result?.needsConfirmation);
}
