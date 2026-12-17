# AI Benchmark Report — agent-concurrency

- **Generated**: 2026-12-16T13:43:12.771Z
- **Configured Model**: `gpt-oss:20b`
- **STT Engine**: `fast-whisper`
- **Context (`num_ctx`)**: 32768
- **Thinking Mode**: false
- **Concurrency**: 2
- **Agent Engine Reachable**: false

| Scenario | Samples (OK/Total) | Timeouts | Min ms | Median ms | P90 ms | P95 ms | Max ms | Tok/s | Tools |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| concurrency_1 | 1/1 | 0 | 659.4 | 659.4 | 659.4 | 659.4 | 659.4 | 24.26 | 0 |
| concurrency_2 | 2/2 | 0 | 1238.54 | 1238.54 | 1238.54 | 1238.54 | 1251.65 | 12.85 | 0 |

## Accuracy Summary

```json
{
  "clientAbortPropagatedInMs": 144.42,
  "abortErrorObserved": true
}
```