import { renderHome } from '../../src/ui/home';
import { renderSummary } from '../../src/ui/summary';
import { renderLesson, type LessonController } from '../../src/ui/lesson';
import { renderSettings } from '../../src/ui/settings';
import { renderProgress } from '../../src/ui/progress';
import { MicError } from '../../src/audio/mic';
import { LiveError } from '../../src/live/session';
import { errorMessageTr } from '../../src/ui/errors';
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
  expect(d.onSkip).not.toHaveBeenCalled(); // önce onay ister
  click(r, 'Emin misin?');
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
    pause: vi.fn(),
    resume: vi.fn(async () => {}),
    hint: vi.fn(),
    end: vi.fn(async () => 'lesson-1'),
    fire: { speaker: (w: 'user' | 'model' | 'idle') => c.onSpeaker(w), error: (e: Error) => c.onError(e) },
  };
  return c;
}

test('lesson screen shows Turkish mic-denied message on MicError denied', async () => {
  const r = root();
  renderLesson(r, { kind: 'lesson', title: 'Yemek siparişi', start: () => Promise.reject(new MicError('denied')), navigate: vi.fn() });
  click(r, 'Başla');
  await vi.waitFor(() => expect(r.textContent).toContain('Mikrofon izni gerekiyor'));
  expect(r.textContent).toContain('Tekrar dene');
});

test('lesson screen shows quota message and saves the lesson on LiveError quota', async () => {
  const r = root(); const c = fakeController(); const navigate = vi.fn();
  renderLesson(r, { kind: 'lesson', title: 'X', start: async () => c, navigate });
  click(r, 'Başla');
  await vi.waitFor(() => expect(r.textContent).toContain('Dersi bitir'));
  c.fire.error(new LiveError('quota'));
  await vi.waitFor(() => expect(r.textContent).toContain('ücretsiz limiti'));
  expect(c.end).toHaveBeenCalled();
});

test('ending a lesson wraps up first, then ends after the closing turn', async () => {
  const r = root(); const c = fakeController(); const navigate = vi.fn();
  renderLesson(r, { kind: 'lesson', title: 'X', start: async () => c, navigate });
  click(r, 'Başla');
  await vi.waitFor(() => expect(r.textContent).toContain('Dersi bitir'));
  click(r, 'Dersi bitir');
  expect(c.wrapUp).toHaveBeenCalled();
  expect(c.end).not.toHaveBeenCalled();
  c.fire.speaker('model'); c.fire.speaker('idle');
  await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('#/summary/lesson-1', true));
});

test('ending a friend chat ends immediately without wrap-up corrections', async () => {
  const r = root(); const c = fakeController(); const navigate = vi.fn();
  renderLesson(r, { kind: 'friend', title: 'Arkadaşın', start: async () => c, navigate });
  click(r, 'Başla');
  await vi.waitFor(() => expect(r.textContent).toContain('Bitir'));
  click(r, 'Bitir');
  expect(c.wrapUp).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('#/summary/lesson-1', true));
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

test('lesson does not connect until Başla is tapped', async () => {
  const r = root(); const start = vi.fn(async () => fakeController());
  renderLesson(r, { kind: 'lesson', title: 'X', start, navigate: vi.fn() });
  await Promise.resolve();
  expect(start).not.toHaveBeenCalled();
  click(r, 'Başla');
  expect(start).toHaveBeenCalledTimes(1);
});

test('wrap-up while the tutor is mid-turn waits for the closing turn', async () => {
  const r = root(); const c = fakeController(); const navigate = vi.fn();
  renderLesson(r, { kind: 'lesson', title: 'X', start: async () => c, navigate });
  click(r, 'Başla');
  await vi.waitFor(() => expect(r.textContent).toContain('Dersi bitir'));
  c.fire.speaker('model');
  click(r, 'Dersi bitir');
  c.fire.speaker('model'); c.fire.speaker('idle'); // o anki sıranın sonu
  await Promise.resolve();
  expect(c.end).not.toHaveBeenCalled();
  c.fire.speaker('model'); c.fire.speaker('idle'); // kapanış sırası
  await vi.waitFor(() => expect(c.end).toHaveBeenCalled());
});

test('disposing the lesson screen ends the session without navigating', async () => {
  const r = root(); const c = fakeController(); const navigate = vi.fn();
  const dispose = renderLesson(r, { kind: 'lesson', title: 'X', start: async () => c, navigate });
  click(r, 'Başla');
  await vi.waitFor(() => expect(r.textContent).toContain('Dersi bitir'));
  dispose();
  expect(c.end).toHaveBeenCalled();
  await Promise.resolve(); await Promise.resolve();
  expect(navigate).not.toHaveBeenCalled();
});

test('disposing before the session has started ends it once it starts', async () => {
  const r = root(); const c = fakeController();
  let resolve!: (c: LessonController) => void;
  const dispose = renderLesson(r, { kind: 'lesson', title: 'X', start: () => new Promise((res) => { resolve = res; }), navigate: vi.fn() });
  click(r, 'Başla');
  dispose();
  resolve(c);
  await vi.waitFor(() => expect(c.end).toHaveBeenCalled());
});

test('screen wake lock is held during the lesson and released on dispose', async () => {
  const release = vi.fn(async () => {});
  const request = vi.fn(async () => ({ release }));
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  const r = root(); const c = fakeController();
  const dispose = renderLesson(r, { kind: 'lesson', title: 'X', start: async () => c, navigate: vi.fn() });
  click(r, 'Başla');
  await vi.waitFor(() => expect(request).toHaveBeenCalledWith('screen'));
  dispose();
  await vi.waitFor(() => expect(release).toHaveBeenCalled());
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined });
});

test('Turkish messages for model errors and a busy microphone', () => {
  expect(errorMessageTr(new LiveError('model'))).toMatch(/ses modeli/);
  expect(errorMessageTr(new MicError('busy'))).toMatch(/başka bir uygulama/);
});

test('lesson screen shows technical error details for diagnosis', async () => {
  const r = root(); const c = fakeController();
  renderLesson(r, { kind: 'lesson', title: 'X', start: async () => c, navigate: vi.fn() });
  click(r, 'Başla');
  await vi.waitFor(() => expect(r.textContent).toContain('Dersi bitir'));
  c.fire.error(new LiveError('network', 'code 1011: Internal error occurred.'));
  await vi.waitFor(() => expect(r.textContent).toContain('code 1011: Internal error occurred.'));
});

test('settings shows the connection test result after saving', async () => {
  const r = root();
  renderSettings(r, { apiKey: null, onSave: async () => 'Bağlantı başarılı: gemini-3.8-live', navigate: vi.fn() });
  (r.querySelector('input') as HTMLInputElement).value = 'k';
  click(r, 'Kaydet');
  await vi.waitFor(() => expect(r.textContent).toContain('Bağlantı başarılı: gemini-3.8-live'));
});

test('settings can re-run the connection test for a saved key', async () => {
  const r = root(); const onTest = vi.fn(async () => 'Sonuç X');
  renderSettings(r, { apiKey: 'abcd1234', onSave: vi.fn(), onTest, navigate: vi.fn() });
  click(r, 'Bağlantıyı test et');
  await vi.waitFor(() => expect(r.textContent).toContain('Sonuç X'));
});

test('summary shows why evaluation failed', () => {
  const r = root();
  renderSummary(r, { lesson: { ...makeLesson({ evaluation: null }), evaluationError: 'timeout after 40000 ms' }, navigate: vi.fn(), onOverride: vi.fn() });
  expect(r.textContent).toContain('timeout after 40000 ms');
});

describe('pause and hint', () => {
  async function started(kind: 'lesson' | 'friend' = 'lesson') {
    const r = root(); const c = fakeController(); const navigate = vi.fn();
    renderLesson(r, { kind, title: 'X', start: async () => c, navigate });
    click(r, 'Başla');
    await vi.waitFor(() => expect(r.textContent).toContain('Duraklat'));
    return { r, c, navigate };
  }

  test('Duraklat pauses the conversation and Devam et resumes it', async () => {
    const { r, c } = await started();
    click(r, 'Duraklat');
    expect(c.pause).toHaveBeenCalledTimes(1);
    expect(r.textContent).toContain('Duraklatıldı');
    expect(r.textContent).toContain('Devam et');
    click(r, 'Devam et');
    await vi.waitFor(() => expect(c.resume).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(r.textContent).toContain('Duraklat'));
    expect(r.textContent).not.toContain('Duraklatıldı');
  });

  test('a failed resume shows the error and lets the learner try again or finish', async () => {
    const { r, c } = await started();
    c.resume = vi.fn(async () => { throw new LiveError('network', 'x'); });
    click(r, 'Duraklat');
    click(r, 'Devam et');
    await vi.waitFor(() => expect(r.textContent).toContain('Tekrar dene'));
    expect(r.textContent).toContain('Bitir');
  });

  test('leaving the app (page hidden) pauses automatically', async () => {
    const { r, c } = await started();
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    expect(c.pause).toHaveBeenCalledTimes(1);
    expect(r.textContent).toContain('Devam et');
  });

  test('the lesson clock does not run while paused', async () => {
    vi.useFakeTimers();
    try {
      const { r, c } = await started();
      click(r, 'Duraklat');
      await vi.advanceTimersByTimeAsync(20 * 60_000);
      expect(c.wrapUp).not.toHaveBeenCalled();
      expect(c.end).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  test('İpucu asks the tutor for a hint', async () => {
    const { r, c } = await started();
    click(r, 'İpucu');
    expect(c.hint).toHaveBeenCalledTimes(1);
  });
});

describe('level path and progress', () => {
  const lp = {
    level: 'A2' as const, next: 'B1' as const, lessonsDone: 3, lessonsNeeded: 5,
    recentAvg: 2.4, target: 2.75, minEach: 2.5, ready: false, canChoose: false,
    criteria: { range: 2.2, accuracy: 2, fluency: 2.6, interaction: 2.8, coherence: 2.4 },
  };

  test('home shows the road to the next level and explains how to level up', () => {
    const r = root();
    renderHome(r, homeDeps({ levelPath: lp }));
    expect(r.textContent).toContain("B1'e giden yol");
    expect(r.textContent).toContain('3/5 ders');
    expect(r.textContent).not.toContain('en iyi 3 dersinin ortalaması');
    click(r, 'Nasıl seviye atlarım?');
    expect(r.textContent).toContain('en iyi 3 dersinin ortalaması');
  });

  test('after 5 lessons the learner can choose to move up even below the target', () => {
    const r = root(); const onChooseLevelUp = vi.fn();
    renderHome(r, homeDeps({ levelPath: { ...lp, lessonsDone: 5, canChoose: true }, onChooseLevelUp }));
    click(r, "B1'e geç");
    expect(onChooseLevelUp).toHaveBeenCalled();
  });

  test('progress shows skipped topics as coming back later, with undo', () => {
    const r = root(); const onUnskip = vi.fn();
    const a2 = TOPICS.filter((t) => t.level === 'A2');
    renderProgress(r, {
      profile: { ...defaultProfile(), level: 'A2', skipped: [a2[1].id] }, lessons: [], mistakes: [],
      onExport: vi.fn(), onImport: vi.fn(), navigate: vi.fn(), onUnskip,
    });
    expect(r.textContent).toContain('atlandı, sonra gelecek');
    click(r, 'geri al');
    expect(onUnskip).toHaveBeenCalledWith(a2[1].id);
  });

  test('home at B2 says it is the top level', () => {
    const r = root();
    renderHome(r, homeDeps({ profile: { ...defaultProfile(), level: 'B2' }, levelPath: { ...lp, level: 'B2', next: null } }));
    expect(r.textContent).toContain('en üst seviye');
  });

  test('progress shows skills, topics, mistake bank and a clickable lesson history', () => {
    const r = root(); const navigate = vi.fn();
    const now = new Date('2026-12-20T10:00:00Z');
    renderProgress(r, {
      profile: { ...defaultProfile(), level: 'A2' }, levelPath: lp, now,
      lessons: [makeLesson({ id: 'x1', topicId: TOPICS.find((t) => t.level === 'A2')!.id, evaluation: ev })],
      mistakes: [
        makeMistake({ id: 'a', step: 0, dueAt: '2026-12-19T00:00:00Z' }),
        makeMistake({ id: 'b', step: 1, dueAt: '2026-12-25T00:00:00Z' }),
        makeMistake({ id: 'c', step: 4 }),
      ],
      onExport: vi.fn(), onImport: vi.fn(), navigate,
    });
    expect(r.textContent).toContain("B1'e giden yol");
    expect(r.textContent).toContain('Akıcılık');
    expect(r.textContent).toContain(TOPICS.find((t) => t.level === 'A2')!.titleTr);
    expect(r.textContent).toMatch(/Tekrar bekleyen:\s*1/);
    expect(r.textContent).toMatch(/Öğrenilen:\s*1/);
    click(r, TOPICS.find((t) => t.level === 'A2')!.titleTr + ' ·');
    expect(navigate).toHaveBeenCalledWith('#/summary/x1');
  });

  test('summary can show the whole conversation', () => {
    const r = root();
    renderSummary(r, { lesson: makeLesson({ evaluation: ev, transcript: [{ role: 'model', text: 'How was your weekend?', at: 0 }, { role: 'user', text: 'It was good', at: 1 }] }), navigate: vi.fn(), onOverride: vi.fn() });
    expect(r.textContent).not.toContain('How was your weekend?');
    click(r, 'Konuşmayı gör');
    expect(r.textContent).toContain('How was your weekend?');
    expect(r.textContent).toContain('It was good');
  });

  test('summary shows the road to the next level after a lesson', () => {
    const r = root();
    renderSummary(r, { lesson: makeLesson({ evaluation: ev }), levelPath: lp, navigate: vi.fn(), onOverride: vi.fn() });
    expect(r.textContent).toContain("B1'e giden yol");
  });
});

test('settings offers slower speech and a new level test', () => {
  const r = root(); const navigate = vi.fn(); const onSlowSpeech = vi.fn();
  renderSettings(r, { apiKey: 'k1234', onSave: vi.fn(), navigate, slowSpeech: false, onSlowSpeech, hasLevel: true });
  const box = r.querySelector('input[type=checkbox]') as HTMLInputElement;
  box.checked = true; box.dispatchEvent(new Event('change'));
  expect(onSlowSpeech).toHaveBeenCalledWith(true);
  click(r, 'Seviyemi yeniden belirle');
  expect(navigate).toHaveBeenCalledWith('#/placement');
});

test('a lesson without evaluation offers to evaluate it again', async () => {
  const r = root(); const onReevaluate = vi.fn(async () => {});
  renderSummary(r, { lesson: makeLesson({ evaluation: null, evaluationError: 'x' }), navigate: vi.fn(), onOverride: vi.fn(), onReevaluate });
  click(r, 'Tekrar değerlendir');
  expect(r.textContent).toContain('Değerlendiriliyor');
  await vi.waitFor(() => expect(onReevaluate).toHaveBeenCalled());
});

test('settings lets the learner choose how long the tutor waits during pauses', () => {
  const r = root(); const onPauseTolerance = vi.fn();
  renderSettings(r, { apiKey: 'k1234', onSave: vi.fn(), navigate: vi.fn(), pauseTolerance: 'normal', onPauseTolerance });
  const sel = r.querySelector('select') as HTMLSelectElement;
  expect(sel.value).toBe('normal');
  sel.value = 'long'; sel.dispatchEvent(new Event('change'));
  expect(onPauseTolerance).toHaveBeenCalledWith('long');
});
