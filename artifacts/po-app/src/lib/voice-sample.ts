export function encodeWavBase64(samples: Float32Array, sampleRate: number): string {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    pcm[i] = value < 0 ? value * 0x8000 : value * 0x7fff;
  }
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  new Int16Array(buffer, 44).set(pcm);
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function sampleRms(samples: Float32Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

export async function recordVoiceSample(
  seconds: number,
  onTick?: (elapsed: number, level: number) => void,
  minSeconds = 8,
): Promise<{
  samples: Float32Array;
  wavBase64: string;
  duration: number;
  rms: number;
}> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const ctx = new AudioContext({ sampleRate: 16000 });
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  const started = performance.now();
  const mute = ctx.createGain();
  mute.gain.value = 0;
  source.connect(processor);
  processor.connect(mute);
  mute.connect(ctx.destination);
  processor.onaudioprocess = (event) => {
    const data = event.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(data));
    onTick?.((performance.now() - started) / 1000, sampleRms(data));
  };
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  processor.disconnect();
  source.disconnect();
  stream.getTracks().forEach((track) => track.stop());
  await ctx.close();
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const samples = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    samples.set(chunk, offset);
    offset += chunk.length;
  }
  const duration = samples.length / 16000;
  const rms = sampleRms(samples);
  if (duration < minSeconds) throw new Error("Recording is too short.");
  if (rms < 0.008) throw new Error("Recording is silent. Speak closer to the microphone.");
  return { samples, wavBase64: encodeWavBase64(samples, 16000), duration, rms };
}

let ringChunks: Float32Array[] = [];
let ringSamples = 0;
let ringProcessor: ScriptProcessorNode | null = null;
let ringSource: MediaStreamAudioSourceNode | null = null;
let ringCtx: AudioContext | null = null;
let ringStream: MediaStream | null = null;
const RING_MAX = 16000 * 4;

/** Keep the last few seconds of microphone audio while voice listening is on. */
export function startVoiceRing(): void {
  if (ringProcessor || typeof navigator === "undefined" || !navigator.mediaDevices) return;
  void navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
    if (ringProcessor) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    ringStream = stream;
    ringCtx = new AudioContext({ sampleRate: 16000 });
    ringSource = ringCtx.createMediaStreamSource(stream);
    ringProcessor = ringCtx.createScriptProcessor(4096, 1, 1);
    ringProcessor.onaudioprocess = (event) => {
      const data = new Float32Array(event.inputBuffer.getChannelData(0));
      ringChunks.push(data);
      ringSamples += data.length;
      while (ringSamples > RING_MAX && ringChunks.length > 1) {
        ringSamples -= ringChunks[0].length;
        ringChunks.shift();
      }
    };
    const mute = ringCtx.createGain();
    mute.gain.value = 0;
    ringSource.connect(ringProcessor);
    ringProcessor.connect(mute);
    mute.connect(ringCtx.destination);
  }).catch(() => undefined);
}

export function stopVoiceRing(): void {
  try { ringProcessor?.disconnect(); } catch { /* ignore */ }
  try { ringSource?.disconnect(); } catch { /* ignore */ }
  ringStream?.getTracks().forEach((track) => track.stop());
  void ringCtx?.close();
  ringProcessor = null;
  ringSource = null;
  ringCtx = null;
  ringStream = null;
  ringChunks = [];
  ringSamples = 0;
}

export function recentWavBase64(seconds = 2.4): string | null {
  if (ringSamples < 16000 * 0.8) return null;
  const need = Math.min(ringSamples, Math.floor(16000 * seconds));
  const samples = new Float32Array(need);
  let filled = 0;
  for (let i = ringChunks.length - 1; i >= 0 && filled < need; i--) {
    const chunk = ringChunks[i];
    const take = Math.min(chunk.length, need - filled);
    samples.set(chunk.subarray(chunk.length - take), need - filled - take);
    filled += take;
  }
  if (sampleRms(samples) < 0.008) return null;
  return encodeWavBase64(samples, 16000);
}

export async function captureVerifyClip(): Promise<string | null> {
  try {
    const clip = await recordVoiceSample(1.8, undefined, 1.2);
    return clip.wavBase64;
  } catch {
    return null;
  }
}
