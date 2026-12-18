import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import {
  getProfile, saveProfile, addLesson, listLessons, putMistakes, listMistakes,
  getApiKey, setApiKey, exportAll, importAll, ImportError, _resetDbForTests, getSlowSpeech, setSlowSpeech,
} from '../../src/storage/db';
import { makeLesson, makeMistake } from '../helpers/fixtures';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  _resetDbForTests();
});

test('getProfile on empty db returns default profile with level null', async () => {
  const p = await getProfile();
  expect(p).toEqual({
    level: null, topicIndex: { A1: 0, A2: 0, B1: 0, B2: 0 }, skipped: [],
    levelSince: null, pendingLevelUp: null,
  });
});

test('saveProfile persists', async () => {
  const p = await getProfile();
  await saveProfile({ ...p, level: 'B1' });
  expect((await getProfile()).level).toBe('B1');
});

test('listLessons returns newest first', async () => {
  await addLesson(makeLesson({ id: 'old', startedAt: '2026-12-10T10:00:00.000Z' }));
  await addLesson(makeLesson({ id: 'new', startedAt: '2026-12-17T10:00:00.000Z' }));
  expect((await listLessons()).map((l) => l.id)).toEqual(['new', 'old']);
});

test('api key round-trips', async () => {
  expect(await getApiKey()).toBeNull();
  await setApiKey('test-key');
  expect(await getApiKey()).toBe('test-key');
});

test('exportAll then importAll round-trips lessons and mistakes', async () => {
  await addLesson(makeLesson());
  await putMistakes([makeMistake()]);
  const json = await exportAll();
  globalThis.indexedDB = new IDBFactory();
  _resetDbForTests();
  await importAll(json);
  expect(await listLessons()).toHaveLength(1);
  expect(await listMistakes()).toHaveLength(1);
});

test('exportAll does not contain the api key', async () => {
  await setApiKey('test-key');
  const json = await exportAll();
  expect(json).not.toContain('test-key');
});

test('importAll rejects invalid json and keeps existing data', async () => {
  await addLesson(makeLesson());
  await expect(importAll('{bad')).rejects.toThrow(ImportError);
  expect(await listLessons()).toHaveLength(1);
});

test('importAll rejects json with wrong version', async () => {
  await addLesson(makeLesson());
  const json = JSON.parse(await exportAll());
  json.version = 2;
  await expect(importAll(JSON.stringify(json))).rejects.toThrow(ImportError);
  expect(await listLessons()).toHaveLength(1);
});

test('importAll rejects a file whose lessons are not lessons', async () => {
  await addLesson(makeLesson());
  const bad = JSON.stringify({ version: 1, profile: {}, lessons: [{ foo: 1 }], mistakes: [] });
  await expect(importAll(bad)).rejects.toThrow(ImportError);
  expect(await listLessons()).toHaveLength(1);
});

test('importAll keeps the api key', async () => {
  await setApiKey('test-key');
  const json = await exportAll();
  await importAll(json);
  expect(await getApiKey()).toBe('test-key');
});

test('live model setting round-trips and survives import', async () => {
  const { getLiveModel, setLiveModel } = await import('../../src/storage/db');
  expect(await getLiveModel()).toBeNull();
  await setLiveModel('gemini-x-native-audio');
  await importAll(await exportAll());
  expect(await getLiveModel()).toBe('gemini-x-native-audio');
});

test('importAll rejects lessons with a malformed evaluation', async () => {
  await addLesson(makeLesson());
  const json = JSON.parse(await exportAll());
  json.lessons[0].evaluation = {};
  await expect(importAll(JSON.stringify(json))).rejects.toThrow(ImportError);
  expect((await listLessons())[0].evaluation).toBeNull();
});

test('importAll rejects unknown lesson kinds and non-numeric topic indexes', async () => {
  const json = JSON.parse(await exportAll());
  await expect(importAll(JSON.stringify({ ...json, lessons: [{ ...makeLesson(), kind: 'quiz' }] }))).rejects.toThrow(ImportError);
  await expect(importAll(JSON.stringify({ ...json, profile: { ...json.profile, topicIndex: { A1: 'x', A2: 0, B1: 0, B2: 0 } } }))).rejects.toThrow(ImportError);
});

test('slow speech preference defaults to off and persists', async () => {
  expect(await getSlowSpeech()).toBe(false);
  await setSlowSpeech(true);
  expect(await getSlowSpeech()).toBe(true);
});

test('pause tolerance defaults to normal and persists', async () => {
  const { getPauseTolerance, setPauseTolerance } = await import('../../src/storage/db');
  expect(await getPauseTolerance()).toBe('normal');
  await setPauseTolerance('long');
  expect(await getPauseTolerance()).toBe('long');
});
