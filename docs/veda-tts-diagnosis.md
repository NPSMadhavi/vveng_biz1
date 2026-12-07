# TTS `/api/agent/speak` diagnosis

## Evidence captured (2026-12-05)

### BizOne log (local terminal) — failure at 11:11:48

```
[veda/speak] error: I didn't quite get that — could you say it again?
POST /api/agent/speak → statusCode 500
responseTime: 846
```

Note: `publicAiError()` **replaces** the real upstream body with the soft string above, so the stack of the Piper crash was not preserved in the HTTP response.

### Direct gateway calls (`VEDA_GATEWAY_URL` + BIZONE key)

| Payload | Upstream status | Latency | Result |
|---------|-----------------|---------|--------|
| `Hi, I am listening.` / en / en-US-female | **200** | 665ms | WAV 86KB |
| `You have SGD 120,045.00 outstanding.` | **200** | 1274ms | WAV OK |
| `text: "."` (warm-up probe) | **500** | **840ms** | JSON: `TTS synthesis failed: Piper failed: Traceback...` |
| `text: ""` | **422** | 333ms | `string_too_short` |
| `hi` / te | **200** | 794ms | WAV OK |
| `hi` / hi | **200** | 880ms | WAV OK |

Upstream URL: `POST {VEDA_GATEWAY_URL}/api/v1/tts/synthesize`  
Headers: `Content-Type: application/json`, `X-API-Key` + `Authorization: Bearer` (key redacted; length 64).

### Code path that sends `"."`

`artifacts/po-app/src/lib/ai-agent-voice-runtime.ts` → `warmVoiceServices()`:

```ts
body: JSON.stringify({ text: ".", voice: "en-US-female", language: "en" })
```

Latency of warm-up failure (~840ms) matches BizOne `responseTime: 846`.

### Ubuntu / nvidia-smi / concurrent video jobs

**Not available from this Windows workspace** (no SSH). H3 remains **inconclusive** until you paste `nvidia-smi` + TTS engine logs for the failure timestamps.

---

## Hypotheses

| ID | Verdict | Evidence |
|----|---------|----------|
| **H1** empty/bad text | **TRUE (primary for observed 500)** | `"."` → upstream Piper 500; `""` → 422 |
| **H2** language/voice routing | **FALSE for en failure** | en/te/hi valid phrases → 200 |
| **H3** GPU/VRAM / cold 503 | **INCONCLUSIVE** | No 503 reproduced in this probe; need server logs |
| **H4** rate limit / auth / timeout | **FALSE for probe** | Auth works; 200s under 2s; key accepted |
| **H5** backend mishandles non-audio | **PARTIAL TRUE** | On upstream error, `vedaSpeak` throws `publicAiError` (loses status/body); route always returns bare **500** |
| **H6** env misconfiguration | **FALSE** | `VEDA_GATEWAY_URL` + key work; models endpoint 200 |

## Confirmed root cause (before edit)

1. **Warm-up / invalid text `"."` crashes Piper on the gateway → HTTP 500**, which BizOne surfaces as `/api/agent/speak` 500 (~846ms).
2. **Error handling destroys diagnostics** (`publicAiError` in throw) and returns unstructured 500.
3. **Frontend failure counting / cooldown** after warm-up failures can skip gateway TTS; if browser TTS is also blocked → **silence after wake**.

503 was not reproduced here; treat as possible separate contention (H3) once server logs exist.

---

## Part 2 fix (BizOne)

Implemented in this repo:

- Normalize + reject punctuation-only (`"."`) before upstream call
- Structured `{ ok, code, message, retryable, requestId, fallback }` errors
- Engine chain: preferred (kokoro / indic-parler) → piper → browser `speechSynthesis`
- Circuit breaker after 3 consecutive failures (~30s)
- Warm-up text changed from `"."` → `"Ready."`
- Frontend degraded banner + never-silent browser fallback; mic flags reset in `speakText` finally
- Short-phrase audio cache; `/health/tts` engine readiness

**Ubuntu/GPU (not in this Windows workspace):** paste `nvidia-smi` + TTS logs for H3; recommend gateway preload/keep-alive and pausing video/Wan jobs while TTS is active.

---

## Gateway status passthrough (verified)

TTS via `POST /api/v1/tts/synthesize` returns **422** for `"."` / `"..."` (detail = list) and **200** for speakable text. Codes are **not** rewritten to 500 by the gateway for validation failures.

`GET /api/v1/tts/voices?only_available=true` still includes `available:false` Kokoro/Indic rows — BizOne filters `available === true` client-side. Available today: Piper only (`en/en_US-lessac-medium`, hi/te/ta/bn/zh Piper ids).

X-TTS-* response headers were empty in probes through the gateway (may be stripped); BizOne still reads/logs them when present.

### `/api/agent/speak` → 503 reasons (BizOne only)

| reason | cause |
|--------|--------|
| `circuit_open` | Breaker open / half-open probe failed |
| `timeout` | AbortError waiting on gateway |
| `network` | Fetch failed |

Never 503 for `bad_input` (400/422 → skip chunk or `{silent:true}`).
