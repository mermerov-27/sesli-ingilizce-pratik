import type { PauseTolerance } from '../config';
import { h, mount } from './dom';

export interface SettingsDeps {
  apiKey: string | null;
  /** Kaydeder ve bağlantıyı test eder; gösterilecek sonuç metnini dönebilir. */
  onSave(key: string): void | Promise<string | void>;
  onTest?(): Promise<string>;
  /** Değerlendirme modellerini tek tek dener. */
  onTestEval?(): Promise<string>;
  navigate(hash: string): void;
  slowSpeech?: boolean;
  pauseTolerance?: PauseTolerance;
  onPauseTolerance?(v: PauseTolerance): void;
  onSlowSpeech?(v: boolean): void;
  /** Seviye belirlenmişse "Seviyemi yeniden belirle" gösterilir. */
  hasLevel?: boolean;
}

export function renderSettings(root: HTMLElement, d: SettingsDeps): void {
  const input = h('input', { type: 'password', placeholder: 'API anahtarını yapıştır', autocomplete: 'off' });
  const result = h('pre', { class: 'hint result' });
  const run = async (p: void | Promise<string | void>) => {
    result.textContent = 'Bağlantı test ediliyor…';
    const t = await p;
    result.textContent = t || '';
  };
  const slow = h('input', { type: 'checkbox', checked: !!d.slowSpeech });
  slow.addEventListener('change', () => d.onSlowSpeech?.(slow.checked));
  const wait = h('select', {},
    h('option', { value: 'short' }, 'Kısa (1 sn)'),
    h('option', { value: 'normal' }, 'Normal (2,5 sn)'),
    h('option', { value: 'long' }, 'Uzun (4 sn)'));
  wait.value = d.pauseTolerance ?? 'normal';
  wait.addEventListener('change', () => d.onPauseTolerance?.(wait.value as PauseTolerance));
  mount(root,
    h('header', { class: 'top' }, h('button', { class: 'link', onclick: () => d.navigate('#/') }, '← Geri'), h('h1', {}, 'Ayarlar')),
    h('section', { class: 'card' },
      h('h3', {}, 'Gemini API anahtarı'),
      h('p', {}, d.apiKey ? `Kayıtlı anahtar: ••••${d.apiKey.slice(-4)}` : 'Henüz anahtar girilmedi.'),
      input,
      h('button', { class: 'primary', onclick: () => { const k = input.value.trim(); if (k) void run(d.onSave(k)); } }, 'Kaydet'),
      d.apiKey && d.onTest && h('button', { class: 'secondary', onclick: () => void run(d.onTest!()) }, 'Bağlantıyı test et'),
      d.apiKey && d.onTestEval && h('button', { class: 'secondary', onclick: () => void run(d.onTestEval!()) }, 'Değerlendirmeyi test et'),
      result,
      h('p', { class: 'hint' }, 'Anahtar yalnızca bu telefonda saklanır.'),
    ),
    h('section', { class: 'card' },
      h('h3', {}, 'Konuşma'),
      h('label', { class: 'check' }, slow, ' Daha yavaş konuşsun'),
      h('p', { class: 'hint' }, 'Öğretmen ve arkadaşın daha yavaş ve tane tane konuşur. Bir sonraki konuşmada geçerli olur.'),
      h('label', { class: 'field' }, 'Düşünürken ara verdiğimde bekleme süresi', wait),
      h('p', { class: 'hint' }, 'Sen sustuktan sonra öğretmen bu kadar bekler, sonra cevap verir. Sözün kesiliyorsa "Uzun"u seç.'),
      d.hasLevel && h('button', { class: 'secondary', onclick: () => d.navigate('#/placement') }, 'Seviyemi yeniden belirle'),
      d.hasLevel && h('p', { class: 'hint' }, 'Kısa bir sohbetle seviyeni yeniden ölçer. Geçmişin ve hataların silinmez.'),
    ),
    h('section', { class: 'card' },
      h('h3', {}, 'Anahtar nasıl alınır?'),
      h('ol', {},
        h('li', {}, 'aistudio.google.com adresini aç ve Google hesabınla gir.'),
        h('li', {}, 'Sol menüden "Get API key" → "Create API key" seç. Yeni bir proje oluşturulmasına izin ver.'),
        h('li', {}, 'Oluşan anahtarı kopyalayıp yukarıya yapıştır.'),
      ),
      h('p', { class: 'warn' }, 'Önemli: Bu projeye faturalandırma (billing) bağlama ve aile planının kredilerini kullanma. Ücretsiz katman yeterli.'),
    ),
    h('p', { class: 'hint' }, `Sürüm: ${__APP_VERSION__}`),
  );
}
