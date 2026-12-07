# Veda Voice Engine — Stress Test Report

**Date:** 2026-12-05  
**Scope:** Phases 1–12 (wake-up, barge-in, VAD, STT/TTS, state machine, ERP interrupt safety, metrics)  
**Build under test:** `ai-agent-voice-engine.ts`, `ai-agent-voice.ts`, `agent-panel.tsx`

## Evidence classes

| Class | Meaning |
|---|---|
| **UNIT** | Deterministic Node tests (mocked RMS / turn IDs) |
| **CODE AUDIT** | Static inspection of implementation |
| **LIVE DEV** | `npm run dev` process observed; not a full mic harness |
| **REAL MIC** | Requires human + browser + microphone — **not executed in this automated run** |

> Do not treat UNIT as proof of real microphone / TTS latency.

---

## Fixes applied during this audit

| Issue | Root cause | Fix | Regression |
|---|---|---|---|
| Barge-in aborted whole chat with unclear ERP semantics | `onInterrupt` called `abort()` + `cancelSpeech()` without generation guard | Invalidate `ResponseGenerationGuard`, stop speaker/TTS first; keep tool badges; document that client abort does **not** roll back committed DB writes | UNIT: generation + stale reject |
| Stale SSE text/audio after interrupt | Stream chunks still pushed after barge-in | Ignore text/nav chunks when generation id is stale | UNIT: `isCurrent` |
| Duplicate rapid submit | No client debounce | `allowSubmit` window ~900ms | UNIT: dup block |
| Mic reuse not measurable | No reuse counter | `mic_reuse` metric + `getMicStats()` / `window.__vedaMicStats` | UNIT: stats reset |

---

## Phase results summary

| Phase | Focus | Result | Evidence |
|---|---|---|---|
| 1 | Mic / wake-up | **PARTIAL** | CODE AUDIT + UNIT mic stats; REAL MIC pending |
| 2 | Barge-in stress A–O | **PARTIAL** | CODE AUDIT + UNIT turn invalidation; REAL MIC pending |
| 3 | False interrupt / noise | **PARTIAL** | UNIT VAD thresholds; sensitivity sweep not on hardware |
| 4 | STT multilingual | **NOT RUN** | REAL MIC / gateway required |
| 5 | TTS | **PARTIAL** | CODE AUDIT cancel/turn id; REAL MIC pending |
| 6 | State machine | **PASS (unit)** | Expanded transitions tested |
| 7 | Natural conversation 10+ min | **NOT RUN** | REAL MIC required |
| 8 | ERP form interrupt | **PARTIAL** | CODE AUDIT safety; live BizOne form pending |
| 9 | Rapid concurrency | **PARTIAL** | UNIT dup/stale; REAL MIC pending |
| 10 | Performance metrics | **PARTIAL** | API present; measured times need browser |
| 11 | Automated tests | **PASS** | `ai-agent-voice-engine.test.ts` |
| 12 | This report | **DONE** | |

---

## Phase 1 — Microphone (audit + unit)

| # | Scenario | Expected | Actual | Status |
|---|---|---|---|---|
| 1 | First activation | Single `getUserMedia` | `acquireSharedMic` increments `acquireCount` | CODE AUDIT PASS |
| 2 | Subsequent | Reuse stream | `mic_reuse` metric on live tracks | CODE AUDIT PASS |
| 3 | Shared reuse | One MediaStream, refcount | Refcount + force release | CODE AUDIT PASS |
| 4–5 | After TTS / interrupt | Stream survives barge-in release if warm held | Intended via users≥1 | CODE AUDIT PASS |
| 6–8 | Network / tab | Recovery paths | Not exercised live | REAL MIC PENDING |
| 9 | Permission denial | Error surface | Catch in warm mic | CODE AUDIT PASS |
| 10–12 | Disconnect / rapid / long session | No leak / no forced re-enable | Not measured | REAL MIC PENDING |

**Verdict:** Architecture supports reuse; **REAL MIC** must confirm no leaked tracks and no re-enable prompts.

---

## Phase 2 — Barge-in (highest priority)

| ID | Scenario | Expected | Status |
|---|---|---|---|
| A–F | Mid / start / end / short / long interrupt | VAD cut → `cancelSpeech({bargeIn})` → capture | CODE AUDIT PASS; REAL MIC PENDING |
| G–I | Form ask / ERP read / error explain | Interruptible via `speakAndMaybeCapture` / guided | CODE AUDIT PASS |
| J | Rapid interrupts | Turn invalidate stacks | UNIT PASS |
| K–N | During LLM / STT / tool / DB save | TTS stops; **DB not falsely cancelled** | CODE AUDIT PARTIAL (fix applied) |
| O | Other language interrupt | Uses `getSpeechLang()` prefs | CODE AUDIT; REAL MIC PENDING |

**Latency target:** audio stop &lt; 250 ms after reliable VAD.  
**Measured in this run:** not available (no browser timing harness). Use:

```js
localStorage.vedaDebug = "1"
// after interrupts:
window.__vedaVoiceMetrics().filter(x => x.kind === "vad_onset" || x.kind === "barge_in_stop")
```

---

## Phase 3 — Noise / sensitivity

UNIT confirmed:
- Echo guard suppresses onset
- Sub-threshold RMS never fires
- Sensitivity 0.4–2.5 produces monotonic onset thresholds

**Recommended default for live tuning:** start at **1.0**, then:

| Symptom | Adjust |
|---|---|
| False cuts from noise/TTS | Lower sensitivity (e.g. 0.8 → 0.6) |
| Missed quiet speech | Raise (e.g. 1.2 → 1.5) |

Do **not** ship 2.5 as default without room testing.

---

## Phase 4–5 — STT / TTS

| Item | Status |
|---|---|
| AbortController on `/api/agent/transcribe` | CODE AUDIT PASS |
| TTS fetch abort + audio element clear | CODE AUDIT PASS |
| Turn id stale finally | UNIT PASS |
| en / te / ta / bn accuracy | REAL MIC NOT RUN |
| Overlapping audio after cancel | REAL MIC NOT RUN |

---

## Phase 6 — State machine

UNIT **PASS** for legal transitions and error→listening recovery.  
UI still uses parallel flags (`_isSpeakingTts`, `isSpeakingRef`, `convState`) — CODE AUDIT notes residual race risk under stress (PARTIAL vs ideal single machine).

---

## Phase 8 — ERP interrupt safety

| Rule | Status |
|---|---|
| Stop TTS ≠ cancel committed DB write | Documented + generation guard; tool badges retained |
| No duplicate client submit | `allowSubmit` |
| Form context on barge-in | Ambient `pendingFirst` / FormSession preserved by design |
| Live create/edit/save interrupt matrix | REAL MIC + BizOne NOT RUN |

---

## Phase 10 — Metrics API

Available in browser when panel loaded:

- `window.__vedaVoiceMetrics()`
- `window.__vedaMicStats()`

Collect: `mic_acquire`, `mic_reuse`, `vad_onset.ms`, `barge_in_stop.ms`, `stt_*`, `tts_*`.

---

## Phase 11 — Automated tests

```
node --import tsx artifacts/po-app/src/lib/__tests__/ai-agent-voice-engine.test.ts
→ ai-agent-voice-engine tests passed
```

Coverage added: VAD frames, sensitivity sweep, TTS invalidate, stale/dup guards, state recovery, metrics.

---

## Manual acceptance checklist (REAL MIC)

1. Hands-free on → speak while Veda talks → audio stops; new intent handled once.  
2. Interrupt form question → answer/correction applied; no second ghost TTS.  
3. Interrupt during save speech → check DB/UI for actual save; Veda must not say “cancelled” if saved.  
4. Sensitivity 0.6 / 1.0 / 1.5 in your room — log false vs missed cuts.  
5. Tab background 30s → return → listen still works.  
6. 10-minute conversation with topic change + correction.  
7. en + te/ta/bn short commands.  
8. Dump `__vedaVoiceMetrics()` and attach to bug reports.

---

## Overall verdict

| Layer | Verdict |
|---|---|
| Unit / guards | **PASS** |
| Architecture readiness for barge-in + mic reuse | **PASS (code)** |
| Real mic / multilingual / 10-min natural / ERP matrix | **NOT RUN → treat as OPEN** |
| Production claim “&lt;250 ms barge-in” | **UNVERIFIED** until browser metrics captured |

**Final objective status:** Engineering controls for natural interruption and stale-audio prevention are in place; **human browser acceptance remains required** before declaring the voice engine production-proven.
