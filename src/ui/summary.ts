import type { LevelProgress } from '../curriculum/progress';
import type { Evaluation, Lesson, Level, TranscriptTurn } from '../types';
import { levelPathCard } from './levelPath';
import { CRITERIA, LEVELS } from '../types';
import { h, mount } from './dom';
import { CRITERION_TR, scoreToLevel } from './labels';

export interface SummaryDeps {
  lesson: Lesson; navigate(hash: string): void; onOverride(level: Level): void;
  levelPath?: LevelProgress | null;
  /** Değerlendirmesi yapılamamış dersi yeniden değerlendirir. */
  onReevaluate?(): Promise<void>;
}

/** "Konuşmayı gör": tüm konuşma metni, isteyince açılır. */
function transcriptCard(t: TranscriptTurn[]): HTMLElement {
  const list = h('ul', { class: 'captions' });
  const btn = h('button', {
    class: 'link',
    onclick: () => { mount(list, ...t.map((x) => h('li', { class: x.role }, x.text))); btn.remove(); },
  }, 'Konuşmayı gör');
  return h('section', { class: 'card' }, btn, list);
}

const correction = (m: Evaluation['mistakes'][number]) => h('li', { class: 'correction' },
  h('div', {}, h('span', { class: 'label' }, 'Söylediğin: '), m.said),
  h('div', {}, h('span', { class: 'label' }, 'Doğrusu: '), h('strong', {}, m.correct)),
  m.natural && m.natural !== m.correct && h('div', {}, h('span', { class: 'label' }, 'Daha doğal: '), m.natural),
);

function reevalButton(d: SummaryDeps): HTMLElement {
  const btn: HTMLButtonElement = h('button', {
    class: 'primary',
    onclick: async () => {
      btn.disabled = true;
      btn.textContent = 'Değerlendiriliyor…';
      try { await d.onReevaluate!(); } finally { btn.disabled = false; btn.textContent = 'Tekrar değerlendir'; }
    },
  }, 'Tekrar değerlendir');
  return btn;
}

const home = (d: SummaryDeps) => h('button', { class: 'primary', onclick: () => d.navigate('#/') }, 'Ana ekrana dön');

export function renderSummary(root: HTMLElement, d: SummaryDeps): void {
  const { lesson } = d;
  const ev = lesson.evaluation;
  if (!lesson.counted) {
    mount(root, h('section', { class: 'card' },
      h('h2', {}, 'Sohbet kaydedilmedi'),
      h('p', {}, 'Bu sohbet değerlendirme için çok kısa kaldı. Bir dahaki sefere biraz daha konuşmayı dene.'),
      home(d)));
    return;
  }
  if (lesson.kind === 'friend') {
    const list = h('ul', { class: 'corrections' });
    const show = h('button', {
      class: 'link',
      onclick: () => {
        mount(list, ...(ev?.mistakes.length ? ev.mistakes.map(correction) : [h('li', {}, 'Bu sohbette kayda değer bir hata yoktu.')]));
        show.remove();
      },
    }, 'Düzeltmeleri gör');
    mount(root, h('section', { class: 'card' },
      h('h2', {}, 'Görüşürüz! 👋'),
      h('p', {}, ev ? 'Sohbetin kaydedildi. Hataların sonraki derslerin ısınmasında karşına çıkacak.' : 'Sohbetin kaydedildi.'),
      ev && show, list, home(d)),
      lesson.transcript.length > 0 && transcriptCard(lesson.transcript));
    return;
  }
  if (!ev) {
    mount(root, h('section', { class: 'card' },
      h('h2', {}, 'Ders bitti'), h('p', {}, 'Değerlendirme yapılamadı, ders kaydedildi.'),
      lesson.evaluationError && h('p', { class: 'hint' }, `Teknik ayrıntı: ${lesson.evaluationError}`),
      d.onReevaluate && reevalButton(d),
      home(d)),
      lesson.transcript.length > 0 && transcriptCard(lesson.transcript));
    return;
  }
  const top = ev.top3.map((i) => ev.mistakes[i]).filter(Boolean);
  const placement = lesson.kind === 'placement';
  const idx = LEVELS.indexOf(ev.estimatedLevel);
  const neighbours = [LEVELS[idx - 1], LEVELS[idx + 1]].filter(Boolean) as Level[];
  mount(root,
    h('section', { class: 'card' },
      h('h2', {}, placement ? `Seviyen: ${ev.estimatedLevel}` : 'Ders özeti'),
      h('p', {}, ev.summaryTr),
      placement && h('div', { class: 'row' },
        h('span', { class: 'hint' }, 'Farklı bir seviyeden başlamak istersen:'),
        ...neighbours.map((l) => h('button', { class: 'secondary', onclick: () => d.onOverride(l) }, l)),
      ),
    ),
    top.length > 0 && h('section', { class: 'card' },
      h('h3', {}, 'En önemli düzeltmeler'), h('ul', { class: 'corrections' }, ...top.map(correction))),
    ev.newWords.length > 0 && h('section', { class: 'card' },
      h('h3', {}, 'Yeni kelimeler'), h('ul', {}, ...ev.newWords.map((w) => h('li', {}, w)))),
    h('section', { class: 'card' },
      h('h3', {}, 'Puanların'),
      h('ul', { class: 'scores' }, ...CRITERIA.map((c) =>
        h('li', {}, `${CRITERION_TR[c]}: `, h('strong', {}, scoreToLevel(ev.scores[c])))))),
    !placement && d.levelPath && levelPathCard(d.levelPath),
    lesson.transcript.length > 0 && transcriptCard(lesson.transcript),
    home(d),
  );
}
