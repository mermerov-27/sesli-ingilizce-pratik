import type { Criterion, MistakeType } from '../types';

export const CRITERION_TR: Record<Criterion, string> = {
  range: 'Kelime çeşitliliği', accuracy: 'Dilbilgisi doğruluğu', fluency: 'Akıcılık',
  interaction: 'Sohbeti sürdürme', coherence: 'Tutarlılık',
};

export const MISTAKE_TR: Record<MistakeType, string> = {
  tense: 'Zaman (tense)', article: 'Artikel (a/an/the)', preposition: 'Edat (in/on/at)',
  word_choice: 'Kelime seçimi', word_order: 'Kelime sırası', agreement: 'Özne-fiil uyumu',
  plural: 'Çoğul/sayılabilirlik', pronunciation: 'Telaffuz', other: 'Diğer',
};

export const scoreToLevel = (v: number): string => ['A1', 'A1', 'A2', 'B1', 'B2', 'C1'][Math.round(v)] ?? 'C1';
