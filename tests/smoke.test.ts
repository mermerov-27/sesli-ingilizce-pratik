import { LESSON_MAX_MS } from '../src/config';

test('lesson max is 15 minutes', () => {
  expect(LESSON_MAX_MS).toBe(900000);
});
