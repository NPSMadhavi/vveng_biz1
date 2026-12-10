# AI Benchmark Report — agent-voice

- **Generated**: 2026-12-10T07:41:39.084Z
- **Configured Model**: `qwen3.8:27b`
- **STT Engine**: `fast-whisper`
- **Context (`num_ctx`)**: 32768
- **Thinking Mode**: false
- **Concurrency**: 2
- **Agent Engine Reachable**: false

| Scenario | Samples (OK/Total) | Timeouts | Min ms | Median ms | P90 ms | P95 ms | Max ms | Tok/s | Tools |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| voice_tts_synthesize | 15/15 | 0 | 502.89 | 968.81 | 1944.47 | 1988.92 | 2157.12 | — | 0 |
| voice_stt_transcribe | 10/10 | 0 | 765.12 | 964.5 | 1731.92 | 1731.92 | 2080.73 | — | 0 |
| voice_text_to_first_audio_prefetched | 10/10 | 0 | 634.72 | 1106.99 | 3038.54 | 3038.54 | 4640.13 | — | 0 |

## Limitations

- Measured gateway STT (fast-whisper) and TTS (synthesize) directly; browser WebAudio playback events are measured live in agent-panel diagnostics.