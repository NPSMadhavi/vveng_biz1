# AI Benchmark Report — agent-all

- **Generated**: 2026-12-16T14:16:04.884Z
- **Configured Model**: `gpt-oss:20b`
- **STT Engine**: `fast-whisper`
- **Context (`num_ctx`)**: 32768
- **Thinking Mode**: false
- **Concurrency**: 2
- **Agent Engine Reachable**: false

| Scenario | Samples (OK/Total) | Timeouts | Min ms | Median ms | P90 ms | P95 ms | Max ms | Tok/s | Tools |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| gateway_simple_chat_think_false_ctx_32768 | 10/10 | 0 | 389.43 | 656.55 | 756.26 | 756.26 | 834.91 | 69.55 | 0 |
| gateway_completeness_think_false_ctx_32768 | 10/10 | 0 | 303.46 | 373 | 486.63 | 486.63 | 489.74 | 40.21 | 0 |
| voice_tts_synthesize | 10/10 | 0 | 380.38 | 619.96 | 1042.87 | 1042.87 | 1707.96 | — | 0 |
| voice_stt_transcribe | 10/10 | 0 | 874.71 | 2156.09 | 7978.06 | 7978.06 | 14936.66 | — | 0 |
| voice_text_to_first_audio_prefetched | 10/10 | 0 | 235.02 | 503.8 | 1045.4 | 1045.4 | 4114.5 | — | 0 |
| tools_single_step_selection | 10/10 | 0 | 2964.34 | 3718.08 | 5379.7 | 5379.7 | 5811.39 | 45.88 | 8 |
| tools_multi_turn_follow_up | 6/6 | 0 | 2251.5 | 2387.29 | 3168.65 | 3168.65 | 3637.55 | 19.59 | 6 |
| intelligence_and_accuracy | 8/8 | 0 | 1806.02 | 5658.97 | 11418.51 | 11418.51 | 13046.48 | 19.62 | 7 |
| concurrency_1 | 1/1 | 0 | 360.94 | 360.94 | 360.94 | 360.94 | 360.94 | 44.33 | 0 |
| concurrency_2 | 2/2 | 0 | 559.27 | 559.27 | 559.27 | 559.27 | 576.06 | 28.19 | 0 |

## Accuracy Summary

```json
{
  "passedCases": 4,
  "totalCases": 8
}
```