import OpenAI, { toFile } from "openai";
import { Buffer } from "node:buffer";
import { spawn } from "child_process";
import { writeFile, unlink, readFile } from "fs/promises";
import { randomUUID } from "crypto";
import { tmpdir } from "os";
import { join } from "path";

function resolveApiKey() {
  return (
    process.env.AI_API_KEY ||
    process.env.VEDA_API_KEY ||
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY ||
    process.env.OPENAI_API_KEY ||
    ""
  ).trim();
}

function resolveBaseUrl() {
  const raw = (
    process.env.AI_API_URL ||
    process.env.VEDA_GATEWAY_URL ||
    process.env.AI_INTEGRATIONS_OPENAI_BASE_URL ||
    process.env.OPENAI_BASE_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  if (!raw) return "";
  return /\/v1$/i.test(raw) ? raw : `${raw}/v1`;
}

function resolveAudioChatModel(): string {
  const model = (process.env.AI_AUDIO_CHAT_MODEL || process.env.AI_MODEL || "").trim();
  if (!model) {
    throw new Error("AI_AUDIO_CHAT_MODEL (or AI_MODEL) is not configured.");
  }
  return model;
}

function resolveSttModel(): string {
  const model = (process.env.AI_STT_MODEL || process.env.VEDA_STT_ENGINE || "").trim();
  if (!model) {
    throw new Error("AI_STT_MODEL is not configured.");
  }
  return model;
}

function resolveVoice(explicitVoice?: string): string {
  const voice = (explicitVoice || process.env.AI_TTS_VOICE || "").trim();
  if (!voice) {
    throw new Error("AI_TTS_VOICE is not configured.");
  }
  return voice;
}

let _client: OpenAI | null = null;
let _boundKey = "";
let _boundBase = "";

function getClient(): OpenAI {
  const apiKey = resolveApiKey();
  const baseURL = resolveBaseUrl();
  if (!baseURL) {
    throw new Error("AI_API_URL (or OPENAI_BASE_URL) is not configured for audio client.");
  }
  if (!apiKey) {
    throw new Error("AI_API_KEY (or OPENAI_API_KEY) is not configured for audio client.");
  }
  if (!_client || _boundKey !== apiKey || _boundBase !== baseURL) {
    _client = new OpenAI({ apiKey, baseURL, defaultHeaders: { "X-API-Key": apiKey } });
    _boundKey = apiKey;
    _boundBase = baseURL;
  }
  return _client;
}

/** Lazy OpenAI client — reads env at call time so .env loaded after process start still works. */
export const openai = new Proxy({} as OpenAI, {
  get(_target, prop, receiver) {
    const client = getClient();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export type AudioFormat = "wav" | "mp3" | "webm" | "mp4" | "ogg" | "unknown";

/** Formats OpenAI Whisper / gpt-4o-mini-transcribe accept without conversion. */
export type TranscriptionFormat = "wav" | "mp3" | "webm" | "mp4" | "ogg" | "m4a";

/**
 * Detect audio format from buffer magic bytes.
 * Supports: WAV, MP3, WebM (Chrome/Firefox), MP4/M4A/MOV (Safari/iOS), OGG
 */
export function detectAudioFormat(buffer: Buffer): AudioFormat {
  if (buffer.length < 12) return "unknown";

  // WAV: RIFF....WAVE
  if (buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46) {
    return "wav";
  }
  // WebM: EBML header
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return "webm";
  }
  // MP3: ID3 tag or frame sync
  if (
    (buffer[0] === 0xff && (buffer[1] === 0xfb || buffer[1] === 0xfa || buffer[1] === 0xf3)) ||
    (buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33)
  ) {
    return "mp3";
  }
  // MP4/M4A/MOV: ....ftyp (Safari/iOS records in these containers)
  if (buffer[4] === 0x66 && buffer[5] === 0x74 && buffer[6] === 0x79 && buffer[7] === 0x70) {
    return "mp4";
  }
  // OGG: OggS
  if (buffer[0] === 0x4f && buffer[1] === 0x67 && buffer[2] === 0x67 && buffer[3] === 0x53) {
    return "ogg";
  }
  return "unknown";
}

/**
 * Convert any audio/video format to WAV using ffmpeg.
 */
export async function convertToWav(audioBuffer: Buffer): Promise<Buffer> {
  const inputPath = join(tmpdir(), `input-${randomUUID()}`);
  const outputPath = join(tmpdir(), `output-${randomUUID()}.wav`);

  try {
    await writeFile(inputPath, audioBuffer);

    await new Promise<void>((resolve, reject) => {
      const ffmpeg = spawn("ffmpeg", [
        "-i", inputPath,
        "-vn",
        "-f", "wav",
        "-ar", "16000",
        "-ac", "1",
        "-acodec", "pcm_s16le",
        "-y",
        outputPath,
      ]);

      ffmpeg.stderr.on("data", () => {});
      ffmpeg.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited with code ${code}`));
      });
      ffmpeg.on("error", (err) => {
        reject(
          new Error(
            `ffmpeg is not available (${err.message}). Install ffmpeg or send wav/mp3/webm audio.`,
          ),
        );
      });
    });

    return await readFile(outputPath);
  } finally {
    await unlink(inputPath).catch(() => {});
    await unlink(outputPath).catch(() => {});
  }
}

/**
 * Prefer formats OpenAI accepts natively (no ffmpeg). Chrome MediaRecorder → webm.
 * Only convert when format is unknown / unsupported.
 */
export async function ensureCompatibleFormat(
  audioBuffer: Buffer
): Promise<{ buffer: Buffer; format: TranscriptionFormat }> {
  const detected = detectAudioFormat(audioBuffer);
  if (detected === "wav") return { buffer: audioBuffer, format: "wav" };
  if (detected === "mp3") return { buffer: audioBuffer, format: "mp3" };
  if (detected === "webm") return { buffer: audioBuffer, format: "webm" };
  if (detected === "ogg") return { buffer: audioBuffer, format: "ogg" };
  if (detected === "mp4") return { buffer: audioBuffer, format: "mp4" };

  // Unknown container — try ffmpeg if present, else send as webm (common browser case).
  try {
    const wavBuffer = await convertToWav(audioBuffer);
    return { buffer: wavBuffer, format: "wav" };
  } catch {
    return { buffer: audioBuffer, format: "webm" };
  }
}

/** Voice Chat: audio-in, audio-out using gpt-audio. */
export async function voiceChat(
  audioBuffer: Buffer,
  voice?: string,
  inputFormat: "wav" | "mp3" = "wav",
  outputFormat: "wav" | "mp3" = "mp3"
): Promise<{ transcript: string; audioResponse: Buffer }> {
  const audioBase64 = audioBuffer.toString("base64");
  const response = await openai.chat.completions.create({
    model: resolveAudioChatModel(),
    modalities: ["text", "audio"],
    audio: { voice: resolveVoice(voice) as any, format: outputFormat },
    messages: [{
      role: "user",
      content: [
        { type: "input_audio", input_audio: { data: audioBase64, format: inputFormat } },
      ],
    }],
  });
  const message = response.choices[0]?.message as any;
  const transcript = message?.audio?.transcript || message?.content || "";
  const audioData = message?.audio?.data ?? "";
  return {
    transcript,
    audioResponse: Buffer.from(audioData, "base64"),
  };
}

/** Streaming Voice Chat for real-time audio responses. */
export async function voiceChatStream(
  audioBuffer: Buffer,
  voice?: string,
  inputFormat: "wav" | "mp3" = "wav"
): Promise<AsyncIterable<{ type: "transcript" | "audio"; data: string }>> {
  const audioBase64 = audioBuffer.toString("base64");
  const stream = await openai.chat.completions.create({
    model: resolveAudioChatModel(),
    modalities: ["text", "audio"],
    audio: { voice: resolveVoice(voice) as any, format: "pcm16" },
    messages: [{
      role: "user",
      content: [
        { type: "input_audio", input_audio: { data: audioBase64, format: inputFormat } },
      ],
    }],
    stream: true,
  });

  return (async function* () {
    for await (const chunk of stream) {
      const delta = chunk.choices?.[0]?.delta as any;
      if (!delta) continue;
      if (delta?.audio?.transcript) {
        yield { type: "transcript", data: delta.audio.transcript };
      }
      if (delta?.audio?.data) {
        yield { type: "audio", data: delta.audio.data };
      }
    }
  })();
}

/** Text-to-Speech using gpt-audio. */
export async function textToSpeech(
  text: string,
  voice?: string,
  format: "wav" | "mp3" | "flac" | "opus" | "pcm16" = "wav"
): Promise<Buffer> {
  const response = await openai.chat.completions.create({
    model: resolveAudioChatModel(),
    modalities: ["text", "audio"],
    audio: { voice: resolveVoice(voice) as any, format },
    messages: [
      { role: "system", content: "You are an assistant that performs text-to-speech." },
      { role: "user", content: `Repeat the following text verbatim: ${text}` },
    ],
  });
  const audioData = (response.choices[0]?.message as any)?.audio?.data ?? "";
  return Buffer.from(audioData, "base64");
}

/** Streaming Text-to-Speech. */
export async function textToSpeechStream(
  text: string,
  voice?: string
): Promise<AsyncIterable<string>> {
  const stream = await openai.chat.completions.create({
    model: resolveAudioChatModel(),
    modalities: ["text", "audio"],
    audio: { voice: resolveVoice(voice) as any, format: "pcm16" },
    messages: [
      { role: "system", content: "You are an assistant that performs text-to-speech." },
      { role: "user", content: `Repeat the following text verbatim: ${text}` },
    ],
    stream: true,
  });

  return (async function* () {
    for await (const chunk of stream) {
      const delta = chunk.choices?.[0]?.delta as any;
      if (!delta) continue;
      if (delta?.audio?.data) {
        yield delta.audio.data;
      }
    }
  })();
}

/** Speech-to-Text using configured AI_STT_MODEL. */
export async function speechToText(
  audioBuffer: Buffer,
  format: TranscriptionFormat = "wav"
): Promise<string> {
  const file = await toFile(audioBuffer, `audio.${format}`);
  const response = await openai.audio.transcriptions.create({
    file,
    model: resolveSttModel(),
  });
  return response.text;
}

/** Streaming Speech-to-Text. */
export async function speechToTextStream(
  audioBuffer: Buffer,
  format: TranscriptionFormat = "wav"
): Promise<AsyncIterable<string>> {
  const file = await toFile(audioBuffer, `audio.${format}`);
  const stream = await openai.audio.transcriptions.create({
    file,
    model: resolveSttModel(),
    stream: true,
  });

  return (async function* () {
    for await (const event of stream) {
      if (event.type === "transcript.text.delta") {
        yield event.delta;
      }
    }
  })();
}
