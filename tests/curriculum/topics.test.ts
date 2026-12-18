import { TOPICS, nextTopic, skipTopic, completeTopic, unskipTopic } from '../../src/curriculum/topics';
import { makeLesson } from '../helpers/fixtures';
import { defaultProfile } from '../../src/storage/db';
import type { Profile } from '../../src/types';

const a2 = (): Profile => ({ ...defaultProfile(), level: 'A2' });

test('every level has topics and ids are unique', () => {
  for (const l of ['A1', 'A2', 'B1', 'B2'] as const) {
    expect(TOPICS.filter((t) => t.level === l).length).toBeGreaterThan(0);
  }
  expect(new Set(TOPICS.map((t) => t.id)).size).toBe(TOPICS.length);
  expect(TOPICS.filter((t) => t.level === 'A1')).toHaveLength(9);
  expect(TOPICS.filter((t) => t.level === 'B1')).toHaveLength(6);
  expect(TOPICS.filter((t) => t.level === 'B2')).toHaveLength(5);
});

const A2 = TOPICS.filter((t) => t.level === 'A2');
const done = (ids: string[], startDay = 1) => ids.map((id, i) => makeLesson({
  id: `d${i}`, kind: 'lesson', topicId: id, startedAt: new Date(Date.UTC(2026, 11, startDay + i)).toISOString(),
}));

test('nextTopic returns first topic of the level for a new profile', () => {
  expect(nextTopic(a2())).toBe(A2[0]);
});

test('nextTopic goes to the first topic not done yet', () => {
  expect(nextTopic(a2(), done([A2[0].id, A2[1].id]))).toBe(A2[2]);
});

test('skipTopic moves on; skipped topics come back after the others are done', () => {
  const p = skipTopic(a2(), A2[0].id);
  expect(nextTopic(p)).toBe(A2[1]);
  const rest = A2.slice(1).map((t) => t.id);
  expect(nextTopic(p, done(rest))).toBe(A2[0]);
});

test('when every topic is done, the least recently practiced one comes next (no reset to the start)', () => {
  const ls = done([A2[3].id, A2[0].id, ...A2.filter((_, i) => i !== 0 && i !== 3).map((t) => t.id)]);
  expect(nextTopic(a2(), ls)).toBe(A2[3]);
});

test('uncounted lessons and other kinds do not mark a topic done', () => {
  const ls = [makeLesson({ id: 'u', kind: 'lesson', topicId: A2[0].id, counted: false })];
  expect(nextTopic(a2(), ls)).toBe(A2[0]);
});

test('completeTopic and unskipTopic clear the skipped mark', () => {
  const p = skipTopic(a2(), A2[0].id);
  expect(completeTopic(p, A2[0].id).skipped).toEqual([]);
  expect(unskipTopic(p, A2[0].id).skipped).toEqual([]);
});

test('nextTopic still returns a topic when all are skipped', () => {
  const p = { ...a2(), skipped: A2.map((t) => t.id) };
  expect(A2).toContain(nextTopic(p));
});
