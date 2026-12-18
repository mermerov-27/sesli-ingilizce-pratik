export type Level = 'A1' | 'A2' | 'B1' | 'B2';
export const LEVELS: Level[] = ['A1', 'A2', 'B1', 'B2'];
export type Criterion = 'range' | 'accuracy' | 'fluency' | 'interaction' | 'coherence';
export const CRITERIA: Criterion[] = ['range', 'accuracy', 'fluency', 'interaction', 'coherence'];
/** 1=A1, 2=A2, 3=B1, 4=B2, 5=C1+ ; ondalık olabilir */
export type Scores = Record<Criterion, number>;
export type MistakeType =
  | 'tense' | 'article' | 'preposition' | 'word_choice' | 'word_order'
  | 'agreement' | 'plural' | 'pronunciation' | 'other';
export const MISTAKE_TYPES: MistakeType[] = [
  'tense', 'article', 'preposition', 'word_choice', 'word_order',
  'agreement', 'plural', 'pronunciation', 'other',
];
export interface Mistake {
  id: string; said: string; correct: string; natural: string; type: MistakeType;
  createdAt: string; step: number; dueAt: string; sourceLessonId?: string;
}
export type EvaluatedMistake = Omit<Mistake, 'id' | 'createdAt' | 'step' | 'dueAt' | 'sourceLessonId'>;
export interface Evaluation {
  scores: Scores; estimatedLevel: Level; mistakes: EvaluatedMistake[]; top3: number[];
  newWords: string[]; summaryTr: string; memoryNoteEn?: string;
}
export interface TranscriptTurn { role: 'user' | 'model'; text: string; at: number; }
export type SessionKind = 'placement' | 'lesson' | 'friend';
export interface Lesson {
  id: string; kind: SessionKind; topicId?: string; level: Level | null;
  startedAt: string; endedAt: string; transcript: TranscriptTurn[];
  evaluation: Evaluation | null; counted: boolean;
  /** Değerlendirme yapılamadıysa nedeni (teşhis için). */
  evaluationError?: string;
}
export interface Profile {
  level: Level | null; topicIndex: Record<Level, number>; skipped: string[];
  levelSince: string | null; pendingLevelUp: Level | null;
}
export interface Topic { id: string; level: Level; titleTr: string; scenarioEn: string; }
