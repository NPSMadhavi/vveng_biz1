/**
 * Single-owner Veda voice runtime: mic state machine, AudioContext unlock, singleton TTS.
 * Timeline events go through voiceTimelineMark (flagged).
 */
import { getAssistantName, matchAssistantWake } from "@/lib/assistant-identity";
import { startVoiceRing, stopVoiceRing } from "@/lib/voice-sample";
import { getSpeechVoicePrefs, speakingGender } from "@/lib/ai-agent-voice";
import { cleanForSpeech } from "@/lib/ai-agent-speak-style";
import {
  getActiveVoiceTraceId,
  markVoicePerfEvent,
  voiceTimelineMark,
} from "@/lib/ai-agent-voice-timeline";
import {
  classifyEchoDrop,
  ECHO_TAIL_MS as ECHO_TAIL_MS_SHARED,
  isWakeOnlyUtterance,
  overlapsSpokenText,
  type EchoDropReason,
} from "@/lib/ai-agent-echo-guard";

export type MicPhase = "IDLE" | "LISTENING" | "THINKING" | "SPEAKING";

export type VoiceRuntimeCallbacks = {
  onPhase?: (phase: MicPhase, detail?: string) => void;
  onWake?: (followOn?: string) => void;
  onUtterance?: (text: string) => void;
  onInterim?: (text: string) => void;
  onError?: (code: string, message: string) => void;
  onNeedUnlock?: (needed: boolean) => void;
  matchWake?: (raw: string) => { hit: boolean; followOn?: string };
  checkUtteranceComplete?: (text: string) => Promise<boolean>;
};

let _configuredSilenceMs = 550;
export function getSilenceTimeoutMs(): number {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem("ai_agent_silence_ms") : null;
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed) && parsed >= 300 && parsed <= 3000) return parsed;
  } catch { /* ignore */ }
  return _configuredSilenceMs;
}
export function setSilenceTimeoutMs(ms: number): void {
  const clamped = Math.min(3000, Math.max(300, Math.round(ms)));
  _configuredSilenceMs = clamped;
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem("ai_agent_silence_ms", String(clamped));
  } catch { /* ignore */ }
}

let _pendingCompletenessAbort: AbortController | null = null;
export function cancelPendingCompletenessCheck(): void {
  if (_pendingCompletenessAbort) {
    try { _pendingCompletenessAbort.abort(); } catch { /* ignore */ }
    _pendingCompletenessAbort = null;
  }
}

export async function defaultCheckUtteranceComplete(
  text: string,
  externalSignal?: AbortSignal,
): Promise<boolean> {
  const t = String(text || "").trim();
  if (!t) return false;
  cancelPendingCompletenessCheck();
  const ctrl = new AbortController();
  _pendingCompletenessAbort = ctrl;
  const onExt = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) ctrl.abort();
    else externalSignal.addEventListener("abort", onExt, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), 1000);
  markVoicePerfEvent("completeness_start");
  try {
    const r = await fetch(`${BASE}/api/agent/check-utterance-complete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Trace-Id": getActiveVoiceTraceId(),
      },
      credentials: "include",
      body: JSON.stringify({ text: t }),
      signal: ctrl.signal,
    });
    if (!r.ok) return true;
    const d = await r.json().catch(() => null);
    return typeof d?.complete === "boolean" ? d.complete : true;
  } catch {
    return true;
  } finally {
    markVoicePerfEvent("completeness_end");
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener("abort", onExt);
    if (_pendingCompletenessAbort === ctrl) _pendingCompletenessAbort = null;
  }
}

export function mergeTranscriptFragments(prev: string, next: string): string {
  const a = String(prev || "").trim();
  const b = String(next || "").trim();
  if (!a) return b;
  if (!b) return a;
  if (a.toLowerCase() === b.toLowerCase() || a.toLowerCase().endsWith(b.toLowerCase())) return a;
  if (b.toLowerCase().startsWith(a.toLowerCase())) return b;
  return `${a} ${b}`.replace(/\s+/g, " ").trim();
}

const ECHO_TAIL_MS = ECHO_TAIL_MS_SHARED;
const BASE = typeof import.meta !== "undefined"
  ? String((import.meta as any).env?.BASE_URL || "/").replace(/\/$/, "")
  : "";

let _phase: MicPhase = "IDLE";
/** When the user's voice was last heard (partial or final words, echo excluded). */
let _lastHeardAt = 0;
export function lastHeardSpeechAt(): number {
  return _lastHeardAt;
}
let _sessionActive = false; // after wake until stop — commands without wake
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
  voiceTimelineMark("mic_phase", { from: prev, to: next, detail: detail || null, session: _sessionActive });
  _callbacks.onPhase?.(next, detail);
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
  stopVoiceRing();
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

    if (_unlocked && _pendingSpeak) {
      const text = _pendingSpeak;
      _pendingSpeak = null;
      void speakText(text);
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

  const age = _lastSpokenAt > 0 ? now - _lastSpokenAt : 99_999;
  if (age < 2500 && /^(ok|okay|yes|yeah|sure|ready|listening|hi(?:\s+\w+)?[, ]+i\s*m\s+(?:here|listening)|i\s*m\s+here)[.!]?$/i.test(t)) {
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

/** Only the immediate wake acknowledgement "Ready" is cached — never cache answers or personal data. */
const TTS_CACHEABLE_RE = /^(?:ready)$/i;

/** Configured wake greeting phrase. */
let _wakeGreetingPhrase = "Ready";

export function getWakeGreetingPhrase(): string {
  return _wakeGreetingPhrase;
}

/** Pre-fetch and cache the immediate wake acknowledgement if configured (no play). */
export async function prepareWakeGreeting(phrase = "Ready"): Promise<boolean> {
  const clean = String(phrase || "").trim();
  _wakeGreetingPhrase = clean;
  if (!clean) return false;
  if (_preferBrowserTts) {
    try { window.speechSynthesis?.getVoices(); } catch { /* ignore */ }
    return typeof window !== "undefined" && Boolean(window.speechSynthesis);
  }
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
const _pinnedVoiceByMessageId = new Map<string, SpeechSynthesisVoice | null>();
let _preferBrowserTts = false;

export function setPreferBrowserTts(prefer: boolean): void {
  _preferBrowserTts = prefer;
}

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
  if (!t) return [];
  // Short/medium replies stay a single TTS request (backend synthesizes chunks in parallel).
  if (t.length <= 220) return [t];
  const sentences = t.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/).map((s) => s.trim()).filter(Boolean);
  if (sentences.length < 2) return [t];
  // First natural sentence (>= 35 chars) plays ASAP; remaining sentences coalesce into one tail clip.
  let first = sentences[0];
  let idx = 1;
  while (first.length < 35 && idx < sentences.length - 1) {
    first = `${first} ${sentences[idx]}`.trim();
    idx += 1;
  }
  const rest = sentences.slice(idx).join(" ").trim();
  return rest ? [first, rest] : [first];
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

  const playSrc = async (src: string): Promise<void> => {
    if (signal.aborted) return;
    await new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const audio = new Audio(src);
      _gatewayAudio = audio;
      let done = false;
      let startWatchdog: ReturnType<typeof setTimeout> | null = null;
      let playWatchdog: ReturnType<typeof setTimeout> | null = null;
      const cleanup = () => {
        if (startWatchdog) { clearTimeout(startWatchdog); startWatchdog = null; }
        if (playWatchdog) { clearTimeout(playWatchdog); playWatchdog = null; }
        setSpeakingFlag(false);
        if (_gatewayAudio === audio) _gatewayAudio = null;
      };
      const finishOk = () => {
        if (done) return;
        done = true;
        cleanup();
        resolve();
      };
      const finishErr = (err: Error) => {
        if (done) return;
        done = true;
        try { audio.pause(); audio.src = ""; } catch { /* ignore */ }
        cleanup();
        reject(err);
      };
      // If browser never fires play/ended/error within bounds, reset state cleanly instead of hanging Speaking
      startWatchdog = setTimeout(() => {
        if (!done) {
          voiceTimelineMark("tts_play_watchdog_timeout");
          finishErr(new Error("audio play timeout"));
        }
      }, 6000);
      audio.onplay = () => {
        if (signal.aborted) {
          try { audio.pause(); audio.src = ""; } catch { /* ignore */ }
          finishOk();
          return;
        }
        if (startWatchdog) { clearTimeout(startWatchdog); startWatchdog = null; }
        if (playWatchdog) clearTimeout(playWatchdog);
        playWatchdog = setTimeout(() => {
          if (!done) {
            voiceTimelineMark("tts_ended_watchdog_reset");
            finishOk();
          }
        }, 25_000);
        setSpeakingFlag(true);
        if (messageId) {
          if (_gatewayPlayedMessageIds.size > 200) _gatewayPlayedMessageIds.clear();
          _gatewayPlayedMessageIds.add(messageId);
        }
        voiceTimelineMark("tts_gateway_audio_play");
      };
      audio.onplaying = () => {
        setSpeakingFlag(true);
        markVoicePerfEvent("audio_play_start");
        voiceTimelineMark("tts_gateway_audio_playing");
      };
      audio.onended = () => {
        markVoicePerfEvent("audio_chunk_end");
        voiceTimelineMark("tts_gateway_audio_ended");
        finishOk();
      };
      audio.onerror = () => { finishErr(new Error("audio error")); };
      signal.addEventListener("abort", () => {
        try { audio.pause(); audio.src = ""; } catch { /* ignore */ }
        finishOk();
      }, { once: true });
      void audio.play().catch((err) => {
        voiceTimelineMark("tts_gateway_play_reject", { name: err?.name, message: err?.message });
        if (err?.name === "NotAllowedError") {
          _needUnlockUi = true;
          _callbacks.onNeedUnlock?.(true);
        }
        finishErr(err instanceof Error ? err : new Error(String(err)));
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
        markVoicePerfEvent("tts_req");
        try {
          const res = await fetch(`${BASE}/api/agent/speak`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Trace-Id": getActiveVoiceTraceId(),
            },
            credentials: "include",
            body: JSON.stringify({ text: part, language: prefs.ttsLanguage, voice: prefs.ttsVoice }),
            signal: clipAbort.signal,
          });
          const d = await res.json().catch(() => ({} as any));
          if (res.ok && d?.audio) {
            markVoicePerfEvent("tts_first_audio");
            return `data:${d.mimeType || "audio/wav"};base64,${d.audio}`;
          }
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
          if (src) await playSrc(src);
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
    markVoicePerfEvent("tts_req");
    try {
      r = await fetch(`${BASE}/api/agent/speak`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Trace-Id": getActiveVoiceTraceId(),
        },
        credentials: "include",
        body: JSON.stringify({ text, language: prefs.ttsLanguage, voice: prefs.ttsVoice }),
        signal: gwAbort.signal,
      });
    } finally {
      clearTimeout(gwTimer);
      signal.removeEventListener("abort", onSigAbort);
    }
    const data = await r.json().catch(() => ({} as any));
    if (r.ok && data?.provider === "browser") {
      setPreferBrowserTts(true);
      return false;
    }
    if (r.ok && data?.audio) markVoicePerfEvent("tts_first_audio");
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
        _gatewayCooldownUntil = Date.now() + 5_000;
        markTtsDegraded(true);
        if (!_degradedNoticeShown) {
          _degradedNoticeShown = true;
          _voiceUnavailableNotice?.("Voice unavailable, showing text");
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
        utt.onstart = () => {
          setSpeakingFlag(true);
          voiceTimelineMark("tts_browser_onstart", { voice: _cachedVoice?.name || "default" });
        };
        utt.onend = () => speakNext();
        utt.onerror = (ev) => {
          if (settled) return;
          settled = true;
          setSpeakingFlag(false);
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

/** Pre-synthesize a speech phrase into the TTS cache so playback starts without HTTP wait. */
export function prefetchSpeech(rawText: string): void {
  if (_preferBrowserTts) return;
  const clean = cleanForSpeech(rawText).slice(0, 600);
  if (!clean || Date.now() < _gatewayCooldownUntil || typeof fetch === "undefined") return;
  const prefs = getSpeechVoicePrefs(
    typeof navigator !== "undefined" ? navigator.language : "en",
    (() => { try { return localStorage.getItem("vedaSpeechLang"); } catch { return null; } })(),
  );
  const cacheKey = `${prefs.ttsVoice}:${clean}`;
  if (_ttsAudioCache.has(cacheKey)) return;
  void fetch(`${BASE}/api/agent/speak`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Trace-Id": getActiveVoiceTraceId(),
    },
    credentials: "include",
    body: JSON.stringify({ text: clean, language: prefs.ttsLanguage, voice: prefs.ttsVoice }),
  })
    .then((r) => (r.ok ? r.json().catch(() => null) : null))
    .then((data) => {
      if (data?.audio && mayCacheTtsPhrase(clean) && _ttsAudioCache.size < 40) {
        _ttsAudioCache.set(cacheKey, `data:${data.mimeType || "audio/wav"};base64,${data.audio}`);
      }
    })
    .catch(() => undefined);
}

/**
 * Singleton speak — promise resolves on real end; always resets speaking flags in finally.
 */
export async function speakText(text: string, opts?: { signal?: AbortSignal; messageId?: string }): Promise<void> {
  const clean = cleanForSpeech(text).slice(0, 600);
  if (!clean) return;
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

  // Abort mic for half-duplex
  const wantRec = _recDesired;
  pauseRecognition("before_tts");

  const prevPhase = _phase;
  setPhase("SPEAKING");
  // Do NOT setSpeakingFlag(true) prematurely — real audio play/playing events drive the Speaking UI indicator.
  _lastSpoken = clean;
  _lastSpokenAt = Date.now();
  voiceTimelineMark("tts_speak_start", { textPreview: clean.slice(0, 60) });

  try {
    if (!_unlocked) {
      // Best-effort unlock; never abort before trying gateway/browser speechSynthesis
      await unlockVoiceAudio("speak_attempt").catch(() => false);
      if (myGen !== _speakGen || localAbort.signal.aborted) return;
    }
    if (_preferBrowserTts) {
      voiceTimelineMark("tts_speak_used_browser_configured", { messageId: opts?.messageId });
      await speakViaBrowser(clean, localAbort.signal, opts?.messageId);
      return;
    }
    const gatewayOk = await speakViaGateway(clean, localAbort.signal, opts?.messageId);
    if (myGen !== _speakGen || localAbort.signal.aborted) return;
    if (gatewayOk) {
      voiceTimelineMark("tts_speak_used_gateway");
      return;
    }
    // Gateway TTS unavailable or browser provider configured -> speak via device speechSynthesis
    if (_preferBrowserTts || !hasGatewayAudioPlayedForMessage(opts?.messageId)) {
      voiceTimelineMark(_preferBrowserTts ? "tts_speak_used_browser_configured" : "tts_gateway_fallback_browser", { messageId: opts?.messageId });
      if (!_preferBrowserTts) markTtsDegraded(true);
      try {
        await speakViaBrowser(clean, localAbort.signal, opts?.messageId);
        return;
      } catch {
        // Fall through to text notice if browser TTS also blocked/unavailable
      }
    }
    voiceTimelineMark("tts_gateway_unavailable_text_only", { messageId: opts?.messageId });
    if (!_unlocked) {
      _pendingSpeak = clean;
      _needUnlockUi = true;
      _callbacks.onNeedUnlock?.(true);
    }
    if (!_degradedNoticeShown) {
      _degradedNoticeShown = true;
      _voiceUnavailableNotice?.("Voice unavailable — showing text instead");
    }
  } finally {
    parent?.removeEventListener("abort", onParent);
    if (_ttsAbort === localAbort) _ttsAbort = null;
    if (myGen === _speakGen) {
      _ttsFinishedAt = Date.now();
      setSpeakingFlag(false);
      voiceTimelineMark("flag_isSpeakingTts", { value: false, via: "speak_finally" });
      voiceTimelineMark("tts_speak_end");
      // Resume mic after echo tail — always recover mic on error when runtime/session was desired.
      setTimeout(() => {
        if (_isSpeaking || _ttsAbort || myGen !== _speakGen) return;
        void prevPhase;
        if (wantRec || _sessionActive || _recDesired) {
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

export function cancelSpeak(reason = "cancel"): void {
  voiceTimelineMark("tts_cancel", { reason });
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
  _ttsFinishedAt = Date.now();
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
  if (_micHeld) return;
  if (!_recDesired || micBlocked() || _phase === "SPEAKING" || _phase === "THINKING") {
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
    rec.maxAlternatives = 3;
    _rec = rec;
    startVoiceRing();
    let buf = "";
    let lastFinalAt = 0;
    let extendedOnce = false;
    let lastCheckedText = "";
    let speculativeCheck: { text: string; promise: Promise<boolean> } | null = null;

    const flushUtterance = async () => {
      const text = buf.trim();
      if (!text) return;
      const dropReason = classifyTranscriptEcho(text);
      if (dropReason) {
        buf = "";
        extendedOnce = false;
        lastCheckedText = "";
        speculativeCheck = null;
        voiceTimelineMark("transcript_dropped", { reason: dropReason, text: text.slice(0, 80) });
        return;
      }
      const match = (_callbacks.matchWake || defaultMatchWake)(text);
      if (_sessionActive && !extendedOnce && !match.hit && lastCheckedText !== text) {
        lastCheckedText = text;
        const checker = _callbacks.checkUtteranceComplete || defaultCheckUtteranceComplete;
        const complete = speculativeCheck && speculativeCheck.text === text
          ? await speculativeCheck.promise
          : await checker(text);
        speculativeCheck = null;
        // Only extend if speaker hasn't added new text and timer expired once
        if (!complete && buf.trim() === text) {
          extendedOnce = true;
          _silenceTimer = setTimeout(() => {
            _silenceTimer = null;
            void flushUtterance();
          }, 750);
          return;
        }
      }
      buf = "";
      extendedOnce = false;
      lastCheckedText = "";
      speculativeCheck = null;
      if (!_sessionActive) {
        if (!match.hit) return;
        voiceTimelineMark("wake_match", { transcript: text.slice(0, 80), followOn: match.followOn || null });
        _sessionActive = true;
        playWakeChime();
        setPhase(match.followOn ? "THINKING" : "LISTENING", match.followOn ? "wake_with_command" : "wake");
        if (_callbacks.onWake) {
          _callbacks.onWake(match.followOn);
        } else if (match.followOn) {
          _callbacks.onUtterance?.(match.followOn);
        }
        return;
      }
      if (match.hit && match.followOn) {
        playWakeChime();
        setPhase("THINKING", "wake_command");
        _callbacks.onUtterance?.(match.followOn);
        return;
      }
      if (match.hit && !match.followOn) {
        playWakeChime();
        setPhase("LISTENING", "wake_again");
        _callbacks.onWake?.(undefined);
        return;
      }
      setPhase("THINKING");
      _callbacks.onUtterance?.(text);
    };

    rec.onresult = (evt: any) => {
      const hardSpeaking = _isSpeaking || _phase === "SPEAKING";
      for (let i = evt.resultIndex; i < evt.results.length; i++) {
        const res = evt.results[i];
        let text = String(res?.[0]?.transcript || "").trim();
        // Waiting for "Veda": a soft or once-said "Veda" is often only the 2nd/3rd guess
        // ("Vedha", "Beta" first), so check every alternative, and accept it without waiting
        // for the final result.
        let wakeAlt = false;
        if (!_sessionActive) {
          const n = Math.min(res?.length || 0, 3);
          for (let j = 0; j < n; j++) {
            const alt = String(res?.[j]?.transcript || "").trim();
            if (!alt || alt.split(/\s+/).length > 4) continue;
            if (isWakeOnlyUtterance(alt) || (_callbacks.matchWake || defaultMatchWake)(alt).hit && !(_callbacks.matchWake || defaultMatchWake)(alt).followOn) {
              text = alt;
              wakeAlt = true;
              break;
            }
          }
        }
        if (!text) continue;

        // Allow bare wake through the post-TTS echo tail (micBlocked); still block during hard TTS.
        const wakeOnly = wakeAlt || isWakeOnlyUtterance(text);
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
        extendedOnce = false;
        cancelPendingCompletenessCheck();
        if (_silenceTimer) { clearTimeout(_silenceTimer); _silenceTimer = null; }
        const livePreview = mergeTranscriptFragments(buf, text);
        if (livePreview && _sessionActive) _callbacks.onInterim?.(livePreview);
        if (res.isFinal || (wakeOnly && text.length <= 32)) {
          if (res.isFinal) {
            buf = mergeTranscriptFragments(buf, text);
          } else if (wakeOnly) {
            buf = text;
          } else {
            continue;
          }
          lastFinalAt = Date.now();
          const delay = wakeOnly ? 160 : (_sessionActive ? getSilenceTimeoutMs() : 320);
          const snapText = buf.trim();
          const snapMatch = (_callbacks.matchWake || defaultMatchWake)(snapText);
          if (_sessionActive && res.isFinal && !wakeOnly && !snapMatch.hit && snapText) {
            const checker = _callbacks.checkUtteranceComplete || defaultCheckUtteranceComplete;
            speculativeCheck = { text: snapText, promise: checker(snapText) };
          } else {
            speculativeCheck = null;
          }
          _silenceTimer = setTimeout(() => {
            _silenceTimer = null;
            if (Date.now() - lastFinalAt >= Math.max(120, delay - 50)) void flushUtterance();
          }, delay);
        }
      }
      // Chrome ~60s auto-stop — keep watchdog refreshed
      if (_watchdogTimer) clearTimeout(_watchdogTimer);
      _watchdogTimer = setTimeout(() => {
        voiceTimelineMark("sr_watchdog_restart");
        killRec("watchdog_60s");
        scheduleRestart(20);
      }, 50_000);
    };

    rec.onerror = (e: any) => {
      const code = String(e?.error || "unknown");
      voiceTimelineMark("sr_onerror", { error: code, phase: _phase });
      _rec = null;
      if (code === "not-allowed" || code === "service-not-allowed") {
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
      voiceTimelineMark("sr_onend", { desired: _recDesired, phase: _phase });
      if (_rec === rec) _rec = null;
      if (_recDesired && _phase !== "SPEAKING" && _phase !== "THINKING") {
        scheduleRestart(20);
      }
    };

    rec.start();
    voiceTimelineMark("sr_start", { phase: _phase, session: _sessionActive });
  } catch (err) {
    voiceTimelineMark("sr_start_fail", { error: err instanceof Error ? err.message : String(err) });
    scheduleRestart(300);
  }
}

let _micHeld = false;

/**
 * Hand the microphone to another recorder (Settings: voice samples, wake-word test) so the
 * assistant neither hears nor answers what is said there. Released → listening resumes as before.
 */
export function holdMicrophone(on: boolean): void {
  if (on === _micHeld) return;
  _micHeld = on;
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("ai-agent-mic-hold", { detail: { hold: on } }));
  if (on) {
    clearTimers();
    killRec("mic_hold");
    cancelSpeak("mic_hold");
    stopVoiceRing();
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

/** Start single mic owner in IDLE (wake) or keep session listening. */
export function startVoiceRuntime(opts?: { session?: boolean }) {
  _recDesired = true;
  _sessionActive = Boolean(opts?.session);
  setPhase(_sessionActive ? "LISTENING" : "IDLE", "start");
  ensureRecognition();
}

export function stopVoiceRuntime() {
  _sessionActive = false;
  _recDesired = false;
  clearTimers();
  killRec("stop");
  cancelSpeak("stop_runtime");
  setPhase("IDLE", "stop");
}

export function enterThinking() {
  setPhase("THINKING");
  // Keep SR alive but ignore results while thinking? Safer to pause to avoid self-noise
  pauseRecognition("thinking");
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
  setPhase("IDLE");
  ensureRecognition();
}

export function getLastSpokenText(): string {
  return _lastSpoken;
}

export function isSpeakingNow(): boolean {
  return _isSpeaking;
}

/** Warm application connectivity & wake-greeting audio cache (distinguished from model inference warm check). */
export async function warmVoiceServices(opts?: { wakeGreeting?: string }): Promise<{
  agent: boolean;
  tts: boolean;
  wakeGreeting: boolean;
  appWarmOnly: boolean;
}> {
  voiceTimelineMark("warmup_start");
  const out = { agent: false, tts: false, wakeGreeting: false, appWarmOnly: true };
  try {
    const h = await fetch(`${BASE}/healthz`, { credentials: "include" });
    out.agent = h.ok;
  } catch { /* ignore */ }
  try {
    const r = await fetch(`${BASE}/api/agent/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ text: "Ready", language: "en" }),
    });
    const data = await r.json().catch(() => ({} as any));
    if (data?.provider === "browser") {
      setPreferBrowserTts(true);
      out.tts = typeof window !== "undefined" && Boolean(window.speechSynthesis);
    } else {
      out.tts = r.ok && (Boolean(data?.audio) || data?.silent === true);
    }
    if (!r.ok && (data?.reason === "circuit_open" || r.status === 502 || r.status === 503)) {
      markTtsDegraded(true);
    }
  } catch { /* ignore */ }
  try {
    out.wakeGreeting = await prepareWakeGreeting(opts?.wakeGreeting || _wakeGreetingPhrase);
  } catch { /* ignore */ }
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3000);
    await fetch(`${BASE}/api/agent/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        messages: [{ role: "user", content: "ping" }],
        warm: true,
      }),
      signal: ctrl.signal,
    }).catch(() => null);
    clearTimeout(t);
  } catch { /* ignore */ }
  voiceTimelineMark("warmup_done", out);
  return out;
}

/** Visibility / focus: re-check unlock. */
export function attachVoiceVisibilityHandlers() {
  if (typeof document === "undefined") return () => {};
  const onVis = () => {
    if (document.visibilityState === "visible" && _audioCtx?.state === "suspended") {
      void unlockVoiceAudio("visibility");
    }
  };
  const onFocus = () => {
    if (_audioCtx?.state === "suspended") void unlockVoiceAudio("focus");
  };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("focus", onFocus);
  return () => {
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("focus", onFocus);
  };
}
