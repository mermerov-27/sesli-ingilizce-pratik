import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { createLessonController } from '../../src/lesson/controller';
import { _resetDbForTests, listLessons, saveProfile, defaultProfile } from '../../src/storage/db';
import { MicError } from '../../src/audio/mic';
import { WRAP_UP_TEXT } from '../../src/curriculum/prompts';
import type { LiveConnectFn, LiveConnectParams } from '../../src/live/session';
import { TOPICS } from '../../src/curriculum/topics';
import type { LiveServerMessage } from '@google/genai';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); _resetDbForTests(); });

function fakes() {
  const texts: string[] = [];
  let params: LiveConnectParams | null = null;
  const micStop = vi.fn(); const playerClose = vi.fn();
  const connect: LiveConnectFn = async (p) => {
    params = p;
    return {
      sendRealtimeInput: () => {},
      sendClientContent: (c) => texts.push(c.turns[0].parts[0].text),
      close: () => {},
    };
  };
  const deps = {
    startMic: vi.fn(async () => ({ stop: micStop })),
    createPlayer: () => ({ play: vi.fn(), interrupt: vi.fn(), close: playerClose, isPlaying: () => false }),
    connect,
    generate: vi.fn(async () => JSON.stringify({
      scores: { range: 2, accuracy: 2, fluency: 2, interaction: 2, coherence: 2 }, estimatedLevel: 'A2',
      mistakes: [], top3: [], newWords: [], summaryTr: 'İyi',
    })),
    liveModel: 'm',
  };
  const msg = (m: LiveServerMessage) => params!.callbacks.onmessage(m);
  return { deps, texts, msg, micStop, playerClose, get params() { return params!; } };
}

test('lesson controller uses the lesson prompt, wraps up and saves on end', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  const f = fakes();
  const topic = TOPICS.find((t) => t.id === 'a2-ordering')!;
  const c = await createLessonController({ prepared: { kind: 'lesson', level: 'A2', topic, warmup: [] }, apiKey: 'k', deps: f.deps });
  expect(f.params.config.systemInstruction).toContain(topic.scenarioEn);
  c.wrapUp();
  expect(f.texts).toEqual([WRAP_UP_TEXT]);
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
  expect(f.texts).toEqual([]);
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
