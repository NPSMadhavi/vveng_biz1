/**
 * Session mic reuse, local VAD, voice state machine helpers, and latency metrics.
 * Keeps SpeechRecognition exclusive (Chrome) while sharing one MediaStream.
 */

export type VoiceEngineState =
  | "idle"
  | "listening"
  | "speech_detected"
  | "transcribing"
  | "processing"
  | "speaking"
  | "interrupted"
  | "error";

const VALID_TRANSITIONS: Record<VoiceEngineState, VoiceEngineState[]> = {
  idle: ["listening", "speaking", "error"],
  listening: ["speech_detected", "transcribing", "processing", "speaking", "idle", "error", "interrupted"],
  speech_detected: ["transcribing", "listening", "interrupted", "idle", "error"],
  transcribing: ["processing", "listening", "idle", "error", "interrupted"],
  processing: ["speaking", "listening", "idle", "error", "interrupted"],
  speaking: ["interrupted", "listening", "idle", "error", "processing"],
  interrupted: ["listening", "transcribing", "processing", "speaking", "idle", "error"],
  error: ["idle", "listening"],
};

export function canTransitionVoice(from: VoiceEngineState, to: VoiceEngineState): boolean {
  if (from === to) return true;
  return (VALID_TRANSITIONS[from] || []).includes(to);
}

export function transitionVoice(
  from: VoiceEngineState,
  to: VoiceEngineState,
): VoiceEngineState {
  return canTransitionVoice(from, to) ? to : from;
}

export type VadConfig = {
  /** RMS onset threshold (0–1). Lower = more sensitive. */
  onsetRms: number;
  /** Sustained speech ms before firing onset. */
  onsetHoldMs: number;
  /** Ignore frames for this long after TTS starts (AEC settle). */
  echoGuardMs: number;
  /** Silence ms after speech before end-of-utterance. */
  silenceMs: number;
  /** Absolute max listen window. */
  maxMs: number;
};

export const DEFAULT_VAD: VadConfig = {
  onsetRms: 0.018,
  onsetHoldMs: 90,
  echoGuardMs: 450,
  silenceMs: 900,
  maxMs: 12_000,
};

export function readVadSensitivity(): number {
  try {
    const raw = localStorage.getItem("vedaVadSensitivity");
    const n = raw == null ? 1 : Number(raw);
    if (!Number.isFinite(n)) return 1;
    return Math.min(2.5, Math.max(0.4, n));
  } catch {
    return 1;
  }
}

export function vadConfigForSensitivity(mult = readVadSensitivity()): VadConfig {
  return {
    ...DEFAULT_VAD,
    onsetRms: Math.max(0.008, DEFAULT_VAD.onsetRms / mult),
    onsetHoldMs: Math.max(50, Math.round(DEFAULT_VAD.onsetHoldMs / Math.sqrt(mult))),
  };
}

export type VoiceMetricEvent = {
  at: number;
  kind:
    | "vad_onset"
    | "barge_in_stop"
    | "stt_start"
    | "stt_end"
    | "tts_start"
    | "tts_end"
    | "mic_acquire"
    | "mic_reuse"
    | "turn"
    | "stale_reject"
    | "dup_submit_block";
  ms?: number;
  detail?: string;
};

const metricsBuf: VoiceMetricEvent[] = [];
let micAcquireCount = 0;
let micReuseCount = 0;

export function recordVoiceMetric(ev: Omit<VoiceMetricEvent, "at"> & { at?: number }): void {
  const row: VoiceMetricEvent = { at: ev.at ?? Date.now(), kind: ev.kind, ms: ev.ms, detail: ev.detail };
  metricsBuf.push(row);
  if (metricsBuf.length > 200) metricsBuf.shift();
  try {
    if (typeof localStorage !== "undefined" && (localStorage.getItem("vedaDebug") === "1" || (window as any).__VEDA_DEBUG__)) {
      console.info("[VEDA-VOICE-METRIC]", row);
    }
  } catch { /* ignore */ }
}

export function getVoiceMetrics(): VoiceMetricEvent[] {
  return [...metricsBuf];
}

/** Pure RMS onset helper — unit-testable without AudioContext. */
export function evaluateVadFrame(
  state: { speechStartedAt: number; firedOnset: boolean; lastLoudAt: number; heard: boolean },
  rms: number,
  now: number,
  cfg: VadConfig,
  echoFrom: number,
): { state: typeof state; onset: boolean; silenceEnd: boolean } {
  const next = { ...state };
  let onset = false;
  let silenceEnd = false;
  const inEchoGuard = now - echoFrom < cfg.echoGuardMs;
  if (!inEchoGuard && rms >= cfg.onsetRms) {
    if (!next.speechStartedAt) next.speechStartedAt = now;
    next.lastLoudAt = now;
    if (!next.firedOnset && now - next.speechStartedAt >= cfg.onsetHoldMs) {
      next.firedOnset = true;
      next.heard = true;
      onset = true;
    }
  } else if (rms < cfg.onsetRms * 0.65) {
    next.speechStartedAt = 0;
    if (next.heard && next.lastLoudAt && now - next.lastLoudAt >= cfg.silenceMs) {
      silenceEnd = true;
      next.heard = false;
    }
  }
  return { state: next, onset, silenceEnd };
}

/** TTS turn IDs — stale speak() finally blocks must not restart audio flags. */
export class TtsTurnTracker {
  private current = 0;
  next(): number {
    this.current += 1;
    return this.current;
  }
  invalidate(): number {
    this.current += 1;
    return this.current;
  }
  isStale(id: number): boolean {
    return id !== this.current;
  }
  get active(): number {
    return this.current;
  }
}

/**
 * Generation guard for chat/SSE/TTS responses.
 * After barge-in, only the newest generation may update UI or play audio.
 */
export class ResponseGenerationGuard {
  private gen = 0;
  private lastSubmitKey = "";
  private lastSubmitAt = 0;

  begin(): number {
    this.gen += 1;
    return this.gen;
  }

  invalidate(): number {
    this.gen += 1;
    recordVoiceMetric({ kind: "stale_reject", detail: "invalidate" });
    return this.gen;
  }

  isCurrent(id: number): boolean {
    return id === this.gen;
  }

  /** Block identical user submits within windowMs (rapid double-fire). */
  allowSubmit(key: string, now = Date.now(), windowMs = 900): boolean {
    const k = String(key || "").trim().toLowerCase();
    if (!k) return false;
    if (k === this.lastSubmitKey && now - this.lastSubmitAt < windowMs) {
      recordVoiceMetric({ kind: "dup_submit_block", detail: k.slice(0, 40) });
      return false;
    }
    this.lastSubmitKey = k;
    this.lastSubmitAt = now;
    return true;
  }

  get generation(): number {
    return this.gen;
  }
}

export class VoiceStateMachine {
  state: VoiceEngineState = "idle";
  transition(to: VoiceEngineState): VoiceEngineState {
    const next = transitionVoice(this.state, to);
    this.state = next;
    return next;
  }
  force(to: VoiceEngineState): VoiceEngineState {
    this.state = to;
    return to;
  }
}

/** Test-only reset of mic singleton + metrics. */
export function resetVoiceEngineForTests(): void {
  if (_mic) {
    try { _mic.stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
  }
  _mic = null;
  _acquiring = null;
  metricsBuf.length = 0;
  micAcquireCount = 0;
  micReuseCount = 0;
}

/** Shared getUserMedia constraints — AEC on so TTS is less likely to trip VAD. */
export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    autoGainControl: true,
    noiseSuppression: true,
    echoCancellation: true,
    channelCount: 1,
  },
};

type MicSession = {
  stream: MediaStream;
  users: number;
  acquiredAt: number;
};

let _mic: MicSession | null = null;
let _acquiring: Promise<MediaStream> | null = null;

export function getSharedMicStream(): MediaStream | null {
  return _mic?.stream || null;
}

export function getMicStats(): { acquireCount: number; reuseCount: number; activeUsers: number; hasStream: boolean } {
  return {
    acquireCount: micAcquireCount,
    reuseCount: micReuseCount,
    activeUsers: _mic?.users ?? 0,
    hasStream: Boolean(_mic?.stream),
  };
}

export async function acquireSharedMic(): Promise<MediaStream> {
  if (_mic?.stream) {
    const live = _mic.stream.getAudioTracks().some((t) => t.readyState === "live");
    if (live) {
      _mic.users += 1;
      micReuseCount += 1;
      recordVoiceMetric({ kind: "mic_reuse", detail: `users=${_mic.users}` });
      return _mic.stream;
    }
    releaseSharedMic(true);
  }
  if (_acquiring) {
    const s = await _acquiring;
    if (_mic) {
      _mic.users += 1;
      micReuseCount += 1;
      recordVoiceMetric({ kind: "mic_reuse", detail: `users=${_mic.users}` });
    }
    return s;
  }
  const started = Date.now();
  _acquiring = navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS).then((stream) => {
    _mic = { stream, users: 1, acquiredAt: Date.now() };
    _acquiring = null;
    micAcquireCount += 1;
    recordVoiceMetric({ kind: "mic_acquire", ms: Date.now() - started });
    return stream;
  }).catch((err) => {
    _acquiring = null;
    throw err;
  });
  return _acquiring;
}

/** Release one user of the shared mic. Force-stop when force=true or users hit 0. */
export function releaseSharedMic(force = false): void {
  if (!_mic) return;
  _mic.users = Math.max(0, _mic.users - 1);
  if (force || _mic.users <= 0) {
    try {
      _mic.stream.getTracks().forEach((t) => t.stop());
    } catch { /* ignore */ }
    _mic = null;
  }
}

export type VadMonitor = {
  stop: () => void;
};

/**
 * Lightweight RMS VAD on an existing MediaStream (or a temporary one).
 * Fires onSpeech as soon as sustained speech is detected — before STT.
 */
export function startLocalVad(
  stream: MediaStream,
  opts: {
    onSpeech: () => void;
    onSilenceEnd?: () => void;
    config?: Partial<VadConfig>;
    /** When true, ignore onset until echoGuardMs after construction (TTS just started). */
    echoGuardFrom?: number;
  },
): VadMonitor {
  const cfg = { ...vadConfigForSensitivity(), ...(opts.config || {}) };
  const echoFrom = opts.echoGuardFrom ?? Date.now();
  let stopped = false;
  let audioCtx: AudioContext | null = null;
  let raf = 0;
  let speechStartedAt = 0;
  let lastLoudAt = 0;
  let firedOnset = false;
  let heard = false;

  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    audioCtx = new AC();
    const src = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.35;
    src.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);

    const tick = () => {
      if (stopped) return;
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      const now = Date.now();
      const evaluated = evaluateVadFrame(
        { speechStartedAt, firedOnset, lastLoudAt, heard },
        rms,
        now,
        cfg,
        echoFrom,
      );
      speechStartedAt = evaluated.state.speechStartedAt;
      firedOnset = evaluated.state.firedOnset;
      lastLoudAt = evaluated.state.lastLoudAt;
      heard = evaluated.state.heard;
      if (evaluated.onset) {
        recordVoiceMetric({ kind: "vad_onset", ms: now - echoFrom, detail: `rms=${rms.toFixed(3)}` });
        try { opts.onSpeech(); } catch { /* ignore */ }
      }
      if (evaluated.silenceEnd) {
        try { opts.onSilenceEnd?.(); } catch { /* ignore */ }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  } catch {
    // VAD unavailable — caller still has STT path
  }

  return {
    stop: () => {
      stopped = true;
      if (raf) cancelAnimationFrame(raf);
      try { void audioCtx?.close(); } catch { /* ignore */ }
    },
  };
}

/** Map UI VoiceConvState labels ↔ engine states where they differ. */
export function engineStateFromUi(
  ui: "idle" | "greeting" | "listening" | "processing" | "speaking" | "interrupted" | "error" | string,
): VoiceEngineState {
  if (ui === "greeting") return "speaking";
  if (ui === "speech_detected" || ui === "transcribing") return ui as VoiceEngineState;
  if (
    ui === "idle"
    || ui === "listening"
    || ui === "processing"
    || ui === "speaking"
    || ui === "interrupted"
    || ui === "error"
  ) {
    return ui;
  }
  return "idle";
}
