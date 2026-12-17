/** Gemini'den gelen 24 kHz PCM16 sesi sırayla çalar; interrupt ile hemen susar. */
export function createPlayer(sampleRate = 24000): {
  play(pcm16: ArrayBuffer): void; interrupt(): void; close(): void; isPlaying(): boolean;
  /** Sıradaki tüm ses bitince (veya hiç ses yoksa hemen) çözülür. */
  whenDrained(): Promise<void>;
} {
  const ctx = new AudioContext({ sampleRate });
  let nextAt = 0;
  const sources = new Set<AudioBufferSourceNode>();
  let waiters: (() => void)[] = [];
  const drained = () => {
    if (sources.size > 0) return;
    const w = waiters; waiters = [];
    w.forEach((f) => f());
  };
  return {
    play(pcm16) {
      const ints = new Int16Array(pcm16);
      if (ints.length === 0) return;
      const buf = ctx.createBuffer(1, ints.length, sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < ints.length; i++) ch[i] = ints[i] / 0x8000;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      nextAt = Math.max(nextAt, ctx.currentTime + 0.02);
      src.start(nextAt);
      nextAt += buf.duration;
      sources.add(src);
      src.onended = () => { sources.delete(src); drained(); };
      if (ctx.state === 'suspended') void ctx.resume();
    },
    interrupt() {
      sources.forEach((s) => { try { s.stop(); } catch { /* zaten durmuş */ } });
      sources.clear();
      nextAt = 0;
      drained();
    },
    close() {
      this.interrupt();
      void ctx.close();
    },
    isPlaying: () => sources.size > 0,
    whenDrained: () => (sources.size === 0 ? Promise.resolve() : new Promise<void>((r) => waiters.push(r))),
  };
}

export function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
