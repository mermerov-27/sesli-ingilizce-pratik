import { SRS_INTERVAL_DAYS } from '../config';
import type { EvaluatedMistake, Mistake } from '../types';

const DAY = 86_400_000;
export const LEARNED_STEP = SRS_INTERVAL_DAYS.length;
const addDays = (now: Date, d: number) => new Date(now.getTime() + d * DAY).toISOString();

const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export function scheduleNew(m: EvaluatedMistake, now: Date, sourceLessonId?: string): Mistake {
  return {
    ...m, id: newId(), createdAt: now.toISOString(), step: 0,
    dueAt: addDays(now, SRS_INTERVAL_DAYS[0]), sourceLessonId,
  };
}

export function reviewMistake(m: Mistake, correct: boolean, now: Date): Mistake {
  if (!correct) return { ...m, step: 0, dueAt: addDays(now, SRS_INTERVAL_DAYS[0]) };
  const step = Math.min(m.step + 1, LEARNED_STEP);
  return { ...m, step, dueAt: step < LEARNED_STEP ? addDays(now, SRS_INTERVAL_DAYS[step]) : m.dueAt };
}

export function dueMistakes(ms: Mistake[], now: Date, max = 3): Mistake[] {
  const t = now.toISOString();
  return ms
    .filter((m) => m.step < LEARNED_STEP && m.dueAt <= t)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
    .slice(0, max);
}
