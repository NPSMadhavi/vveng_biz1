# AI Benchmark Report — agent-tools

- **Generated**: 2026-12-16T14:15:05.904Z
- **Configured Model**: `gpt-oss:20b`
- **STT Engine**: `fast-whisper`
- **Context (`num_ctx`)**: 32768
- **Thinking Mode**: false
- **Concurrency**: 2
- **Agent Engine Reachable**: false

| Scenario | Samples (OK/Total) | Timeouts | Min ms | Median ms | P90 ms | P95 ms | Max ms | Tok/s | Tools |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| tools_single_step_selection | 10/10 | 0 | 2964.34 | 3718.08 | 5379.7 | 5379.7 | 5811.39 | 45.88 | 8 |
| tools_multi_turn_follow_up | 6/6 | 0 | 2251.5 | 2387.29 | 3168.65 | 3168.65 | 3637.55 | 19.59 | 6 |

## Accuracy Summary

```json
{
  "singleStepSelectionRate": 0.6,
  "multiTurnToolEmissionRate": 1,
  "activeToolSchemaCount": 96
}
```