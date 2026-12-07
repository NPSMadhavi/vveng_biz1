# Part A verification (wake / mic / TTS)

## What changed

| File | Change |
|------|--------|
| `artifacts/po-app/src/lib/ai-agent-voice-runtime.ts` | **New** — single mic state machine (`IDLE→LISTENING→THINKING→SPEAKING`), shared AudioContext unlock, chime, singleton `speakText`, warm-up, visibility handlers |
| `artifacts/po-app/src/lib/ai-agent-voice-timeline.ts` | Timeline logger (unchanged API; still flagged) |
| `artifacts/po-app/src/components/agent-panel.tsx` | Wake ack = chime + “Listening…” (no spoken greeting); ambient uses runtime utterance queue (no second SR); `speak()` → `runtimeSpeakText`; unlock / getting-ready / mic-error UI |
| `docs/veda-wake-diagnosis.md` | Prior root-cause notes |

## Capture before/after timelines

```js
localStorage.setItem("vedaVoiceTimeline", "1")
__vedaVoiceClearTimeline()
// reload
// wake1: say "Veda" (no click) → __vedaVoicePrintTimeline("wake1")
// click panel once / Tap to enable voice if shown
// wake2..wake11: say "Veda" ten times → print each or dump once at end
```

### Expected after fix

**wake1 (no prior click)**  
- Must show either audible chime **or** visible **“Tap to enable voice”** / Listening highlight.  
- Must **not** speak “Hi, I'm here”.  
- Timeline should include `chime_start` and/or `tts_queued_need_unlock` / `audio_unlock` — never a silent dead end with no UI.

**After one click**  
- `audio_unlock` with `unlocked: true`  
- One wake → `wake_match` → `activate_veda` → `mic_phase` LISTENING → ready for command  
- Repeat 10× without double-wake

**One breath**  
- Transcript like `veda how many employees` → `wake_match` with `followOn`, ambient processes command same turn

**TTS killed**  
- `tts_gateway_fail` then browser fallback or `Voice unavailable` notice; mic returns to LISTENING; `flag_isSpeakingTts` false in finally

## Manual checklist

- [ ] First wake after reload: chime/visual or Tap to enable — never silence  
- [ ] After one click: single wake works 10×  
- [ ] “Veda, how many employees” one breath  
- [ ] Kill TTS: text notice, listening resumes, no stuck Speaking  
- [ ] Paste wake1 / wake2 timelines here for sign-off  

**Do not start Part B until you confirm Part A.**
