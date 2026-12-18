import { LESSON_MAX_MS, LESSON_WARN_MS } from '../config';
import type { SessionKind, TranscriptTurn } from '../types';
import { h, mount } from './dom';
import { errorMessageTr } from './errors';

export interface LessonController {
  onSpeaker: (who: 'user' | 'model' | 'idle') => void;
  onTurn: (t: TranscriptTurn) => void;
  onError: (e: Error) => void;
  /** Mikrofonu ve bağlantıyı kapatır; konuşma kaldığı yerde bekler. */
  pause(): void;
  /** Aynı konuşmaya geri döner. */
  resume(): Promise<void>;
  /** Öğrenci takıldığında öğretmenden kısa bir ipucu ister. */
  hint(): void;
  /** Kapanış düzeltmelerini ister (yalnızca ders/seviye belirleme). */
  wrapUp(): void;
  /** Oturumu kapatır, kaydeder, değerlendirir; ders kimliğini döner. */
  end(): Promise<string>;
}

export interface LessonDeps {
  kind: SessionKind; title: string;
  start(): Promise<LessonController>;
  /** replace=true: geçmişe yeni kayıt eklemeden git (geri tuşu dersi yeniden başlatmasın). */
  navigate(hash: string, replace?: boolean): void;
}

const WRAP_TIMEOUT_MS = 30_000;

interface WakeLockSentinelLike { release(): Promise<void> }

async function requestWakeLock(): Promise<WakeLockSentinelLike | null> {
  try {
    const wl = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<WakeLockSentinelLike> } }).wakeLock;
    return wl ? await wl.request('screen') : null;
  } catch {
    return null;
  }
}

/** Ders ekranını çizer; dönen fonksiyon ekrandan çıkarken oturumu kapatır. */
export function renderLesson(root: HTMLElement, d: LessonDeps): () => void {
  const isFriend = d.kind === 'friend';
  const status = h('p', { class: 'status' });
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
  const detail = h('p', { class: 'hint detail' });

  let ctrl: LessonController | null = null;
  let disposed = false;
  let ending = false;
  let wrapping = false;
  let speaker: 'user' | 'model' | 'idle' = 'idle';
  let idlesToSkip = 0;
  let modelSpokeAfterWrap = false;
  let activeMs = 0; // duraklatmalar hariç geçen süre
  let runningSince: number | null = null;
  let paused = false;
  let tick: ReturnType<typeof setInterval> | null = null;
  let wrapTimer: ReturnType<typeof setTimeout> | null = null;
  let wakeLock: WakeLockSentinelLike | null = null;

  const stopTimers = () => {
    if (tick) clearInterval(tick);
    if (wrapTimer) clearTimeout(wrapTimer);
    tick = null; wrapTimer = null;
  };
  const releaseWakeLock = () => { void wakeLock?.release().catch(() => {}); wakeLock = null; };
  const onVisible = async () => {
    // Uygulamadan çıkınca / ekran kapanınca konuşma kendiliğinden duraklar.
    if (document.visibilityState === 'hidden') { pause(); return; }
    if (ctrl && !ending && !disposed && !paused && !wakeLock) wakeLock = await requestWakeLock();
  };

  const elapsed = () => activeMs + (runningSince === null ? 0 : Date.now() - runningSince);

  const finish = async () => {
    if (ending || !ctrl) return;
    ending = true;
    paused = false;
    stopTimers();
    releaseWakeLock();
    status.textContent = 'Kaydediliyor ve değerlendiriliyor… Bu bir dakika kadar sürebilir.';
    mount(actions);
    try {
      const id = await ctrl.end();
      if (!disposed) d.navigate(`#/summary/${id}`, true);
    } catch (e) {
      if (disposed) return;
      status.textContent = errorMessageTr(e);
      mount(actions, h('button', { class: 'primary', onclick: () => d.navigate('#/', true) }, 'Ana ekrana dön'));
    }
  };

  const wrapUp = () => {
    if (!ctrl || wrapping || ending) return;
    wrapping = true;
    // Tutor o an konuşuyorsa, o sıranın bitişi kapanış sayılmaz.
    idlesToSkip = speaker === 'model' ? 1 : 0;
    ctrl.wrapUp();
    status.textContent = 'Kapanış yapılıyor…';
    mount(actions, h('button', { class: 'secondary', onclick: () => void finish() }, 'Hemen bitir'));
    wrapTimer = setTimeout(() => void finish(), WRAP_TIMEOUT_MS);
  };

  const runningActions = () => {
    mount(actions,
      h('button', { class: 'secondary', onclick: () => ctrl?.hint() }, 'İpucu'),
      h('button', { class: 'secondary', onclick: pause }, 'Duraklat'),
      h('button', { class: 'danger', onclick: () => (isFriend ? void finish() : wrapUp()) }, isFriend ? 'Bitir' : 'Dersi bitir'));
  };

  function pause(): void {
    if (!ctrl || paused || ending || wrapping) return;
    paused = true;
    if (runningSince !== null) activeMs += Date.now() - runningSince;
    runningSince = null;
    ctrl.pause();
    releaseWakeLock();
    orb.className = 'orb paused';
    status.textContent = 'Duraklatıldı. Hazır olduğunda devam et; konuşma kaldığı yerden sürecek.';
    detail.textContent = '';
    pausedActions();
  }

  const pausedActions = (label = 'Devam et') => mount(actions,
    h('button', { class: 'primary big', onclick: () => void resume() }, label),
    h('button', { class: 'secondary', onclick: () => void finish() }, 'Bitir ve kaydet'));

  async function resume(): Promise<void> {
    if (!ctrl || !paused || ending) return;
    status.textContent = 'Yeniden bağlanıyor…';
    detail.textContent = '';
    mount(actions);
    try {
      await ctrl.resume();
    } catch (e) {
      if (disposed || ending) return;
      status.textContent = errorMessageTr(e);
      const raw = e instanceof Error ? e.message : String(e);
      if (raw && raw !== (e as { kind?: string }).kind) detail.textContent = `Teknik ayrıntı: ${raw}`;
      pausedActions('Tekrar dene');
      return;
    }
    if (disposed || ending) return;
    paused = false;
    runningSince = Date.now();
    orb.className = 'orb idle';
    status.textContent = 'Devam ediyoruz…';
    void requestWakeLock().then((w) => { if (disposed || ending || paused) void w?.release().catch(() => {}); else wakeLock = w; });
    runningActions();
  }

  const showError = (e: unknown, retry: boolean) => {
    status.textContent = errorMessageTr(e);
    const raw = e instanceof Error ? e.message : String(e);
    if (raw && raw !== (e as { kind?: string }).kind) detail.textContent = `Teknik ayrıntı: ${raw}`;
    orb.className = 'orb error';
    mount(actions,
      retry && h('button', { class: 'primary', onclick: begin }, 'Tekrar dene'),
      h('button', { class: 'secondary', onclick: () => d.navigate('#/', true) }, 'Ana ekrana dön'));
  };

  function attach(c: LessonController): void {
    ctrl = c;
    runningSince = Date.now();
    void requestWakeLock().then((w) => {
      if (disposed || ending) void w?.release().catch(() => {});
      else wakeLock = w;
    });
    c.onSpeaker = (who) => {
      speaker = who;
      if (paused) return;
      orb.className = `orb ${who}`;
      if (!ending && !wrapping) status.textContent = who === 'user' ? 'Seni dinliyor…' : who === 'model' ? 'Konuşuyor…' : 'Senin sıran';
      if (!wrapping) return;
      if (who === 'idle') {
        if (idlesToSkip > 0) { idlesToSkip--; modelSpokeAfterWrap = false; return; }
        if (modelSpokeAfterWrap) void finish();
      } else if (who === 'model' && idlesToSkip === 0) {
        modelSpokeAfterWrap = true;
      }
    };
    c.onTurn = (t) => captions.append(h('li', { class: t.role }, t.text));
    c.onError = (e) => {
      if (ending) return;
      ending = true;
      stopTimers();
      releaseWakeLock();
      showError(e, false);
      // Konuşulanlar kaybolmasın: kaydet ve (yeterliyse) değerlendir.
      c.end().then((id) => {
        if (disposed) return;
        mount(actions,
          h('button', { class: 'primary', onclick: () => d.navigate(`#/summary/${id}`, true) }, 'Özete git'),
          h('button', { class: 'secondary', onclick: () => d.navigate('#/', true) }, 'Ana ekrana dön'));
      }, () => {});
    };
    status.textContent = 'Dinliyor…';
    runningActions();
    tick = setInterval(() => {
      if (paused) return;
      const ms = elapsed();
      const m = Math.floor(ms / 60_000); const s = Math.floor((ms % 60_000) / 1000);
      timer.textContent = `${m}:${String(s).padStart(2, '0')}${ms >= LESSON_WARN_MS && !isFriend ? ' · 2 dakika kaldı' : ''}`;
      if (ms >= LESSON_MAX_MS) {
        if (isFriend) void finish();
        else wrapUp();
      }
    }, 1000);
  }

  function begin(): void {
    status.textContent = 'Bağlanıyor…';
    orb.className = 'orb idle';
    mount(actions);
    d.start().then((c) => {
      if (disposed) { void c.end().catch(() => {}); return; }
      attach(c);
    }, (e) => { if (!disposed) showError(e, true); });
  }

  status.textContent = isFriend
    ? 'Hazır olduğunda başla. Arkadaşın seni selamlayacak.'
    : 'Hazır olduğunda başla. Sesli konuşacağız, mikrofon izni istenebilir.';
  mount(actions, h('button', { class: 'primary big', onclick: begin }, 'Başla'));
  mount(root, h('section', { class: 'lesson' }, h('h2', {}, d.title), orb, status, !isFriend && timer, detail, actions, capToggle, captions));
  document.addEventListener('visibilitychange', onVisible);

  return () => {
    if (disposed) return;
    disposed = true;
    document.removeEventListener('visibilitychange', onVisible);
    stopTimers();
    releaseWakeLock();
    if (ctrl && !ending) {
      ending = true;
      void ctrl.end().catch(() => {});
    }
  };
}
