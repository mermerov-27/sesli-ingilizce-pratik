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

export interface LevelProgress {
  level: Level; next: Level | null;
  lessonsDone: number; lessonsNeeded: number;
  /** Son 3 dersin genel ortalaması (1=A1 … 5=C1+). */
  recentAvg: number | null; target: number; minEach: number;
  /** Son 3 dersin beceri ortalamaları. */
  criteria: Scores | null;
  ready: boolean;
}

/** Bir sonraki seviyeye giden yol: ekranlarda gösterilir, kural checkLevelUp ile aynı. */
export function levelProgress(p: Profile, lessons: Lesson[]): LevelProgress | null {
  if (!p.level) return null;
  const cur = levelIndex(p.level);
  const ls = levelLessons(p, lessons);
  const last = ls.slice(-3).map((l) => l.evaluation!.scores);
  let criteria: Scores | null = null;
  if (last.length) {
    criteria = Object.fromEntries(CRITERIA.map((c) => [c, last.reduce((a, s) => a + s[c], 0) / last.length])) as Scores;
  }
  return {
    level: p.level, next: p.level === 'B2' ? null : LEVELS[cur],
    lessonsDone: ls.length, lessonsNeeded: MIN_LESSONS_AT_LEVEL,
    recentAvg: last.length ? last.reduce((a, s) => a + overall(s), 0) / last.length : null,
    target: cur + 0.75, minEach: cur + 0.5, criteria,
    ready: checkLevelUp(p, lessons) !== null,
  };
}
