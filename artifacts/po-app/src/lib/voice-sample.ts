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
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot record audio.");
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (err: any) {
    throw new Error(err?.name === "NotAllowedError"
      ? "Microphone permission is blocked. Allow the microphone for this site and try again."
      : "No microphone found. Connect a microphone and try again.");
  }
  // The device's own rate (forcing 16 kHz fails in some browsers); converted to 16 kHz below.
  const ctx = new AudioContext();
  const chunks: Float32Array[] = [];
  try {
    // Samples 2 and 3 start without a click: a new AudioContext then begins "suspended" and
    // records nothing unless resumed.
    if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    source.connect(processor);
    processor.connect(mute);
    mute.connect(ctx.destination);
    const started = performance.now();
    processor.onaudioprocess = (event) => {
      const data = event.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(data));
      onTick?.((performance.now() - started) / 1000, sampleRms(data));
    };
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    processor.onaudioprocess = null;
    processor.disconnect();
    source.disconnect();
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
  const rate = ctx.sampleRate;
  await ctx.close().catch(() => undefined);
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const raw = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    raw.set(chunk, offset);
    offset += chunk.length;
  }
  const samples = toRate16k(raw, rate);
  const duration = samples.length / 16000;
  const rms = sampleRms(samples);
  if (duration < minSeconds) {
    throw new Error(length === 0
      ? "The microphone sent no audio. Check that no other app is using it, then try again."
      : "Recording is too short.");
  }
  // Judge loudness on the speaking parts only: pauses in a 12 s sample pull the average down.
  if (speechLevel(samples) < 0.01) throw new Error("Recording is silent. Speak closer to the microphone.");
  return { samples, wavBase64: encodeWavBase64(samples, 16000), duration, rms };
}

/** Average-free resample to 16 kHz (box filter + linear pick: fine for speech). */
function toRate16k(x: Float32Array, rate: number): Float32Array {
  if (!rate || rate === 16000) return x;
  const ratio = rate / 16000;
  const n = Math.floor(x.length / ratio);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(x.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += x[j];
    out[i] = sum / (end - start);
  }
  return out;
}

/** RMS of the loudest 20% of 50 ms blocks — how loud the person spoke, ignoring pauses. */
function speechLevel(x: Float32Array): number {
  const block = 800;
  const levels: number[] = [];
  for (let i = 0; i + block <= x.length; i += block) levels.push(sampleRms(x.subarray(i, i + block)));
  if (!levels.length) return sampleRms(x);
  levels.sort((a, b) => b - a);
  const top = levels.slice(0, Math.max(1, Math.floor(levels.length * 0.2)));
  return top.reduce((a, b) => a + b, 0) / top.length;
}

let ringChunks: Float32Array[] = [];
let ringSamples = 0;
let ringProcessor: AudioNode | null = null;
let ringSource: MediaStreamAudioSourceNode | null = null;
let ringCtx: AudioContext | null = null;
let ringStream: MediaStream | null = null;
let ringRate = 16000;
let ringActive = false;
let ringPollTimer: ReturnType<typeof setInterval> | null = null;
const RING_SECONDS = 4;

function pushRingSamples(data: Float32Array): void {
  ringChunks.push(data);
  ringSamples += data.length;
  while (ringSamples > ringRate * RING_SECONDS && ringChunks.length > 1) {
    ringSamples -= ringChunks[0].length;
    ringChunks.shift();
  }
}

const WORKLET_CODE = `
class VedaRingProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = new Float32Array(2048);
    this._offset = 0;
  }
  process(inputs) {
    const ch = inputs && inputs[0] && inputs[0][0];
    if (!ch || !ch.length) return true;
    let idx = 0;
    while (idx < ch.length) {
      const take = Math.min(this._buf.length - this._offset, ch.length - idx);
      this._buf.set(ch.subarray(idx, idx + take), this._offset);
      this._offset += take;
      idx += take;
      if (this._offset >= this._buf.length) {
        this.port.postMessage(this._buf.slice());
        this._offset = 0;
      }
    }
    return true;
  }
}
registerProcessor("veda-ring-processor", VedaRingProcessor);
`;

/** Keep the last few seconds of microphone audio via AudioWorklet (with AnalyserNode fallback). */
export function startVoiceRing(): void {
  if (ringActive || typeof navigator === "undefined" || !navigator.mediaDevices) return;
  ringActive = true;
  void navigator.mediaDevices.getUserMedia({ audio: true }).then(async (stream) => {
    if (!ringActive) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    ringStream = stream;
    ringCtx = new AudioContext();
    ringRate = ringCtx.sampleRate || 16000;
    if (ringCtx.state === "suspended") void ringCtx.resume().catch(() => undefined);
    ringSource = ringCtx.createMediaStreamSource(stream);
    const mute = ringCtx.createGain();
    mute.gain.value = 0;

    if (typeof AudioWorkletNode !== "undefined" && ringCtx.audioWorklet) {
      try {
        const blobUrl = URL.createObjectURL(new Blob([WORKLET_CODE], { type: "application/javascript" }));
        try {
          await ringCtx.audioWorklet.addModule(blobUrl);
        } finally {
          URL.revokeObjectURL(blobUrl);
        }
        if (!ringActive || !ringCtx || !ringSource) return;
        const worklet = new AudioWorkletNode(ringCtx, "veda-ring-processor");
        worklet.port.onmessage = (event) => {
          if (event.data instanceof Float32Array) pushRingSamples(event.data);
        };
        ringProcessor = worklet;
        ringSource.connect(worklet);
        worklet.connect(mute);
        mute.connect(ringCtx.destination);
        return;
      } catch {
        // Fall through to AnalyserNode polling if CSP blocks blob: worklet module
      }
    }

    const analyser = ringCtx.createAnalyser();
    analyser.fftSize = 2048;
    const frame = new Float32Array(analyser.fftSize);
    ringProcessor = analyser;
    ringSource.connect(analyser);
    analyser.connect(mute);
    mute.connect(ringCtx.destination);
    ringPollTimer = setInterval(() => {
      if (!ringActive) return;
      analyser.getFloatTimeDomainData(frame);
      pushRingSamples(new Float32Array(frame));
    }, Math.round((analyser.fftSize / ringRate) * 1000));
  }).catch(() => {
    ringActive = false;
  });
}

export function stopVoiceRing(): void {
  ringActive = false;
  if (ringPollTimer) { clearInterval(ringPollTimer); ringPollTimer = null; }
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
  if (ringSamples < ringRate * 0.8) return null;
  const need = Math.min(ringSamples, Math.floor(ringRate * seconds));
  const samples = new Float32Array(need);
  let filled = 0;
  for (let i = ringChunks.length - 1; i >= 0 && filled < need; i--) {
    const chunk = ringChunks[i];
    const take = Math.min(chunk.length, need - filled);
    samples.set(chunk.subarray(chunk.length - take), need - filled - take);
    filled += take;
  }
  const clip = toRate16k(samples, ringRate);
  if (speechLevel(clip) < 0.01) return null;
  return encodeWavBase64(clip, 16000);
}

export async function captureVerifyClip(): Promise<string | null> {
  try {
    const clip = await recordVoiceSample(1.8, undefined, 1.2);
    return clip.wavBase64;
  } catch {
    return null;
  }
}
