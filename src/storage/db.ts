import type { PauseTolerance } from '../config';
import { openDB, type IDBPDatabase } from 'idb';
import type { Lesson, Mistake, Profile } from '../types';
import { CRITERIA, LEVELS } from '../types';

const DB_NAME = 'sesli-ingilizce';
const DB_VERSION = 1;
const EXPORT_VERSION = 1;

type Store = 'kv' | 'lessons' | 'mistakes';

export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportError';
  }
}

let dbPromise: Promise<IDBPDatabase> | null = null;

function db(): Promise<IDBPDatabase> {
  dbPromise ??= openDB(DB_NAME, DB_VERSION, {
    upgrade(d) {
      d.createObjectStore('kv');
      d.createObjectStore('lessons', { keyPath: 'id' });
      d.createObjectStore('mistakes', { keyPath: 'id' });
    },
  });
  return dbPromise;
}

/** Testlerde her testten önce yeni bir IndexedDB fabrikasıyla bağlantıyı sıfırlar. */
export function _resetDbForTests(): void {
  dbPromise = null;
}

export function defaultProfile(): Profile {
  return {
    level: null, topicIndex: { A1: 0, A2: 0, B1: 0, B2: 0 }, skipped: [],
    levelSince: null, pendingLevelUp: null,
  };
}

export async function getProfile(): Promise<Profile> {
  const p = (await (await db()).get('kv', 'profile')) as Profile | undefined;
  return p ?? defaultProfile();
}

export async function saveProfile(p: Profile): Promise<void> {
  await (await db()).put('kv', p, 'profile');
}

export async function addLesson(l: Lesson): Promise<void> {
  await (await db()).put('lessons', l);
}

export async function listLessons(): Promise<Lesson[]> {
  const all = (await (await db()).getAll('lessons')) as Lesson[];
  return all.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function putMistakes(ms: Mistake[]): Promise<void> {
  const tx = (await db()).transaction('mistakes', 'readwrite');
  await Promise.all([...ms.map((m) => tx.store.put(m)), tx.done]);
}

export async function listMistakes(): Promise<Mistake[]> {
  return (await (await db()).getAll('mistakes')) as Mistake[];
}

export async function getApiKey(): Promise<string | null> {
  const k = (await (await db()).get('kv', 'apiKey')) as string | undefined;
  return k ?? null;
}

export async function setApiKey(k: string): Promise<void> {
  await (await db()).put('kv', k, 'apiKey');
}

export async function getSlowSpeech(): Promise<boolean> {
  return ((await (await db()).get('kv', 'slowSpeech')) as boolean | undefined) ?? false;
}

export async function setSlowSpeech(v: boolean): Promise<void> {
  await (await db()).put('kv', v, 'slowSpeech');
}

export async function getPauseTolerance(): Promise<PauseTolerance> {
  return ((await (await db()).get('kv', 'pauseTolerance')) as PauseTolerance | undefined) ?? 'normal';
}

export async function setPauseTolerance(v: PauseTolerance): Promise<void> {
  await (await db()).put('kv', v, 'pauseTolerance');
}

export async function getLiveModel(): Promise<string | null> {
  const m = (await (await db()).get('kv', 'liveModel')) as string | undefined;
  return m ?? null;
}

export async function setLiveModel(m: string): Promise<void> {
  await (await db()).put('kv', m, 'liveModel');
}

export async function exportAll(): Promise<string> {
  const data = {
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    profile: await getProfile(),
    lessons: await listLessons(),
    mistakes: await listMistakes(),
  };
  return JSON.stringify(data);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isStr = (v: unknown): v is string => typeof v === 'string';

function validProfile(p: unknown): p is Profile {
  return isObj(p)
    && (p.level === null || LEVELS.includes(p.level as never))
    && isObj(p.topicIndex)
    && LEVELS.every((l) => typeof (p.topicIndex as Record<string, unknown>)[l] === 'number')
    && Array.isArray(p.skipped);
}

function validEvaluation(e: unknown): boolean {
  if (e === null) return true;
  return isObj(e) && isObj(e.scores)
    && CRITERIA.every((c) => typeof (e.scores as Record<string, unknown>)[c] === 'number')
    && LEVELS.includes(e.estimatedLevel as never)
    && Array.isArray(e.mistakes) && Array.isArray(e.top3) && Array.isArray(e.newWords)
    && isStr(e.summaryTr);
}

function validLesson(l: unknown): l is Lesson {
  return isObj(l) && isStr(l.id) && ['placement', 'lesson', 'friend'].includes(l.kind as string)
    && isStr(l.startedAt) && isStr(l.endedAt)
    && Array.isArray(l.transcript)
    && l.transcript.every((t) => isObj(t) && (t.role === 'user' || t.role === 'model') && isStr(t.text))
    && typeof l.counted === 'boolean' && validEvaluation(l.evaluation);
}

function validMistake(m: unknown): m is Mistake {
  return isObj(m) && isStr(m.id) && isStr(m.said) && isStr(m.correct)
    && typeof m.step === 'number' && isStr(m.dueAt);
}

export async function importAll(json: string): Promise<void> {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new ImportError('Dosya okunamadı: geçerli bir yedek dosyası değil.');
  }
  if (!isObj(data) || data.version !== EXPORT_VERSION) {
    throw new ImportError('Bu yedek dosyasının sürümü desteklenmiyor.');
  }
  const { profile, lessons, mistakes } = data;
  if (!validProfile(profile) || !Array.isArray(lessons) || !lessons.every(validLesson)
    || !Array.isArray(mistakes) || !mistakes.every(validMistake)) {
    throw new ImportError('Yedek dosyası bozuk görünüyor.');
  }
  const stores: Store[] = ['kv', 'lessons', 'mistakes'];
  const tx = (await db()).transaction(stores, 'readwrite');
  const kv = tx.objectStore('kv');
  const apiKey = await kv.get('apiKey');
  const liveModel = await kv.get('liveModel');
  const slowSpeech = await kv.get('slowSpeech');
  const pauseTolerance = await kv.get('pauseTolerance');
  await Promise.all([kv.clear(), tx.objectStore('lessons').clear(), tx.objectStore('mistakes').clear()]);
  await kv.put(profile, 'profile');
  if (apiKey !== undefined) await kv.put(apiKey, 'apiKey');
  if (liveModel !== undefined) await kv.put(liveModel, 'liveModel');
  if (slowSpeech !== undefined) await kv.put(slowSpeech, 'slowSpeech');
  if (pauseTolerance !== undefined) await kv.put(pauseTolerance, 'pauseTolerance');
  for (const l of lessons) await tx.objectStore('lessons').put(l);
  for (const m of mistakes) await tx.objectStore('mistakes').put(m);
  await tx.done;
}
