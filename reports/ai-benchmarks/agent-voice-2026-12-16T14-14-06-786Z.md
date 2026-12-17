# AI Benchmark Report — agent-voice

- **Generated**: 2026-12-16T14:14:06.786Z
- **Configured Model**: `gpt-oss:20b`
- **STT Engine**: `fast-whisper`
- **Context (`num_ctx`)**: 32768
- **Thinking Mode**: false
- **Concurrency**: 2
- **Agent Engine Reachable**: false

| Scenario | Samples (OK/Total) | Timeouts | Min ms | Median ms | P90 ms | P95 ms | Max ms | Tok/s | Tools |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| voice_tts_synthesize | 10/10 | 0 | 380.38 | 619.96 | 1042.87 | 1042.87 | 1707.96 | — | 0 |
| voice_stt_transcribe | 10/10 | 0 | 874.71 | 2156.09 | 7978.06 | 7978.06 | 14936.66 | — | 0 |
| voice_text_to_first_audio_prefetched | 10/10 | 0 | 235.02 | 503.8 | 1045.4 | 1045.4 | 4114.5 | — | 0 |

## Limitations

- Measured gateway STT (fast-whisper) and TTS (synthesize) directly; browser WebAudio playback events are measured live in agent-panel diagnostics.