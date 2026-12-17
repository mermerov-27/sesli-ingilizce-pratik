import { LESSON_MAX_MS, LESSON_WARN_MS } from '../config';
import type { SessionKind, TranscriptTurn } from '../types';
import { h, mount } from './dom';
import { errorMessageTr } from './errors';

export interface LessonController {
  onSpeaker: (who: 'user' | 'model' | 'idle') => void;
  onTurn: (t: TranscriptTurn) => void;
  onError: (e: Error) => void;
  /** Kapanış düzeltmelerini ister (yalnızca ders/seviye belirleme). */
  wrapUp(): void;
  /** Oturumu kapatır, kaydeder, değerlendirir; ders kimliğini döner. */
  end(): Promise<string>;
}

export interface LessonDeps {
  kind: SessionKind; title: string;
  start(): Promise<LessonController>;
  navigate(hash: string): void;
}

const WRAP_TIMEOUT_MS = 30_000;

export function renderLesson(root: HTMLElement, d: LessonDeps): void {
  const isFriend = d.kind === 'friend';
  const status = h('p', { class: 'status' }, 'Bağlanıyor…');
  const orb = h('div', { class: 'orb idle' });
  const timer = h('p', { class: 'timer' });
  const captions = h('ul', { class: 'captions hidden' });
  const capToggle = h('button', {
    class: 'link',
    onclick: () => {
      captions.classList.toggle('hidden');
      capToggle.textContent = captions.classList.contains('hidden') ? 'Altyazıyı aç' : 'Altyazıyı kapat';
    },
  }, 'Altyazıyı aç');
  const actions = h('div', { class: 'actions' });
  mount(root, h('section', { class: 'lesson' }, h('h2', {}, d.title), orb, status, !isFriend && timer, actions, capToggle, captions));

  let ctrl: LessonController | null = null;
  let ending = false;
  let wrapping = false;
  const t0 = Date.now();
  let tick: ReturnType<typeof setInterval> | null = null;
  let wrapTimer: ReturnType<typeof setTimeout> | null = null;

  const stopTimers = () => {
    if (tick) clearInterval(tick);
    if (wrapTimer) clearTimeout(wrapTimer);
    tick = null; wrapTimer = null;
  };

  const finish = async () => {
    if (ending || !ctrl) return;
    ending = true;
    stopTimers();
    status.textContent = 'Kaydediliyor ve değerlendiriliyor…';
    mount(actions);
    try {
      const id = await ctrl.end();
      d.navigate(`#/summary/${id}`);
    } catch (e) {
      status.textContent = errorMessageTr(e);
      mount(actions, h('button', { class: 'primary', onclick: () => d.navigate('#/') }, 'Ana ekrana dön'));
    }
  };

  const wrapUp = () => {
    if (!ctrl || wrapping || ending) return;
    wrapping = true;
    ctrl.wrapUp();
    status.textContent = 'Kapanış yapılıyor…';
    mount(actions, h('button', { class: 'secondary', onclick: () => void finish() }, 'Hemen bitir'));
    wrapTimer = setTimeout(() => void finish(), WRAP_TIMEOUT_MS);
  };

  const showError = (e: unknown, retry: boolean) => {
    status.textContent = errorMessageTr(e);
    orb.className = 'orb error';
    mount(actions,
      retry && h('button', { class: 'primary', onclick: () => renderLesson(root, d) }, 'Tekrar dene'),
      h('button', { class: 'secondary', onclick: () => d.navigate('#/') }, 'Ana ekrana dön'));
  };

  d.start().then((c) => {
    ctrl = c;
    let modelSpokeAfterWrap = false;
    c.onSpeaker = (who) => {
      orb.className = `orb ${who}`;
      if (!ending && !wrapping) status.textContent = who === 'user' ? 'Seni dinliyor…' : who === 'model' ? 'Konuşuyor…' : 'Senin sıran';
      if (wrapping && who === 'model') modelSpokeAfterWrap = true;
      if (wrapping && who === 'idle' && modelSpokeAfterWrap) void finish();
    };
    c.onTurn = (t) => captions.append(h('li', { class: t.role }, t.text));
    c.onError = (e) => {
      if (ending) return;
      ending = true;
      stopTimers();
      showError(e, false);
      // Konuşulanlar kaybolmasın: kaydet ve (yeterliyse) değerlendir.
      c.end().then((id) => {
        mount(actions,
          h('button', { class: 'primary', onclick: () => d.navigate(`#/summary/${id}`) }, 'Özete git'),
          h('button', { class: 'secondary', onclick: () => d.navigate('#/') }, 'Ana ekrana dön'));
      }, () => {});
    };
    status.textContent = 'Senin sıran';
    mount(actions, h('button', { class: 'danger', onclick: () => (isFriend ? void finish() : wrapUp()) }, isFriend ? 'Bitir' : 'Dersi bitir'));
    tick = setInterval(() => {
      const ms = Date.now() - t0;
      const m = Math.floor(ms / 60_000); const s = Math.floor((ms % 60_000) / 1000);
      timer.textContent = `${m}:${String(s).padStart(2, '0')}${ms >= LESSON_WARN_MS && !isFriend ? ' · 2 dakika kaldı' : ''}`;
      if (ms >= LESSON_MAX_MS) {
        if (isFriend) void finish();
        else wrapUp();
      }
    }, 1000);
  }, (e) => showError(e, true));
}
