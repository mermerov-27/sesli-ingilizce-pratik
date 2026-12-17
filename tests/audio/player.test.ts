import { createPlayer } from '../../src/audio/player';

class FakeSource {
  onended: (() => void) | null = null;
  buffer: unknown = null;
  connect() {}
  start() {}
  stop() { this.onended?.(); }
}
const sources: FakeSource[] = [];
class FakeCtx {
  currentTime = 0; state = 'running'; destination = {};
  createBuffer(_c: number, len: number) { return { duration: len / 24000, getChannelData: () => new Float32Array(len) }; }
  createBufferSource() { const s = new FakeSource(); sources.push(s); return s; }
  resume() { return Promise.resolve(); }
  close() { return Promise.resolve(); }
}

beforeEach(() => { sources.length = 0; (globalThis as unknown as { AudioContext: unknown }).AudioContext = FakeCtx; });

test('whenDrained resolves immediately when nothing is playing', async () => {
  await expect(createPlayer().whenDrained()).resolves.toBeUndefined();
});

test('whenDrained waits until the last scheduled buffer has ended', async () => {
  const p = createPlayer();
  p.play(new Int16Array(100).buffer);
  p.play(new Int16Array(100).buffer);
  let done = false;
  void p.whenDrained().then(() => { done = true; });
  sources[0].onended!();
  await Promise.resolve();
  expect(done).toBe(false);
  sources[1].onended!();
  await Promise.resolve(); await Promise.resolve();
  expect(done).toBe(true);
});

test('interrupt drains immediately', async () => {
  const p = createPlayer();
  p.play(new Int16Array(100).buffer);
  const d = p.whenDrained();
  p.interrupt();
  await expect(d).resolves.toBeUndefined();
});
