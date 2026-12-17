# AI Benchmark Report — agent-latency

- **Generated**: 2026-12-16T14:13:10.891Z
- **Configured Model**: `gpt-oss:20b`
- **STT Engine**: `fast-whisper`
- **Context (`num_ctx`)**: 32768
- **Thinking Mode**: false
- **Concurrency**: 2
- **Agent Engine Reachable**: true

| Scenario | Samples (OK/Total) | Timeouts | Min ms | Median ms | P90 ms | P95 ms | Max ms | Tok/s | Tools |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| gateway_simple_chat_think_false_ctx_32768 | 10/10 | 0 | 389.43 | 656.55 | 756.26 | 756.26 | 834.91 | 69.55 | 0 |
| gateway_completeness_think_false_ctx_32768 | 10/10 | 0 | 303.46 | 373 | 486.63 | 486.63 | 489.74 | 40.21 | 0 |

## Limitations

- BIZONE_BENCH_URL + VEDA_EVAL_COOKIE not set; skipped HTTP /api/agent/chat layer.
- Gateway /api/v1/chat does not return Ollama internal nanosecond fields (load_duration/eval_duration).