import { renderHome } from '../../src/ui/home';
import { renderSummary } from '../../src/ui/summary';
import { renderLesson, type LessonController } from '../../src/ui/lesson';
import { renderSettings } from '../../src/ui/settings';
import { renderProgress } from '../../src/ui/progress';
import { MicError } from '../../src/audio/mic';
import { LiveError } from '../../src/live/session';
import { defaultProfile } from '../../src/storage/db';
import { TOPICS } from '../../src/curriculum/topics';
import type { Evaluation } from '../../src/types';
import { makeLesson, makeMistake } from '../helpers/fixtures';

const root = () => document.createElement('div');
const click = (r: HTMLElement, text: string) => {
  const el = [...r.querySelectorAll('button, a')].find((b) => b.textContent?.includes(text)) as HTMLElement | undefined;
  if (!el) throw new Error(`no button: ${text}\n${r.innerHTML}`);
  el.click();
};
const ev: Evaluation = {
  scores: { range: 2, accuracy: 2, fluency: 2.5, interaction: 2, coherence: 2 }, estimatedLevel: 'A2',
  mistakes: [
    { said: 'I go yesterday', correct: 'I went yesterday', natural: 'I went there yesterday', type: 'tense' },
    { said: 'He have', correct: 'He has', natural: 'He has', type: 'agreement' },
    { said: 'in Monday', correct: 'on Monday', natural: 'on Monday', type: 'preposition' },
    { said: 'a informations', correct: 'information', natural: 'some information', type: 'plural' },
  ],
  top3: [0, 1, 2], newWords: ['fatura → bill'], summaryTr: 'Harika gidiyorsun.',
};
const homeDeps = (over = {}) => ({
  profile: { ...defaultProfile(), level: 'A2' as const }, hasApiKey: true, todayTopic: TOPICS[9], streak: 2,
  navigate: vi.fn(), onSkip: vi.fn(), onAcceptLevelUp: vi.fn(), onDeclineLevelUp: vi.fn(), ...over,
});

test('home sends to settings when there is no api key', () => {
  const r = root(); const d = homeDeps({ hasApiKey: false });
  renderHome(r, d);
  click(r, 'Ayarlar');
  expect(d.navigate).toHaveBeenCalledWith('#/settings');
});

test('home shows placement button when level is null', () => {
  const r = root(); const d = homeDeps({ profile: defaultProfile(), todayTopic: undefined });
  renderHome(r, d);
  click(r, 'Seviyeni belirleyelim');
  expect(d.navigate).toHaveBeenCalledWith('#/lesson');
  expect(r.textContent).not.toContain('Arkadaşınla konuş');
});

test("home shows today's topic title, streak and friend button when level is set", () => {
  const r = root(); const d = homeDeps();
  renderHome(r, d);
  expect(r.textContent).toContain(`Bugünkü ders: ${TOPICS[9].titleTr}`);
  expect(r.textContent).toContain('2 gün');
  click(r, 'Arkadaşınla konuş');
  expect(d.navigate).toHaveBeenCalledWith('#/friend');
  click(r, 'Bu konuyu atla');
  expect(d.onSkip).toHaveBeenCalledWith(TOPICS[9].id);
});

test('home shows level-up prompt when pendingLevelUp set', () => {
  const r = root(); const d = homeDeps({ profile: { ...defaultProfile(), level: 'A2', pendingLevelUp: 'B1' } });
  renderHome(r, d);
  expect(r.textContent).toContain("B1'e geçmeye hazırsın");
  click(r, 'Evet');
  expect(d.onAcceptLevelUp).toHaveBeenCalled();
});

test('summary shows 3 corrections', () => {
  const r = root();
  renderSummary(r, { lesson: makeLesson({ evaluation: ev }), navigate: vi.fn(), onOverride: vi.fn() });
  expect(r.querySelectorAll('.correction')).toHaveLength(3);
  expect(r.textContent).toContain('I went there yesterday');
  expect(r.textContent).toContain('fatura → bill');
});

test('summary shows fallback text when evaluation is null', () => {
  const r = root();
  renderSummary(r, { lesson: makeLesson({ evaluation: null }), navigate: vi.fn(), onOverride: vi.fn() });
  expect(r.textContent).toContain('Değerlendirme yapılamadı, ders kaydedildi.');
});

test('summary of uncounted lesson says it was too short', () => {
  const r = root();
  renderSummary(r, { lesson: makeLesson({ counted: false }), navigate: vi.fn(), onOverride: vi.fn() });
  expect(r.textContent).toContain('çok kısa');
});

test('placement summary shows level and lets choosing one level up or down', () => {
  const r = root(); const onOverride = vi.fn();
  renderSummary(r, { lesson: makeLesson({ kind: 'placement', level: null, evaluation: ev }), navigate: vi.fn(), onOverride });
  expect(r.textContent).toContain('Seviyen: A2');
  click(r, 'A1');
  expect(onOverride).toHaveBeenCalledWith('A1');
});

test("friend end screen shows no corrections until 'Düzeltmeleri gör' is tapped", () => {
  const r = root();
  renderSummary(r, { lesson: makeLesson({ kind: 'friend', evaluation: ev }), navigate: vi.fn(), onOverride: vi.fn() });
  expect(r.textContent).toContain('Görüşürüz');
  expect(r.textContent).not.toContain('I went yesterday');
  click(r, 'Düzeltmeleri gör');
  expect(r.textContent).toContain('I went yesterday');
  expect(r.textContent).not.toMatch(/Kelime çeşitliliği/);
});

function fakeController(): LessonController & { fire: { speaker(w: 'user' | 'model' | 'idle'): void; error(e: Error): void } } {
  const c = {
    onSpeaker: (_: 'user' | 'model' | 'idle') => {},
    onTurn: () => {},
    onError: (_: Error) => {},
    wrapUp: vi.fn(),
    end: vi.fn(async () => 'lesson-1'),
    fire: { speaker: (w: 'user' | 'model' | 'idle') => c.onSpeaker(w), error: (e: Error) => c.onError(e) },
  };
  return c;
}

test('lesson screen shows Turkish mic-denied message on MicError denied', async () => {
  const r = root();
  renderLesson(r, { kind: 'lesson', title: 'Yemek siparişi', start: () => Promise.reject(new MicError('denied')), navigate: vi.fn() });
  await vi.waitFor(() => expect(r.textContent).toContain('Mikrofon izni gerekiyor'));
  expect(r.textContent).toContain('Tekrar dene');
});

test('lesson screen shows quota message and saves the lesson on LiveError quota', async () => {
  const r = root(); const c = fakeController(); const navigate = vi.fn();
  renderLesson(r, { kind: 'lesson', title: 'X', start: async () => c, navigate });
  await vi.waitFor(() => expect(r.textContent).toContain('Dersi bitir'));
  c.fire.error(new LiveError('quota'));
  await vi.waitFor(() => expect(r.textContent).toContain('ücretsiz limiti'));
  expect(c.end).toHaveBeenCalled();
});

test('ending a lesson wraps up first, then ends after the closing turn', async () => {
  const r = root(); const c = fakeController(); const navigate = vi.fn();
  renderLesson(r, { kind: 'lesson', title: 'X', start: async () => c, navigate });
  await vi.waitFor(() => expect(r.textContent).toContain('Dersi bitir'));
  click(r, 'Dersi bitir');
  expect(c.wrapUp).toHaveBeenCalled();
  expect(c.end).not.toHaveBeenCalled();
  c.fire.speaker('model'); c.fire.speaker('idle');
  await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('#/summary/lesson-1'));
});

test('ending a friend chat ends immediately without wrap-up corrections', async () => {
  const r = root(); const c = fakeController(); const navigate = vi.fn();
  renderLesson(r, { kind: 'friend', title: 'Arkadaşın', start: async () => c, navigate });
  await vi.waitFor(() => expect(r.textContent).toContain('Bitir'));
  click(r, 'Bitir');
  expect(c.wrapUp).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('#/summary/lesson-1'));
});

test('settings never renders the key in plain text', () => {
  const r = root(); const onSave = vi.fn();
  renderSettings(r, { apiKey: 'AIzaSySECRET1234', onSave, navigate: vi.fn() });
  expect(r.innerHTML).not.toContain('AIzaSySECRET');
  expect(r.textContent).toContain('1234');
  const input = r.querySelector('input') as HTMLInputElement;
  expect(input.type).toBe('password');
  input.value = ' new-key ';
  click(r, 'Kaydet');
  expect(onSave).toHaveBeenCalledWith('new-key');
});

test('progress shows level history, frequent mistake types and export/import', async () => {
  const r = root(); const onExport = vi.fn(async () => '{}'); const onImport = vi.fn(async () => {});
  renderProgress(r, {
    profile: { ...defaultProfile(), level: 'A2' },
    lessons: [makeLesson({ evaluation: ev })],
    mistakes: [makeMistake({ type: 'tense' }), makeMistake({ id: 'm2', type: 'tense' }), makeMistake({ id: 'm3', type: 'article' })],
    onExport, onImport, navigate: vi.fn(),
  });
  expect(r.textContent).toContain('A2');
  expect(r.textContent).toMatch(/Zaman \(tense\).*2/);
  expect(r.textContent).toContain('Dışa aktar');
  expect(r.textContent).toContain('İçe aktar');
});
