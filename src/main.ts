import './ui/style.css';
import { streakDays } from './curriculum/progress';
import { nextTopic, skipTopic } from './curriculum/topics';
import { createLessonController, realDeps } from './lesson/controller';
import { acceptLevelUp, declineLevelUp, overridePlacement, prepareFriend, prepareLesson } from './lesson/runLesson';
import { discoverLiveModel } from './live/models';
import {
  exportAll, getApiKey, getLiveModel, getProfile, importAll, listLessons, listMistakes,
  saveProfile, setApiKey, setLiveModel,
} from './storage/db';
import { renderHome } from './ui/home';
import { renderLesson } from './ui/lesson';
import { renderProgress } from './ui/progress';
import { renderSettings } from './ui/settings';
import { renderSummary } from './ui/summary';

const root = document.getElementById('app')!;
const navigate = (hash: string) => { if (location.hash === hash) void route(); else location.hash = hash; };

async function route(): Promise<void> {
  const hash = location.hash || '#/';
  const apiKey = await getApiKey();

  if (hash === '#/settings') {
    renderSettings(root, {
      apiKey, navigate,
      onSave: async (k) => {
        await setApiKey(k);
        const m = await discoverLiveModel(k);
        if (m) await setLiveModel(m);
        navigate('#/');
      },
    });
    return;
  }
  if (hash === '#/progress') {
    renderProgress(root, {
      profile: await getProfile(), lessons: await listLessons(), mistakes: await listMistakes(),
      onExport: exportAll, onImport: async (t) => { await importAll(t); void route(); }, navigate,
    });
    return;
  }
  if (hash.startsWith('#/summary/')) {
    const id = decodeURIComponent(hash.slice('#/summary/'.length));
    const lesson = (await listLessons()).find((l) => l.id === id);
    if (!lesson) return navigate('#/');
    renderSummary(root, {
      lesson, navigate,
      onOverride: async (level) => { await overridePlacement(level); navigate('#/'); },
    });
    return;
  }
  if ((hash === '#/lesson' || hash === '#/friend') && apiKey) {
    const now = new Date();
    const prepared = hash === '#/friend' ? await prepareFriend(now) : await prepareLesson(now);
    const title = prepared.kind === 'friend' ? 'Arkadaşın' : prepared.kind === 'placement' ? 'Seviye belirleme' : prepared.topic.titleTr;
    const liveModel = (await getLiveModel()) ?? undefined;
    renderLesson(root, {
      kind: prepared.kind, title, navigate,
      start: () => createLessonController({ prepared, apiKey, deps: realDeps(apiKey, liveModel) }),
    });
    return;
  }
  const profile = await getProfile();
  renderHome(root, {
    profile, hasApiKey: !!apiKey, todayTopic: profile.level ? nextTopic(profile) : undefined,
    streak: streakDays(await listLessons(), new Date()), navigate,
    onSkip: async (id) => { await saveProfile(skipTopic(profile, id)); void route(); },
    onAcceptLevelUp: async () => { await acceptLevelUp(); void route(); },
    onDeclineLevelUp: async () => { await declineLevelUp(); void route(); },
  });
}

window.addEventListener('hashchange', () => void route());
void route();
