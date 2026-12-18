import type { LevelProgress } from '../curriculum/progress';
import type { Profile, Topic } from '../types';
import { levelPathCard } from './levelPath';
import { h, mount } from './dom';

export interface HomeDeps {
  profile: Profile; hasApiKey: boolean; todayTopic?: Topic; streak: number;
  navigate(hash: string): void; onSkip(topicId: string): void;
  onAcceptLevelUp(): void; onDeclineLevelUp(): void; onChooseLevelUp?(): void;
  levelPath?: LevelProgress | null;
}

/** Yanlışlıkla dokunmaya karşı iki adımlı "atla": önce sorar, ikinci dokunuşta atlar. */
function skipButton(onSkip: () => void): HTMLElement {
  let armed = false;
  const btn = h('button', {
    class: 'link',
    onclick: () => {
      if (armed) { onSkip(); return; }
      armed = true;
      btn.textContent = 'Emin misin? Atlamak için tekrar dokun (konu sonra yine gelir)';
    },
  }, 'Bu konuyu atla');
  return btn;
}

export function renderHome(root: HTMLElement, d: HomeDeps): void {
  const header = h('header', { class: 'top' },
    h('h1', {}, 'Sesli İngilizce'),
    h('button', { class: 'link', onclick: () => d.navigate('#/progress') }, 'İlerleme'),
    h('button', { class: 'link', onclick: () => d.navigate('#/settings') }, 'Ayarlar'),
  );
  if (!d.hasApiKey) {
    mount(root, header, h('section', { class: 'card' },
      h('p', {}, 'Başlamak için önce Gemini API anahtarını girmen gerekiyor.'),
      h('button', { class: 'primary', onclick: () => d.navigate('#/settings') }, 'Ayarlara git'),
    ));
    return;
  }
  const p = d.profile;
  if (!p.level) {
    mount(root, header, h('section', { class: 'card' },
      h('p', {}, 'Önce kısa bir sohbetle seviyeni belirleyelim. Yaklaşık 5 dakika sürer ve test gibi değil, sohbet gibi geçer.'),
      h('button', { class: 'primary big', onclick: () => d.navigate('#/lesson') }, 'Seviyeni belirleyelim'),
    ));
    return;
  }
  mount(root, header,
    h('section', { class: 'stats' },
      h('div', {}, h('span', { class: 'label' }, 'Seviye'), h('strong', {}, p.level)),
      h('div', {}, h('span', { class: 'label' }, 'Seri'), h('strong', {}, `${d.streak} gün`)),
    ),
    p.pendingLevelUp && h('section', { class: 'card highlight' },
      h('p', {}, `${p.pendingLevelUp}'e geçmeye hazırsın. Geçelim mi?`),
      h('div', { class: 'row' },
        h('button', { class: 'primary', onclick: d.onAcceptLevelUp }, 'Evet, geçelim'),
        h('button', { class: 'secondary', onclick: d.onDeclineLevelUp }, 'Şimdi değil'),
      ),
    ),
    d.todayTopic && h('section', { class: 'card' },
      h('button', { class: 'primary big', onclick: () => d.navigate('#/lesson') }, `Bugünkü ders: ${d.todayTopic.titleTr}`),
      skipButton(() => d.onSkip(d.todayTopic!.id)),
    ),
    h('section', { class: 'card' },
      h('button', { class: 'friend big', onclick: () => d.navigate('#/friend') }, 'Arkadaşınla konuş'),
      h('p', { class: 'hint' }, 'Gün içinde ne yapıyorsan anlat; bir arkadaş gibi sohbet eder.'),
    ),
    d.levelPath && levelPathCard(d.levelPath, d.onChooseLevelUp),
  );
}
