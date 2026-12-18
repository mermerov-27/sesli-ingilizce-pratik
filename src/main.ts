import { PAUSE_SILENCE_MS } from './config';
import './ui/style.css';
import { levelProgress, streakDays } from './curriculum/progress';
import { nextTopic, skipTopic, unskipTopic } from './curriculum/topics';
import { createLessonController, realDeps } from './lesson/controller';
import { acceptLevelUp, chooseLevelUp, declineLevelUp, overridePlacement, prepareFriend, prepareLesson, reevaluateLesson } from './lesson/runLesson';
import { evaluateTranscript, makeGeminiGenerate, probeTextModels, realTextCall, textModelChain } from './assess/evaluate';
import { findWorkingLiveModel, type ProbeResult } from './live/probe';
import {
  addLesson, exportAll, getApiKey, getLiveModel, getProfile, importAll, listLessons, listMistakes,
  saveProfile, setApiKey, setLiveModel, getSlowSpeech, setSlowSpeech, getPauseTolerance, setPauseTolerance,
} from './storage/db';
import { renderHome } from './ui/home';
import { renderLesson } from './ui/lesson';
import { renderProgress } from './ui/progress';
import { renderSettings } from './ui/settings';
import { renderSummary } from './ui/summary';

const root = document.getElementById('app')!;
const formatProbe = (rs: ProbeResult[]) => rs.map((r) => `${r.model}: ${r.detail}`).join('\n');
const navigate = (hash: string, replace = false) => {
  if (location.hash === hash) void route();
  else if (replace) { location.replace(hash); }
  else location.hash = hash;
};

/** Ekrandan çıkarken çağrılır (ders ekranı mikrofonu ve oturumu kapatır). */
let cleanup: (() => void) | null = null;
let routeGen = 0;

async function route(): Promise<void> {
  cleanup?.();
  cleanup = null;
  const gen = ++routeGen;
  const hash = location.hash || '#/';
  const apiKey = await getApiKey();
  if (gen !== routeGen) return; // bu arada başka bir ekrana geçildi

  if (hash === '#/settings') {
    const test = async (k: string): Promise<string> => {
      const { model, results } = await findWorkingLiveModel(k);
      if (model) {
        await setLiveModel(model);
        return `Bağlantı başarılı (${model}). Ana ekrana dönüp başlayabilirsin.`;
      }
      return `Hiçbir ses modeline bağlanılamadı. Teknik ayrıntı:\n${formatProbe(results)}`;
    };
    const slowSpeech = await getSlowSpeech();
    const pauseTolerance = await getPauseTolerance();
    const hasLevel = !!(await getProfile()).level;
    if (gen !== routeGen) return;
    renderSettings(root, {
      apiKey, navigate, slowSpeech, hasLevel, onSlowSpeech: (v) => void setSlowSpeech(v),
      pauseTolerance, onPauseTolerance: (v) => void setPauseTolerance(v),
      onSave: async (k) => { await setApiKey(k); return test(k); },
      onTest: apiKey ? () => test(apiKey) : undefined,
      onTestEval: apiKey ? async () => (await probeTextModels(await textModelChain(apiKey), realTextCall(apiKey))).join('\n') : undefined,
    });
    return;
  }
  if (hash === '#/progress') {
    const profile = await getProfile(); const lessons = await listLessons();
    renderProgress(root, {
      profile, lessons, mistakes: await listMistakes(), levelPath: levelProgress(profile, lessons), now: new Date(),
      onExport: exportAll, onImport: async (t) => { await importAll(t); void route(); }, navigate,
      onUnskip: async (id) => { await saveProfile(unskipTopic(profile, id)); void route(); },
      onChooseLevelUp: async () => { await chooseLevelUp(); navigate('#/'); },
    });
    return;
  }
  if (hash.startsWith('#/summary/')) {
    const id = decodeURIComponent(hash.slice('#/summary/'.length));
    const lessons = await listLessons();
    const lesson = lessons.find((l) => l.id === id);
    if (!lesson) return navigate('#/');
    renderSummary(root, {
      lesson, navigate, levelPath: levelProgress(await getProfile(), lessons),
      onReevaluate: apiKey && lesson.counted && !lesson.evaluation ? async () => {
        let err: string | undefined;
        const gen = makeGeminiGenerate(apiKey);
        const l = await reevaluateLesson(id, (t, lv, k) => evaluateTranscript(t, lv, k, gen, undefined, (m) => { err = m; }));
        if (!l.evaluation && err) await addLesson({ ...l, evaluationError: err });
        void route();
      } : undefined,
      onOverride: async (level) => { await overridePlacement(level); navigate('#/'); },
    });
    return;
  }
  if ((hash === '#/lesson' || hash === '#/friend' || hash === '#/placement') && apiKey) {
    const now = new Date();
    const prepared = hash === '#/friend' ? await prepareFriend(now) : await prepareLesson(now, { placement: hash === '#/placement' });
    const slowSpeech = await getSlowSpeech();
    const silenceMs = PAUSE_SILENCE_MS[await getPauseTolerance()];
    const title = prepared.kind === 'friend' ? 'Arkadaşın' : prepared.kind === 'placement' ? 'Seviye belirleme' : prepared.topic.titleTr;
    const liveModel = (await getLiveModel()) || undefined;
    if (gen !== routeGen) return;
    cleanup = renderLesson(root, {
      kind: prepared.kind, title, navigate,
      start: () => createLessonController({
        prepared, apiKey, deps: realDeps(apiKey, liveModel, () => void setLiveModel(''), slowSpeech, silenceMs),
      }),
    });
    return;
  }
  const profile = await getProfile();
  const lessons = await listLessons();
  renderHome(root, {
    profile, hasApiKey: !!apiKey, todayTopic: profile.level ? nextTopic(profile, lessons) : undefined,
    streak: streakDays(lessons, new Date()), navigate, levelPath: levelProgress(profile, lessons),
    onSkip: async (id) => { await saveProfile(skipTopic(profile, id)); void route(); },
    onAcceptLevelUp: async () => { await acceptLevelUp(); void route(); },
    onDeclineLevelUp: async () => { await declineLevelUp(); void route(); },
    onChooseLevelUp: async () => { await chooseLevelUp(); void route(); },
  });
}

window.addEventListener('hashchange', () => void route());
window.addEventListener('pagehide', () => { cleanup?.(); cleanup = null; });
void route();
