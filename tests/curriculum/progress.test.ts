import { checkLevelUp, overall, levelIndex, streakDays, levelProgress } from '../../src/curriculum/progress';
import { defaultProfile } from '../../src/storage/db';
import type { Evaluation, Lesson, Scores } from '../../src/types';
import { makeLesson } from '../helpers/fixtures';

const s = (v: number): Scores => ({ range: v, accuracy: v, fluency: v, interaction: v, coherence: v });
const ev = (v: number): Evaluation => ({
  scores: s(v), estimatedLevel: 'A2', mistakes: [], top3: [], newWords: [], summaryTr: '',
});
const lessons = (vals: number[], kind: Lesson['kind'] = 'lesson'): Lesson[] =>
  vals.map((v, i) => makeLesson({
    id: `l${i}`, kind, evaluation: ev(v),
    startedAt: new Date(Date.UTC(2026, 11, 1 + i)).toISOString(),
  }));
const p = { ...defaultProfile(), level: 'A2' as const, levelSince: '2026-11-01T00:00:00.000Z' };

test('levelIndex and overall', () => {
  expect(levelIndex('A1')).toBe(1);
  expect(levelIndex('B2')).toBe(4);
  expect(overall({ range: 1, accuracy: 2, fluency: 3, interaction: 4, coherence: 5 })).toBe(3);
});

test('checkLevelUp A2 with last three overall 2.8, 2.7, 2.9 and 5 lessons → B1', () => {
  expect(checkLevelUp(p, lessons([2, 2, 2.8, 2.7, 2.9]))).toBe('B1');
});

test('checkLevelUp A2 with only 4 lessons → null', () => {
  expect(checkLevelUp(p, lessons([2, 2.8, 2.7, 2.9]))).toBeNull();
});

test('an extra weaker lesson does not take away readiness (best 3 lessons count)', () => {
  expect(checkLevelUp(p, lessons([3, 3, 3, 3.2, 2.4]))).toBe('B1');
  expect(checkLevelUp(p, lessons([2, 2, 2.8, 2.7, 2.9, 2.1]))).toBe('B1');
});

test('checkLevelUp needs the best 3 lessons to reach the target', () => {
  expect(checkLevelUp(p, lessons([2, 2, 2.8, 2.7, 2.4]))).toBeNull();
});

test('levelProgress score never drops after an extra lesson; canChoose after 5 lessons', () => {
  const five = lessons([2, 2.2, 2.4, 2.5, 2.6]);
  const a = levelProgress(p, five)!;
  const b = levelProgress(p, [...five, ...lessons([2.0]).map((l) => ({ ...l, id: 'z', startedAt: '2026-12-30T00:00:00.000Z' }))])!;
  expect(b.recentAvg).toBeCloseTo(a.recentAvg!);
  expect(a.ready).toBe(false);
  expect(a.canChoose).toBe(true);
  expect(levelProgress(p, lessons([2.9, 2.9, 2.9, 2.9]))!.canChoose).toBe(false);
});

test('checkLevelUp at B2 → null', () => {
  expect(checkLevelUp({ ...p, level: 'B2' }, lessons([5, 5, 5, 5, 5]))).toBeNull();
});

test('checkLevelUp ignores friend chats, unevaluated and uncounted lessons', () => {
  const ls = [
    ...lessons([2.8, 2.8, 2.8, 2.8]),
    ...lessons([1, 1, 1], 'friend').map((l, i) => ({ ...l, id: `f${i}`, startedAt: `2026-12-2${i}T00:00:00.000Z` })),
    { ...lessons([2.8])[0], id: 'x', evaluation: null, startedAt: '2026-12-25T00:00:00.000Z' },
  ];
  expect(checkLevelUp(p, ls)).toBeNull(); // yalnızca 4 geçerli ders
  expect(checkLevelUp(p, [...ls, { ...lessons([2.8])[0], id: 'y', startedAt: '2026-12-26T00:00:00.000Z' }])).toBe('B1');
});

test('checkLevelUp ignores lessons from before levelSince', () => {
  const late = { ...p, levelSince: '2026-12-04T00:00:00.000Z' };
  expect(checkLevelUp(late, lessons([2.8, 2.8, 2.8, 2.8, 2.8]))).toBeNull();
});

test('streakDays counts consecutive days and ignores uncounted lessons', () => {
  const now = new Date('2026-12-17T18:00:00.000Z');
  const at = (iso: string, counted = true, kind: Lesson['kind'] = 'lesson') =>
    makeLesson({ id: iso, startedAt: iso, counted, kind });
  expect(streakDays([at('2026-12-17T08:00:00.000Z'), at('2026-12-16T08:00:00.000Z', true, 'friend'), at('2026-12-15T08:00:00.000Z')], now)).toBe(3);
  expect(streakDays([at('2026-12-17T08:00:00.000Z'), at('2026-12-15T08:00:00.000Z')], now)).toBe(1);
  expect(streakDays([at('2026-12-16T08:00:00.000Z')], now)).toBe(1); // bugün yoksa dünden say
  expect(streakDays([at('2026-12-17T08:00:00.000Z', false)], now)).toBe(0);
  expect(streakDays([], now)).toBe(0);
});

test('streakDays uses Istanbul local days', () => {
  // 22:30Z 16 Aralık = 01:30 İstanbul 17 Aralık
  const now = new Date('2026-12-17T09:00:00.000Z');
  expect(streakDays([makeLesson({ startedAt: '2026-12-16T22:30:00.000Z' })], now)).toBe(1);
  expect(streakDays([
    makeLesson({ id: 'a', startedAt: '2026-12-16T22:30:00.000Z' }),
    makeLesson({ id: 'b', startedAt: '2026-12-16T20:00:00.000Z' }),
  ], now)).toBe(2);
});

describe('levelProgress', () => {
  test('counts lessons at this level, averages the last three and names the next level', () => {
    const lp = levelProgress(p, lessons([2, 2.5, 2.6, 2.9]))!;
    expect(lp.next).toBe('B1');
    expect(lp.lessonsDone).toBe(4);
    expect(lp.lessonsNeeded).toBe(5);
    expect(lp.recentAvg).toBeCloseTo((2.5 + 2.6 + 2.9) / 3);
    expect(lp.target).toBe(2.75);
    expect(lp.minEach).toBe(2.5);
    expect(lp.ready).toBe(false);
    expect(lp.criteria!.accuracy).toBeCloseTo((2.5 + 2.6 + 2.9) / 3);
  });

  test('ready matches checkLevelUp', () => {
    const ls = lessons([2, 2, 2.8, 2.7, 2.9]);
    expect(levelProgress(p, ls)!.ready).toBe(true);
  });

  test('with no lessons yet there is no average', () => {
    const lp = levelProgress(p, [])!;
    expect(lp.lessonsDone).toBe(0);
    expect(lp.recentAvg).toBeNull();
    expect(lp.criteria).toBeNull();
  });

  test('B2 has no next level; no level means no progress', () => {
    expect(levelProgress({ ...p, level: 'B2' }, [])!.next).toBeNull();
    expect(levelProgress(defaultProfile(), [])).toBeNull();
  });
});
