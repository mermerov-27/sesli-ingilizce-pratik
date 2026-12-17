import { TIME_ZONE } from '../config';
import type { Lesson, Level, Profile, Scores } from '../types';
import { CRITERIA, LEVELS } from '../types';

export const MIN_LESSONS_AT_LEVEL = 5;

export const levelIndex = (l: Level): number => LEVELS.indexOf(l) + 1;

export const overall = (s: Scores): number =>
  CRITERIA.reduce((sum, c) => sum + s[c], 0) / CRITERIA.length;

/** Seviye atlamaya giren dersler: sayılan, değerlendirilmiş, 'lesson' türü, mevcut seviyede. Eskiden yeniye. */
function levelLessons(p: Profile, lessons: Lesson[]): Lesson[] {
  return lessons
    .filter((l) => l.kind === 'lesson' && l.counted && l.evaluation
      && (!p.levelSince || l.startedAt >= p.levelSince))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

export function checkLevelUp(p: Profile, lessons: Lesson[]): Level | null {
  if (!p.level || p.level === 'B2') return null;
  const ls = levelLessons(p, lessons);
  if (ls.length < MIN_LESSONS_AT_LEVEL) return null;
  const last = ls.slice(-3).map((l) => overall(l.evaluation!.scores));
  const cur = levelIndex(p.level);
  const avg = last.reduce((a, b) => a + b, 0) / last.length;
  if (avg >= cur + 0.75 && last.every((v) => v >= cur + 0.5)) return LEVELS[cur];
  return null;
}

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
export const localDay = (d: Date): string => dayFmt.format(d);

function prevDay(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function streakDays(lessons: Lesson[], now: Date): number {
  const days = new Set(lessons.filter((l) => l.counted).map((l) => localDay(new Date(l.startedAt))));
  let day = localDay(now);
  if (!days.has(day)) day = prevDay(day);
  let n = 0;
  while (days.has(day)) { n++; day = prevDay(day); }
  return n;
}
