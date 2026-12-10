/**
 * Flagged wake/TTS timeline logger for diagnosing double-wake / silent-first-wake.
 *
 * Enable:
 *   localStorage.setItem("vedaVoiceTimeline", "1")
 *   or window.__VEDA_VOICE_TIMELINE__ = true
 *
 * Dump:
 *   window.__vedaVoiceDumpTimeline()
 * Clear:
 *   window.__vedaVoiceClearTimeline()
 */

export type VoiceTimelineEvent = {
  t: number;
  elapsedMs: number;
  event: string;
  data?: Record<string, unknown>;
};

const MAX_EVENTS = 500;
const events: VoiceTimelineEvent[] = [];
let sessionStart = 0;

function enabled(): boolean {
  try {
    if (typeof window !== "undefined" && (window as any).__VEDA_VOICE_TIMELINE__) return true;
    return localStorage.getItem("vedaVoiceTimeline") === "1";
  } catch {
    return false;
  }
}

export function voiceTimelineEnabled(): boolean {
  return enabled();
}

export function voiceTimelineMark(event: string, data?: Record<string, unknown>): void {
  if (!enabled()) return;
  const now = Date.now();
  if (!sessionStart) sessionStart = now;
  const row: VoiceTimelineEvent = {
    t: now,
    elapsedMs: now - sessionStart,
    event,
    data: data ? { ...data } : undefined,
  };
  events.push(row);
  if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
  try {
    console.info("[VEDA-TIMELINE]", row.elapsedMs, event, data || {});
  } catch { /* ignore */ }
}

export function voiceTimelineDump(): VoiceTimelineEvent[] {
  return events.map((e) => ({ ...e, data: e.data ? { ...e.data } : undefined }));
}

export function voiceTimelineClear(): void {
  events.length = 0;
  sessionStart = 0;
}

export function voiceTimelinePrint(label?: string): string {
  const lines = [
    `=== VEDA VOICE TIMELINE${label ? ` — ${label}` : ""} ===`,
    ...events.map((e) => {
      const extra = e.data ? ` ${JSON.stringify(e.data)}` : "";
      return `+${String(e.elapsedMs).padStart(6)}ms  ${e.event}${extra}`;
    }),
    `=== END (${events.length} events) ===`,
  ];
  const text = lines.join("\n");
  try {
    console.info(text);
  } catch { /* ignore */ }
  return text;
}

/** Install window helpers once (browser only). */
export function installVoiceTimelineGlobals(): void {
  if (typeof window === "undefined") return;
  const w = window as any;
  w.__vedaVoiceDumpTimeline = () => voiceTimelineDump();
  w.__vedaVoicePrintTimeline = (label?: string) => voiceTimelinePrint(label);
  w.__vedaVoiceClearTimeline = () => voiceTimelineClear();
  w.__vedaVoiceDumpPerf = () => snapshotVoiceTurnPerf();
  w.__vedaVoiceTimelineOn = () => {
    try { localStorage.setItem("vedaVoiceTimeline", "1"); } catch { /* ignore */ }
    w.__VEDA_VOICE_TIMELINE__ = true;
    voiceTimelineMark("timeline_enabled");
  };
}

export interface VoiceTurnPerfSnapshot {
  traceId: string;
  speechStartAtMs: number | null;
  speechEndAtMs: number | null;
  endpointDelayMs: number | null;
  completenessChecks: number;
  completenessMs: number | null;
  chatReqAtMs: number | null;
  firstTokenAtMs: number | null;
  ttsReqAtMs: number | null;
  ttsFirstAudioAtMs: number | null;
  playbackStartAtMs: number | null;
  playbackEndAtMs: number | null;
  eosToAudioMs: number | null;
  playbackStartDelayMs: number | null;
  interChunkGapsMs: number[];
  ttsRequestCount: number;
}

const _monoNow = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
let _activePerf: {
  traceId: string;
  speechStartAt: number | null;
  speechEndAt: number | null;
  firstInterimAt: number | null;
  finalTranscriptAt: number | null;
  completenessChecks: number;
  completenessStartAt: number | null;
  completenessMs: number;
  chatReqAt: number | null;
  firstTokenAt: number | null;
  ttsReqAt: number | null;
  ttsFirstAudioAt: number | null;
  playbackStartAt: number | null;
  lastChunkEndAt: number | null;
  playbackEndAt: number | null;
  interChunkGapsMs: number[];
  ttsRequestCount: number;
} | null = null;

export function createClientTraceId(): string {
  return `tr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function beginVoiceTurnPerf(traceId?: string): string {
  const id = traceId || createClientTraceId();
  _activePerf = {
    traceId: id,
    speechStartAt: null,
    speechEndAt: null,
    firstInterimAt: null,
    finalTranscriptAt: null,
    completenessChecks: 0,
    completenessStartAt: null,
    completenessMs: 0,
    chatReqAt: null,
    firstTokenAt: null,
    ttsReqAt: null,
    ttsFirstAudioAt: null,
    playbackStartAt: null,
    lastChunkEndAt: null,
    playbackEndAt: null,
    interChunkGapsMs: [],
    ttsRequestCount: 0,
  };
  return id;
}

export function getActiveVoiceTraceId(): string {
  if (!_activePerf) return beginVoiceTurnPerf();
  return _activePerf.traceId;
}

export function markVoicePerfEvent(
  ev:
    | "speech_start"
    | "first_interim"
    | "final_transcript"
    | "speech_end"
    | "completeness_start"
    | "completeness_end"
    | "chat_req"
    | "first_token"
    | "tts_req"
    | "tts_first_audio"
    | "audio_play_start"
    | "audio_chunk_end"
    | "audio_play_end",
): void {
  if (!_activePerf) beginVoiceTurnPerf();
  const p = _activePerf!;
  const now = _monoNow();
  switch (ev) {
    case "speech_start":
      if (p.speechStartAt == null) p.speechStartAt = now;
      break;
    case "first_interim":
      if (p.firstInterimAt == null) p.firstInterimAt = now;
      break;
    case "final_transcript":
      p.finalTranscriptAt = now;
      break;
    case "speech_end":
      p.speechEndAt = now;
      break;
    case "completeness_start":
      p.completenessChecks += 1;
      p.completenessStartAt = now;
      break;
    case "completeness_end":
      if (p.completenessStartAt != null) {
        p.completenessMs += Math.max(0, now - p.completenessStartAt);
        p.completenessStartAt = null;
      }
      break;
    case "chat_req":
      if (p.chatReqAt == null) p.chatReqAt = now;
      break;
    case "first_token":
      if (p.firstTokenAt == null) p.firstTokenAt = now;
      break;
    case "tts_req":
      p.ttsRequestCount += 1;
      if (p.ttsReqAt == null) p.ttsReqAt = now;
      break;
    case "tts_first_audio":
      if (p.ttsFirstAudioAt == null) p.ttsFirstAudioAt = now;
      break;
    case "audio_play_start":
      if (p.playbackStartAt == null) {
        p.playbackStartAt = now;
      } else if (p.lastChunkEndAt != null) {
        p.interChunkGapsMs.push(Math.round(Math.max(0, now - p.lastChunkEndAt)));
      }
      break;
    case "audio_chunk_end":
      p.lastChunkEndAt = now;
      p.playbackEndAt = now;
      break;
    case "audio_play_end":
      p.playbackEndAt = now;
      break;
  }
}

export function snapshotVoiceTurnPerf(): VoiceTurnPerfSnapshot | null {
  if (!_activePerf) return null;
  const p = _activePerf;
  const eosToAudioMs =
    p.speechEndAt != null && p.playbackStartAt != null
      ? Math.round(Math.max(0, p.playbackStartAt - p.speechEndAt))
      : null;
  const endpointDelayMs =
    p.finalTranscriptAt != null && p.speechEndAt != null
      ? Math.round(Math.max(0, p.speechEndAt - p.finalTranscriptAt))
      : null;
  const playbackStartDelayMs =
    p.ttsReqAt != null && p.playbackStartAt != null
      ? Math.round(Math.max(0, p.playbackStartAt - p.ttsReqAt))
      : null;
  return {
    traceId: p.traceId,
    speechStartAtMs: p.speechStartAt != null ? Math.round(p.speechStartAt) : null,
    speechEndAtMs: p.speechEndAt != null ? Math.round(p.speechEndAt) : null,
    endpointDelayMs,
    completenessChecks: p.completenessChecks,
    completenessMs: p.completenessChecks > 0 ? Math.round(p.completenessMs) : null,
    chatReqAtMs: p.chatReqAt != null ? Math.round(p.chatReqAt) : null,
    firstTokenAtMs: p.firstTokenAt != null && p.chatReqAt != null ? Math.round(p.firstTokenAt - p.chatReqAt) : null,
    ttsReqAtMs: p.ttsReqAt != null ? Math.round(p.ttsReqAt) : null,
    ttsFirstAudioAtMs: p.ttsFirstAudioAt != null && p.ttsReqAt != null ? Math.round(p.ttsFirstAudioAt - p.ttsReqAt) : null,
    playbackStartAtMs: p.playbackStartAt != null ? Math.round(p.playbackStartAt) : null,
    playbackEndAtMs: p.playbackEndAt != null ? Math.round(p.playbackEndAt) : null,
    eosToAudioMs,
    playbackStartDelayMs,
    interChunkGapsMs: [...p.interChunkGapsMs],
    ttsRequestCount: p.ttsRequestCount,
  };
}
