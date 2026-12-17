# AI Benchmark Report — agent-concurrency

- **Generated**: 2026-12-16T14:16:04.857Z
- **Configured Model**: `gpt-oss:20b`
- **STT Engine**: `fast-whisper`
- **Context (`num_ctx`)**: 32768
- **Thinking Mode**: false
- **Concurrency**: 2
- **Agent Engine Reachable**: false

| Scenario | Samples (OK/Total) | Timeouts | Min ms | Median ms | P90 ms | P95 ms | Max ms | Tok/s | Tools |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| concurrency_1 | 1/1 | 0 | 360.94 | 360.94 | 360.94 | 360.94 | 360.94 | 44.33 | 0 |
| concurrency_2 | 2/2 | 0 | 559.27 | 559.27 | 559.27 | 559.27 | 576.06 | 28.19 | 0 |

## Accuracy Summary

```json
{
  "clientAbortPropagatedInMs": 94.98,
  "abortErrorObserved": true
}
```