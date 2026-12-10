# AI Benchmark Report — agent-latency

- **Generated**: 2026-12-10T07:41:57.664Z
- **Configured Model**: `qwen3.8:27b`
- **STT Engine**: `fast-whisper`
- **Context (`num_ctx`)**: 32768
- **Thinking Mode**: false
- **Concurrency**: 2
- **Agent Engine Reachable**: false

| Scenario | Samples (OK/Total) | Timeouts | Min ms | Median ms | P90 ms | P95 ms | Max ms | Tok/s | Tools |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| gateway_simple_chat_think_false_ctx_32768 | 10/10 | 0 | 398.16 | 423.91 | 1007.31 | 1007.31 | 1930.37 | 6.75 | 0 |
| gateway_completeness_think_false_ctx_32768 | 10/10 | 0 | 493.46 | 517.92 | 534.33 | 534.33 | 594.23 | 11.49 | 0 |

## Limitations

- AGENT_ENGINE_URL unreachable; benchmarked active VEDA_GATEWAY_URL execution path.
- BIZONE_BENCH_URL + VEDA_EVAL_COOKIE not set; skipped HTTP /api/agent/chat layer.
- Gateway /api/v1/chat does not return Ollama internal nanosecond fields (load_duration/eval_duration).