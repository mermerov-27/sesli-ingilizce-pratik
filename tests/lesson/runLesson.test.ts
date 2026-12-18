import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import {
  prepareLesson, prepareFriend, finishLesson, acceptLevelUp, declineLevelUp, overridePlacement, reevaluateLesson, chooseLevelUp,
} from '../../src/lesson/runLesson';
import {
  _resetDbForTests, getProfile, saveProfile, listLessons, listMistakes, putMistakes, addLesson, defaultProfile,
} from '../../src/storage/db';
import { TOPICS, nextTopic } from '../../src/curriculum/topics';
import { streakDays, checkLevelUp } from '../../src/curriculum/progress';
import type { Evaluation, TranscriptTurn } from '../../src/types';
import { makeLesson, makeMistake } from '../helpers/fixtures';

const now = new Date('2026-12-17T10:00:00.000Z');
const turns = (n: number): TranscriptTurn[] =>
  Array.from({ length: n }, (_, i) => [{ role: 'model', text: 'Q?', at: i } as TranscriptTurn, { role: 'user', text: `answer ${i}`, at: i } as TranscriptTurn]).flat();
const ev = (over: Partial<Evaluation> = {}): Evaluation => ({
  scores: { range: 2, accuracy: 2, fluency: 2, interaction: 2, coherence: 2 }, estimatedLevel: 'A2',
  mistakes: [{ said: 'I go yesterday', correct: 'I went yesterday', natural: 'I went yesterday', type: 'tense' }],
  top3: [0], newWords: [], summaryTr: 'İyi.', ...over,
});
const base = { startedAt: now.toISOString(), endedAt: now.toISOString(), warmup: [], now };

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); _resetDbForTests(); });

test('empty profile → prepareLesson returns placement', async () => {
  expect(await prepareLesson(now)).toEqual({ kind: 'placement' });
});

test('prepareLesson returns today topic and due warmup mistakes', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  await putMistakes([makeMistake({ dueAt: '2026-12-16T00:00:00.000Z' })]);
  const r = await prepareLesson(now);
  expect(r).toMatchObject({ kind: 'lesson', level: 'A2', topic: TOPICS.find((t) => t.level === 'A2') });
  expect(r.kind === 'lesson' && r.warmup).toHaveLength(1);
});

test('finishLesson with 2 user turns → not counted, evaluate not called, profile unchanged', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  const evaluate = vi.fn();
  const l = await finishLesson({ ...base, kind: 'lesson', level: 'A2', topic: TOPICS[9], transcript: turns(2), evaluate });
  expect(l.counted).toBe(false);
  expect(evaluate).not.toHaveBeenCalled();
  expect((await getProfile()).topicIndex.A2).toBe(0);
  expect(await listMistakes()).toHaveLength(0);
});

test('placement sets level from evaluation', async () => {
  await finishLesson({ ...base, kind: 'placement', level: null, transcript: turns(5), evaluate: async () => ev({ estimatedLevel: 'B1' }) });
  const p = await getProfile();
  expect(p.level).toBe('B1');
  expect(p.levelSince).toBe(now.toISOString());
});

test('lesson adds new mistakes due tomorrow and advances topic', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  const topic = TOPICS.find((t) => t.level === 'A2')!;
  const l = await finishLesson({ ...base, kind: 'lesson', level: 'A2', topic, transcript: turns(4), evaluate: async () => ev() });
  expect(l.counted).toBe(true);
  const ms = await listMistakes();
  expect(ms).toHaveLength(1);
  expect(ms[0].dueAt).toBe('2026-12-18T10:00:00.000Z');
  expect(nextTopic(await getProfile(), await listLessons()).id).toBe(TOPICS.filter((t) => t.level === 'A2')[1].id);
  expect(await listLessons()).toHaveLength(1);
});

test('warmup mistake repeated → reset to step 0, not repeated → step up', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  const repeated = makeMistake({ id: 'r', step: 2, said: 'I go yesterday', type: 'tense' });
  const fixed = makeMistake({ id: 'f', step: 1, said: 'She have a car', correct: 'She has a car', type: 'agreement' });
  await putMistakes([repeated, fixed]);
  await finishLesson({ ...base, kind: 'lesson', level: 'A2', topic: TOPICS[9], warmup: [repeated, fixed], transcript: turns(4), evaluate: async () => ev() });
  const ms = await listMistakes();
  expect(ms.find((m) => m.id === 'r')!.step).toBe(0);
  expect(ms.find((m) => m.id === 'f')!.step).toBe(2);
  expect(ms).toHaveLength(2); // aynı hata ikinci kez eklenmez
});

test('evaluation null → lesson saved without scores, level unchanged', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  const l = await finishLesson({ ...base, kind: 'lesson', level: 'A2', topic: TOPICS[9], transcript: turns(4), evaluate: async () => null });
  expect(l.evaluation).toBeNull();
  expect(l.counted).toBe(true);
  expect((await getProfile()).level).toBe('A2');
});

test('level-up is proposed after enough good lessons and can be accepted or declined', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2', levelSince: '2026-12-01T00:00:00.000Z' });
  for (let i = 0; i < 4; i++) {
    await addLesson(makeLesson({ id: `x${i}`, startedAt: `2026-12-1${i}T10:00:00.000Z`, evaluation: ev({ scores: { range: 3, accuracy: 3, fluency: 3, interaction: 3, coherence: 3 } }) }));
  }
  await finishLesson({ ...base, kind: 'lesson', level: 'A2', topic: TOPICS[9], transcript: turns(4), evaluate: async () => ev({ scores: { range: 3, accuracy: 3, fluency: 3, interaction: 3, coherence: 3 } }) });
  expect((await getProfile()).pendingLevelUp).toBe('B1');
  await declineLevelUp();
  expect((await getProfile()).pendingLevelUp).toBeNull();
  await saveProfile({ ...(await getProfile()), pendingLevelUp: 'B1' });
  await acceptLevelUp(now);
  const p = await getProfile();
  expect([p.level, p.pendingLevelUp, p.levelSince]).toEqual(['B1', null, now.toISOString()]);
});

test('overridePlacement rejects jumping two levels', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  await expect(overridePlacement('B2')).rejects.toThrow();
  await overridePlacement('B1');
  expect((await getProfile()).level).toBe('B1');
});

test('friend chat with 2 user turns adds mistakes and memory note, does not advance topic', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  const l = await finishLesson({ ...base, kind: 'friend', level: 'A2', transcript: turns(2), evaluate: async () => ev({ memoryNoteEn: 'He is at a restaurant.' }) });
  expect(l.counted).toBe(true);
  expect(l.evaluation?.memoryNoteEn).toBe('He is at a restaurant.');
  expect(await listMistakes()).toHaveLength(1);
  expect(nextTopic(await getProfile(), await listLessons()).id).toBe(TOPICS.filter((t) => t.level === 'A2')[0].id);
});

test('friend chat with 1 user turn is not counted', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  const evaluate = vi.fn();
  const l = await finishLesson({ ...base, kind: 'friend', level: 'A2', transcript: turns(1), evaluate });
  expect(l.counted).toBe(false);
  expect(evaluate).not.toHaveBeenCalled();
});

test('prepareFriend returns only last 3 days of notes, max 10, oldest first', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  const friend = (id: string, startedAt: string, note: string) =>
    makeLesson({ id, kind: 'friend', startedAt, evaluation: ev({ memoryNoteEn: note }) });
  await addLesson(friend('old', '2026-12-10T10:00:00.000Z', 'old note'));
  for (let i = 0; i < 12; i++) {
    await addLesson(friend(`n${i}`, new Date(now.getTime() - (12 - i) * 3_600_000).toISOString(), `note ${i}`));
  }
  await addLesson(makeLesson({ id: 'lesson', startedAt: '2026-12-17T09:00:00.000Z', evaluation: ev({ memoryNoteEn: 'lesson note' }) }));
  const r = await prepareFriend(now);
  expect(r.level).toBe('A2');
  expect(r.memoryNotes.map((n) => n.note)).toEqual(Array.from({ length: 10 }, (_, i) => `note ${i + 2}`));
});

test('friend chats are ignored by level-up but counted in streak', async () => {
  const p = { ...defaultProfile(), level: 'A2' as const };
  const friends = Array.from({ length: 6 }, (_, i) => makeLesson({ id: `f${i}`, kind: 'friend', startedAt: `2026-12-1${i + 2}T10:00:00.000Z`, evaluation: ev({ scores: { range: 4, accuracy: 4, fluency: 4, interaction: 4, coherence: 4 } }) }));
  expect(checkLevelUp(p, friends)).toBeNull();
  expect(streakDays(friends, now)).toBe(6);
});

test('the transcript is saved before evaluation finishes', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  void finishLesson({ ...base, kind: 'lesson', level: 'A2', topic: TOPICS[9], transcript: turns(4), evaluate: () => new Promise(() => {}) });
  await vi.waitFor(async () => expect(await listLessons()).toHaveLength(1));
  expect((await listLessons())[0].transcript).toHaveLength(8);
});

test('prepareLesson can force a new placement even when a level is set', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  expect((await prepareLesson(new Date(), { placement: true })).kind).toBe('placement');
  expect((await prepareLesson(new Date())).kind).toBe('lesson');
});

test('a mistake already in the bank (not yet learned) is not added again', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  const topic = TOPICS.find((t) => t.level === 'A2')!;
  await finishLesson({ ...base, kind: 'lesson', level: 'A2', topic, transcript: turns(4), evaluate: async () => ev() });
  await finishLesson({ ...base, kind: 'lesson', level: 'A2', topic, transcript: turns(4), evaluate: async () => ev() });
  await finishLesson({ ...base, kind: 'friend', level: 'A2', transcript: turns(4), evaluate: async () => ev() });
  expect(await listMistakes()).toHaveLength(1);
});

test('reevaluateLesson fills in a failed placement evaluation and sets the level', async () => {
  const l = await finishLesson({ ...base, kind: 'placement', level: null, transcript: turns(4), evaluate: async () => null });
  expect((await getProfile()).level).toBeNull();
  const again = await reevaluateLesson(l.id, async () => ev({ estimatedLevel: 'B1' }), now);
  expect(again.evaluation?.estimatedLevel).toBe('B1');
  expect((await getProfile()).level).toBe('B1');
  expect((await listLessons())[0].evaluation).not.toBeNull();
  expect(await listMistakes()).toHaveLength(1);
});

test('reevaluateLesson does not advance the topic again and keeps the error when it fails', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  const topic = TOPICS.find((t) => t.level === 'A2')!;
  const l = await finishLesson({ ...base, kind: 'lesson', level: 'A2', topic, transcript: turns(4), evaluate: async () => null });
  expect(nextTopic(await getProfile(), await listLessons()).id).toBe(TOPICS.filter((t) => t.level === 'A2')[1].id);
  const failed = await reevaluateLesson(l.id, async () => null, now);
  expect(failed.evaluation).toBeNull();
  const ok = await reevaluateLesson(l.id, async () => ev(), now);
  expect(ok.evaluation).not.toBeNull();
  expect(nextTopic(await getProfile(), await listLessons()).id).toBe(TOPICS.filter((t) => t.level === 'A2')[1].id);
});

test('a lesson on a skipped topic clears its "skipped" mark', async () => {
  const topic = TOPICS.find((t) => t.level === 'A2')!;
  await saveProfile({ ...defaultProfile(), level: 'A2', skipped: [topic.id] });
  await finishLesson({ ...base, kind: 'lesson', level: 'A2', topic, transcript: turns(4), evaluate: async () => ev() });
  expect((await getProfile()).skipped).not.toContain(topic.id);
});

test('prepareLesson passes recent lesson openings and an opener idea', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A2' });
  await addLesson(makeLesson({ id: 'o1', kind: 'lesson', startedAt: '2026-12-10T10:00:00.000Z',
    transcript: [{ role: 'model', text: 'What are your plans for the weekend?', at: 0 }, { role: 'user', text: 'x', at: 1 }] }));
  await addLesson(makeLesson({ id: 'o2', kind: 'friend', startedAt: '2026-12-11T10:00:00.000Z',
    transcript: [{ role: 'model', text: 'Hey! What are you up to?', at: 0 }] }));
  const r = await prepareLesson(now);
  if (r.kind !== 'lesson') throw new Error('expected lesson');
  expect(r.recentOpenings).toEqual(['What are your plans for the weekend?']);
  expect(r.openerIdea).toBeTruthy();
  expect((await prepareFriend(now)).recentOpenings).toEqual(['Hey! What are you up to?']);
});

test('chooseLevelUp moves to the next level only after enough lessons', async () => {
  await saveProfile({ ...defaultProfile(), level: 'A1', levelSince: '2026-12-01T00:00:00.000Z' });
  const mk = (i: number) => makeLesson({ id: `c${i}`, kind: 'lesson', startedAt: `2026-12-0${i + 2}T10:00:00.000Z`,
    evaluation: ev({ scores: { range: 1.4, accuracy: 1.4, fluency: 1.4, interaction: 1.4, coherence: 1.4 } }) });
  for (let i = 0; i < 4; i++) await addLesson(mk(i));
  await chooseLevelUp(now);
  expect((await getProfile()).level).toBe('A1');
  await addLesson(mk(4));
  await chooseLevelUp(now);
  expect((await getProfile()).level).toBe('A2');
  expect((await getProfile()).levelSince).toBe(now.toISOString());
});
