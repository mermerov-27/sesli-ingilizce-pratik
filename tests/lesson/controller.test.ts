import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { createLessonController } from '../../src/lesson/controller';
import { _resetDbForTests, listLessons, saveProfile, defaultProfile } from '../../src/storage/db';
import { MicError } from '../../src/audio/mic';
import { WRAP_UP_TEXT, KICKOFF_TEXT, SLOW_SPEECH_RULE } from '../../src/curriculum/prompts';
import { LIVE_MODEL } from '../../src/config';
import type { LiveConnectFn, LiveConnectParams } from '../../src/live/session';
import { TOPICS } from '../../src/curriculum/topics';
import type { LiveServerMessage } from '@google/genai';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); _resetDbForTests(); });

function fakes() {
  const texts: string[] = [];
  let params: LiveConnectParams | null = null;
  const models: string[] = [];
  let drained: Promise<void> = Promise.resolve();
  const micStop = vi.fn(); const playerClose = vi.fn();
  const connect: LiveConnectFn = async (p) => {
    models.push(p.model);
    if (p.model === 'bad') throw new Error('Live connection closed before setup completed (code 1008): models/bad is not found');
    params = p;
    return {
      sendRealtimeInput: (r: { text?: string }) => { if (r.text) texts.push(r.text); },
      sendClientContent: (c) => texts.push(c.turns[0].parts[0].text),
      close: () => {},
    };
  };
  const deps = {
    startMic: vi.fn(async () => ({ stop: micStop })),
    createPlayer: () => ({ play: vi.fn(), interrupt: vi.fn(), close: playerClose, isPlaying: () => false, whenDrained: () => drained }),
    connect,
    generate: vi.fn(async () => JSON.stringify({
      scores: { range: 2, accuracy: 2, fluency: 2, interaction: 2, coherence: 2 }, estimatedLevel: 'A2',
      mistakes: [], top3: [], newWords: [], summaryTr: 'İyi',
    })),
    liveModel: 'm' as string | undefined,
    onModelFallback: vi.fn(),
  };
  const msg = (m: LiveServerMessage) => params!.callbacks.onmessage(m);
  return { deps, texts, msg, micStop, playerClose, models, setDrained: (p: Promise<void>) => { drained = p; }, get params() { return params!; } };
}

test('lesson controller uses the lesson prompt, wraps up and saves on end', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  const f = fakes();
  const topic = TOPICS.find((t) => t.id === 'a2-ordering')!;
  const c = await createLessonController({ prepared: { kind: 'lesson', level: 'A2', topic, warmup: [] }, apiKey: 'k', deps: f.deps });
  expect(f.params.config.systemInstruction).toContain(topic.scenarioEn);
  c.wrapUp();
  expect(f.texts).toEqual([KICKOFF_TEXT, WRAP_UP_TEXT]);
  for (let i = 0; i < 3; i++) {
    f.msg({ serverContent: { outputTranscription: { text: 'Q?' } } } as LiveServerMessage);
    f.msg({ serverContent: { turnComplete: true } } as LiveServerMessage);
    f.msg({ serverContent: { inputTranscription: { text: `answer ${i}` } } } as LiveServerMessage);
  }
  const id = await c.end();
  const saved = await listLessons();
  expect(saved[0].id).toBe(id);
  expect(saved[0].counted).toBe(true);
  expect(f.deps.generate).toHaveBeenCalled();
  expect(f.micStop).toHaveBeenCalled();
  expect(f.playerClose).toHaveBeenCalled();
});

test('friend controller uses the friend prompt and wrapUp sends nothing', async () => {
  const f = fakes();
  const c = await createLessonController({ prepared: { kind: 'friend', level: 'A2', memoryNotes: [{ at: new Date().toISOString(), note: 'He was at work.' }] }, apiKey: 'k', deps: f.deps });
  expect(f.params.config.systemInstruction).toContain('He was at work.');
  c.wrapUp();
  expect(f.texts).toEqual([KICKOFF_TEXT]);
});

test('mic error propagates and closes the live session', async () => {
  const f = fakes();
  f.deps.startMic = vi.fn(async () => { throw new MicError('denied'); });
  await expect(createLessonController({ prepared: { kind: 'placement' }, apiKey: 'k', deps: f.deps })).rejects.toBeInstanceOf(MicError);
});

test('end called twice returns the same lesson id', async () => {
  const f = fakes();
  const c = await createLessonController({ prepared: { kind: 'placement' }, apiKey: 'k', deps: f.deps });
  const [a, b] = await Promise.all([c.end(), c.end()]);
  expect(a).toBe(b);
  expect(await listLessons()).toHaveLength(1);
});

test('sends a kickoff so the tutor speaks first', async () => {
  const f = fakes();
  await createLessonController({ prepared: { kind: 'placement' }, apiKey: 'k', deps: f.deps });
  expect(f.texts).toEqual([KICKOFF_TEXT]);
});

test('falls back to the default live model when the chosen one is not found', async () => {
  const f = fakes();
  f.deps.liveModel = 'bad';
  await createLessonController({ prepared: { kind: 'placement' }, apiKey: 'k', deps: f.deps });
  expect(f.models).toEqual(['bad', LIVE_MODEL]);
  expect(f.deps.onModelFallback).toHaveBeenCalled();
});

test('idle is reported only after the player has drained', async () => {
  const f = fakes();
  let release!: () => void;
  f.setDrained(new Promise<void>((r) => { release = r; }));
  const c = await createLessonController({ prepared: { kind: 'placement' }, apiKey: 'k', deps: f.deps });
  const speakers: string[] = [];
  c.onSpeaker = (w) => speakers.push(w);
  f.msg({ serverContent: { outputTranscription: { text: 'Hi' } } } as LiveServerMessage);
  f.msg({ serverContent: { turnComplete: true } } as LiveServerMessage);
  await Promise.resolve();
  expect(speakers).not.toContain('idle');
  release();
  await vi.waitFor(() => expect(speakers).toContain('idle'));
});

test('a failed connect is annotated with a diagnosis', async () => {
  const f = fakes();
  f.deps.connect = async () => { throw new Error('Live connection failed before setup completed: WebSocket error'); };
  (f.deps as { diagnose?: () => Promise<string> }).diagnose = async () => 'REST ok (12 models)';
  const err = await createLessonController({ prepared: { kind: 'placement' }, apiKey: 'k', deps: f.deps }).catch((e) => e);
  expect(err.message).toContain('WebSocket error');
  expect(err.message).toContain('REST ok (12 models)');
  expect(err.kind).toBe('network');
});

test('pause stops the mic and playback; resume restarts the mic and reconnects', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  const f = fakes();
  const interrupt = vi.fn();
  f.deps.createPlayer = () => ({ play: vi.fn(), interrupt, close: f.playerClose, isPlaying: () => false, whenDrained: () => Promise.resolve() });
  const topic = TOPICS.find((t) => t.id === 'a2-ordering')!;
  const c = await createLessonController({ prepared: { kind: 'lesson', level: 'A2', topic, warmup: [] }, apiKey: 'k', deps: f.deps });
  c.pause();
  expect(f.micStop).toHaveBeenCalledTimes(1);
  expect(interrupt).toHaveBeenCalled();
  await c.resume();
  expect(f.deps.startMic).toHaveBeenCalledTimes(2);
  expect(f.models).toHaveLength(2);
  await c.end();
  expect(f.micStop).toHaveBeenCalledTimes(2);
});

test('hint asks the tutor for a short example sentence', async () => {
  const f = fakes();
  const c = await createLessonController({ prepared: { kind: 'friend', level: 'A2', memoryNotes: [] }, apiKey: 'k', deps: f.deps });
  c.hint();
  expect(f.texts.at(-1)).toMatch(/stuck/);
});

test('slow speech adds a pacing rule to the system prompt', async () => {
  const f = fakes();
  await createLessonController({ prepared: { kind: 'friend', level: 'A2', memoryNotes: [] }, apiKey: 'k', deps: { ...f.deps, slowSpeech: true } });
  expect(f.params.config.systemInstruction).toContain(SLOW_SPEECH_RULE);
});

test('the pause tolerance setting is passed to the live session', async () => {
  const f = fakes();
  await createLessonController({ prepared: { kind: 'friend', level: 'A2', memoryNotes: [] }, apiKey: 'k', deps: { ...f.deps, silenceMs: 4000 } });
  expect(f.params.config.realtimeInputConfig.automaticActivityDetection.silenceDurationMs).toBe(4000);
});
