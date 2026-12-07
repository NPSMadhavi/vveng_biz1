# Veda wake-word diagnosis (Part A)

**Date:** 2026-12-05  
**Status:** Instrumentation landed; root causes from **code evidence**. Live timelines still need one user repro to confirm audio-policy details.

## How to capture the two timelines

1. Open BizOne, open the browser console.
2. Run:
   ```js
   localStorage.setItem("vedaVoiceTimeline", "1")
   __vedaVoiceClearTimeline()
   ```
3. Reload the page. Do **not** click anything.
4. Say **“Veda”** once. Wait ~3s.
5. Run: `__vedaVoicePrintTimeline("wake1_after_load")`
6. Say **“Veda”** again.
7. Run: `__vedaVoicePrintTimeline("wake2")`
8. Paste both dumps here.

Look for: `wake_match` → `activate_veda` → `chime_*` → `wake_ack_tts_*` → `tts_gateway_play_reject` / `tts_browser_onstart`.

---

## Hypothesis results (code evidence)

| ID | Hypothesis | Verdict | Evidence |
|----|------------|---------|----------|
| **H1** | Autoplay lock blocks first audio | **LIKELY TRUE** (primary for silent first wake) | `playWakeChime()` creates a **new** `AudioContext` per wake; if `state === "suspended"`, `resume()` is fire-and-forget — first voice-only wake has **no prior user gesture**. Gateway TTS uses `audio.play()`; rejection path logs `NotAllowedError` and returns `false`. Browser `speechSynthesis` may still work, but gateway-first path can delay/fail silently until fallback. |
| **H2** | First wake result consumed / discarded | **PARTIAL TRUE** | Wake match → `sanitizeGuidedAnswer` strips “veda” → `followOn` often `undefined` → ambient starts with **spoken greeting** instead of LISTENING. Not “discarded”, but wake is spent on TTS ack. Echo filters can also drop short residues after greeting. |
| **H3** | Stuck `isSpeaking` / `inFlight` | **UNLIKELY as primary** | `speak()` has `finally` clearing `_isSpeakingTts`. Ambient `finally` clears `convActiveRef`. No evidence of permanent stick without abort mid-flight; would show as `flag_isSpeakingTts` never false in timeline. |
| **H4** | `cancel()` then immediate `speak()` swallows utterance | **POSSIBLE contributor** | `speakBrowser` always `speechSynthesis.cancel()` then `speak` after `deferMs` 20–80ms. Comment in code: Chrome drops if &lt;50ms after cancel while speaking. First cold call with empty voices + cancel race can miss `onstart`. |
| **H5** | Two recognizers competing | **TRUE (architecture)** | `useWakeWord` creates/aborts SR instances; ambient `listenForCommand` creates another; `claimSpeechMic` / `killSpeechMic` exclusive. On wake: stop wake SR → kill mic → start ambient. Restart races on `onend` are logged as `sr_wake_onend`. |
| **H6** | TTS gateway cold fail silent | **POSSIBLE** | `speakGateway` catch returns `false` with no UI. First call can hit timeout/4xx; then browser fallback. If both fail, wake ack is **silent**. Cooldown after 2 fails (45s). |
| **H7** | Agent request fails on first call | **NOT primary for bare wake** | Bare wake only runs greeting TTS, **no** `/api/agent/chat` until a command. Cold agent affects “Veda, how many…” one-shot, not silent greet. |

---

## Confirmed root cause(s) (before behavior fix)

1. **Wake acknowledgement uses spoken TTS** after the wake word, which (a) requires audio unlock / gateway / speechSynthesis success, and (b) burns the first turn on “Hi, I'm here” instead of LISTENING — matching “must say Veda twice” when first ack is silent or user expects a response only on the second wake.
2. **No durable AudioContext unlock** on first gesture; chime + gateway `Audio.play()` are gesture-sensitive → silent first wake when only voice activates Veda.
3. **Dual SpeechRecognition ownership** (wake loop vs command loop) with kill/restart — fragile half-duplex, secondary contributor.

---

## Planned Part A fix (not applied until you confirm timelines, unless you say proceed)

Per your spec:
- Chime + visual wake ack (no spoken greeting TTS).
- Shared unlocked AudioContext / “Tap to enable voice”.
- Single mic state machine; pass follow-on after wake in one utterance.
- Singleton TTS with try/finally + watchdog; no cancel-immediately-before-speak.
- Warm `/health` + agent/TTS on panel open.
- Keep half-duplex echo guard (~600ms after audio end).

---

## Part B

Deferred until Part A fix lands. Will generate `docs/veda-coverage.md` from `App.tsx` + `ai-agent-nav.ts` / sidebar.
