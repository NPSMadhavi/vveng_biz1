/**
 * Single-owner Veda voice runtime: mic state machine, AudioContext unlock, singleton TTS.
 * Timeline events go through voiceTimelineMark (flagged).
 */
import { getAssistantName, matchAssistantWake } from "@/lib/assistant-identity";
import { matchVoiceControl } from "./voice-controls";
import { getSpeechVoicePrefs, speakingGender } from "@/lib/ai-agent-voice";
import { humanizeForSpeech } from "@/lib/ai-agent-speak-style";
import { voiceTimelineMark } from "@/lib/ai-agent-voice-timeline";
import { standbyRepair } from "@/lib/ai-agent-standby-repair";
import { micErrorAction, pageActive, shouldResumeOnReturn } from "@/lib/ai-agent-focus-resume";
import {
  BARGE_HOLD_MAX_MS,
  isSilentReply,
  speakDeadlineMs,
  speakingReleaseTarget,
  speakingWatchdogMs,
} from "@/lib/ai-agent-voice-engine";
import {
  classifyEchoDrop,
  ECHO_TAIL_MS as ECHO_TAIL_MS_SHARED,
  isRepeatOfRecentSpeech,
  isWakeOnlyUtterance,
  overlapsSpokenText,
  rememberSpokenLine,
  type EchoDropReason,
} from "@/lib/ai-agent-echo-guard";

export type MicPhase = "IDLE" | "LISTENING" | "THINKING" | "SPEAKING";

export type VoiceRuntimeCallbacks = {
  onPhase?: (phase: MicPhase, detail?: string) => void;
  onWake?: (followOn?: string) => void;
  onUtterance?: (text: string) => void;
  onError?: (code: string, message: string) => void;
  onNeedUnlock?: (needed: boolean) => void;
  matchWake?: (raw: string) => { hit: boolean; followOn?: string };
  /** The panel is running a turn: THINKING is real then (the standby supervisor leaves it alone). */
  isTurnBusy?: () => boolean;
};

const ECHO_TAIL_MS = ECHO_TAIL_MS_SHARED;
const BASE = typeof import.meta !== "undefined"
  ? String((import.meta as any).env?.BASE_URL || "/").replace(/\/$/, "")
  : "";

let _phase: MicPhase = "IDLE";
let _phaseAt = Date.now();
/** When the user's voice was last heard (partial or final words, echo excluded). */
let _lastHeardAt = 0;
export function lastHeardSpeechAt(): number {
  return _lastHeardAt;
}
let _sessionActive = false; // after wake until stop — commands without wake
/** The recogniser stopped while a Save As window (or another app) had focus: restart on return. */
let _waitingForReturn = false;
const docActive = () => (typeof document === "undefined" ? true : pageActive(document));
let _rec: any = null;
let _recDesired = false;
let _restartTimer: ReturnType<typeof setTimeout> | null = null;
let _watchdogTimer: ReturnType<typeof setTimeout> | null = null;
let _silenceTimer: ReturnType<typeof setTimeout> | null = null;
let _callbacks: VoiceRuntimeCallbacks = {};
let _lang = "en-SG";

let _audioCtx: AudioContext | null = null;
let _unlocked = false;
let _needUnlockUi = false;
let _pendingSpeak: string | null = null;
let _pendingSpeakAt = 0;
/** A reply that could not be spoken is only worth saying if the user unlocks audio right away. */
const PENDING_SPEAK_MAX_AGE_MS = 8_000;

/** Forget a reply that could not be spoken: waking the assistant must never read old chat aloud. */
export function clearPendingSpeech(): void {
  _pendingSpeak = null;
  _pendingSpeakAt = 0;
}

let _isSpeaking = false;
const _speakingListeners = new Set<(speaking: boolean) => void>();
/** Set the speaking flag and tell subscribers (UI shows "tap to interrupt" while true). */
function setSpeakingFlag(v: boolean) {
  if (_isSpeaking === v) return;
  _isSpeaking = v;
  for (const fn of _speakingListeners) {
    try { fn(v); } catch { /* ignore */ }
  }
}
/** Subscribe to Veda speaking start/stop. Returns an unsubscribe function. */
export function subscribeSpeaking(fn: (speaking: boolean) => void): () => void {
  _speakingListeners.add(fn);
  return () => { _speakingListeners.delete(fn); };
}
let _lastSpoken = "";
let _lastSpokenAt = 0;
let _ttsFinishedAt = 0;
let _ttsAbort: AbortController | null = null;
let _speakGen = 0;
let _gatewayAudio: HTMLAudioElement | null = null;
let _cachedVoice: SpeechSynthesisVoice | null = null;
let _voicesReady: Promise<void> | null = null;
let _gatewayFails = 0;
let _gatewayCooldownUntil = 0;
// The voice sent to the server is prefs.ttsVoice: the language plus the company's chosen
// male/female voice (Settings → AI Assistant). One voice for every reply.
let _voiceUnavailableNotice: ((msg: string) => void) | null = null;
let _ttsDegraded = false;
const _ttsAudioCache = new Map<string, string>();
let _onTtsDegraded: ((degraded: boolean) => void) | null = null;

export function setTtsDegradedHandler(fn: ((degraded: boolean) => void) | null) {
  _onTtsDegraded = fn;
}

export function isTtsDegraded(): boolean {
  return _ttsDegraded || Date.now() < _gatewayCooldownUntil;
}

function markTtsDegraded(degraded: boolean) {
  _ttsDegraded = degraded;
  _onTtsDegraded?.(degraded);
}

function defaultMatchWake(raw: string): { hit: boolean; followOn?: string } {
  return matchAssistantWake(raw);
}

export function getMicPhase(): MicPhase {
  return _phase;
}

export function isVoiceUnlocked(): boolean {
  return _unlocked;
}

export function needsVoiceUnlock(): boolean {
  return _needUnlockUi;
}

export function setVoiceUnavailableHandler(fn: ((msg: string) => void) | null) {
  _voiceUnavailableNotice = fn;
}

function setPhase(next: MicPhase, detail?: string) {
  if (_phase === next && !detail) return;
  const prev = _phase;
  _phase = next;
  if (prev !== next) _phaseAt = Date.now();
  voiceTimelineMark("mic_phase", { from: prev, to: next, detail: detail || null, session: _sessionActive });
  _callbacks.onPhase?.(next, detail);
}

/** Was the recogniser wanted before she started talking (kept across back-to-back lines). */
let _resumeRecAfterSpeak = false;

/** Something is still being fetched or played. */
function speechBusy(): boolean {
  if (_ttsAbort || _isSpeaking) return true;
  if (_gatewayAudio && !_gatewayAudio.paused && !_gatewayAudio.ended) return true;
  return typeof window !== "undefined" && Boolean(window.speechSynthesis?.speaking);
}

/**
 * She is not talking any more: drop the SPEAKING phase and hand the mic back. A stuck SPEAKING
 * phase keeps "Speaking…" on screen and stops the recogniser from ever restarting.
 * Returns true when it released something.
 */
export function releaseSpeaking(reason: string): boolean {
  const target = speakingReleaseTarget({
    busy: speechBusy(),
    phase: _phase,
    sessionActive: _sessionActive,
    resumeRec: _resumeRecAfterSpeak,
  });
  if (!target) return false;
  voiceTimelineMark("speaking_released", { reason, to: target.phase });
  setSpeakingFlag(false);
  if (target.resumeRec) _recDesired = true;
  setPhase(target.phase, reason);
  if (target.resumeRec) ensureRecognition();
  return true;
}

function micBlocked(): boolean {
  return _isSpeaking || Date.now() - _ttsFinishedAt < ECHO_TAIL_MS;
}

function clearTimers() {
  if (_restartTimer) { clearTimeout(_restartTimer); _restartTimer = null; }
  if (_watchdogTimer) { clearTimeout(_watchdogTimer); _watchdogTimer = null; }
  if (_silenceTimer) { clearTimeout(_silenceTimer); _silenceTimer = null; }
}

function killRec(reason: string) {
  const rec = _rec;
  _rec = null;
  if (!rec) return;
  voiceTimelineMark("sr_abort", { reason });
  try {
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    rec.abort();
  } catch { /* ignore */ }
}

/** Unlock shared AudioContext on a user gesture. */
export async function unlockVoiceAudio(source = "gesture"): Promise<boolean> {
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) {
      voiceTimelineMark("audio_unlock_no_ctx");
      return false;
    }
    if (!_audioCtx || _audioCtx.state === "closed") {
      _audioCtx = new AC();
    }
    if (_audioCtx.state === "suspended") {
      await _audioCtx.resume();
    }
    // Silent buffer play to unlock HTMLAudioElement autoplay as well
    const el = new Audio();
    el.src =
      "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
    try {
      await el.play();
      el.pause();
    } catch { /* ignore */ }

    _unlocked = _audioCtx.state === "running";
    _needUnlockUi = !_unlocked;
    voiceTimelineMark("audio_unlock", { source, state: _audioCtx.state, unlocked: _unlocked });
    _callbacks.onNeedUnlock?.(_needUnlockUi);

    // Only an explicit tap right after a reply failed to play may say it. Panel open, wake,
    // focus and speak attempts never do — that read the previous chat aloud on every wake.
    const fresh = _pendingSpeak && Date.now() - _pendingSpeakAt < PENDING_SPEAK_MAX_AGE_MS;
    if (_unlocked && fresh && source === "tap_enable") {
      const text = _pendingSpeak as string;
      clearPendingSpeech();
      void speakText(text);
    } else if (_unlocked) {
      clearPendingSpeech();
    }
    return _unlocked;
  } catch (err) {
    voiceTimelineMark("audio_unlock_fail", {
      error: err instanceof Error ? err.message : String(err),
    });
    _needUnlockUi = true;
    _callbacks.onNeedUnlock?.(true);
    return false;
  }
}

export function playWakeChime(): void {
  voiceTimelineMark("chime_start", { unlocked: _unlocked, ctx: _audioCtx?.state || null });
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    if (!_audioCtx || _audioCtx.state === "closed") _audioCtx = new AC();
    const ctx = _audioCtx;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {
        _needUnlockUi = true;
        _callbacks.onNeedUnlock?.(true);
      });
    }
    const now = ctx.currentTime;
    const beep = (freq: number, start: number, dur: number, gain: number) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + start);
      g.gain.setValueAtTime(gain, now + start);
      g.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur);
    };
    beep(587.33, 0, 0.12, 0.14);
    beep(880, 0.07, 0.21, 0.18);
  } catch (err) {
    voiceTimelineMark("chime_fail", { error: err instanceof Error ? err.message : String(err) });
  }
}

// Settings → AI Assistant saved a new male/female choice: pick the browser voice again.
if (typeof window !== "undefined") {
  window.addEventListener("ai-assistant-config", () => {
    _voicesReady = null;
    _cachedVoice = null;
  });
}

function ensureVoices(): Promise<void> {
  if (_voicesReady) return _voicesReady;
  _voicesReady = new Promise((resolve) => {
    if (!window.speechSynthesis) {
      resolve();
      return;
    }
    const pick = () => {
      const voices = window.speechSynthesis.getVoices();
      if (!voices.length) return false;
      // Browser fallback voice follows the company's male/female choice too.
      const male = speakingGender() === "male";
      const named = male
        ? /(?:david|mark|ravi|prabhat|hemant|george|guy|daniel|alex|fred|rishi|aaron|male)/i
        : /(?:heera|neerja|zira|samantha|hazel|susan|catherine|karen|moira|female)/i;
      _cachedVoice =
        voices.find((v) => v.localService && named.test(v.name) && /^en/i.test(v.lang))
        || voices.find((v) => named.test(v.name) && /^en/i.test(v.lang))
        || voices.find((v) => v.localService && /en-SG|en-IN|en-US|en-GB/i.test(v.lang))
        || voices.find((v) => v.localService && v.lang.startsWith("en"))
        || voices.find((v) => v.lang.startsWith("en"))
        || voices[0]
        || null;
      voiceTimelineMark("tts_voices_ready", { count: voices.length, voice: _cachedVoice?.name || null, local: _cachedVoice?.localService });
      return true;
    };
    if (pick()) {
      resolve();
      return;
    }
    const onChange = () => {
      if (pick()) {
        window.speechSynthesis.removeEventListener("voiceschanged", onChange);
        resolve();
      }
    };
    window.speechSynthesis.addEventListener("voiceschanged", onChange);
    setTimeout(() => {
      pick();
      resolve();
    }, 800);
  });
  return _voicesReady;
}

function isEcho(text: string): boolean {
  return classifyTranscriptEcho(text) != null;
}

/** Shared echo classifier for finals + interims (speaking | tail | overlap). */
export function classifyTranscriptEcho(text: string, now = Date.now()): EchoDropReason | null {
  const t = String(text || "").trim();
  if (!t) return null;
  // Bare "veda" / "hey veda" must always reach wake matching (even in echo tail).
  if (isWakeOnlyUtterance(t)) return null;

  const primary = classifyEchoDrop({
    transcript: t,
    isSpeaking: _isSpeaking || _phase === "SPEAKING",
    ttsFinishedAt: _ttsFinishedAt,
    lastSpokenText: _lastSpoken,
    lastSpokenAt: _lastSpokenAt,
    now,
  });
  if (primary) return primary;
  // Her own sentence heard back late (room echo, a slow final result): never a command.
  if (isRepeatOfRecentSpeech(t, now)) return "overlap";

  const age = _lastSpokenAt > 0 ? now - _lastSpokenAt : 99_999;
  if (age < 2500 && /^(ready|listening|hi(?:\s+\w+)?[, ]+i\s*m\s+(?:here|listening)|i\s*m\s+here)[.!]?$/i.test(t)) {
    return "overlap";
  }
  // Wake greeting echo (pre-synth phrase) — never treat the wake word itself as greeting echo
  if (_wakeGreetingPhrase && overlapsSpokenText(t, _wakeGreetingPhrase)) {
    return "overlap";
  }
  return null;
}

export function getEchoGuardState() {
  return {
    isSpeaking: _isSpeaking,
    phase: _phase,
    lastSpokenText: _lastSpoken,
    lastSpokenAt: _lastSpokenAt,
    ttsFinishedAt: _ttsFinishedAt,
    echoTailMs: ECHO_TAIL_MS,
  };
}

let _degradedNoticeShown = false;

/** Only fixed UI phrases — never cache amounts or personal data. */
const TTS_CACHEABLE_RE =
  /^(opening\s+vendors|opening\s+customers|ready|listening|i'?m\s+here|hi(?:\s+[\p{L}][\p{L}\p{M}'’-]{0,39})?[, ]+i'?m\s+(?:here|listening)|hi[, ]+[\p{L}][\p{L}\p{M}'’ -]{0,39}\s+here\.?|i'?m\s+here\.\s+what\s+should\s+i\s+do\??|i'?m\s+listening\.?|no\s+command\s+received\.\s+shutting\s+down\s+myself\.?|okay[,.]?\s*stopped|done|went\s+back|please\s+try\s+again|i\s+didn'?t\s+quite\s+get\s+that.*)$/iu;

/** Fixed wake greeting phrase (pre-synthesized at warm-up). */
let _wakeGreetingPhrase = "Hi, I'm here.";

export function getWakeGreetingPhrase(): string {
  return _wakeGreetingPhrase;
}

/** Set the fixed wake phrase and pre-fetch TTS into the in-memory cache (no play). */
export async function prepareWakeGreeting(phrase: string): Promise<boolean> {
  const clean = String(phrase || "").trim() || "Hi, I'm here.";
  _wakeGreetingPhrase = clean;
  if (!_unlocked) {
    // Still cache via fetch so first unlock play is instant
  }
  try {
    const prefs = getSpeechVoicePrefs(
      typeof navigator !== "undefined" ? navigator.language : "en",
      (() => { try { return localStorage.getItem("vedaSpeechLang"); } catch { return null; } })(),
    );
    const cacheKey = `${prefs.ttsVoice}:${clean}`;
    if (_ttsAudioCache.has(cacheKey)) return true;
    const r = await fetch(`${BASE}/api/agent/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ text: clean, language: prefs.ttsLanguage, voice: prefs.ttsVoice }),
    });
    const data = await r.json().catch(() => ({} as any));
    if (!r.ok || !data?.audio) return false;
    const src = `data:${data.mimeType || "audio/wav"};base64,${data.audio}`;
    if (_ttsAudioCache.size < 40) _ttsAudioCache.set(cacheKey, src);
    voiceTimelineMark("wake_greeting_cached", { phrase: clean.slice(0, 40) });
    return true;
  } catch {
    return false;
  }
}

function mayCacheTtsPhrase(text: string): boolean {
  const t = String(text || "").trim();
  if (!t || t.length > 80) return false;
  if (/[0-9]|#|SGD|S\$|USD|EUR|@|\.com/i.test(t)) return false;
  return TTS_CACHEABLE_RE.test(t);
}

const _gatewayPlayedMessageIds = new Set<string>();
/** Speak generation whose server audio last started playing (no device-voice replay after partial audio). */
let _gatewayPlayedGen = -1;
const _pinnedVoiceByMessageId = new Map<string, SpeechSynthesisVoice | null>();

export function hasGatewayAudioPlayedForMessage(messageId?: string): boolean {
  return Boolean(messageId && _gatewayPlayedMessageIds.has(messageId));
}

export function resetVoiceRuntimeForTests(): void {
  _gatewayPlayedMessageIds.clear();
  _pinnedVoiceByMessageId.clear();
  _gatewayFails = 0;
  _gatewayCooldownUntil = 0;
}

/**
 * Split a long reply into sentences for speaking: a short first piece so audio starts fast,
 * then pieces up to ~220 characters. Short replies stay one piece.
 */
export function splitForSpeech(text: string): string[] {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  // Voice is made per clip, and a clip can't play until it is fully made: keep the FIRST clip
  // short (one short sentence or clause) so Veda starts talking quickly; the rest is prepared
  // while she speaks.
  if (t.length <= 60) return t ? [t] : [];
  const sentences = t.split(/(?<=[.!?;:])\s+(?=[A-Z0-9"'(])/).map((s) => s.trim()).filter(Boolean);
  const first = sentences[0] || t;
  if (first.length > 80) {
    const cut = first.slice(25, 80).search(/[,—–]\s|\s(?:and|but|so|which|because)\s/);
    if (cut >= 0) {
      const at = 25 + cut + 1;
      sentences.splice(0, 1, first.slice(0, at).trim(), first.slice(at).trim());
    }
  }
  if (sentences.length < 2) return [t];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    const limit = out.length === 0 ? 60 : 220;
    if (!cur) cur = s;
    else if ((cur + " " + s).length <= limit) cur = `${cur} ${s}`;
    else { out.push(cur); cur = s; }
  }
  if (cur) out.push(cur);
  return out;
}

async function speakViaGateway(text: string, signal: AbortSignal, messageId?: string): Promise<boolean> {
  if (Date.now() < _gatewayCooldownUntil) {
    voiceTimelineMark("tts_gateway_skip", { cooldown: true });
    markTtsDegraded(true);
    return false;
  }
  const prefs = getSpeechVoicePrefs(
    typeof navigator !== "undefined" ? navigator.language : "en",
    (() => { try { return localStorage.getItem("vedaSpeechLang"); } catch { return null; } })(),
  );
  const cacheKey = `${prefs.ttsVoice}:${text}`;
  const cached = _ttsAudioCache.get(cacheKey);
  voiceTimelineMark("tts_gateway_request", { textPreview: text.slice(0, 60), cached: Boolean(cached) });

  // Every ending (finished, error, play() refused, aborted, stalled) settles exactly once, so
  // "Speaking…" can never outlive the sound. A watchdog sized to the clip ends a stall.
  const playSrc = async (src: string, forText: string = text): Promise<void> => {
    if (signal.aborted) return;
    await new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const audio = new Audio(src);
      _gatewayAudio = audio;
      let started = false;
      let settled = false;
      let watch: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        if (_gatewayAudio === audio) _gatewayAudio = null;
      };
      const settle = (err?: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(watch);
        signal.removeEventListener("abort", onAbort);
        cleanup();
        if (err) reject(err);
        else resolve();
      };
      // Not started within 8 s: the clip never played (the device voice may try instead).
      // Started: the clip's own length (or an estimate from the words) plus slack.
      const arm = () => {
        clearTimeout(watch);
        const d = audio.duration;
        const left = Number.isFinite(d) && d > 0 ? Math.max(0, d - (audio.currentTime || 0)) * 1000 + 3000 : speakingWatchdogMs(forText);
        const ms = started ? left : 8000;
        watch = setTimeout(() => {
          voiceTimelineMark("tts_gateway_watchdog", { started, ms });
          try { audio.pause(); audio.src = ""; } catch { /* ignore */ }
          settle(started ? undefined : new Error("audio never started"));
        }, ms);
      };
      const onAbort = () => {
        try { audio.pause(); audio.src = ""; } catch { /* ignore */ }
        settle();
      };
      audio.onplay = () => {
        started = true;
        _gatewayPlayedGen = _speakGen;
        if (signal.aborted) {
          try { audio.pause(); audio.src = ""; } catch { /* ignore */ }
          settle();
          return;
        }
        if (messageId) {
          if (_gatewayPlayedMessageIds.size > 200) _gatewayPlayedMessageIds.clear();
          _gatewayPlayedMessageIds.add(messageId);
        }
        arm();
        voiceTimelineMark("tts_gateway_audio_play");
      };
      audio.onloadedmetadata = () => { if (started) arm(); };
      // Paused for a possible barge-in: the clock stops until she resumes (or is cut).
      // Nobody deciding within BARGE_HOLD_MAX_MS (resume or cut): end the line, never hang paused.
      audio.onpause = () => {
        if (!started || settled || audio.ended) return;
        clearTimeout(watch);
        watch = setTimeout(() => {
          if (settled || !audio.paused) return;
          voiceTimelineMark("tts_gateway_hold_expired", { ms: BARGE_HOLD_MAX_MS });
          try { audio.src = ""; } catch { /* ignore */ }
          settle();
        }, BARGE_HOLD_MAX_MS);
      };
      audio.onplaying = () => voiceTimelineMark("tts_gateway_audio_playing");
      audio.onended = () => { voiceTimelineMark("tts_gateway_audio_ended"); settle(); };
      audio.onerror = () => { voiceTimelineMark("tts_gateway_audio_error"); settle(new Error("audio error")); };
      signal.addEventListener("abort", onAbort, { once: true });
      arm();
      void audio.play().catch((err) => {
        voiceTimelineMark("tts_gateway_play_reject", { name: err?.name, message: err?.message });
        if (err?.name === "NotAllowedError") {
          _needUnlockUi = true;
          _callbacks.onNeedUnlock?.(true);
        }
        settle(err);
      });
    });
  };

  try {
    if (cached) {
      await playSrc(cached);
      _gatewayFails = 0;
      markTtsDegraded(false);
      _degradedNoticeShown = false;
      return true;
    }
    // Long reply: start talking after the first sentence is ready, and prepare the next
    // sentence while the current one plays (was: wait ~2 s for the whole reply's audio).
    const parts = splitForSpeech(text);
    if (parts.length > 1) {
      const clipAbort = new AbortController();
      const onAbortClips = () => clipAbort.abort();
      signal.addEventListener("abort", onAbortClips, { once: true });
      const clip = async (part: string): Promise<string> => {
        const timer = setTimeout(() => clipAbort.abort(), 20_000);
        try {
          const res = await fetch(`${BASE}/api/agent/speak`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ text: part, language: prefs.ttsLanguage, voice: prefs.ttsVoice }),
            signal: clipAbort.signal,
          });
          const d = await res.json().catch(() => ({} as any));
          if (res.ok && d?.audio) return `data:${d.mimeType || "audio/wav"};base64,${d.audio}`;
          if ((res.ok && d?.silent) || res.status === 400 || res.status === 422) return "";
          throw Object.assign(new Error(d?.reason || d?.code || `http ${res.status}`), { reason: d?.reason, status: res.status });
        } finally {
          clearTimeout(timer);
        }
      };
      try {
        let next = clip(parts[0]);
        for (let i = 0; i < parts.length; i++) {
          const src = await next;
          if (i + 1 < parts.length) {
            next = clip(parts[i + 1]);
            next.catch(() => { /* surfaced when awaited */ });
          }
          if (signal.aborted) return true;
          voiceTimelineMark("tts_gateway_chunk", { index: i, of: parts.length, len: parts[i].length });
          if (src) await playSrc(src, parts[i]);
          if (signal.aborted) return true;
        }
      } finally {
        signal.removeEventListener("abort", onAbortClips);
      }
      _gatewayFails = 0;
      markTtsDegraded(false);
      _degradedNoticeShown = false;
      return true;
    }
    const gwAbort = new AbortController();
    // Veda speaks with ONE voice (the server voice). Give it time for long replies
    // rather than switching to a different browser voice.
    const gwTimer = setTimeout(() => gwAbort.abort(), 20_000);
    const onSigAbort = () => gwAbort.abort();
    signal.addEventListener("abort", onSigAbort, { once: true });
    let r: Response;
    try {
      r = await fetch(`${BASE}/api/agent/speak`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ text, language: prefs.ttsLanguage, voice: prefs.ttsVoice }),
        signal: gwAbort.signal,
      });
    } finally {
      clearTimeout(gwTimer);
      signal.removeEventListener("abort", onSigAbort);
    }
    const data = await r.json().catch(() => ({} as any));
    // Silent success or 400/422 non-playable chunk — never fall back to browser
    if ((r.ok && data?.silent) || r.status === 400 || r.status === 422) {
      voiceTimelineMark(r.ok ? "tts_gateway_silent" : "tts_gateway_skip_4xx", {
        status: r.status,
        requestId: data?.requestId || null,
      });
      return true;
    }
    if (!r.ok || !data?.audio) {
      voiceTimelineMark("tts_gateway_http", {
        status: r.status,
        code: data?.code || null,
        reason: data?.reason || null,
        requestId: data?.requestId || null,
        fallback: data?.fallback || "browser",
      });
      throw Object.assign(new Error(data?.reason || data?.code || `http ${r.status}`), {
        reason: data?.reason,
        status: r.status,
      });
    }
    const src = `data:${data.mimeType || "audio/wav"};base64,${data.audio}`;
    if (mayCacheTtsPhrase(text) && _ttsAudioCache.size < 40) {
      _ttsAudioCache.set(cacheKey, src);
    }
    await playSrc(src);
    _gatewayFails = 0;
    markTtsDegraded(false);
    _degradedNoticeShown = false;
    return true;
  } catch (err) {
    const reason = (err as any)?.reason || (err instanceof Error ? err.message : String(err));
    voiceTimelineMark("tts_gateway_fail", { error: String(reason) });
    if (!(err instanceof DOMException && err.name === "AbortError")) {
      _gatewayFails += 1;
      // Whole-request infra failure → degraded + browser fallback
      if (
        reason === "circuit_open" ||
        reason === "timeout" ||
        reason === "network" ||
        reason === "upstream_5xx" ||
        _gatewayFails >= 2
      ) {
        // Skip the server voice for a while so the next lines go straight to the device voice.
        _gatewayCooldownUntil = Date.now() + 30_000;
        markTtsDegraded(true);
        if (!_degradedNoticeShown) {
          _degradedNoticeShown = true;
          _voiceUnavailableNotice?.("Server voice unavailable — using device voice");
        }
      }
    }
    return false;
  }
}

function speakViaBrowser(text: string, signal: AbortSignal, messageId?: string): Promise<void> {
  return new Promise(async (resolve, reject) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    if (!window.speechSynthesis) {
      reject(new Error("speechSynthesis unavailable"));
      return;
    }
    await ensureVoices();
    let pinnedVoice = _cachedVoice;
    if (messageId) {
      if (_pinnedVoiceByMessageId.has(messageId)) {
        pinnedVoice = _pinnedVoiceByMessageId.get(messageId) ?? _cachedVoice;
      } else {
        if (_pinnedVoiceByMessageId.size > 200) _pinnedVoiceByMessageId.clear();
        _pinnedVoiceByMessageId.set(messageId, pinnedVoice);
      }
    }
    if (signal.aborted) {
      resolve();
      return;
    }
    const wasSpeaking = window.speechSynthesis.speaking || window.speechSynthesis.pending;
    if (window.speechSynthesis.paused) {
      try { window.speechSynthesis.resume(); } catch { /* ignore */ }
    }
    window.speechSynthesis.cancel();
    voiceTimelineMark("tts_browser_cancel_before_speak", { wasSpeaking });
    const deferMs = Math.max(80, wasSpeaking ? 100 : 60);
    const words = text.split(/\s+/).length;
    const estimated = Math.max(3000, Math.round(words * 480 + 2000));
    let settled = false;
    const watchdog = setTimeout(() => {
      if (settled) return;
      settled = true;
      voiceTimelineMark("tts_browser_watchdog");
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
      reject(new Error("tts watchdog"));
    }, estimated + 5000);

    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });

    // Split into <=180-char chunks so Chrome speechSynthesis never silently drops long replies
    const chunks: string[] = [];
    let current = "";
    for (const s of text.split(/(?<=[.!?])\s+|\n+/)) {
      const part = s.trim();
      if (!part) continue;
      if (current && current.length + 1 + part.length > 180) {
        chunks.push(current);
        current = part;
      } else {
        current = current ? `${current} ${part}` : part;
      }
    }
    if (current) chunks.push(current);
    if (chunks.length === 0) chunks.push(text);

    setTimeout(() => {
      if (signal.aborted || settled) return;
      let idx = 0;
      const speakNext = () => {
        if (signal.aborted || settled) return;
        if (idx >= chunks.length) {
          settled = true;
          clearTimeout(watchdog);
          signal.removeEventListener("abort", onAbort);
          voiceTimelineMark("tts_browser_onend");
          resolve();
          return;
        }
        const utt = new SpeechSynthesisUtterance(chunks[idx++]);
        if (pinnedVoice) utt.voice = pinnedVoice;
        utt.rate = 1.0;
        utt.pitch = 1.05;
        utt.onstart = () => voiceTimelineMark("tts_browser_onstart", { voice: _cachedVoice?.name || "default" });
        utt.onend = () => speakNext();
        utt.onerror = (ev) => {
          if (settled) return;
          settled = true;
          clearTimeout(watchdog);
          signal.removeEventListener("abort", onAbort);
          voiceTimelineMark("tts_browser_onerror", { error: String((ev as any)?.error || "unknown") });
          reject(new Error(String((ev as any)?.error || "browser tts error")));
        };
        if (window.speechSynthesis.paused) {
          try { window.speechSynthesis.resume(); } catch { /* ignore */ }
        }
        window.speechSynthesis.speak(utt);
      };
      speakNext();
      voiceTimelineMark("tts_browser_speak_called", { deferMs, chunks: chunks.length });
    }, deferMs);
  });
}

/**
 * Singleton speak — promise resolves on real end; always resets speaking flags in finally.
 */
export async function speakText(text: string, opts?: { signal?: AbortSignal; messageId?: string }): Promise<void> {
  // Nothing to say (empty or only spaces): never start the voice or show Speaking.
  if (isSilentReply(text)) return;
  const clean = humanizeForSpeech(text).slice(0, 600);
  if (isSilentReply(clean)) return;
  if (opts?.signal?.aborted) return;

  // Claim a monotonic generation and preempt synchronously before any await so
  // concurrent speakText() calls can never overlap during unlock/fetch.
  const myGen = ++_speakGen;
  if (_ttsAbort || _isSpeaking || _gatewayAudio || (typeof window !== "undefined" && window.speechSynthesis?.speaking)) {
    cancelSpeak("preempt_new_speak");
    _speakGen = myGen;
  }

  const localAbort = new AbortController();
  _ttsAbort = localAbort;
  const parent = opts?.signal;
  const onParent = () => localAbort.abort();
  parent?.addEventListener("abort", onParent, { once: true });

  // Abort mic for half-duplex. Back-to-back lines: the mic was already paused by the previous
  // line, so remember whether it was wanted before she started, not the paused state.
  if (_phase === "SPEAKING") _resumeRecAfterSpeak = _resumeRecAfterSpeak || _recDesired;
  else _resumeRecAfterSpeak = _recDesired;
  const wantRec = _resumeRecAfterSpeak;
  pauseRecognition("before_tts");
  // Hard limit for the whole line (audio fetch included): a stall can never hold "Speaking…".
  const deadline = setTimeout(() => {
    if (myGen !== _speakGen) return;
    voiceTimelineMark("tts_speak_deadline", { textPreview: clean.slice(0, 40) });
    cancelSpeak("speak_deadline");
  }, speakDeadlineMs(clean));

  const prevPhase = _phase;
  setPhase("SPEAKING");
  setSpeakingFlag(true);
  _lastSpoken = clean;
  _lastSpokenAt = Date.now();
  rememberSpokenLine(clean, _lastSpokenAt);
  voiceTimelineMark("tts_speak_start", { textPreview: clean.slice(0, 60) });

  try {
    if (!_unlocked) {
      // Best-effort unlock; never abort before trying gateway/browser speechSynthesis
      await unlockVoiceAudio("speak_attempt").catch(() => false);
      if (myGen !== _speakGen || localAbort.signal.aborted) return;
    }
    const gatewayOk = await speakViaGateway(clean, localAbort.signal, opts?.messageId);
    if (myGen !== _speakGen || localAbort.signal.aborted) return;
    if (gatewayOk) {
      voiceTimelineMark("tts_speak_used_gateway");
      return;
    }
    // Server voice unavailable: speak with the device voice so Veda still greets, reads
    // replies, and keeps the conversation going. The text always shows in chat as well.
    const serverAlreadySpoke =
      _gatewayPlayedGen === myGen || hasGatewayAudioPlayedForMessage(opts?.messageId);
    if (!serverAlreadySpoke) try {
      await speakViaBrowser(clean, localAbort.signal, opts?.messageId);
      if (myGen !== _speakGen || localAbort.signal.aborted) return;
      voiceTimelineMark("tts_speak_used_browser_fallback", { messageId: opts?.messageId });
      markTtsDegraded(true);
      return;
    } catch (browserErr) {
      voiceTimelineMark("tts_browser_fallback_fail", {
        error: browserErr instanceof Error ? browserErr.message : String(browserErr),
      });
    }
    if (myGen !== _speakGen || localAbort.signal.aborted) return;
    voiceTimelineMark("tts_gateway_unavailable_text_only", { messageId: opts?.messageId });
    if (!_unlocked) {
      _pendingSpeak = clean;
      _pendingSpeakAt = Date.now();
      _needUnlockUi = true;
      _callbacks.onNeedUnlock?.(true);
    }
    if (!_degradedNoticeShown) {
      _degradedNoticeShown = true;
      _voiceUnavailableNotice?.("Voice unavailable — showing text instead");
    }
  } finally {
    clearTimeout(deadline);
    parent?.removeEventListener("abort", onParent);
    if (_ttsAbort === localAbort) _ttsAbort = null;
    if (myGen === _speakGen) {
      _ttsFinishedAt = Date.now();
      setSpeakingFlag(false);
      voiceTimelineMark("flag_isSpeakingTts", { value: false, via: "speak_finally" });
      voiceTimelineMark("tts_speak_end");
      // Resume mic after echo tail. Never restore THINKING — that freezes the UI as
      // "Processing…" and blocks SpeechRecognition restarts (mic network error loops).
      setTimeout(() => {
        if (_isSpeaking || _ttsAbort || myGen !== _speakGen) return;
        void prevPhase;
        if (wantRec || _sessionActive) {
          _recDesired = true;
          setPhase(_sessionActive ? "LISTENING" : "IDLE", "after_tts");
          ensureRecognition();
        } else {
          setPhase("IDLE", "after_tts");
        }
      }, ECHO_TAIL_MS);
    }
  }
}

/**
 * Barge-in: pause what she is saying the moment speech is heard (one frame), without ending it.
 * resumeHeldSpeak() carries on if it wasn't the user; cancelSpeak() ends it if it was.
 * Returns true when something was playing and is now paused.
 */
export function holdSpeakForBargeIn(): boolean {
  let held = false;
  try {
    if (_gatewayAudio && !_gatewayAudio.paused) { _gatewayAudio.pause(); held = true; }
  } catch { /* ignore */ }
  try {
    const ss = typeof window !== "undefined" ? window.speechSynthesis : null;
    if (ss?.speaking && !ss.paused) { ss.pause(); held = true; }
  } catch { /* ignore */ }
  if (held) voiceTimelineMark("tts_hold_barge_in");
  return held;
}

/** Not the user after all (her own voice, a cough): carry on from where she paused. */
export function resumeHeldSpeak(): void {
  try { if (_gatewayAudio?.paused && _gatewayAudio.src) void _gatewayAudio.play().catch(() => { /* ignore */ }); } catch { /* ignore */ }
  try { if (typeof window !== "undefined" && window.speechSynthesis?.paused) window.speechSynthesis.resume(); } catch { /* ignore */ }
  voiceTimelineMark("tts_resume_after_false_barge_in");
}

export function cancelSpeak(reason = "cancel"): void {
  voiceTimelineMark("tts_cancel", { reason });
  const wasSpeaking = _isSpeaking || (typeof window !== "undefined" && Boolean(window.speechSynthesis?.speaking));
  _speakGen += 1;
  try { _ttsAbort?.abort(); } catch { /* ignore */ }
  _ttsAbort = null;
  try {
    if (_gatewayAudio) {
      _gatewayAudio.pause();
      _gatewayAudio.src = "";
    }
  } catch { /* ignore */ }
  _gatewayAudio = null;
  try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
  setSpeakingFlag(false);
  if (wasSpeaking) _ttsFinishedAt = Date.now();
  // The cancelled line's own cleanup skips the mic hand-back (its generation is stale). Unless a
  // new line starts right away, release SPEAKING after the echo tail so the mic comes back.
  const gen = _speakGen;
  setTimeout(() => {
    if (gen === _speakGen) releaseSpeaking(`cancel:${reason}`);
  }, ECHO_TAIL_MS);
}

function pauseRecognition(reason: string) {
  _recDesired = false;
  clearTimers();
  killRec(reason);
}

function scheduleRestart(delayMs: number) {
  if (_restartTimer) clearTimeout(_restartTimer);
  _restartTimer = setTimeout(() => {
    _restartTimer = null;
    ensureRecognition();
  }, delayMs);
}

function ensureRecognition() {
  if (_micHeld || _bargeListenerActive) return;
  // Away on a Save As window: starting now only fails again; the return restarts it.
  if (_waitingForReturn && !docActive()) return;
  if (!_recDesired || micBlocked() || _phase === "SPEAKING") {
    if (_recDesired && micBlocked()) scheduleRestart(80);
    return;
  }
  if (_rec) return;
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SR) {
    _callbacks.onError?.("unsupported", "Speech recognition is not supported in this browser");
    return;
  }
  try {
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = _lang;
    rec.maxAlternatives = 8;
    _rec = rec;
    // A recognizer can stall before its first result, including after a file dialog.
    const armWatchdog = () => {
      if (_watchdogTimer) clearTimeout(_watchdogTimer);
      _watchdogTimer = setTimeout(() => {
        if (_rec !== rec || !_recDesired) return;
        voiceTimelineMark("sr_watchdog_restart");
        killRec("watchdog_60s");
        scheduleRestart(20);
      }, 50_000);
    };
    // No second microphone capture: there is no voice check (anyone's voice is taken).
    let buf = "";
    let lastFinalAt = 0;
    let pendingWake = "";
    let pendingWakeIndex = -1;
    let activatedWakeIndex = -1;
    let wakeCommandDelivered = false;

    const activateWake = (text: string, followOn: string | undefined, resultIndex: number) => {
      if (_silenceTimer) clearTimeout(_silenceTimer);
      _silenceTimer = null;
      pendingWake = "";
      if (_sessionActive) return;
      activatedWakeIndex = resultIndex;
      wakeCommandDelivered = Boolean(followOn);
      voiceTimelineMark("wake_match", { transcript: text.slice(0, 80), followOn: followOn || null });
      _sessionActive = true;
      clearPendingSpeech();
      playWakeChime();
      setPhase(followOn ? "THINKING" : "LISTENING", followOn ? "wake_with_command" : "wake");
      _callbacks.onWake?.(followOn);
    };

    const flushUtterance = () => {
      const text = buf.trim();
      buf = "";
      const match = (_callbacks.matchWake || defaultMatchWake)(text);
      const dropReason = text && (!match.hit || match.followOn) ? classifyTranscriptEcho(text) : null;
      if (!text || dropReason) {
        if (text && dropReason) {
          voiceTimelineMark("transcript_dropped", { reason: dropReason, text: text.slice(0, 80) });
        }
        return;
      }
      // Session: wake again with follow-on, or bare wake = re-ack, or plain command
      if (match.hit && match.followOn) {
        playWakeChime();
        setPhase("THINKING", "wake_command");
        _callbacks.onUtterance?.(match.followOn);
        return;
      }
      if (match.hit && !match.followOn) {
        clearPendingSpeech();
        playWakeChime();
        setPhase("LISTENING", "wake_again");
        _callbacks.onWake?.(undefined);
        return;
      }
      setPhase("THINKING");
      _callbacks.onUtterance?.(text);
    };

    rec.onresult = (evt: any) => {
      if (_rec !== rec) return;
      const hardSpeaking = _isSpeaking || _phase === "SPEAKING";
      const matchWake = _callbacks.matchWake || defaultMatchWake;
      for (let i = evt.resultIndex; i < evt.results.length; i++) {
        const res = evt.results[i];
        let text = String(res?.[0]?.transcript || "").trim();
        // A final standalone stop must interrupt a slow turn, even with buffered speech.
        if (_sessionActive && !hardSpeaking && res.isFinal && matchVoiceControl(text, ["shutdown", "stop"])) {
          voiceTimelineMark("session_end_recognized");
          if (_silenceTimer) clearTimeout(_silenceTimer);
          _silenceTimer = null;
          buf = "";
          _callbacks.onUtterance?.(text);
          return;
        }
        if (!_sessionActive) {
          if (pendingWake && i > pendingWakeIndex && res.isFinal && text && !matchWake(text).hit && !classifyTranscriptEcho(text)) {
            activateWake(pendingWake, text, i);
            return;
          }
          for (let j = 0; j < Math.min(res?.length || 0, rec.maxAlternatives); j++) {
            const alt = String(res?.[j]?.transcript || "").trim();
            const match = matchWake(alt);
            if (!match.hit) continue;
            _lastHeardAt = Date.now();
            if (match.followOn && !classifyTranscriptEcho(alt)) {
              if (res.isFinal) {
                activateWake(alt, match.followOn, i);
                return;
              }
              // The recognizer is extending the wake word into a command. Wait for its final.
              if (_silenceTimer) clearTimeout(_silenceTimer);
              _silenceTimer = null;
              pendingWake = "";
            } else if (!match.followOn && !_silenceTimer) {
              // Interim revisions often repeat the same word. Keep the first deadline.
              pendingWake = alt;
              pendingWakeIndex = i;
              _silenceTimer = setTimeout(() => activateWake(pendingWake, undefined, pendingWakeIndex), 90);
            }
            break;
          }
          continue;
        }
        if (i === activatedWakeIndex) {
          // Ignore a duplicate final for the wake word. A revision can still add its command.
          if (wakeCommandDelivered || !res.isFinal) continue;
          text = matchWake(text).followOn || "";
          wakeCommandDelivered = Boolean(text);
        }
        if (!text) continue;

        // Allow bare wake through the post-TTS echo tail (micBlocked); still block during hard TTS.
        const match = matchWake(text);
        const wakeOnly = match.hit && !match.followOn;
        if (hardSpeaking && !wakeOnly) {
          voiceTimelineMark("transcript_dropped", { reason: "speaking", text: text.slice(0, 80) });
          continue;
        }
        if (micBlocked() && !wakeOnly && !hardSpeaking) {
          // Echo tail — drop non-wake crumbs
          voiceTimelineMark("transcript_dropped", { reason: "tail", text: text.slice(0, 80) });
          continue;
        }

        const dropReason = wakeOnly ? null : classifyTranscriptEcho(text);
        if (dropReason) {
          voiceTimelineMark("transcript_dropped", { reason: dropReason, text: text.slice(0, 80), isFinal: Boolean(res.isFinal) });
          continue;
        }
        voiceTimelineMark("sr_result", { text: text.slice(0, 80), isFinal: Boolean(res.isFinal), phase: _phase, wakeOnly });
        _lastHeardAt = Date.now();
        if (res.isFinal || (wakeOnly && text.length <= 32)) {
          // Wake-only: accept strong interim so short "veda" is not lost waiting for final
          if (res.isFinal) {
            buf = `${buf} ${text}`.replace(/\s+/g, " ").trim();
          } else if (wakeOnly) {
            buf = text;
          } else {
            continue;
          }
          lastFinalAt = Date.now();
          if (_silenceTimer) clearTimeout(_silenceTimer);
          // Faster flush for bare wake so "veda" alone feels as snappy as "hey veda"
          // The browser only marks a result final after its own end-of-speech pause, so a short
          // extra wait (to join a split sentence) is enough; 500 ms made every turn feel slow.
          const delay = wakeOnly ? 180 : 250;
          _silenceTimer = setTimeout(() => {
            _silenceTimer = null;
            if (Date.now() - lastFinalAt >= (wakeOnly ? 120 : 220)) flushUtterance();
          }, delay);
        }
      }
      armWatchdog();
    };

    rec.onerror = (e: any) => {
      if (_rec !== rec) return;
      const code = String(e?.error || "unknown");
      voiceTimelineMark("sr_onerror", { error: code, phase: _phase });
      clearTimers();
      _rec = null;
      const what = micErrorAction(code, docActive());
      if (what === "resume_on_focus") {
        // A Save As / Open window has focus: not a blocked mic. Keep the session; resume on return.
        _waitingForReturn = true;
        voiceTimelineMark("sr_wait_for_return", { error: code, phase: _phase });
        return;
      }
      if (what === "blocked") {
        _callbacks.onError?.(code, `Microphone permission blocked — allow mic for ${getAssistantName()}`);
        _recDesired = false;
        return;
      }
      if (code === "network") {
        // Chrome Web Speech hits Google STT — transient network blips are common.
        // Don't leave the session stuck in THINKING/Processing.
        if (_phase === "THINKING") setPhase(_sessionActive ? "LISTENING" : "IDLE", "network_recover");
        _callbacks.onError?.(code, "Speech service network error — retrying");
        scheduleRestart(800);
        return;
      }
      if (code === "no-speech" || code === "aborted") {
        scheduleRestart(30);
        return;
      }
      scheduleRestart(200);
    };

    rec.onend = () => {
      if (_rec !== rec) return;
      voiceTimelineMark("sr_onend", { desired: _recDesired, phase: _phase });
      _rec = null;
      if (_recDesired && !docActive()) _waitingForReturn = true;
      if (_watchdogTimer) clearTimeout(_watchdogTimer);
      _watchdogTimer = null;
      if (_recDesired && pendingWake) activateWake(pendingWake, undefined, pendingWakeIndex);
      if (_recDesired && _phase !== "SPEAKING") {
        scheduleRestart(20);
      }
    };

    rec.start();
    if (_rec === rec) armWatchdog();
    voiceTimelineMark("sr_start", { phase: _phase, session: _sessionActive });
  } catch (err) {
    voiceTimelineMark("sr_start_fail", { error: err instanceof Error ? err.message : String(err) });
    killRec("start_failed");
    scheduleRestart(300);
  }
}

let _micHeld = false;
/** A reply-long "talk over Veda" listener owns the mic; don't start the background recogniser. */
let _bargeListenerActive = false;
let _bargeAt = 0;

/**
 * Chrome runs one SpeechRecognition at a time. While Veda reads a reply, the panel keeps one
 * interruption listener open across all its sentences; this stops the background listener from
 * restarting between sentences and stealing the mic. Released → normal listening resumes.
 */
export function setBargeListenerActive(on: boolean): void {
  if (on === _bargeListenerActive) return;
  _bargeListenerActive = on;
  _bargeAt = Date.now();
  if (on) {
    if (_restartTimer) { clearTimeout(_restartTimer); _restartTimer = null; }
    killRec("barge_listener");
  } else {
    ensureRecognition();
  }
}

/**
 * Hand the microphone to another recorder (Settings: voice samples, wake-word test) so the
 * assistant neither hears nor answers what is said there. Released → listening resumes as before.
 */
export function holdMicrophone(on: boolean): void {
  if (on === _micHeld) return;
  _micHeld = on;
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("veda-mic-hold", { detail: { hold: on } }));
  if (on) {
    clearTimers();
    killRec("mic_hold");
    cancelSpeak("mic_hold");
  } else {
    ensureRecognition();
  }
}

export function isMicrophoneHeld(): boolean {
  return _micHeld;
}

export function configureVoiceRuntime(cb: VoiceRuntimeCallbacks, lang?: string) {
  _callbacks = cb;
  if (lang) _lang = lang;
}

// ── Standby supervisor ──────────────────────────────────────────────────────────────────────
// Every 2 s while the runtime is on: undo a stuck THINKING / SPEAKING / "talk over her" state and
// restart a recogniser that should be running, so her name always wakes her (veda-standby-repair).
let _supervisor: ReturnType<typeof setInterval> | null = null;

function superviseStandby(): void {
  const now = Date.now();
  const action = standbyRepair({
    phase: _phase,
    phaseForMs: now - _phaseAt,
    recDesired: _recDesired,
    recRunning: Boolean(_rec),
    restartPending: Boolean(_restartTimer),
    micHeld: _micHeld,
    bargeListenerActive: _bargeListenerActive,
    bargeForMs: _bargeListenerActive ? now - _bargeAt : 0,
    speechBusy: speechBusy(),
    micBlocked: micBlocked(),
    turnBusy: Boolean(_callbacks.isTurnBusy?.()),
  });
  if (action === "none") return;
  voiceTimelineMark("standby_repair", { action, phase: _phase, forMs: now - _phaseAt });
  if (action === "release_speaking") {
    if (!releaseSpeaking("standby_repair")) {
      setSpeakingFlag(false);
      _recDesired = true;
      setPhase(_sessionActive ? "LISTENING" : "IDLE", "standby_repair");
      ensureRecognition();
    }
  } else if (action === "release_barge") {
    setBargeListenerActive(false);
  } else if (action === "release_thinking") {
    _recDesired = true;
    setPhase(_sessionActive ? "LISTENING" : "IDLE", "standby_repair");
    ensureRecognition();
  } else if (action === "restart_recognition") {
    ensureRecognition();
  }
}

function startStandbySupervisor(): void {
  if (_supervisor || typeof window === "undefined") return;
  _supervisor = setInterval(superviseStandby, 2000);
}

function stopStandbySupervisor(): void {
  if (_supervisor) clearInterval(_supervisor);
  _supervisor = null;
}

/** Start single mic owner in IDLE (wake) or keep session listening. */
export function startVoiceRuntime(opts?: { session?: boolean }) {
  _recDesired = true;
  _sessionActive = Boolean(opts?.session);
  setPhase(_sessionActive ? "LISTENING" : "IDLE", "start");
  startStandbySupervisor();
  ensureRecognition();
}

export function stopVoiceRuntime(opts?: { resumeStandby: boolean }) {
  stopStandbySupervisor();
  _waitingForReturn = false;
  _sessionActive = false;
  _recDesired = false;
  _resumeRecAfterSpeak = false;
  clearTimers();
  killRec("stop");
  cancelSpeak("stop_runtime");
  setPhase("IDLE", "stop");
  if (opts?.resumeStandby) startVoiceRuntime({ session: false });
}

export function stopIdleVoiceListening() {
  _waitingForReturn = false;
  _sessionActive = false;
  _resumeRecAfterSpeak = false;
  pauseRecognition("idle_listening_disabled");
}

export function enterThinking() {
  setPhase("THINKING");
  if (_sessionActive && _recDesired) ensureRecognition();
}

export function enterListening(session = true) {
  _sessionActive = session;
  _recDesired = true;
  setPhase("LISTENING");
  ensureRecognition();
}

export function endSessionToIdle() {
  _sessionActive = false;
  _recDesired = true;
  // Back on standby: any "talk over her" listener of the finished turn is over too.
  if (_bargeListenerActive && !speechBusy()) setBargeListenerActive(false);
  setPhase("IDLE", "end_session");
  startStandbySupervisor();
  ensureRecognition();
}

export function getLastSpokenText(): string {
  return _lastSpoken;
}

export function isSpeakingNow(): boolean {
  return _isSpeaking;
}

/** Warm agent + TTS endpoints; returns ready flag. */
export async function warmVoiceServices(opts?: { wakeGreeting?: string }): Promise<{ agent: boolean; tts: boolean; wakeGreeting: boolean }> {
  voiceTimelineMark("warmup_start");
  const out = { agent: false, tts: false, wakeGreeting: false };
  try {
    const h = await fetch(`${BASE}/healthz`, { credentials: "include" });
    out.agent = h.ok;
  } catch { /* ignore */ }
  try {
    // Warm probe only — real word, never play audio, never punctuation-only
    const r = await fetch(`${BASE}/api/agent/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ text: "Ready", language: "en" }),
    });
    const data = await r.json().catch(() => ({} as any));
    out.tts = r.ok && (Boolean(data?.audio) || data?.silent === true);
    if (!r.ok && (data?.reason === "circuit_open" || r.status === 502 || r.status === 503)) {
      markTtsDegraded(true);
    }
    // Intentionally do not play the warm audio
  } catch { /* ignore */ }
  // Pre-synthesize fixed wake greeting into memory (play later via speakText)
  try {
    out.wakeGreeting = await prepareWakeGreeting(opts?.wakeGreeting || _wakeGreetingPhrase);
  } catch { /* ignore */ }
  // No model warm-up: the model server keeps the model loaded, and a "ping" turn only pushed the
  // user's cached prompt out and queued next to their first real command (13–28 s turns).
  voiceTimelineMark("warmup_done", out);
  return out;
}

/**
 * Back on the page (after a Save As window, another tab or app): listening resumes if it was on.
 * Stopped by the user (stopVoiceRuntime / shutdown) stays stopped.
 */
export function resumeAfterReturn(reason: string): boolean {
  if (!shouldResumeOnReturn({
    active: docActive(),
    recDesired: _recDesired,
    recRunning: Boolean(_rec),
    waitingForReturn: _waitingForReturn,
    // Off on purpose (hands-free off, shut down) or paused while she thinks / speaks: not ours to start.
    stoppedByUser: !_recDesired,
  })) {
    if (docActive()) _waitingForReturn = false;
    return false;
  }
  const was = _waitingForReturn;
  _waitingForReturn = false;
  voiceTimelineMark("sr_resume_on_return", { reason, waited: was, phase: _phase, session: _sessionActive });
  scheduleRestart(60);
  return true;
}

/** Visibility / focus: re-check unlock, and resume listening after a Save As window. */
export function attachVoiceVisibilityHandlers() {
  if (typeof document === "undefined") return () => {};
  const onVis = () => {
    if (document.visibilityState !== "visible") return;
    if (_audioCtx?.state === "suspended") void unlockVoiceAudio("visibility");
    resumeAfterReturn("visible");
  };
  const onFocus = () => {
    if (_audioCtx?.state === "suspended") void unlockVoiceAudio("focus");
    resumeAfterReturn("focus");
  };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("focus", onFocus);
  return () => {
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("focus", onFocus);
  };
}
