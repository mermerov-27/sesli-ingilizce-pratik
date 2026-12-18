// Model adları tek yerde. Varsayılanlar; uygulama açılışta anahtarla mevcut modelleri
// listeleyip en yeni yerel ses (Live) modelini seçebilir (bkz. live/models.ts).
export const LIVE_MODEL = 'gemini-live-1';
/** Değerlendirme için denenecek metin modelleri (ilk çalışan kullanılır). */
export const TEXT_MODELS = ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];

export const LESSON_MAX_MS = 15 * 60_000;
export const LESSON_WARN_MS = 13 * 60_000;
export const PLACEMENT_TARGET_MS = 5 * 60_000;
export const SILENCE_NUDGE_MS = 8000;
export const MAX_CONSECUTIVE_NUDGES = 3;
export const MIN_USER_TURNS = 3;
export const FRIEND_MIN_USER_TURNS = 2;
export const FRIEND_MEMORY_DAYS = 3;
export const FRIEND_MEMORY_MAX_NOTES = 10;
export const SRS_INTERVAL_DAYS = [1, 3, 7, 14] as const;
export const TIME_ZONE = 'Europe/Istanbul';

/** Öğrenci düşünürken verdiği arada öğretmenin araya girmeden beklediği sessizlik (ms). */
export type PauseTolerance = 'short' | 'normal' | 'long';
export const PAUSE_SILENCE_MS: Record<PauseTolerance, number> = { short: 1200, normal: 2500, long: 4000 };
