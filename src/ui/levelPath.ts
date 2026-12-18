import type { LevelProgress } from '../curriculum/progress';
import { h } from './dom';

const bar = (fraction: number) => {
  const f = Math.max(0, Math.min(1, fraction));
  return h('div', { class: 'bar' }, h('div', { class: 'fill', style: `width:${Math.round(f * 100)}%` }));
};

const HOW_TR = (lp: LevelProgress) =>
  `Her dersin sonunda konuşman 5 beceride puanlanır. Bu seviyede en az ${lp.lessonsNeeded} ders yaptığında ve `
  + `en iyi 3 dersinin ortalaması hedefe ulaştığında sana ${lp.next}'e geçmeyi öneririm; sen onaylarsın. `
  + 'Fazladan ders yapmak puanını düşürmez. '
  + `${lp.lessonsNeeded} dersi bitirdiysen puan hedefte olmasa da istersen ${lp.next}'e kendin geçebilirsin. `
  + 'Arkadaş sohbetleri seriye sayılır ama seviyeyi etkilemez. Hedefe yaklaşmak için: tam cümle kurmaya, '
  + 'geçmiş zamanı doğru kullanmaya ve sorulara biraz uzun cevap vermeye çalış.';

/** "B1'e giden yol" kartı: ders sayısı, puanın hedefe yakınlığı ve kısa açıklama. */
export function levelPathCard(lp: LevelProgress, onChoose?: () => void): HTMLElement {
  if (!lp.next) {
    return h('section', { class: 'card' }, h('h3', {}, 'Seviye yolu'),
      h('p', {}, `${lp.level}: uygulamadaki en üst seviyedesin. Derslerle pratik yapmaya devam et.`));
  }
  // 1 (A1 başı) → hedef: tüm ölçek; seviyenin altında kalınca da ilerleme görünsün.
  const scoreFrac = lp.recentAvg === null ? 0 : (lp.recentAvg - 1) / (lp.target - 1);
  const how = h('p', { class: 'hint' });
  const howBtn = h('button', {
    class: 'link',
    onclick: () => { how.textContent = HOW_TR(lp); howBtn.remove(); },
  }, 'Nasıl seviye atlarım?');
  return h('section', { class: 'card' },
    h('h3', {}, `${lp.next}'e giden yol`),
    h('p', { class: 'path-row' }, h('span', {}, 'Ders'), h('strong', {}, `${Math.min(lp.lessonsDone, lp.lessonsNeeded)}/${lp.lessonsNeeded} ders`)),
    bar(lp.lessonsDone / lp.lessonsNeeded),
    h('p', { class: 'path-row' }, h('span', {}, 'Puanın hedefe yakınlığı'),
      h('strong', {}, lp.recentAvg === null ? 'henüz ders yok' : `%${Math.round(Math.max(0, Math.min(1, scoreFrac)) * 100)}`)),
    bar(scoreFrac),
    lp.ready && h('p', {}, 'Hazırsın! Ana ekranda seviye atlamayı onaylayabilirsin.'),
    lp.canChoose && onChoose && h('p', { class: 'hint' },
      `${lp.lessonsNeeded} dersi tamamladın. Puanın henüz hedefte değil ama istersen ${lp.next}'e şimdi geçebilirsin; `
      + 'zorlanırsan Ayarlar\'dan seviyeni yeniden belirleyebilirsin.'),
    lp.canChoose && onChoose && h('button', { class: 'secondary', onclick: onChoose }, `${lp.next}'e geç`),
    howBtn, how,
  );
}

export { bar };
