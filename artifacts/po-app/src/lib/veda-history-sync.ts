/**
 * Veda's permanent conversation memory (client side).
 * - Saves every panel message to the server (upsert by message id, so a streamed reply
 *   is stored once and kept up to date).
 * - Restores the recent conversation when the panel loads, so chats survive reloads,
 *   logouts and other devices.
 * "Clear chat" only clears the screen; the server log is never deleted.
 */
import { useEffect, useRef } from "react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const VIEW_FROM_KEY = "veda_history_view_from";
const SAVE_DEBOUNCE_MS = 900;

export type HistoryMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: string[];
  complete?: boolean;
};

type ServerMessage = {
  id: number;
  clientId: string;
  role: "user" | "assistant";
  content: string;
  tools: string[];
  createdAt: string;
};

function sessionId(): string {
  try { return localStorage.getItem("veda_agent_session_id") || ""; } catch { return ""; }
}

/** Call when the user clears the chat: hide older history on screen (it stays in memory). */
export function markHistoryCleared() {
  try { localStorage.setItem(VIEW_FROM_KEY, new Date().toISOString()); } catch { /* ignore */ }
}

export async function loadRecentHistory(companyId: number | string | undefined, limit = 60): Promise<HistoryMessage[]> {
  if (companyId == null) return [];
  const r = await fetch(`${BASE}/api/agent/history?limit=${limit}`, { credentials: "include" });
  if (!r.ok) return [];
  const data = (await r.json()) as { messages?: ServerMessage[] };
  let viewFrom = 0;
  try { viewFrom = Date.parse(localStorage.getItem(VIEW_FROM_KEY) || "") || 0; } catch { /* ignore */ }
  return (data.messages || [])
    .filter((m) => m.content && Date.parse(m.createdAt) > viewFrom)
    .map((m) => ({
      id: m.clientId,
      role: m.role,
      content: m.content,
      toolCalls: m.tools?.length ? m.tools : undefined,
      complete: true,
    }));
}

/**
 * Keep the server log in sync with the panel's messages.
 * `busy` = a reply is still streaming; its message is saved again when it finishes.
 */
export function useVedaHistorySync<M extends HistoryMessage>(opts: {
  messages: M[];
  setMessages: (update: (prev: M[]) => M[]) => void;
  companyId: number | string | undefined;
  busy: boolean;
}) {
  const { messages, setMessages, companyId, busy } = opts;
  const savedRef = useRef(new Map<string, string>()); // id -> last saved "content|complete"
  const loadedForRef = useRef<string | null>(null);
  const latestRef = useRef({ messages, busy, companyId });
  latestRef.current = { messages, busy, companyId };

  // Restore recent conversation once per company.
  useEffect(() => {
    const key = companyId == null ? null : String(companyId);
    if (!key || loadedForRef.current === key) return;
    loadedForRef.current = key;
    let cancelled = false;
    loadRecentHistory(companyId)
      .then((restored) => {
        if (cancelled || restored.length === 0) return;
        for (const m of restored) savedRef.current.set(m.id, `${m.content}|true`);
        setMessages((prev) => {
          const have = new Set(prev.map((m) => m.id));
          const older = restored.filter((m) => !have.has(m.id)) as M[];
          return [...older, ...prev];
        });
      })
      .catch(() => { /* offline: keep the live chat only */ });
    return () => { cancelled = true; };
  }, [companyId, setMessages]);

  const flush = (keepalive = false) => {
    const { messages: list, busy: isBusy, companyId: cid } = latestRef.current;
    if (cid == null) return;
    const lastAssistantId = [...list].reverse().find((m) => m.role === "assistant")?.id;
    const pending = list
      .filter((m) => m.id && m.content && m.content.trim())
      .map((m) => {
        const complete = m.role === "user" || m.complete === true || !(isBusy && m.id === lastAssistantId);
        return { m, complete, sig: `${m.content}|${complete}` };
      })
      .filter(({ m, sig }) => savedRef.current.get(m.id) !== sig);
    if (pending.length === 0) return;
    for (const p of pending) savedRef.current.set(p.m.id, p.sig);
    void fetch(`${BASE}/api/agent/history`, {
      method: "POST",
      credentials: "include",
      keepalive,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        selectedCompanyId: cid,
        sessionId: sessionId(),
        path: typeof window !== "undefined" ? window.location.pathname : "",
        messages: pending.slice(-50).map(({ m, complete }) => ({
          clientId: m.id,
          role: m.role,
          content: m.content.slice(0, 20_000),
          tools: m.toolCalls || [],
          complete,
        })),
      }),
    }).catch(() => {
      // Let the next change retry these.
      for (const p of pending) savedRef.current.delete(p.m.id);
    });
  };

  // Save shortly after the conversation changes.
  useEffect(() => {
    const t = window.setTimeout(() => flush(false), SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, busy]);

  // Don't lose the last turn when the tab closes.
  useEffect(() => {
    const onHide = () => flush(true);
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
