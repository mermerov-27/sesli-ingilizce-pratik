# Sesli İngilizce Pratik — Uygulama Planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ömer'in Android telefonunda, Gemini Live ile sesli sohbet ederek günlük İngilizce konuşmasını geliştiren, seviyesini kendisi belirleyen, hatalarını takip eden ve derslerin yanında gün içi "Arkadaş modu" sohbetleri sunan kişisel bir PWA.

**Architecture:** Sunucusuz statik PWA (Vite + TypeScript). Ses sohbeti tarayıcıdan doğrudan Gemini Live API'ye (WebSocket) gider; ders sonu değerlendirmesi Gemini metin modeline (Flash sınıfı) JSON şemasıyla yapılır. Tüm veri telefonun IndexedDB'sinde; JSON dışa/içe aktarma var.

**Tech Stack:** Vite, TypeScript (strict), çerçevesiz DOM (küçük ekran modülleri), `@google/genai` (Live + metin), `idb`, `vite-plugin-pwa`, Vitest + `fake-indexeddb` + jsdom, GitHub Pages (GitHub Actions ile).

**Spec:** [Sesli İngilizce pratik uygulaması: tasarım](https://claude.ai/artifact/Rq9dkuBokLkRMNXQmYeNjS) (Claude Doc, 17 Aralık 2026'da onaylandı). Uygulayıcı her ikisini de okur.

## Global Constraints

- Arayüz metinleri Türkçe; uygulamanın konuştuğu dil İngilizce.
- Yalnızca Android Chrome hedeflenir; site HTTPS'ten servis edilir (mikrofon için).
- Sunucu yok. Kodda, depoda ve yayınlanan sitede API anahtarı bulunmaz; anahtar ayarlar ekranında girilir ve yalnızca IndexedDB'de saklanır.
- Anahtar, faturalandırma bağlı olmayan bir AI Studio projesinden alınan ücretsiz katman anahtarıdır. Uygulama hiçbir koşulda faturalı bir özelliği gerektirmez.
- Seviyeler: `A1 | A2 | B1 | B2` (CEFR). Değerlendirme ölçütleri: `range` (kelime çeşitliliği), `accuracy` (dilbilgisi doğruluğu), `fluency` (akıcılık), `interaction` (konuşmayı sürdürme), `coherence` (tutarlılık).
- Ders süresi hedefi 10–15 dk; tek bir Live oturumu en fazla 15 dk (yalnız ses sınırı).
- Konuşma sırasında düzeltme yapılmaz (tek istisna doğal bir "Do you mean...?"). Düzeltmeler ders sonunda: en önemli 3 hata.
- Türkçe kelime söylenirse model İngilizcesini söyleyip tekrar ettirmeden devam eder.
- Hata bankası tekrar aralıkları: 1, 3, 7, 14 gün.
- Seviye atlamayı uygulama önerir, kullanıcı onaylar. Canlı altyazı varsayılan kapalı. Bildirim yok.
- Arkadaş modu: süresiz/konusuz serbest sohbet; günün saatine uygun selam; bugünün ve son 3 günün sohbet notlarını hatırlar; konuşma sırasında ve sonunda düzeltme yok, hatalar sessizce hata bankasına girer ("Düzeltmeleri gör" bağlantısı hariç); seriye sayılır, seviye atlamaya sayılmaz.
- Model adları `src/config.ts` içinde tek yerde tutulur; uygulayıcı kodlamadan önce güncel Gemini Live belgesinden doğru yerel ses modelini ve metin modelini seçer.

## Review Focus

1. **Mikrofon izni reddedilir veya mikrofon yoktur:** Ders başlamaz, Türkçe açıklama ve "Tekrar dene" gösterilir; uygulama çökmez. (Task 6 testi)
2. **Ders ortasında kota/ağ hatası veya bağlantı kopması:** O ana kadarki konuşma kaybolmaz; en az 3 kullanıcı konuşması varsa değerlendirilir, yoksa ders sayılmaz; Türkçe hata mesajı gösterilir. (Task 6 testi)
3. **Çok kısa ders (kullanıcı hiç konuşmadan veya 3'ten az konuşmayla bitirir):** Değerlendirme çağrılmaz, seviye/hata bankası değişmez, seri bozulmaz. (Task 7 testi)
4. **Değerlendirme modeli bozuk ya da şemaya uymayan JSON döner:** Bir kez yeniden denenir; yine olmazsa ders puansız kaydedilir, özet ekranı "Değerlendirme yapılamadı" der. (Task 4 testi)
5. **Bozuk veya başka bir dosya içe aktarılır:** Mevcut veri silinmeden reddedilir. (Task 2 testi)

---

## Dosya yapısı

```
index.html
vite.config.ts                 PWA manifest + base path
src/main.ts                    basit hash router, ekranları bağlar
src/config.ts                  model adları, süreler, eşikler
src/types.ts                   ortak tipler
src/storage/db.ts              IndexedDB: profile, lessons, mistakes, settings; export/import
src/curriculum/topics.ts       seviye → konu listesi, nextTopic
src/curriculum/srs.ts          hata bankası zamanlaması
src/curriculum/progress.ts     seviye atlama kuralı
src/curriculum/prompts.ts      placement ve ders sistem talimatları
src/assess/evaluate.ts         konuşma metni → değerlendirme (JSON şeması + doğrulama)
src/audio/mic.ts               mikrofon → 16 kHz PCM16 parçalar
src/audio/player.ts            24 kHz PCM16 çalma, kesme
public/worklets/pcm-capture.js AudioWorklet
src/live/session.ts            Gemini Live sarmalayıcı: bağlan, ses gönder/al, transcript, sessizlik dürtmesi
src/lesson/runLesson.ts        dersi/placement'ı uçtan uca yürüten akış
src/ui/home.ts, lesson.ts, summary.ts, progress.ts, settings.ts
tests/**                       Vitest testleri (kaynak yapısını yansıtır)
.github/workflows/deploy.yml   GitHub Pages'e yayın
```

## Ortak tipler (`src/types.ts`)

```ts
export type Level = 'A1' | 'A2' | 'B1' | 'B2';
export type Criterion = 'range' | 'accuracy' | 'fluency' | 'interaction' | 'coherence';
export type Scores = Record<Criterion, number>;          // 1=A1, 2=A2, 3=B1, 4=B2, 5=C1+ ; ondalık olabilir
export type MistakeType = 'tense' | 'article' | 'preposition' | 'word_choice' | 'word_order'
  | 'agreement' | 'plural' | 'pronunciation' | 'other';
export interface Mistake { id: string; said: string; correct: string; natural: string;
  type: MistakeType; createdAt: string; step: number; dueAt: string; }   // step: 0..4 (4 = öğrenildi)
export interface Evaluation { scores: Scores; estimatedLevel: Level;
  mistakes: Omit<Mistake, 'id'|'createdAt'|'step'|'dueAt'>[]; top3: number[]; newWords: string[];
  summaryTr: string; memoryNoteEn?: string; }   // memoryNoteEn yalnızca arkadaş modunda: kullanıcının gününe/hayatına dair 1–2 cümle
export interface TranscriptTurn { role: 'user' | 'model'; text: string; at: number; }
export type SessionKind = 'placement' | 'lesson' | 'friend';
export interface Lesson { id: string; kind: SessionKind; topicId?: string; level: Level | null;
  startedAt: string; endedAt: string; transcript: TranscriptTurn[]; evaluation: Evaluation | null;
  counted: boolean; }
export interface Profile { level: Level | null; topicIndex: Record<Level, number>; skipped: string[];
  levelSince: string | null; pendingLevelUp: Level | null; }
export interface Topic { id: string; level: Level; titleTr: string; scenarioEn: string; }
```

---

### Task 1: Proje iskeleti, yapılandırma ve yayın

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.ts`, `src/config.ts`, `src/types.ts`, `.github/workflows/deploy.yml`, `tests/smoke.test.ts`

**Interfaces:**
- Produces: `src/types.ts` (yukarıdaki tipler); `src/config.ts` → `LIVE_MODEL: string`, `TEXT_MODEL: string`, `LESSON_MAX_MS = 15*60_000`, `LESSON_WARN_MS = 13*60_000`, `SILENCE_NUDGE_MS = 8000`, `MIN_USER_TURNS = 3`, `FRIEND_MIN_USER_TURNS = 2`, `FRIEND_MEMORY_DAYS = 3`, `FRIEND_MEMORY_MAX_NOTES = 10`, `SRS_INTERVAL_DAYS = [1,3,7,14]`, `PLACEMENT_TARGET_MS = 5*60_000`.

- [ ] **Step 1:** `npm create vite@latest` (vanilla-ts), `vitest`, `jsdom`, `fake-indexeddb`, `idb`, `@google/genai`, `vite-plugin-pwa` kur. `tsconfig` strict.
- [ ] **Step 2:** `tests/smoke.test.ts`: `import { LESSON_MAX_MS } from '../src/config'` → `expect(LESSON_MAX_MS).toBe(900000)`. `npx vitest run` → önce FAIL, `config.ts` yazılınca PASS.
- [ ] **Step 3:** `vite.config.ts`: `base: './'`; PWA manifest `name: 'Sesli İngilizce'`, `display: 'standalone'`, `lang: 'tr'`, 192/512 ikonlar (düz renkli basit ikon yeterli).
- [ ] **Step 4:** `deploy.yml`: `main`'e push'ta `npm ci && npm test && npm run build`, `actions/deploy-pages` ile yayın. (Not: ücretsiz GitHub hesabında Pages için depo herkese açık olmalı; depoda gizli bilgi olmadığı için sorun değil.)
- [ ] **Step 5:** `npm run build` hatasız → Commit `chore: scaffold PWA`.

### Task 2: Depolama (IndexedDB) ve dışa/içe aktarma

**Files:** Create `src/storage/db.ts`, Test `tests/storage/db.test.ts`

**Interfaces:**
- Produces:
  - `getProfile(): Promise<Profile>` (yoksa `{level:null, topicIndex:{A1:0,A2:0,B1:0,B2:0}, skipped:[], levelSince:null, pendingLevelUp:null}`)
  - `saveProfile(p: Profile): Promise<void>`
  - `addLesson(l: Lesson): Promise<void>`, `listLessons(): Promise<Lesson[]>` (yeniden eskiye)
  - `putMistakes(ms: Mistake[]): Promise<void>`, `listMistakes(): Promise<Mistake[]>`
  - `getApiKey(): Promise<string | null>`, `setApiKey(k: string): Promise<void>`
  - `exportAll(): Promise<string>` (JSON, `{version:1, profile, lessons, mistakes}`; API anahtarı **dahil değil**)
  - `importAll(json: string): Promise<void>` — doğrulama başarısızsa `ImportError` fırlatır, hiçbir şeyi değiştirmez.

- [ ] **Step 1:** Testler (`fake-indexeddb/auto`):
  - `getProfile on empty db returns default profile with level null`
  - `exportAll then importAll round-trips lessons and mistakes`
  - `exportAll does not contain the api key` → `expect(json).not.toContain('test-key')`
  - `importAll rejects invalid json and keeps existing data` → önce 1 ders ekle, `importAll('{bad')` → `rejects.toThrow(ImportError)`, `listLessons()` uzunluğu 1.
  - `importAll rejects json with wrong version` → `{version:2,...}` reddedilir.
- [ ] **Step 2:** Çalıştır → FAIL.
- [ ] **Step 3:** `idb` ile `db.ts`; import tek bir transaction içinde (önce tam doğrulama, sonra temizle+yaz).
- [ ] **Step 4:** `npx vitest run tests/storage` → PASS. Commit `feat: local storage with export/import`.

### Task 3: Müfredat mantığı (konular, hata bankası, seviye atlama)

**Files:** Create `src/curriculum/topics.ts`, `src/curriculum/srs.ts`, `src/curriculum/progress.ts`; Test `tests/curriculum/*.test.ts`

**Interfaces:**
- Produces:
  - `TOPICS: Topic[]` — spec'teki konular: A1 ve A2 için aynı dokuz konu (A1 daha basit senaryo metniyle): kendini tanıtma, aile, iş/okul, günlük rutin, alışveriş, yemek siparişi, yol tarifi, hava durumu, hafta sonu planları. B1: geçmiş deneyimler, tatil ve seyahat, doktor/eczane, telefonda konuşma, şikâyet etme, fikir belirtme. B2: tartışma, ikna etme, haber ve güncel konular, iş görüşmesi, hikâye anlatma.
  - `nextTopic(p: Profile): Topic` — seviyenin listesinde `topicIndex`'ten başlayıp `skipped`'ta olmayan ilk konu; liste biterse başa döner.
  - `skipTopic(p: Profile, topicId: string): Profile`, `completeTopic(p: Profile): Profile`
  - `dueMistakes(ms: Mistake[], now: Date, max = 3): Mistake[]` — `step < 4 && dueAt <= now`, en eski `dueAt` önce.
  - `scheduleNew(m, now): Mistake` (step 0, due = now + 1 gün)
  - `reviewMistake(m: Mistake, correct: boolean, now: Date): Mistake` — doğruysa step+1 ve `dueAt = now + SRS_INTERVAL_DAYS[step+1]` (step 4 olunca öğrenildi), yanlışsa step 0, due +1 gün.
  - `levelIndex(l: Level): number` (A1=1..B2=4)
  - `overall(s: Scores): number` (beş ölçütün ortalaması)
  - `checkLevelUp(p: Profile, counted: Lesson[]): Level | null` — kural: mevcut seviyede en az 5 sayılan ders, son 3 dersin `overall` ortalaması `>= levelIndex(current) + 0.75` ve her biri `>= levelIndex(current) + 0.5` ise bir üst seviye; B2'de her zaman null.
  - `streakDays(lessons: Lesson[], now: Date): number` — `counted` derslerin olduğu, bugünden (veya bugün yoksa dünden) geriye kesintisiz gün sayısı; Europe/Istanbul yerel günü.

- [ ] **Step 1:** Testler:
  - `nextTopic skips skipped topics and wraps around`
  - `reviewMistake correct moves 1→3→7→14 days then learned` (step 0→1 due +3 gün, …, step 3→4 learned)
  - `reviewMistake wrong resets to step 0 due tomorrow`
  - `dueMistakes returns at most 3 oldest due, excludes learned`
  - `checkLevelUp A2 with last three overall 2.8, 2.7, 2.9 and 5 lessons → 'B1'`
  - `checkLevelUp A2 with only 4 lessons → null`
  - `checkLevelUp A2 with one lesson at 2.4 → null`
  - `checkLevelUp at B2 → null`
  - `streakDays counts consecutive days and ignores uncounted lessons` (bugün+dün+evvelsi gün → 3; arada boş gün → 1)
- [ ] **Step 2:** FAIL → **Step 3:** uygula → **Step 4:** PASS → Commit `feat: curriculum, SRS and level-up rules`.

### Task 4: Ders sonu değerlendirmesi

**Files:** Create `src/assess/evaluate.ts`; Test `tests/assess/evaluate.test.ts`

**Interfaces:**
- Consumes: `TranscriptTurn`, `Evaluation`, `Level`, `TEXT_MODEL`
- Produces:
  - `EVALUATION_SCHEMA` — `responseSchema` olarak verilen JSON şeması (`Evaluation` ile birebir).
  - `buildEvaluationPrompt(t: TranscriptTurn[], level: Level | null, kind: SessionKind): string` — `friend` için ayrıca `memoryNoteEn` istenir (kullanıcının ne yaptığı/planladığı, 1–2 cümle) — İngilizce talimat: yalnızca `user` turlarını değerlendir; CEFR Table 3 ölçütleriyle 1–5 puanla; en fazla 8 hata, `top3` en önemli üçünün indeksleri; `natural` daha doğal söyleyiş; Türkçe söylenen kelimeleri hata sayma, `newWords`'e ekle; `summaryTr` Türkçe 1–2 cümle.
  - `evaluateTranscript(t, level, kind, generate: (prompt: string) => Promise<string>): Promise<Evaluation | null>` — `generate` dışarıdan verilir (test edilebilirlik). Yanıtı `parseEvaluation` ile doğrular; başarısızsa bir kez yeniden dener; yine başarısızsa `null`.
  - `parseEvaluation(raw: string): Evaluation` — şemaya uymazsa (eksik alan, puan 1–5 dışı, `top3` aralık dışı) hata fırlatır.
  - `makeGeminiGenerate(apiKey: string): (prompt: string) => Promise<string>` — `@google/genai` ile `TEXT_MODEL`, `responseMimeType: 'application/json'`, `responseSchema: EVALUATION_SCHEMA`.

- [ ] **Step 1:** Testler (sahte `generate`):
  - `valid response is parsed`
  - `invalid json then valid json → retries once and returns evaluation` (generate 2 kez çağrılır)
  - `invalid twice → returns null` (generate tam 2 kez çağrılır)
  - `score out of range is rejected` (`accuracy: 7`)
  - `buildEvaluationPrompt includes only the transcript and level` → `toContain('A2')`
  - `friend evaluation prompt asks for memoryNoteEn; lesson prompt does not`
- [ ] **Step 2:** FAIL → **Step 3:** uygula → **Step 4:** PASS → Commit `feat: transcript evaluation`.

### Task 5: Sistem talimatları (placement ve ders)

**Files:** Create `src/curriculum/prompts.ts`; Test `tests/curriculum/prompts.test.ts`

**Interfaces:**
- Produces:
  - `buildPlacementPrompt(): string`
  - `buildLessonPrompt(args: { level: Level; topic: Topic; warmup: Mistake[] }): string`
  - `buildFriendPrompt(args: { level: Level; now: Date; memoryNotes: { at: string; note: string }[] }): string` — rahat, meraklı bir arkadaş; selamı günün saatine göre (sabah/öğleden sonra/akşam, Europe/Istanbul) açar ve ne yaptığını sorar; kullanıcının söylediği duruma göre sorular sorar; `memoryNotes` varsa uygun anda onlara döner ("How was lunch?"); ders, konu, canlandırma veya düzeltme yok.
  - `SILENCE_NUDGE_TEXT: string` — Live oturumuna metin olarak gönderilen dürtme: "(The learner has been silent for a while. Simplify your last question or offer two short options.)"

Her iki talimatta da sabit kurallar (spec "Sohbet kuralları"): kesip düzeltme yok, yalnızca "Do you mean...?"; Türkçe kelimeye İngilizcesini söyleyip devam; seviyeye göre hız/cümle uzunluğu (A1: çok kısa cümleler, yavaş); samimi sohbet arkadaşı tonu, test gibi değil; model ilk konuşan taraf. Placement: kendini tanıtma → günü anlatma → kafede sipariş canlandırması; cevaplara göre zorlaştır/kolaylaştır; ~5 dk sonra sıcak bir kapanış. Ders: ısınmada `warmup` hatalarını, kullanıcıyı doğru biçimi kullanmaya yönlendirecek sorularla (doğrusunu söylemeden) yokla; sonra `topic.scenarioEn` canlandırması; kullanıcı "Dersi bitir"e basınca gelen `"(Wrap up now: say the 3 most important corrections briefly and kindly.)"` metniyle kapanış.

- [ ] **Step 1:** Testler: `friend prompt greets for the time of day` (09:00 → `/morning/i`, 19:00 → `/evening/i`), `friend prompt includes memory notes`, `friend prompt has no topic or wrap-up corrections`, `lesson prompt contains topic scenario`, `lesson prompt lists warmup 'said' phrases`, `prompts forbid mid-conversation correction` (`toMatch(/do not correct/i)`), `A1 prompt asks for short sentences`.
- [ ] **Step 2–4:** FAIL → uygula → PASS. Commit `feat: tutor prompts`.

### Task 6: Ses ve Gemini Live oturumu

**Files:** Create `public/worklets/pcm-capture.js`, `src/audio/mic.ts`, `src/audio/player.ts`, `src/live/session.ts`; Test `tests/live/session.test.ts`, `tests/audio/mic.test.ts`

**Interfaces:**
- Produces:
  - `startMic(onChunk: (pcm16: ArrayBuffer) => void): Promise<{ stop(): void }>` — 16 kHz mono PCM16; `echoCancellation`, `noiseSuppression` açık. İzin reddi/yokluk → `MicError` (`kind: 'denied' | 'not_found'`).
  - `createPlayer(): { play(pcm16_24k: ArrayBuffer): void; interrupt(): void; close(): void }`
  - `class LiveSession` — `constructor(opts: { apiKey: string; systemPrompt: string; connect?: LiveConnectFn })`;
    `start(): Promise<void>`; `sendAudio(buf: ArrayBuffer): void`; `sendText(t: string): void`; `end(): Promise<TranscriptTurn[]>`;
    olaylar: `onAudio(buf)`, `onInterrupted()`, `onTurn(turn: TranscriptTurn)`, `onError(e: LiveError)` (`kind: 'quota' | 'network' | 'auth' | 'unknown'`).
    `LIVE_MODEL`, giriş/çıkış transcription açık, session resumption açık; bağlantı koparsa elindeki tutamaçla bir kez yeniden bağlanır, olmazsa `onError`.
    Sessizlik: model turu bittikten sonra `SILENCE_NUDGE_MS` boyunca kullanıcı turu gelmezse `sendText(SILENCE_NUDGE_TEXT)` (ders başına en fazla 3 kez arka arkaya).
  - `connect` enjekte edilebilir; testler sahte bir bağlantı kullanır.

- [ ] **Step 1:** Testler (sahte connect, sahte zamanlayıcı):
  - `transcription events accumulate into user/model turns in order`
  - `silence after model turn sends nudge after 8s, not before`
  - `quota close event maps to onError kind 'quota' and end() still returns turns so far`
  - `drop triggers one reconnect with resumption handle; second drop → onError 'network'`
  - `startMic maps NotAllowedError to MicError 'denied'` (sahte `getUserMedia`)
- [ ] **Step 2–4:** FAIL → uygula → PASS. Commit `feat: audio and live session`.
- [ ] **Step 5 (elle):** Masaüstü Chrome'da gerçek anahtarla 1 dk konuşma; ses gidiyor/geliyor, araya girince model susuyor.

### Task 7: Ders akışı

**Files:** Create `src/lesson/runLesson.ts`; Test `tests/lesson/runLesson.test.ts`

**Interfaces:**
- Consumes: Task 2–6 fonksiyonları.
- Produces:
  - `prepareLesson(now: Date): Promise<{ kind: 'placement' } | { kind: 'lesson'; level: Level; topic: Topic; warmup: Mistake[] }>` — `profile.level === null` ise placement.
  - `prepareFriend(now: Date): Promise<{ kind: 'friend'; level: Level; memoryNotes: { at: string; note: string }[] }>` — `counted` arkadaş sohbetlerinin `evaluation.memoryNoteEn` değerleri; son `FRIEND_MEMORY_DAYS` gün, en yeni `FRIEND_MEMORY_MAX_NOTES` adet, eskiden yeniye.
  - `finishLesson(args: { kind; level; topic?; warmup; transcript; startedAt; endedAt; evaluate: typeof evaluateTranscript-binding }): Promise<Lesson>` —
    - kullanıcı turu `< MIN_USER_TURNS` ise: `counted:false`, değerlendirme yok, profil/hata bankası değişmez.
    - placement: `profile.level = evaluation.estimatedLevel`, `levelSince = now`.
    - ders: yeni hatalar `scheduleNew` ile bankaya; ısınma hataları için kullanıcı aynı hatayı tekrarladıysa (değerlendirmedeki `said`/`type` eşleşmesi) `reviewMistake(false)`, aksi halde `reviewMistake(true)`; `completeTopic`; `checkLevelUp` sonucu `pendingLevelUp`'a.
    - friend: kullanıcı turu `< FRIEND_MIN_USER_TURNS` ise sayılmaz; aksi halde değerlendirilir, hatalar `scheduleNew` ile bankaya, `memoryNoteEn` kaydedilir; konu ilerlemez; `checkLevelUp` çağrılmaz.
    - `checkLevelUp` ve `overall` hesapları yalnızca `kind === 'lesson'` dersleri kullanır; `streakDays` tüm `counted` oturumları kullanır.
    - değerlendirme `null` ise ders kaydedilir (`counted:true`, `evaluation:null`), seviye kuralına girmez.
  - `acceptLevelUp(): Promise<void>`, `declineLevelUp(): Promise<void>`, `overridePlacement(level: Level): Promise<void>` (yalnızca bir alt/üst seviye).

- [ ] **Step 1:** Testler:
  - `empty profile → prepareLesson returns placement`
  - `finishLesson with 2 user turns → not counted, evaluate not called, profile unchanged`
  - `placement sets level from evaluation`
  - `lesson adds new mistakes due tomorrow and advances topic`
  - `warmup mistake repeated → reset to step 0`
  - `evaluation null → lesson saved without scores, level unchanged`
  - `overridePlacement rejects jumping two levels`
  - `friend chat with 2 user turns adds mistakes and memory note, does not advance topic`
  - `prepareFriend returns only last 3 days of notes, max 10, oldest first`
  - `friend chats are ignored by level-up but counted in streak`
- [ ] **Step 2–4:** FAIL → uygula → PASS. Commit `feat: lesson flow`.

### Task 8: Ekranlar

**Files:** Create `src/ui/home.ts`, `src/ui/lesson.ts`, `src/ui/summary.ts`, `src/ui/progress.ts`, `src/ui/settings.ts`, `src/ui/style.css`; Modify `src/main.ts`; Test `tests/ui/*.test.ts` (jsdom)

Her ekran `render(root: HTMLElement, deps): void` biçiminde; `deps` test için sahte verilebilir. Router: `#/`, `#/lesson`, `#/friend`, `#/summary/:id`, `#/progress`, `#/settings`. Mobil öncelikli, büyük dokunma alanları, tek sütun.

- Ana ekran: anahtar yoksa ayarlara yönlendir; seviye yoksa "Seviyeni belirleyelim"; varsa seviye, seri (art arda pratik yapılan gün), "Bugünkü ders: {titleTr}" ve "Bu konuyu atla", yanında ikinci büyük düğme "Arkadaşınla konuş" (`#/friend`, ders ekranını `kind:'friend'` ile, süre göstermeden kullanır); `pendingLevelUp` varsa "B1'e geçmeye hazırsın. Geçelim mi?" Evet/Şimdi değil.
- Ders ekranı: konuşan tarafı gösteren ses göstergesi, süre (13. dakikada "2 dakika kaldı", 15'te otomatik kapanış metni gönderilip bitirilir), "Dersi bitir", altyazı anahtarı (varsayılan kapalı). Hatalar Türkçe: mikrofon izni ("Mikrofon izni gerekiyor. Chrome ayarlarından izin verip tekrar dene."), kota ("Gemini'nin ücretsiz limiti şu an dolu. Biraz sonra tekrar dene."), ağ, geçersiz anahtar.
- Arkadaş sohbeti kapanışı: "Görüşürüz!" ve küçük "Düzeltmeleri gör" bağlantısı (tıklanınca o sohbetin hataları listelenir); puan ve top-3 gösterilmez.
- Özet: en önemli 3 hata (Söylediğin / Doğrusu / Daha doğal), yeni kelimeler, beş ölçüt puanı; `evaluation:null` → "Değerlendirme yapılamadı, ders kaydedildi."; placement sonrası seviye + "Bir alt/üst seviyeden başla".
- İlerleme: seviye geçmişi, tamamlanan konular, en sık 5 hata türü, Dışa aktar / İçe aktar.
- Ayarlar: API anahtarı (maskeli), AI Studio'da anahtar alma kısa Türkçe tarifi ve "faturalandırma bağlama" uyarısı.

- [ ] **Step 1:** Testler: `home shows placement button when level is null`, `home shows today's topic title`, `home shows level-up prompt when pendingLevelUp set`, `summary shows 3 corrections`, `summary shows fallback text when evaluation is null`, `lesson screen shows Turkish mic-denied message on MicError denied`, `settings never renders the key in plain text`, `home shows friend button when level is set`, `friend end screen shows no corrections until 'Düzeltmeleri gör' is tapped`.
- [ ] **Step 2–4:** FAIL → uygula → PASS. Commit `feat: screens`.

### Task 9: Uçtan uca doğrulama ve yayın

- [ ] **Step 1:** `npm test` tamamı PASS; `npm run build` hatasız.
- [ ] **Step 2:** GitHub'a push; Actions yayınlar; Pages adresi HTTPS'ten açılır.
- [ ] **Step 3 (Ömer ile):** Ömer AI Studio'da faturalandırması olmayan yeni bir projeden anahtar oluşturur (adım adım Türkçe tarif verilir), telefonda siteyi açıp ana ekrana ekler, anahtarı girer, seviye belirleme sohbetini yapar.
- [ ] **Step 4:** Bir arkadaş sohbeti yapılır, birkaç saat sonra ikinci sohbette ilkine dönüp dönmediği kontrol edilir. Bir tam ders yapılır; özet ekranı, hata bankası ve ertesi gün ısınma soruları kontrol edilir. Commit/etiket `v1.0`.
