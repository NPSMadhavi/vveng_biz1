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

/** Normal conversational speech at a laptop mic (with auto gain) starts around 0.01 RMS. */
export const MIN_ONSET_RMS = 0.005;
export const DEFAULT_VAD: VadConfig = {
  // Was 0.018: only a raised voice started recording, so a normally spoken "Veda" was missed.
  onsetRms: 0.010,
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
    onsetRms: Math.max(MIN_ONSET_RMS, DEFAULT_VAD.onsetRms / mult),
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

// ── Barge-in: talking over Veda (Gemini Live–style) ─────────────────────────────────────────
//
// The mic stays open while she speaks (echo cancellation on, MIC_CONSTRAINTS). Real speech pauses
// her within a frame; she stops for good only when speech-to-text confirms words that are not her
// own. If no such words come (her own voice leaking from the speaker, a cough, a door), she resumes
// where she paused. So a false trigger costs a short pause, never a lost reply.

export type BargeInVadConfig = {
  /** Never fire below this RMS, however quiet the room. */
  minRms: number;
  /** Speech must be this many times louder than the room (and her own voice leaking back). */
  floorRatio: number;
  /** Sustained loud ms before it counts as speech (filters coughs and clicks). */
  holdMs: number;
  /** How fast the room level follows quiet frames (0–1 per frame). */
  floorAlpha: number;
  /** Ignore this long after listening starts, while echo cancellation settles. */
  guardMs: number;
};

export const DEFAULT_BARGE_IN_VAD: BargeInVadConfig = {
  minRms: 0.022,
  floorRatio: 2.4,
  holdMs: 250,
  floorAlpha: 0.06,
  guardMs: 350,
};

export type BargeInVadState = { floor: number; loudSince: number; fired: boolean };

export function newBargeInVadState(): BargeInVadState {
  return { floor: 0, loudSince: 0, fired: false };
}

/**
 * One analyser frame. The room level (floor) is learnt from frames that are not speech, so it
 * includes whatever of her voice leaks back through echo cancellation: the user must be clearly
 * louder than that, for holdMs, before it counts. Fires once per speech burst.
 */
export function evaluateBargeInFrame(
  state: BargeInVadState,
  rms: number,
  now: number,
  startedAt: number,
  cfg: BargeInVadConfig = DEFAULT_BARGE_IN_VAD,
): { state: BargeInVadState; onset: boolean; threshold: number } {
  const next = { ...state };
  const threshold = Math.max(cfg.minRms, next.floor * cfg.floorRatio);
  if (now - startedAt < cfg.guardMs) {
    next.floor = next.floor ? next.floor + (rms - next.floor) * cfg.floorAlpha * 2 : rms;
    return { state: next, onset: false, threshold };
  }
  if (rms >= threshold) {
    if (!next.loudSince) next.loudSince = now;
    if (!next.fired && now - next.loudSince >= cfg.holdMs) {
      next.fired = true;
      return { state: next, onset: true, threshold };
    }
    return { state: next, onset: false, threshold };
  }
  // Quiet (for speech): learn the room, and let a new burst fire again.
  next.loudSince = 0;
  next.fired = false;
  next.floor = next.floor ? next.floor + (rms - next.floor) * cfg.floorAlpha : rms;
  return { state: next, onset: false, threshold };
}

export type BargeInAction = "none" | "hold" | "cut" | "resume";

/**
 * Pause on speech energy, stop on confirmed words, resume when no words follow.
 * After two false pauses in one reply it stops pausing on energy alone (STT still cuts),
 * so a loud speaker can never make her stutter through a whole answer.
 */
export class BargeInGate {
  private held = false;
  private heldAt = 0;
  private cut = false;
  private falseHolds = 0;
  constructor(private confirmMs = 1200, private maxFalseHolds = 2) {}

  /** Speech energy detected. "hold" = pause playback now. */
  onset(now: number, speaking: boolean): BargeInAction {
    if (this.cut || this.held || !speaking || this.falseHolds >= this.maxFalseHolds) return "none";
    this.held = true;
    this.heldAt = now;
    return "hold";
  }

  /** Speech-to-text heard words that passed the echo filter. "cut" = stop for good. */
  words(): BargeInAction {
    if (this.cut) return "none";
    this.cut = true;
    this.held = false;
    return "cut";
  }

  /** Call every frame / tick. "resume" = it wasn't the user; carry on speaking. */
  tick(now: number): BargeInAction {
    if (!this.held || this.cut || now - this.heldAt < this.confirmMs) return "none";
    this.held = false;
    this.falseHolds += 1;
    return "resume";
  }

  get isHeld(): boolean { return this.held; }
  get isCut(): boolean { return this.cut; }
  get falseHoldCount(): number { return this.falseHolds; }
}

/**
 * May words from speech-to-text cut her off? Only when the mic actually heard someone talk:
 * a burst of speech energy held for holdMs (250 ms) in the last few seconds. Without that, the
 * words are her own voice through the speaker, the start-of-playback click, or the end of the
 * user's own request re-heard by a listener that just opened. Where the energy meter is not
 * available (no Web Audio), words still count once the opening guard has passed.
 */
export function sttCutAllowed(input: {
  energyActive: boolean;
  lastOnsetAt: number;
  now: number;
  startedAt: number;
  guardMs?: number;
  windowMs?: number;
}): boolean {
  const guard = input.guardMs ?? 500;
  if (input.now - input.startedAt < guard) return false;
  if (!input.energyActive) return true;
  if (!input.lastOnsetAt || input.lastOnsetAt < input.startedAt) return false;
  return input.now - input.lastOnsetAt <= (input.windowMs ?? 4000);
}

/** Heard text that is only the user's own request again (STT re-hearing what was just sent). */
export function repeatsOwnCommand(heard: string, command: string): boolean {
  const h = ECHO_NORM(heard).split(" ").filter(Boolean);
  const c = new Set(ECHO_NORM(command).split(" ").filter(Boolean));
  if (!h.length || !c.size) return false;
  return h.every((w) => c.has(w));
}

// ── Speaking state safety ────────────────────────────────────────────────────
/** Nothing to say: empty or only spaces. Such replies are never sent to the voice. */
export function isSilentReply(text: string | null | undefined): boolean {
  return !String(text ?? "").trim();
}

/**
 * Longest "Speaking…" may last for this text before it is reset (audio that stalled, a voice
 * that never fired its end event). About 90 ms a character plus start-up time, 4 s to 60 s.
 */
export function speakingWatchdogMs(text: string | null | undefined): number {
  const n = String(text ?? "").trim().length;
  return Math.min(60_000, Math.max(4_000, 2_500 + n * 90));
}

/** Longest one spoken line may take, fetching its audio included; past this it is cancelled. */
export const SPEAK_FETCH_SLACK_MS = 20_000;
export function speakDeadlineMs(text: string | null | undefined): number {
  return speakingWatchdogMs(text) + SPEAK_FETCH_SLACK_MS;
}

/** A line paused for a possible interruption is ended if nothing decides within this time. */
export const BARGE_HOLD_MAX_MS = 10_000;

/**
 * Longest a voice turn waits for its whole reply to be spoken (plus the user's interruption
 * being captured) before it gives up, stops the voice and goes back to listening.
 */
export function replyWaitLimitMs(text: string | null | undefined, captureSlackMs = 0): number {
  return speakingWatchdogMs(text) + SPEAK_FETCH_SLACK_MS + 10_000 + Math.max(0, captureSlackMs);
}

/**
 * Where the microphone goes once she stops talking. null: leave it (still playing, or the
 * phase already moved on, e.g. to THINKING). Otherwise the phase to show and whether the
 * recogniser restarts.
 */
export function speakingReleaseTarget(s: {
  busy: boolean;
  phase: string;
  sessionActive: boolean;
  resumeRec: boolean;
}): { phase: "LISTENING" | "IDLE"; resumeRec: boolean } | null {
  if (s.busy || s.phase !== "SPEAKING") return null;
  if (s.sessionActive) return { phase: "LISTENING", resumeRec: true };
  return { phase: "IDLE", resumeRec: s.resumeRec };
}

const ECHO_NORM = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

/** Share of the heard words that are in what she is saying (0–1). */
export function echoSimilarity(heard: string, spoken: string): number {
  const h = ECHO_NORM(heard).split(" ").filter(Boolean);
  if (!h.length) return 0;
  const s = new Set(ECHO_NORM(spoken).split(" ").filter(Boolean));
  return h.filter((w) => s.has(w)).length / h.length;
}

/** Heard text that is her own reply coming back through the speaker. */
export function isLikelyEcho(heard: string, spoken: string): boolean {
  const words = ECHO_NORM(heard).split(" ").filter(Boolean);
  if (!words.length || !ECHO_NORM(spoken)) return false;
  if (words.length === 1) return ECHO_NORM(spoken).split(" ").includes(words[0]);
  return echoSimilarity(heard, spoken) >= 0.75;
}

const THINKING_FILLER = /^(?:ok(?:ay)?|yes|yeah|yep|hmm+|um+|uh+|ah+|right|sure|thanks?|thank you|cool|fine|good|great|alright|all right|mm+)(?:\s+(?:ok(?:ay)?|yes|yeah|thanks?|thank you|good|great|cool))*$/;
const THINKING_STOP = /^(?:stop|wait|cancel|no|hold on|hang on|never ?mind|actually|sorry)\b/;

/**
 * While she is working on a request (nothing spoken yet), does this stop it? A new instruction or
 * "stop / wait / cancel / actually …" does; "okay", "hmm", "thanks" while waiting do not.
 */
export function worthInterruptingThinking(words: string): boolean {
  const t = ECHO_NORM(words);
  if (!t || THINKING_FILLER.test(t)) return false;
  if (THINKING_STOP.test(t)) return true;
  return t.split(" ").length >= 2;
}

/** Put in front of the next message after the user cut her off. */
export const INTERRUPTED_MARKER = "[Previous response interrupted by user]";

// ── Adaptive end of speech ───────────────────────────────────────────────────
/** Pause that ends a command that sounds finished ("open invoices", "what's my balance?"). */
export const ENDPOINT_COMPLETE_MS = 900;
/** Pause allowed when the words stop mid-thought ("open the", "send to", "debit"). */
export const ENDPOINT_CUT_OFF_MS = 1300;

// Short words a request never ends on, plus the first half of BizOne's two-word documents.
const CUT_OFF_END = /\b(?:the|a|an|to|for|of|with|into|in|on|at|from|my|our|your|his|her|their|and|or|but|about|by|than|as|per|via|debit|credit|sales|purchase|delivery|proforma|pro forma|goods|journal|chart)$/i;
const CUT_OFF_ONLY = /^(?:hey|ok|okay|so|um|uh|and|then|open|go|go to|show|show me|create|add|make|find|search|search for|take me to|navigate to|switch to|new|send|email|set|change|update|delete|remove|fill|enter|type|select|choose|pick)$/i;

/** True when the words so far trail off before the request is complete. */
export function looksCutOff(text: string): boolean {
  const raw = String(text || "").trim();
  if (!raw) return false;
  if (/[,\-–—]$/.test(raw)) return true; // a comma or dash: more is coming
  const t = raw.replace(/[.!?;:]+$/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!t) return false;
  return CUT_OFF_ONLY.test(t) || CUT_OFF_END.test(t);
}

/** Silence (ms) to wait before taking what was said: short when complete, a little longer when cut off. */
export function adaptiveEndpointMs(text: string): number {
  return looksCutOff(text) ? ENDPOINT_CUT_OFF_MS : ENDPOINT_COMPLETE_MS;
}

/**
 * Talking over Veda (barge-in), once speech-to-text hears words that are not her own: she stops
 * speaking at once, in the browser, without waiting for the network, and the turn's request is
 * cancelled at once too. There is no speaker check.
 */
export function bargeInCutPlan(): { stopSpeechNow: true; cancelRequestNow: true } {
  return { stopSpeechNow: true, cancelRequestNow: true };
}

/**
 * What happens to the words captured after a barge-in. Cancelling the turn (which barge-in itself
 * does) must not drop them: they are the user's next command.
 */
export function bargeInDelivery(input: { cut: boolean; heard: string; alreadyHandled: boolean }): "deliver" | "ignore" {
  if (!input.cut || input.alreadyHandled) return "ignore";
  return input.heard.trim() ? "deliver" : "ignore";
}

// ── Speech-to-text uploads (Whisper) ─────────────────────────────────────────
/** Smallest clip worth sending: under ~2 KB or 300 ms there are no words, only a click. */
export const STT_MIN_BYTES = 2048;
export const STT_MIN_MS = 300;
/** One STT attempt may take this long before it is retried (or given up). */
export const STT_TIMEOUT_MS = 20_000;

/**
 * Send this recording to Whisper? Empty, ultra-short or silent clips (the speech detector never
 * heard speech) are skipped on the device: they cost a GPU slot and come back empty or as noise.
 * heardSpeech undefined = no detector ran (no Web Audio): then size and length decide.
 */
export function sttUploadDecision(clip: { bytes: number; durationMs?: number; heardSpeech?: boolean }):
  { send: true } | { send: false; reason: "empty" | "too_small" | "too_short" | "silent" } {
  if (!clip.bytes) return { send: false, reason: "empty" };
  if (clip.bytes < STT_MIN_BYTES) return { send: false, reason: "too_small" };
  if (clip.durationMs != null && clip.durationMs < STT_MIN_MS) return { send: false, reason: "too_short" };
  if (clip.heardSpeech === false) return { send: false, reason: "silent" };
  return { send: true };
}

/** A failed STT attempt worth one more try: busy/restarting server, gateway hiccup, timeout, network. */
export function sttRetryable(failure: { status?: number; timedOut?: boolean; network?: boolean }): boolean {
  if (failure.timedOut || failure.network) return true;
  return failure.status === 502 || failure.status === 503 || failure.status === 504 || failure.status === 429;
}
