import { TOPICS, nextTopic, skipTopic, completeTopic } from '../../src/curriculum/topics';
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

test('nextTopic returns first topic of the level for a new profile', () => {
  expect(nextTopic(a2())).toBe(TOPICS.filter((t) => t.level === 'A2')[0]);
});

test('nextTopic skips skipped topics and wraps around', () => {
  const list = TOPICS.filter((t) => t.level === 'A2');
  const p = { ...a2(), topicIndex: { ...a2().topicIndex, A2: list.length - 1 }, skipped: [list[list.length - 1].id] };
  expect(nextTopic(p)).toBe(list[0]);
});

test('skipTopic marks it skipped so nextTopic moves on', () => {
  const list = TOPICS.filter((t) => t.level === 'A2');
  const p = skipTopic(a2(), list[0].id);
  expect(nextTopic(p)).toBe(list[1]);
});

test('completeTopic advances past the current topic', () => {
  const list = TOPICS.filter((t) => t.level === 'A2');
  expect(nextTopic(completeTopic(a2()))).toBe(list[1]);
});

test('nextTopic still returns a topic when all are skipped', () => {
  const list = TOPICS.filter((t) => t.level === 'A2');
  const p = { ...a2(), skipped: list.map((t) => t.id) };
  expect(list).toContain(nextTopic(p));
});
