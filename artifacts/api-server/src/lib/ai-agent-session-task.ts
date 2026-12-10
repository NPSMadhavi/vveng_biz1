/**
 * Server-side persistent TaskState per (companyId, userId, sessionId).
 * Tracks active goal, target entity/id/name, pending confirmation action binding,
 * recent verified tool results, active form context, and report period across turns.
 */

export type SessionTaskStatus = "planning" | "awaiting_user" | "executing" | "done" | "failed";

export interface TaskPendingAction {
  id: string;
  tool: string;
  args: Record<string, any>;
  summary?: string;
  createdInTurnId?: string;
  createdAt: number;
}

export interface TaskToolResultEntry {
  tool: string;
  ok: boolean;
  verified?: boolean;
  before?: unknown;
  after?: unknown;
  summary: unknown;
  at: number;
}

export interface TaskFormContextSummary {
  path: string;
  formId: string;
  mode: string;
  isDirty: boolean;
  fieldCount: number;
  requiredEmpty: string[];
}

export interface TaskReportPeriod {
  from: string;
  to: string;
  label?: string;
}

export interface TaskTurnExchange {
  id: string;
  name: string;
  arguments: Record<string, any>;
  resultJson: string;
}

export interface TaskTurnHistoryEntry {
  userText: string;
  assistantText: string;
  toolExchanges: TaskTurnExchange[];
  at: number;
}

export interface SessionTaskState {
  sessionId: string;
  companyId: number;
  userId: number;
  goal: string | null;
  target_entity: string | null;
  target_id: string | number | null;
  target_name: string | null;
  pending_action: TaskPendingAction | null;
  last_tool_results: TaskToolResultEntry[];
  turnHistory: TaskTurnHistoryEntry[];
  form_context: TaskFormContextSummary | null;
  report_period: TaskReportPeriod | null;
  status: SessionTaskStatus;
  updatedAt: number;
}

const TTL_MS = 2 * 60 * 60 * 1000;
const store = new Map<string, SessionTaskState>();

function keyOf(companyId: number, userId: number, sessionId: string): string {
  return `${companyId}:${userId}:${sessionId || "anon"}`;
}

function prune(): void {
  const now = Date.now();
  for (const [k, v] of store) {
    if (now - v.updatedAt > TTL_MS) store.delete(k);
  }
}

export function getSessionTaskState(
  companyId: number,
  userId: number,
  sessionId: string,
): SessionTaskState {
  prune();
  const key = keyOf(companyId, userId, sessionId);
  const existing = store.get(key);
  if (existing) return existing;
  const created: SessionTaskState = {
    sessionId: sessionId || "anon",
    companyId,
    userId,
    goal: null,
    target_entity: null,
    target_id: null,
    target_name: null,
    pending_action: null,
    last_tool_results: [],
    turnHistory: [],
    form_context: null,
    report_period: null,
    status: "planning",
    updatedAt: Date.now(),
  };
  store.set(key, created);
  return created;
}

/**
 * Model-callable state update (cannot overwrite server-controlled pending_action).
 */
export function updateSessionTaskState(
  companyId: number,
  userId: number,
  sessionId: string,
  patch: Partial<
    Pick<
      SessionTaskState,
      "goal" | "target_entity" | "target_id" | "target_name" | "report_period" | "status"
    >
  >,
): SessionTaskState {
  const state = getSessionTaskState(companyId, userId, sessionId);
  if (patch.goal !== undefined) state.goal = patch.goal ? String(patch.goal).slice(0, 300) : null;
  if (patch.target_entity !== undefined) {
    state.target_entity = patch.target_entity ? String(patch.target_entity).slice(0, 60) : null;
  }
  if (patch.target_id !== undefined) state.target_id = patch.target_id ?? null;
  if (patch.target_name !== undefined) {
    state.target_name = patch.target_name ? String(patch.target_name).slice(0, 120) : null;
  }
  if (patch.report_period !== undefined) {
    if (patch.report_period && patch.report_period.from && patch.report_period.to) {
      state.report_period = {
        from: String(patch.report_period.from).slice(0, 10),
        to: String(patch.report_period.to).slice(0, 10),
        ...(patch.report_period.label ? { label: String(patch.report_period.label).slice(0, 60) } : {}),
      };
    } else if (patch.report_period === null) {
      state.report_period = null;
    }
  }
  if (patch.status !== undefined) state.status = patch.status;
  state.updatedAt = Date.now();
  return state;
}

export function setTaskPendingAction(
  companyId: number,
  userId: number,
  sessionId: string,
  pending: TaskPendingAction | null,
): SessionTaskState {
  const state = getSessionTaskState(companyId, userId, sessionId);
  state.pending_action = pending;
  state.status = pending ? "awaiting_user" : state.status;
  state.updatedAt = Date.now();
  return state;
}

export function clearTaskPendingActionIfId(
  companyId: number,
  userId: number,
  sessionId: string,
  actionId: string,
): SessionTaskState {
  const state = getSessionTaskState(companyId, userId, sessionId);
  if (state.pending_action?.id === actionId) {
    state.pending_action = null;
  }
  state.updatedAt = Date.now();
  return state;
}

export function setTaskFormContext(
  companyId: number,
  userId: number,
  sessionId: string,
  formContext: TaskFormContextSummary | null,
): SessionTaskState {
  const state = getSessionTaskState(companyId, userId, sessionId);
  state.form_context = formContext;
  state.updatedAt = Date.now();
  return state;
}

export function recordTaskToolResult(
  companyId: number,
  userId: number,
  sessionId: string,
  entry: TaskToolResultEntry,
): SessionTaskState {
  const state = getSessionTaskState(companyId, userId, sessionId);
  state.last_tool_results = [...state.last_tool_results.slice(-7), entry];
  state.updatedAt = Date.now();
  return state;
}

export function recordTurnExchange(
  companyId: number,
  userId: number,
  sessionId: string,
  entry: TaskTurnHistoryEntry,
): SessionTaskState {
  const state = getSessionTaskState(companyId, userId, sessionId);
  state.turnHistory = [...state.turnHistory.slice(-7), entry];
  state.updatedAt = Date.now();
  return state;
}

export function clearSessionTaskState(
  companyId: number,
  userId: number,
  sessionId: string,
): void {
  store.delete(keyOf(companyId, userId, sessionId));
}

export function formatTaskStateForPrompt(state: SessionTaskState): string {
  const snapshot = {
    goal: state.goal,
    target_entity: state.target_entity,
    target_id: state.target_id,
    target_name: state.target_name,
    pending_action: state.pending_action
      ? {
          id: state.pending_action.id,
          tool: state.pending_action.tool,
          args: state.pending_action.args,
          summary: state.pending_action.summary,
        }
      : null,
    report_period: state.report_period,
    form_context: state.form_context,
    status: state.status,
    last_tool_results: state.last_tool_results.slice(-4),
  };
  return [
    "## Active Session TaskState",
    "```json",
    JSON.stringify(snapshot, null, 2),
    "```",
  ].join("\n");
}
