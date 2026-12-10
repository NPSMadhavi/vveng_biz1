# AI Benchmark Report — agent-concurrency

- **Generated**: 2026-12-10T04:42:17.658Z
- **Configured Model**: `qwen3.8:27b`
- **STT Engine**: `fast-whisper`
- **Context (`num_ctx`)**: 32768
- **Thinking Mode**: false
- **Concurrency**: 2
- **Agent Engine Reachable**: false

| Scenario | Samples (OK/Total) | Timeouts | Min ms | Median ms | P90 ms | P95 ms | Max ms | Tok/s | Tools |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| concurrency_1 | 1/1 | 0 | 6241.4 | 6241.4 | 6241.4 | 6241.4 | 6241.4 | 1.6 | 0 |
| concurrency_2 | 2/2 | 0 | 1499.08 | 1499.08 | 1499.08 | 1499.08 | 1807.57 | 6.96 | 0 |

## Accuracy Summary

```json
{
  "clientAbortPropagatedInMs": 86.34,
  "abortErrorObserved": true
}
```