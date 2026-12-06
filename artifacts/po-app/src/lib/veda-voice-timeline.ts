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
  w.__vedaVoiceTimelineOn = () => {
    try { localStorage.setItem("vedaVoiceTimeline", "1"); } catch { /* ignore */ }
    w.__VEDA_VOICE_TIMELINE__ = true;
    voiceTimelineMark("timeline_enabled");
  };
}
