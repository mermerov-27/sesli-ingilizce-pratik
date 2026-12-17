import { startMic, MicError, floatTo16BitPCM } from '../../src/audio/mic';

function stubGetUserMedia(impl: () => Promise<MediaStream>) {
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(impl) } });
}

test('startMic maps NotAllowedError to MicError denied', async () => {
  stubGetUserMedia(() => Promise.reject(new DOMException('no', 'NotAllowedError')));
  await expect(startMic(() => {})).rejects.toMatchObject({ name: 'MicError', kind: 'denied' });
});

test('startMic maps NotFoundError to MicError not_found', async () => {
  stubGetUserMedia(() => Promise.reject(new DOMException('no', 'NotFoundError')));
  const err = await startMic(() => {}).catch((e) => e);
  expect(err).toBeInstanceOf(MicError);
  expect(err.kind).toBe('not_found');
});

test('startMic without mediaDevices → not_found', async () => {
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
  await expect(startMic(() => {})).rejects.toMatchObject({ kind: 'not_found' });
});

test('floatTo16BitPCM clamps and scales', () => {
  const out = new Int16Array(floatTo16BitPCM(new Float32Array([0, 1, -1, 2, -2, 0.5])));
  expect(Array.from(out)).toEqual([0, 32767, -32768, 32767, -32768, 16384]);
});
