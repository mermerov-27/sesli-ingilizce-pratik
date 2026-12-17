import { h, mount } from './dom';

export interface SettingsDeps { apiKey: string | null; onSave(key: string): void; navigate(hash: string): void; }

export function renderSettings(root: HTMLElement, d: SettingsDeps): void {
  const input = h('input', { type: 'password', placeholder: 'API anahtarını yapıştır', autocomplete: 'off' });
  mount(root,
    h('header', { class: 'top' }, h('button', { class: 'link', onclick: () => d.navigate('#/') }, '← Geri'), h('h1', {}, 'Ayarlar')),
    h('section', { class: 'card' },
      h('h3', {}, 'Gemini API anahtarı'),
      h('p', {}, d.apiKey ? `Kayıtlı anahtar: ••••${d.apiKey.slice(-4)}` : 'Henüz anahtar girilmedi.'),
      input,
      h('button', { class: 'primary', onclick: () => { const k = input.value.trim(); if (k) d.onSave(k); } }, 'Kaydet'),
      h('p', { class: 'hint' }, 'Anahtar yalnızca bu telefonda saklanır.'),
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
  );
}
