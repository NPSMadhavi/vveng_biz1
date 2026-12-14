/**
 * Single path for assistant chat + optional TTS (half-duplex).
 * Call sites must not invoke speechSynthesis / speakText / restart recognition directly.
 */
import { humanizeForSpeech } from "@/lib/ai-agent-speak-style";
import { voiceTimelineMark } from "@/lib/ai-agent-voice-timeline";
import { ECHO_TAIL_MS } from "@/lib/ai-agent-echo-guard";
import {
  cancelSpeak as runtimeCancelSpeak,
  speakText as runtimeSpeakText,
} from "@/lib/ai-agent-voice-runtime";

export type AssistantEmitKind =
  | "guided_question"
  | "guided_retry"
  | "guided_soft_confirm"
  | "guided_undo"
  | "wake_greeting"
  | "agent_answer"
  | "error"
  | "ack"
  | "quick_reply_prompt"
  | "other";

export type EmitAssistantMessageOpts = {
  text: string;
  speak?: boolean;
  kind?: AssistantEmitKind;
  signal?: AbortSignal;
  messageId?: string;
  /** Extra chat message fields (undo chip, quick replies, etc.) */
  chatExtras?: Record<string, unknown>;
  /** When false, skip appending a chat bubble (speak-only / already appended). */
  appendChat?: boolean;
};

export type EmitAssistantResult = {
  spoken: boolean;
  text: string;
};

type EmitUiHooks = {
  appendAssistant?: (text: string, extras?: Record<string, unknown>) => void;
  setSpeakingUi?: (speaking: boolean) => void;
  clearMicTranscript?: () => void;
  /** Optional: sync agent-panel module flags used by legacy STT paths. */
  onSpeakStart?: (clean: string) => void;
  onSpeakEnd?: () => void;
  isSpeakingRef?: { current: boolean };
};

let _hooks: EmitUiHooks = {};
let _pendingListenAbort: AbortController | null = null;

export function configureAssistantEmit(hooks: EmitUiHooks) {
  _hooks = hooks;
}

/** Cancel in-flight guided listen (e.g. quick-reply tap). */
export function cancelPendingAssistantListen(reason = "quick_reply_tap") {
  voiceTimelineMark("assistant_listen_cancel", { reason });
  try { _pendingListenAbort?.abort(); } catch { /* */ }
  _pendingListenAbort = null;
  runtimeCancelSpeak("emit_cancel_listen");
}

export function beginPendingAssistantListen(): AbortSignal {
  try { _pendingListenAbort?.abort(); } catch { /* */ }
  _pendingListenAbort = new AbortController();
  return _pendingListenAbort.signal;
}

export function clearPendingAssistantListen() {
  _pendingListenAbort = null;
}

/**
 * Append chat (optional) and speak via the singleton TTS path.
 * Aborts recognition before synthesis; restarts after ~600ms echo tail.
 */
export async function emitAssistantMessage(opts: EmitAssistantMessageOpts): Promise<EmitAssistantResult> {
  const raw = String(opts.text || "").trim();
  const kind = opts.kind || "other";
  const wantSpeak = opts.speak !== false && Boolean(raw);
  const appendChat = opts.appendChat !== false && Boolean(raw);

  voiceTimelineMark("emit_assistant_message", {
    kind,
    textLen: raw.length,
    speak: wantSpeak,
    appendChat,
    preview: raw.slice(0, 60),
  });

  if (appendChat) {
    _hooks.appendAssistant?.(raw, opts.chatExtras);
  }

  // Empty or whitespace-only reply: nothing to say, so never show Speaking.
  if (!wantSpeak || !raw.trim()) {
    return { spoken: false, text: raw };
  }

  const clean = humanizeForSpeech(raw).slice(0, 600);
  if (!clean) return { spoken: false, text: raw };

  // Half-duplex: UI + flags before synthesis (runtime also pauseRecognition)
  _hooks.clearMicTranscript?.();
  _hooks.setSpeakingUi?.(true);
  if (_hooks.isSpeakingRef) _hooks.isSpeakingRef.current = true;
  _hooks.onSpeakStart?.(clean);

  try {
    await runtimeSpeakText(clean, { signal: opts.signal, messageId: opts.messageId });
  } catch {
    // Text still shown; never leave UI stuck speaking
  } finally {
    _hooks.onSpeakEnd?.();
    const aborted = Boolean(opts.signal?.aborted);
    // On barge-in abort: clear speaking UI immediately (no echo-tail wait).
    // On normal end: keep Speaking… through the echo tail so self-echo isn't shown.
    if (!aborted) {
      await new Promise((r) => setTimeout(r, ECHO_TAIL_MS));
    }
    if (_hooks.isSpeakingRef) _hooks.isSpeakingRef.current = false;
    _hooks.setSpeakingUi?.(false);
  }

  return { spoken: true, text: clean };
}

const _spokenInFlight = new Map<string, Promise<void>>();
const _spokenCompleted = new Set<string>();
let _activeSpeechMessageId: string | null = null;

/**
 * Single-owner speech entry point keyed by messageId.
 * If messageId is already spoken or currently speaking, returns the existing promise and does nothing.
 */
export function speakOnce(
  messageId: string,
  text: string,
  opts?: { kind?: AssistantEmitKind; signal?: AbortSignal; forceReplay?: boolean },
): Promise<void> {
  const id = String(messageId || "").trim();
  if (!id) {
    return speakAssistant(text, { kind: opts?.kind, signal: opts?.signal });
  }
  if (!opts?.forceReplay) {
    const existing = _spokenInFlight.get(id);
    if (existing) return existing;
    if (_spokenCompleted.has(id)) return Promise.resolve();
  }
  if (_activeSpeechMessageId && _activeSpeechMessageId !== id) {
    runtimeCancelSpeak("new_message_preempt");
  }
  _activeSpeechMessageId = id;
  const p = emitAssistantMessage({
    text,
    speak: true,
    kind: opts?.kind || "other",
    signal: opts?.signal,
    messageId: id,
    appendChat: false,
  })
    .then(() => {
      if (_spokenCompleted.size > 200) _spokenCompleted.clear();
      _spokenCompleted.add(id);
    })
    .finally(() => {
      _spokenInFlight.delete(id);
      if (_activeSpeechMessageId === id) _activeSpeechMessageId = null;
    });
  _spokenInFlight.set(id, p);
  return p;
}

export function resetSpeakOnceForTests(): void {
  _spokenInFlight.clear();
  _spokenCompleted.clear();
  _activeSpeechMessageId = null;
}

/** Speak-only convenience (chat already appended by caller). */
export async function speakAssistant(
  text: string,
  opts?: { kind?: AssistantEmitKind; signal?: AbortSignal; messageId?: string },
): Promise<void> {
  await emitAssistantMessage({
    text,
    speak: true,
    kind: opts?.kind || "other",
    signal: opts?.signal,
    messageId: opts?.messageId,
    appendChat: false,
  });
}
