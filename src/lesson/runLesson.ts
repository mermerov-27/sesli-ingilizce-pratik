import { FRIEND_MEMORY_DAYS, FRIEND_MEMORY_MAX_NOTES, FRIEND_MIN_USER_TURNS, MIN_USER_TURNS } from '../config';
import { checkLevelUp, levelIndex, levelProgress } from '../curriculum/progress';
import { pickOpenerIdea } from '../curriculum/prompts';
import { dueMistakes, LEARNED_STEP, reviewMistake, scheduleNew } from '../curriculum/srs';
import { completeTopic, nextTopic } from '../curriculum/topics';
import {
  addLesson, getProfile, listLessons, listMistakes, putMistakes, saveProfile,
} from '../storage/db';
import type {
  Evaluation, EvaluatedMistake, Lesson, Level, Mistake, SessionKind, Topic, TranscriptTurn,
} from '../types';

export type PreparedLesson =
  | { kind: 'placement' }
  | { kind: 'lesson'; level: Level; topic: Topic; warmup: Mistake[]; recentOpenings?: string[]; openerIdea?: string };

export interface PreparedFriend {
  kind: 'friend'; level: Level; memoryNotes: { at: string; note: string }[]; recentOpenings?: string[];
}

/** Aynı türdeki son konuşmalarda asistanın ilk söylediği (tekrar etmemesi için istemde gösterilir). */
export function recentOpenings(lessons: Lesson[], kind: SessionKind, max = 5): string[] {
  return lessons
    .filter((l) => l.kind === kind)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .map((l) => l.transcript.find((t) => t.role === 'model')?.text.trim() ?? '')
    .filter((t) => t.length > 0)
    .slice(0, max)
    .map((t) => (t.length > 220 ? `${t.slice(0, 220)}…` : t));
}

export type Evaluate = (t: TranscriptTurn[], level: Level | null, kind: SessionKind) => Promise<Evaluation | null>;

export async function prepareLesson(now: Date, opts: { placement?: boolean } = {}): Promise<PreparedLesson> {
  const p = await getProfile();
  if (!p.level || opts.placement) return { kind: 'placement' };
  const lessons = await listLessons();
  return {
    kind: 'lesson', level: p.level, topic: nextTopic(p, lessons), warmup: dueMistakes(await listMistakes(), now),
    recentOpenings: recentOpenings(lessons, 'lesson'), openerIdea: pickOpenerIdea(),
  };
}

export async function prepareFriend(now: Date): Promise<PreparedFriend> {
  const p = await getProfile();
  const since = new Date(now.getTime() - FRIEND_MEMORY_DAYS * 86_400_000).toISOString();
  const lessons = await listLessons();
  const notes = lessons
    .filter((l) => l.kind === 'friend' && l.counted && l.evaluation?.memoryNoteEn && l.startedAt >= since)
    .slice(0, FRIEND_MEMORY_MAX_NOTES) // listLessons en yeniden başlar
    .reverse()
    .map((l) => ({ at: l.startedAt, note: l.evaluation!.memoryNoteEn! }));
  return { kind: 'friend', level: p.level ?? 'A1', memoryNotes: notes, recentOpenings: recentOpenings(lessons, 'friend') };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Değerlendirmedeki hata, ısınmadaki eski hatanın tekrarı mı? */
function isRepeat(old: Mistake, e: EvaluatedMistake): boolean {
  if (old.type !== e.type) return false;
  const a = norm(old.said); const b = norm(e.said);
  return a === b || (a.length > 3 && b.includes(a)) || (b.length > 3 && a.includes(b));
}

const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

async function saveMistakes(ev: Evaluation, warmup: Mistake[], lessonId: string, now: Date): Promise<void> {
  // Isınma hatalarını gözden geçir; tekrarlananlar başa döner, yeni olarak eklenmez.
  const reviewed = warmup.map((m) => reviewMistake(m, !ev.mistakes.some((e) => isRepeat(m, e)), now));
  // Bankada zaten bekleyen (öğrenilmemiş) aynı hata tekrar eklenmez.
  const pending = (await listMistakes()).filter((m) => m.step < LEARNED_STEP);
  const fresh = ev.mistakes
    .filter((e) => !warmup.some((m) => isRepeat(m, e)) && !pending.some((m) => isRepeat(m, e)))
    .map((e) => scheduleNew(e, now, lessonId));
  await putMistakes([...reviewed, ...fresh]);
}

/** Değerlendirmesi yapılamamış kayıtlı bir dersi yeniden değerlendirir (konu ilerlemesi tekrarlanmaz). */
export async function reevaluateLesson(id: string, evaluate: Evaluate, now = new Date()): Promise<Lesson> {
  const lesson = (await listLessons()).find((l) => l.id === id);
  if (!lesson) throw new Error('Ders bulunamadı.');
  if (!lesson.counted || lesson.evaluation) return lesson;
  const ev = await evaluate(lesson.transcript, lesson.level, lesson.kind);
  if (!ev) return lesson;
  const updated: Lesson = { ...lesson, evaluation: ev, evaluationError: undefined };
  await saveMistakes(ev, [], lesson.id, now);
  await addLesson(updated);
  let p = await getProfile();
  if (lesson.kind === 'placement') p = { ...p, level: ev.estimatedLevel, levelSince: now.toISOString() };
  if (lesson.kind === 'lesson') {
    const up = checkLevelUp(p, await listLessons());
    if (up) p = { ...p, pendingLevelUp: up };
  }
  await saveProfile(p);
  return updated;
}

export async function finishLesson(args: {
  kind: SessionKind; level: Level | null; topic?: Topic; warmup: Mistake[];
  transcript: TranscriptTurn[]; startedAt: string; endedAt: string; evaluate: Evaluate; now?: Date;
}): Promise<Lesson> {
  const now = args.now ?? new Date();
  const userTurns = args.transcript.filter((t) => t.role === 'user').length;
  const minTurns = args.kind === 'friend' ? FRIEND_MIN_USER_TURNS : MIN_USER_TURNS;
  const lesson: Lesson = {
    id: newId(), kind: args.kind, topicId: args.topic?.id, level: args.level,
    startedAt: args.startedAt, endedAt: args.endedAt, transcript: args.transcript,
    evaluation: null, counted: userTurns >= minTurns,
  };
  if (!lesson.counted) {
    await addLesson(lesson);
    return lesson;
  }

  await addLesson(lesson); // değerlendirme takılsa bile konuşma kaybolmasın
  lesson.evaluation = await args.evaluate(args.transcript, args.level, args.kind);
  const ev = lesson.evaluation;
  let p = await getProfile();

  if (ev) await saveMistakes(ev, args.warmup, lesson.id, now);

  if (args.kind === 'placement') {
    if (ev) p = { ...p, level: ev.estimatedLevel, levelSince: now.toISOString() };
  } else if (args.kind === 'lesson') {
    p = completeTopic(p, args.topic?.id);
  }

  await addLesson(lesson);

  if (args.kind === 'lesson' && ev) {
    const up = checkLevelUp(p, await listLessons());
    if (up) p = { ...p, pendingLevelUp: up };
  }
  await saveProfile(p);
  return lesson;
}

export async function acceptLevelUp(now = new Date()): Promise<void> {
  const p = await getProfile();
  if (!p.pendingLevelUp) return;
  await saveProfile({ ...p, level: p.pendingLevelUp, levelSince: now.toISOString(), pendingLevelUp: null });
}

/** Ders sayısı tamamsa, puan hedefte olmasa da kullanıcı bir sonraki seviyeye kendisi geçebilir. */
export async function chooseLevelUp(now = new Date()): Promise<void> {
  const p = await getProfile();
  const lp = levelProgress(p, await listLessons());
  if (!lp?.next || !(lp.ready || lp.canChoose)) return;
  await saveProfile({ ...p, level: lp.next, levelSince: now.toISOString(), pendingLevelUp: null });
}

export async function declineLevelUp(): Promise<void> {
  const p = await getProfile();
  await saveProfile({ ...p, pendingLevelUp: null });
}

/** Seviye belirleme sonrası yalnızca bir alt veya bir üst seviyeye geçişe izin verir. */
export async function overridePlacement(level: Level): Promise<void> {
  const p = await getProfile();
  if (!p.level || Math.abs(levelIndex(level) - levelIndex(p.level)) > 1) {
    throw new Error('Yalnızca bir alt veya bir üst seviye seçilebilir.');
  }
  await saveProfile({ ...p, level });
}
