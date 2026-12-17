export type MicErrorKind = 'denied' | 'not_found' | 'unknown';

export class MicError extends Error {
  constructor(public kind: MicErrorKind, message: string = kind) {
    super(message);
    this.name = 'MicError';
  }
}

export function floatTo16BitPCM(f: Float32Array): ArrayBuffer {
  const out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const s = Math.max(-1, Math.min(1, f[i]));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out.buffer;
}

function mapError(e: unknown): MicError {
  const name = e instanceof DOMException || e instanceof Error ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return new MicError('denied');
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return new MicError('not_found');
  return new MicError('unknown', String(e));
}

/** Mikrofonu açar; 16 kHz mono PCM16 parçalarını onChunk'a verir. */
export async function startMic(onChunk: (pcm16: ArrayBuffer) => void): Promise<{ stop(): void }> {
  if (!navigator.mediaDevices?.getUserMedia) throw new MicError('not_found');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (e) {
    throw mapError(e);
  }
  const ctx = new AudioContext({ sampleRate: 16000 });
  await ctx.audioWorklet.addModule(new URL('worklets/pcm-capture.js', document.baseURI).href);
  const src = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'pcm-capture');
  node.port.onmessage = (ev: MessageEvent<Float32Array>) => onChunk(floatTo16BitPCM(ev.data));
  src.connect(node);
  return {
    stop() {
      node.port.onmessage = null;
      src.disconnect();
      node.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
    },
  };
}
