import { dueMistakes, scheduleNew, reviewMistake } from '../../src/curriculum/srs';
import { makeMistake } from '../helpers/fixtures';

const now = new Date('2026-12-17T10:00:00.000Z');
const days = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();

test('scheduleNew sets step 0 due tomorrow', () => {
  const m = scheduleNew({ said: 'a', correct: 'b', natural: 'c', type: 'other' }, now);
  expect(m.step).toBe(0);
  expect(m.dueAt).toBe(days(1));
  expect(m.id).toBeTruthy();
});

test('reviewMistake correct moves 1→3→7→14 days then learned', () => {
  let m = makeMistake({ step: 0 });
  m = reviewMistake(m, true, now); expect([m.step, m.dueAt]).toEqual([1, days(3)]);
  m = reviewMistake(m, true, now); expect([m.step, m.dueAt]).toEqual([2, days(7)]);
  m = reviewMistake(m, true, now); expect([m.step, m.dueAt]).toEqual([3, days(14)]);
  m = reviewMistake(m, true, now); expect(m.step).toBe(4);
});

test('reviewMistake wrong resets to step 0 due tomorrow', () => {
  const m = reviewMistake(makeMistake({ step: 3 }), false, now);
  expect([m.step, m.dueAt]).toEqual([0, days(1)]);
});

test('dueMistakes returns at most 3 oldest due, excludes learned and future', () => {
  const ms = [
    makeMistake({ id: 'a', dueAt: days(-5) }),
    makeMistake({ id: 'b', dueAt: days(-1) }),
    makeMistake({ id: 'c', dueAt: days(-3) }),
    makeMistake({ id: 'd', dueAt: days(-2) }),
    makeMistake({ id: 'learned', dueAt: days(-9), step: 4 }),
    makeMistake({ id: 'future', dueAt: days(2) }),
  ];
  expect(dueMistakes(ms, now).map((m) => m.id)).toEqual(['a', 'c', 'd']);
});
