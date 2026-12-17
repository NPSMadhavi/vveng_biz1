# AI Benchmark Report — agent-concurrency

- **Generated**: 2026-12-16T14:03:15.605Z
- **Configured Model**: `gpt-oss:20b`
- **STT Engine**: `fast-whisper`
- **Context (`num_ctx`)**: 32768
- **Thinking Mode**: false
- **Concurrency**: 2
- **Agent Engine Reachable**: false

| Scenario | Samples (OK/Total) | Timeouts | Min ms | Median ms | P90 ms | P95 ms | Max ms | Tok/s | Tools |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| concurrency_1 | 1/1 | 0 | 342.57 | 342.57 | 342.57 | 342.57 | 342.57 | 46.71 | 0 |
| concurrency_2 | 2/2 | 0 | 311.89 | 311.89 | 311.89 | 311.89 | 538.06 | 37.65 | 0 |

## Accuracy Summary

```json
{
  "clientAbortPropagatedInMs": 88.38,
  "abortErrorObserved": true
}
```