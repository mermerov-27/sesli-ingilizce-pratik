import type { LevelProgress } from '../curriculum/progress';
import { LEARNED_STEP } from '../curriculum/srs';
import { nextTopic, TOPICS, topicById } from '../curriculum/topics';
import type { Lesson, Mistake, MistakeType, Profile } from '../types';
import { CRITERIA } from '../types';
import { h, mount } from './dom';
import { bar, levelPathCard } from './levelPath';
import { CRITERION_TR, MISTAKE_TR, scoreToLevel } from './labels';

export interface ProgressDeps {
  profile: Profile; lessons: Lesson[]; mistakes: Mistake[];
  levelPath?: LevelProgress | null; now?: Date;
  onExport(): Promise<string>; onImport(text: string): Promise<void>; navigate(hash: string): void;
  onUnskip?(topicId: string): void; onChooseLevelUp?(): void;
}

const dateTr = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });

const lessonTitle = (l: Lesson) =>
  l.kind === 'placement' ? 'Seviye belirleme' : l.kind === 'friend' ? 'Arkadaş sohbeti' : topicById(l.topicId)?.titleTr ?? 'Ders';

function skillsCard(lp: LevelProgress): HTMLElement | null {
  if (!lp.criteria) return null;
  return h('section', { class: 'card' }, h('h3', {}, 'Becerilerin (son 3 ders)'),
    ...CRITERIA.map((c) => h('div', { class: 'skill' },
      h('p', { class: 'path-row' }, h('span', {}, CRITERION_TR[c]), h('strong', {}, scoreToLevel(lp.criteria![c]))),
      bar((lp.criteria![c] - 1) / 4))));
}

function topicsCard(p: Profile, lessons: Lesson[], onUnskip?: (id: string) => void): HTMLElement | null {
  if (!p.level) return null;
  const done = new Set(lessons.filter((l) => l.kind === 'lesson' && l.counted).map((l) => l.topicId));
  const next = nextTopic(p, lessons).id;
  const list = TOPICS.filter((t) => t.level === p.level);
  const doneCount = list.filter((t) => done.has(t.id)).length;
  const tag = (t: typeof list[number]) => {
    if (t.id === next) return h('span', { class: 'hint' }, done.has(t.id) ? ' · sıradaki (tekrar)' : ' · sıradaki');
    if (done.has(t.id) || !p.skipped.includes(t.id)) return null;
    return h('span', { class: 'hint' }, ' · atlandı, sonra gelecek ',
      onUnskip && h('button', { class: 'link', onclick: () => onUnskip(t.id) }, 'geri al'));
  };
  return h('section', { class: 'card' }, h('h3', {}, `${p.level} konuları (${doneCount}/${list.length})`),
    doneCount === list.length && h('p', { class: 'hint' }, 'Bu seviyenin tüm konularını yaptın. Şimdi en uzun süredir yapmadığın konudan başlayarak tekrar ediyoruz.'),
    h('ul', { class: 'topics' }, ...list.map((t) => h('li', {},
      done.has(t.id) ? '✓ ' : t.id === next ? '▶ ' : '○ ', t.titleTr, tag(t)))));
}

function mistakeBankCard(ms: Mistake[], now: Date): HTMLElement {
  const t = now.toISOString();
  const learned = ms.filter((m) => m.step >= LEARNED_STEP).length;
  const due = ms.filter((m) => m.step < LEARNED_STEP && m.dueAt <= t).length;
  const learning = ms.length - learned - due;
  return h('section', { class: 'card' }, h('h3', {}, 'Hata bankası'),
    h('p', { class: 'hint' }, 'Hataların derslerin başındaki ısınmada tekrar karşına çıkar; doğru söyledikçe aralar açılır.'),
    h('ul', {},
      h('li', {}, `Tekrar bekleyen: ${due}`),
      h('li', {}, `Öğreniliyor: ${learning}`),
      h('li', {}, `Öğrenilen: ${learned}`)));
}

function historyCard(lessons: Lesson[], navigate: (h: string) => void): HTMLElement {
  const items = lessons.filter((l) => l.counted).slice(0, 20);
  return h('section', { class: 'card' }, h('h3', {}, 'Geçmiş dersler'),
    items.length
      ? h('ul', { class: 'history' }, ...items.map((l) => h('li', {}, h('button', {
        class: 'link', onclick: () => navigate(`#/summary/${encodeURIComponent(l.id)}`),
      }, `${lessonTitle(l)} · ${dateTr(l.startedAt)}${l.evaluation && l.kind !== 'friend' ? ` · ${l.evaluation.estimatedLevel}` : ''}`))))
      : h('p', {}, 'Henüz yok.'));
}

export function renderProgress(root: HTMLElement, d: ProgressDeps): void {
  const counted = d.lessons.filter((l) => l.counted);
  const levels = counted.filter((l) => l.evaluation && l.kind !== 'friend')
    .map((l) => `${dateTr(l.startedAt)}: ${l.kind === 'placement' ? 'Seviye belirleme' : 'Ders'} → ${l.evaluation!.estimatedLevel}`);
  const byType = new Map<MistakeType, number>();
  for (const m of d.mistakes) byType.set(m.type, (byType.get(m.type) ?? 0) + 1);
  const top = [...byType.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const status = h('p', { class: 'hint' });
  const file = h('input', { type: 'file', accept: 'application/json', class: 'hidden' });
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) return;
    try {
      await d.onImport(await f.text());
      status.textContent = 'Yedek geri yüklendi.';
    } catch (e) {
      status.textContent = e instanceof Error ? e.message : 'Yedek yüklenemedi.';
    }
  });
  const exportBtn = h('button', {
    class: 'secondary',
    onclick: async () => {
      const blob = new Blob([await d.onExport()], { type: 'application/json' });
      const a = h('a', { href: URL.createObjectURL(blob), download: `sesli-ingilizce-yedek-${new Date().toISOString().slice(0, 10)}.json` });
      a.click();
      URL.revokeObjectURL(a.href);
    },
  }, 'Dışa aktar');
  mount(root,
    h('header', { class: 'top' }, h('button', { class: 'link', onclick: () => d.navigate('#/') }, '← Geri'), h('h1', {}, 'İlerleme')),
    h('section', { class: 'card' },
      h('p', {}, 'Şu anki seviyen: ', h('strong', {}, d.profile.level ?? 'henüz belirlenmedi')),
      h('p', {}, `Toplam ${counted.filter((l) => l.kind === 'lesson').length} ders, ${counted.filter((l) => l.kind === 'friend').length} arkadaş sohbeti.`)),
    d.levelPath && levelPathCard(d.levelPath, d.onChooseLevelUp),
    d.levelPath && skillsCard(d.levelPath),
    topicsCard(d.profile, d.lessons, d.onUnskip),
    mistakeBankCard(d.mistakes, d.now ?? new Date()),
    historyCard(d.lessons, d.navigate),
    h('section', { class: 'card' }, h('h3', {}, 'Seviye geçmişi'),
      levels.length ? h('ul', {}, ...levels.slice(0, 15).map((t) => h('li', {}, t))) : h('p', {}, 'Henüz yok.')),
    h('section', { class: 'card' }, h('h3', {}, 'En sık hata türlerin'),
      top.length ? h('ul', {}, ...top.map(([t, n]) => h('li', {}, `${MISTAKE_TR[t]}: ${n}`))) : h('p', {}, 'Henüz yok.')),
    h('section', { class: 'card' }, h('h3', {}, 'Yedekleme'),
      h('p', { class: 'hint' }, 'Verilerin yalnızca bu telefonda. Ara sıra yedek almanı öneririm.'),
      h('div', { class: 'row' }, exportBtn, h('button', { class: 'secondary', onclick: () => file.click() }, 'İçe aktar')),
      file, status),
  );
}
