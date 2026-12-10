# AI Benchmark Report — agent-all

- **Generated**: 2026-12-10T04:42:17.666Z
- **Configured Model**: `qwen3.8:27b`
- **STT Engine**: `fast-whisper`
- **Context (`num_ctx`)**: 32768
- **Thinking Mode**: false
- **Concurrency**: 2
- **Agent Engine Reachable**: false

| Scenario | Samples (OK/Total) | Timeouts | Min ms | Median ms | P90 ms | P95 ms | Max ms | Tok/s | Tools |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| gateway_simple_chat_think_false_ctx_32768 | 15/15 | 0 | 386 | 467.67 | 1531.45 | 17366.09 | 31128.48 | 1.31 | 0 |
| gateway_completeness_think_false_ctx_32768 | 15/15 | 0 | 464.45 | 474.89 | 551.23 | 551.5 | 551.76 | 11.98 | 0 |
| voice_tts_synthesize | 15/15 | 0 | 454.81 | 870.39 | 1511.81 | 1700.9 | 1725.37 | — | 0 |
| voice_stt_transcribe | 10/10 | 0 | 829 | 1503.7 | 2594.91 | 2594.91 | 6115.89 | — | 0 |
| tools_single_step_selection | 15/15 | 0 | 1309.41 | 1752.22 | 2403.41 | 2520.93 | 10624.55 | 15.09 | 14 |
| tools_multi_turn_follow_up | 6/6 | 0 | 1506.27 | 1576.47 | 1582.35 | 1582.35 | 1637.32 | 18.71 | 6 |
| intelligence_and_accuracy | 8/8 | 0 | 1409.94 | 1648.25 | 2046.54 | 2046.54 | 2415.06 | 19.98 | 4 |
| concurrency_1 | 1/1 | 0 | 6241.4 | 6241.4 | 6241.4 | 6241.4 | 6241.4 | 1.6 | 0 |
| concurrency_2 | 2/2 | 0 | 1499.08 | 1499.08 | 1499.08 | 1499.08 | 1807.57 | 6.96 | 0 |

## Accuracy Summary

```json
{
  "passedCases": 7,
  "totalCases": 8
}
```