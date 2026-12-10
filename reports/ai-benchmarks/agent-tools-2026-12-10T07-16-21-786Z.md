# AI Benchmark Report — agent-tools

- **Generated**: 2026-12-10T07:16:21.787Z
- **Configured Model**: `qwen3.8:27b`
- **STT Engine**: `fast-whisper`
- **Context (`num_ctx`)**: 32768
- **Thinking Mode**: false
- **Concurrency**: 2
- **Agent Engine Reachable**: false

| Scenario | Samples (OK/Total) | Timeouts | Min ms | Median ms | P90 ms | P95 ms | Max ms | Tok/s | Tools |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| tools_single_step_selection | 5/5 | 0 | 1674.95 | 2018.16 | 2052.99 | 2052.99 | 2664.46 | 18.45 | 5 |
| tools_multi_turn_follow_up | 5/5 | 0 | 1257.69 | 1349.79 | 1496.71 | 1496.71 | 1520.05 | 20.86 | 5 |

## Accuracy Summary

```json
{
  "singleStepSelectionRate": 1,
  "multiTurnToolEmissionRate": 1,
  "activeToolSchemaCount": 55
}
```