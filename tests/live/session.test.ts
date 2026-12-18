import { LiveSession, LiveError, classifyClose, type LiveConnectFn, type LiveConnectParams } from '../../src/live/session';
import { SILENCE_NUDGE_TEXT } from '../../src/curriculum/prompts';
import type { LiveServerMessage } from '@google/genai';

class FakeConn {
  sent: unknown[] = [];
  texts: string[] = [];
  closed = false;
  constructor(public params: LiveConnectParams) {}
  sendRealtimeInput(p: { text?: string }) { if (p.text) this.texts.push(p.text); else this.sent.push(p); }
  sendClientContent(p: { turns: { parts: { text: string }[] }[] }) { this.texts.push(`cc:${p.turns[0].parts[0].text}`); }
  close() { this.closed = true; this.params.callbacks.onclose?.({ code: 1000, reason: '' } as CloseEvent); }
  msg(m: LiveServerMessage) { this.params.callbacks.onmessage(m); }
  drop(code = 1006, reason = '') { this.params.callbacks.onclose?.({ code, reason } as CloseEvent); }
}

function setup(extra: Partial<ConstructorParameters<typeof LiveSession>[0]> = {}) {
  const conns: FakeConn[] = [];
  const connect: LiveConnectFn = async (params) => {
    const c = new FakeConn(params);
    conns.push(c);
    params.callbacks.onopen?.();
    return c;
  };
  const s = new LiveSession({ apiKey: 'k', systemPrompt: 'sys', connect, ...extra });
  return { s, conns };
}

const userSays = (text: string) => ({ serverContent: { inputTranscription: { text } } }) as LiveServerMessage;
const modelSays = (text: string) => ({ serverContent: { outputTranscription: { text } } }) as LiveServerMessage;
const turnDone = { serverContent: { turnComplete: true } } as LiveServerMessage;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('connect passes system prompt and enables transcription and resumption', async () => {
  const { s, conns } = setup();
  await s.start();
  const cfg = conns[0].params.config;
  expect(cfg.systemInstruction).toBe('sys');
  expect(cfg.inputAudioTranscription).toBeDefined();
  expect(cfg.outputAudioTranscription).toBeDefined();
  expect(cfg.sessionResumption).toBeDefined();
});

test('transcription events accumulate into user/model turns in order', async () => {
  const { s, conns } = setup();
  const turns: string[] = [];
  s.onTurn = (t) => turns.push(`${t.role}:${t.text}`);
  await s.start();
  const c = conns[0];
  c.msg(modelSays('Hi! ')); c.msg(modelSays('How are you?')); c.msg(turnDone);
  c.msg(userSays('I am ')); c.msg(userSays('fine.'));
  c.msg(modelSays('Great!')); c.msg(turnDone);
  const all = await s.end();
  expect(turns).toEqual(['model:Hi! How are you?', 'user:I am fine.', 'model:Great!']);
  expect(all.map((t) => t.role)).toEqual(['model', 'user', 'model']);
});

test('audio chunks are forwarded as 16 kHz pcm', async () => {
  const { s, conns } = setup();
  await s.start();
  s.sendAudio(new Int16Array([1, 2]).buffer);
  expect(conns[0].sent[0]).toMatchObject({ audio: { mimeType: 'audio/pcm;rate=16000' } });
});

test('model audio is emitted and interruption is reported', async () => {
  const { s, conns } = setup();
  const audio = vi.fn(); const interrupted = vi.fn();
  s.onAudio = audio; s.onInterrupted = interrupted;
  await s.start();
  conns[0].msg({ serverContent: { modelTurn: { parts: [{ inlineData: { data: btoa('ab'), mimeType: 'audio/pcm' } }] } } } as LiveServerMessage);
  conns[0].msg({ serverContent: { interrupted: true } } as LiveServerMessage);
  expect(audio).toHaveBeenCalledTimes(1);
  expect(interrupted).toHaveBeenCalled();
});

test('silence after model turn sends nudge after 8s, not before', async () => {
  const { s, conns } = setup();
  await s.start();
  conns[0].msg(modelSays('What do you do?')); conns[0].msg(turnDone);
  await vi.advanceTimersByTimeAsync(7900);
  expect(conns[0].texts).toEqual([]);
  await vi.advanceTimersByTimeAsync(200);
  expect(conns[0].texts).toEqual([SILENCE_NUDGE_TEXT]);
});

test('user speech cancels the silence nudge', async () => {
  const { s, conns } = setup();
  await s.start();
  conns[0].msg(modelSays('What do you do?')); conns[0].msg(turnDone);
  await vi.advanceTimersByTimeAsync(5000);
  conns[0].msg(userSays('I am'));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(conns[0].texts).toEqual([]);
});

test('at most 3 consecutive nudges', async () => {
  const { s, conns } = setup();
  await s.start();
  for (let i = 0; i < 5; i++) { conns[0].msg(modelSays('Hm?')); conns[0].msg(turnDone); await vi.advanceTimersByTimeAsync(8100); }
  expect(conns[0].texts).toHaveLength(3);
});

test('quota close event maps to onError quota and end() still returns turns so far', async () => {
  const { s, conns } = setup();
  const errors: string[] = [];
  s.onError = (e) => errors.push(e.kind);
  await s.start();
  conns[0].msg(modelSays('Hello')); conns[0].msg(turnDone); conns[0].msg(userSays('Hi there'));
  conns[0].drop(1011, 'You exceeded your current quota');
  expect(errors).toEqual(['quota']);
  expect((await s.end()).map((t) => t.text)).toEqual(['Hello', 'Hi there']);
});

test('invalid api key maps to auth', async () => {
  const { s, conns } = setup();
  const errors: string[] = [];
  s.onError = (e) => errors.push(e.kind);
  await s.start();
  conns[0].drop(1007, 'API key not valid. Please pass a valid API key.');
  expect(errors).toEqual(['auth']);
});

test('drop triggers one reconnect with resumption handle; second drop → onError network', async () => {
  const { s, conns } = setup();
  const errors: string[] = [];
  s.onError = (e) => errors.push(e.kind);
  await s.start();
  conns[0].msg({ sessionResumptionUpdate: { newHandle: 'h1', resumable: true } } as LiveServerMessage);
  conns[0].drop();
  await vi.runAllTimersAsync();
  expect(conns).toHaveLength(2);
  expect(conns[1].params.config.sessionResumption).toEqual({ handle: 'h1' });
  conns[1].drop();
  await vi.runAllTimersAsync();
  expect(conns).toHaveLength(2);
  expect(errors).toEqual(['network']);
});

test('end() closes without reporting an error', async () => {
  const { s, conns } = setup();
  const onError = vi.fn();
  s.onError = onError;
  await s.start();
  await s.end();
  expect(conns[0].closed).toBe(true);
  expect(onError).not.toHaveBeenCalled();
});

test('idle and the silence timer wait until playback has finished', async () => {
  let release!: () => void;
  const playing = new Promise<void>((r) => { release = r; });
  const { s, conns } = setup({ waitForPlayback: () => playing });
  const speakers: string[] = [];
  s.onSpeaker = (w) => speakers.push(w);
  await s.start();
  conns[0].msg(modelSays('A long answer')); conns[0].msg(turnDone);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(speakers).not.toContain('idle');
  expect(conns[0].texts).toEqual([]);
  release();
  await vi.advanceTimersByTimeAsync(0);
  expect(speakers).toContain('idle');
  await vi.advanceTimersByTimeAsync(8100);
  expect(conns[0].texts).toEqual([SILENCE_NUDGE_TEXT]);
});

test('sendText uses realtime text input', async () => {
  const { s, conns } = setup();
  await s.start();
  s.sendText('hello');
  expect(conns[0].texts).toEqual(['hello']);
});

test('model-not-found closes are classified as model errors', () => {
  expect(classifyClose(1008, 'models/gemini-x is not found for API version v1beta')).toBe('model');
  expect(classifyClose(1007, 'model does not support bidiGenerateContent')).toBe('model');
});

test('start() rejects with a model error when setup fails for the model', async () => {
  const s = new LiveSession({ apiKey: 'k', systemPrompt: 'sys', connect: async () => { throw new Error('Live connection closed before setup completed (code 1008): models/x is not found'); } });
  await expect(s.start()).rejects.toMatchObject({ kind: 'model' });
  expect(LiveError).toBeDefined();
});

test('network errors carry the close code and reason for diagnosis', async () => {
  const { s, conns } = setup();
  const msgs: string[] = [];
  s.onError = (e) => msgs.push(e.message);
  await s.start();
  conns[0].drop(1011, 'Internal error occurred.');
  expect(msgs[0]).toContain('1011');
  expect(msgs[0]).toContain('Internal error occurred.');
});

test('start() error includes the close code seen before setup', async () => {
  const s = new LiveSession({ apiKey: 'k', systemPrompt: 'sys', connect: async (p) => {
    p.callbacks.onclose?.({ code: 1008, reason: 'Policy violation' } as CloseEvent);
    throw new Error('Live connection failed before setup completed: WebSocket error');
  } });
  const err = await s.start().catch((e) => e);
  expect(err.message).toContain('code 1008: Policy violation');
});

describe('pause / resume', () => {
  test('pause closes the connection, drops audio and stops the silence nudge', async () => {
    const { s, conns } = setup();
    const errors = vi.fn(); s.onError = errors;
    await s.start();
    conns[0].msg(modelSays('Hi')); conns[0].msg(turnDone);
    await vi.advanceTimersByTimeAsync(0);
    s.pause();
    expect(conns[0].closed).toBe(true);
    s.sendAudio(new Int16Array([1]).buffer);
    expect(conns[0].sent).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(conns[0].texts).not.toContain(SILENCE_NUDGE_TEXT);
    expect(errors).not.toHaveBeenCalled();
    expect(s.isPaused).toBe(true);
  });

  test('resume reconnects with the last resumption handle and tells the tutor the learner is back', async () => {
    const { s, conns } = setup();
    await s.start();
    conns[0].msg({ sessionResumptionUpdate: { resumable: true, newHandle: 'H1' } } as LiveServerMessage);
    s.pause();
    await s.resume();
    expect(conns).toHaveLength(2);
    expect(conns[1].params.config.sessionResumption).toEqual({ handle: 'H1' });
    expect(conns[1].texts.some((t) => /back/i.test(t))).toBe(true);
    s.sendAudio(new Int16Array([1]).buffer);
    expect(conns[1].sent).toHaveLength(1);
    expect(s.isPaused).toBe(false);
  });

  test('if the handle is rejected, resume starts fresh and passes the recent conversation', async () => {
    const conns: FakeConn[] = [];
    let n = 0;
    const connect: LiveConnectFn = async (params) => {
      n++;
      if (n === 2) throw new Error('session not found');
      const c = new FakeConn(params); conns.push(c); return c;
    };
    const s = new LiveSession({ apiKey: 'k', systemPrompt: 'sys', connect });
    await s.start();
    conns[0].msg(modelSays('What did you eat?')); conns[0].msg(turnDone);
    conns[0].msg(userSays('I ate pasta'));
    conns[0].msg({ sessionResumptionUpdate: { resumable: true, newHandle: 'H1' } } as LiveServerMessage);
    s.pause();
    await s.resume();
    expect(conns).toHaveLength(2);
    expect(conns[1].params.config.sessionResumption).toEqual({});
    const ctx = conns[1].texts.join('\n');
    expect(ctx).toContain('I ate pasta');
    expect(ctx).toContain('What did you eat?');
    const t = await s.end();
    expect(t.map((x) => x.text)).toEqual(['What did you eat?', 'I ate pasta']);
  });

  test('end while paused returns the transcript without reconnecting', async () => {
    const { s, conns } = setup();
    await s.start();
    conns[0].msg(userSays('hello'));
    s.pause();
    const t = await s.end();
    expect(conns).toHaveLength(1);
    expect(t.map((x) => x.text)).toEqual(['hello']);
  });
});

test('turn-taking waits for a longer silence and is less eager to end the learner\'s turn', async () => {
  const { s, conns } = setup({ silenceMs: 4000 });
  await s.start();
  const vad = conns[0].params.config.realtimeInputConfig.automaticActivityDetection;
  expect(vad.silenceDurationMs).toBe(4000);
  expect(vad.endOfSpeechSensitivity).toBe('END_SENSITIVITY_LOW');
});
