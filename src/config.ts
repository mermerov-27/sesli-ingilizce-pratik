// Model adları tek yerde. Varsayılanlar; uygulama açılışta anahtarla mevcut modelleri
// listeleyip en yeni yerel ses (Live) modelini seçebilir (bkz. live/models.ts).
export const LIVE_MODEL = 'gemini-2.5-flash-native-audio-preview-12-2025';
export const TEXT_MODEL = 'gemini-flash-latest';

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
