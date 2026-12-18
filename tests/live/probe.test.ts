import { probeLiveModel, findWorkingLiveModel, LIVE_CANDIDATES } from '../../src/live/probe';

type Script = { open?: boolean; reply?: string; close?: { code: number; reason: string }; error?: boolean };

function fakeWs(scripts: Record<string, Script>) {
  const urls: string[] = [];
  const sent: string[] = [];
  class WS {
    onopen: (() => void) | null = null;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: ((e: { code: number; reason: string }) => void) | null = null;
    constructor(public url: string) {
      urls.push(url);
      setTimeout(() => {
        const any = Object.values(scripts)[0];
        if (any?.error && Object.keys(scripts).length === 1 && Object.keys(scripts)[0] === '*') { this.onerror?.(); this.onclose?.({ code: 1006, reason: '' }); return; }
        this.onopen?.();
      }, 0);
    }
    send(data: string) {
      sent.push(data);
      const model = JSON.parse(data).setup.model.replace('models/', '');
      const s = scripts[model] ?? { close: { code: 1008, reason: `models/${model} is not found` } };
      setTimeout(() => {
        if (s.reply) this.onmessage?.({ data: s.reply });
        if (s.close) this.onclose?.(s.close);
      }, 0);
    }
    close() { this.onclose?.({ code: 1000, reason: '' }); }
  }
  return { WS: WS as unknown as typeof WebSocket, urls, sent };
}

test('probe reports ok when setupComplete arrives', async () => {
  const f = fakeWs({ 'gemini-3.8-live': { reply: '{"setupComplete":{}}' } });
  const r = await probeLiveModel('KEY', 'gemini-3.8-live', f.WS, 2000);
  expect(r).toEqual({ model: 'gemini-3.8-live', ok: true, detail: 'setupComplete' });
  expect(f.urls[0]).toContain('BidiGenerateContent?key=KEY');
  expect(JSON.parse(f.sent[0]).setup.generationConfig.responseModalities).toEqual(['AUDIO']);
});

test('probe reports the close reason when the model is refused', async () => {
  const f = fakeWs({});
  const r = await probeLiveModel('KEY', 'nope', f.WS, 2000);
  expect(r.ok).toBe(false);
  expect(r.detail).toContain('1008');
});

test('probe reports a handshake error', async () => {
  const f = fakeWs({ '*': { error: true } });
  const r = await probeLiveModel('KEY', 'x', f.WS, 2000);
  expect(r).toMatchObject({ ok: false });
  expect(r.detail).toMatch(/handshake|1006/);
});

test('findWorkingLiveModel returns the first candidate that completes setup', async () => {
  const f = fakeWs({ 'gemini-live-1': { reply: '{"setupComplete":{}}' } });
  const res = await findWorkingLiveModel('KEY', f.WS, 2000);
  expect(res.model).toBe('gemini-live-1');
  expect(res.results.length).toBeGreaterThan(0);
  expect(LIVE_CANDIDATES[0]).toBe('gemini-3.8-live');
});

test('findWorkingLiveModel returns null and all results when nothing works', async () => {
  const f = fakeWs({});
  const res = await findWorkingLiveModel('KEY', f.WS, 2000);
  expect(res.model).toBeNull();
  expect(res.results).toHaveLength(LIVE_CANDIDATES.length);
});
