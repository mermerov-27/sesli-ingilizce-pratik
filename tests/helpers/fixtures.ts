import type { Lesson, Mistake } from '../../src/types';

export function makeLesson(over: Partial<Lesson> = {}): Lesson {
  return {
    id: over.id ?? 'l1', kind: 'lesson', level: 'A2', topicId: 'a2-intro',
    startedAt: '2026-12-17T10:00:00.000Z', endedAt: '2026-12-17T10:12:00.000Z',
    transcript: [{ role: 'user', text: 'Hello', at: 0 }], evaluation: null, counted: true,
    ...over,
  };
}

export function makeMistake(over: Partial<Mistake> = {}): Mistake {
  return {
    id: over.id ?? 'm1', said: 'I go yesterday', correct: 'I went yesterday',
    natural: 'I went there yesterday', type: 'tense', createdAt: '2026-12-17T10:00:00.000Z',
    step: 0, dueAt: '2026-12-18T10:00:00.000Z', ...over,
  };
}
