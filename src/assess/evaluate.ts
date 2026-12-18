import { listModelsFn, pickTextModels } from '../live/models';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { TEXT_MODELS } from '../config';
import type {
  Evaluation, EvaluatedMistake, Level, MistakeType, SessionKind, TranscriptTurn,
} from '../types';
import { CRITERIA, LEVELS, MISTAKE_TYPES } from '../types';

export type Generate = (prompt: string) => Promise<string>;

const score = { type: 'number', minimum: 1, maximum: 5 };

export const EVALUATION_SCHEMA = {
  type: 'object',
  properties: {
    scores: {
      type: 'object',
      properties: Object.fromEntries(CRITERIA.map((c) => [c, score])),
      required: CRITERIA,
    },
    estimatedLevel: { type: 'string', enum: LEVELS },
    mistakes: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        properties: {
          said: { type: 'string' },
          correct: { type: 'string' },
          natural: { type: 'string' },
          type: { type: 'string', enum: MISTAKE_TYPES },
        },
        required: ['said', 'correct', 'natural', 'type'],
      },
    },
    top3: { type: 'array', maxItems: 3, items: { type: 'integer', minimum: 0 } },
    newWords: { type: 'array', items: { type: 'string' } },
    summaryTr: { type: 'string' },
    memoryNoteEn: { type: 'string' },
  },
  required: ['scores', 'estimatedLevel', 'mistakes', 'top3', 'newWords', 'summaryTr'],
} as const;

export function buildEvaluationPrompt(t: TranscriptTurn[], level: Level | null, kind: SessionKind): string {
  const transcript = t.map((x) => `${x.role === 'user' ? 'LEARNER' : 'TUTOR'}: ${x.text}`).join('\n');
  const lines = [
    'You are an experienced English speaking examiner. Below is a transcript of a spoken conversation',
    'between an English learner (a Turkish speaker) and an AI conversation partner.',
    'The LEARNER lines are speech-to-text transcriptions, so ignore punctuation and capitalisation.',
    `The learner's current level is ${level ?? 'unknown (this is a placement conversation)'}.`,
    '',
    'Evaluate ONLY the LEARNER lines, using the CEFR qualitative aspects of spoken language use.',
    'Score each criterion from 1 to 5 (1=A1, 2=A2, 3=B1, 4=B2, 5=C1 or above; decimals allowed):',
    'range (vocabulary and structures), accuracy (grammar), fluency (length and ease of turns),',
    'interaction (keeping the conversation going, answering and asking), coherence (linking ideas).',
    'Give estimatedLevel as one of A1, A2, B1, B2.',
    '',
    'List at most 8 real mistakes. For each: said (what the learner said), correct (minimal correction),',
    'natural (how a native speaker would naturally say it), type (one of: ' + MISTAKE_TYPES.join(', ') + ').',
    'top3: indexes into mistakes of the 3 most useful ones to learn (fewer if fewer mistakes).',
    'If the learner used a Turkish word, do NOT count it as a mistake; add "turkish → english" to newWords.',
    'Also add to newWords useful English words the tutor taught.',
    'summaryTr: 1–2 warm, encouraging sentences in Turkish about how the learner did.',
  ];
  if (kind === 'friend') {
    lines.push(
      'memoryNoteEn: 1–2 sentences in English about what the learner said about their day, plans or life',
      '(e.g. "He had lunch at a restaurant near work and plans to read a book tonight."). This is used by',
      'the friend to remember the conversation later.',
    );
  }
  lines.push('', 'Transcript:', transcript);
  return lines.join('\n');
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const inRange = (v: unknown) => typeof v === 'number' && v >= 1 && v <= 5;

export function parseEvaluation(raw: string): Evaluation {
  const d: unknown = JSON.parse(raw);
  if (!isObj(d) || !isObj(d.scores)) throw new Error('scores missing');
  const scores = d.scores;
  if (!CRITERIA.every((c) => inRange(scores[c]))) throw new Error('score out of range');
  if (!LEVELS.includes(d.estimatedLevel as Level)) throw new Error('bad level');
  if (!Array.isArray(d.mistakes)) throw new Error('mistakes missing');
  const mistakes: EvaluatedMistake[] = d.mistakes.map((m: unknown) => {
    if (!isObj(m) || typeof m.said !== 'string' || typeof m.correct !== 'string') throw new Error('bad mistake');
    const type = MISTAKE_TYPES.includes(m.type as MistakeType) ? (m.type as MistakeType) : 'other';
    return { said: m.said, correct: m.correct, natural: typeof m.natural === 'string' ? m.natural : m.correct, type };
  });
  const top3 = Array.isArray(d.top3) ? d.top3 : [];
  if (!top3.every((i) => Number.isInteger(i) && i >= 0 && i < mistakes.length)) throw new Error('bad top3');
  const ev: Evaluation = {
    scores: Object.fromEntries(CRITERIA.map((c) => [c, scores[c] as number])) as Evaluation['scores'],
    estimatedLevel: d.estimatedLevel as Level,
    mistakes,
    top3: top3.slice(0, 3) as number[],
    newWords: Array.isArray(d.newWords) ? d.newWords.filter((w): w is string => typeof w === 'string') : [],
    summaryTr: typeof d.summaryTr === 'string' ? d.summaryTr : '',
  };
  if (typeof d.memoryNoteEn === 'string' && d.memoryNoteEn.trim()) ev.memoryNoteEn = d.memoryNoteEn.trim();
  return ev;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout after ${ms} ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

export async function evaluateTranscript(
  t: TranscriptTurn[], level: Level | null, kind: SessionKind, generate: Generate, budgetMs = 150_000,
  onError: (message: string) => void = () => {},
): Promise<Evaluation | null> {
  const prompt = buildEvaluationPrompt(t, level, kind);
  let lastErr = '';
  const run = async (): Promise<Evaluation | null> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return parseEvaluation(await generate(prompt));
      } catch (e) {
        lastErr = e instanceof Error ? e.message : String(e);
        onError(lastErr); // bir kez yeniden dene
      }
    }
    return null;
  };
  try {
    return await withTimeout(run(), budgetMs);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    onError(lastErr ? `${msg}; önceki deneme:\n${lastErr}` : msg);
    return null;
  }
}

export type TextCall = (model: string, prompt: string) => Promise<string>;

/** Gemini 3 ve sonrası varsayılan olarak uzun düşünür; değerlendirme için kısa düşünmek yeterli ve çok daha hızlı. */
export function textConfigFor(model: string): {
  responseMimeType: string; responseJsonSchema: unknown; thinkingConfig?: { thinkingLevel: ThinkingLevel };
} {
  const v = Number(model.match(/gemini-(\d+)/)?.[1] ?? NaN);
  const modern = /latest$/.test(model) || v >= 3;
  return {
    responseMimeType: 'application/json', responseJsonSchema: EVALUATION_SCHEMA,
    ...(modern ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
  };
}

function sdkCall(apiKey: string): TextCall {
  const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
  return async (model, prompt) => {
    const config = textConfigFor(model);
    try {
      return (await ai.models.generateContent({ model, contents: prompt, config })).text ?? '';
    } catch (e) {
      // Model düşünme ayarını tanımıyorsa ayarsız bir kez daha dene.
      if (!config.thinkingConfig || !/thinking/i.test(String(e))) throw e;
      const { thinkingConfig: _, ...plain } = config;
      return (await ai.models.generateContent({ model, contents: prompt, config: plain })).text ?? '';
    }
  };
}

/** Sırayla metin modellerini dener: önce anahtarın model listesinde bulunanlar, sonra sabit liste; ilk çalışanı hatırlar. */
export function makeGeminiGenerate(
  apiKey: string, models: string[] = TEXT_MODELS, call: TextCall = sdkCall(apiKey), callTimeoutMs = 60_000,
  discover: () => Promise<string[]> = async () => pickTextModels(await listModelsFn(apiKey)()),
): Generate {
  let chain: string[] | null = null;
  let start = 0;
  return async (prompt) => {
    if (!chain) {
      const found = await withTimeout(discover(), 15_000).catch(() => [] as string[]);
      chain = [...found, ...models.filter((m) => !found.includes(m))];
    }
    const errors: string[] = [];
    for (let i = start; i < chain.length; i++) {
      try {
        const out = await withTimeout(call(chain[i], prompt), callTimeoutMs);
        start = i;
        return out;
      } catch (e) {
        errors.push(`${chain[i]}: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`);
      }
    }
    start = 0;
    throw new Error(errors.join('\n'));
  };
}

/** Ayarlar → "Değerlendirmeyi test et": her modeli küçük bir gerçek değerlendirmeyle dener, süreyi ya da hatayı gösterir. */
export async function probeTextModels(models: string[], call: TextCall, timeoutMs = 60_000): Promise<string[]> {
  const prompt = buildEvaluationPrompt([
    { role: 'model', text: 'What did you do yesterday?', at: 0 },
    { role: 'user', text: 'Yesterday I go to the market and buyed apples.', at: 1 },
  ], 'A2', 'lesson');
  const out: string[] = [];
  for (const m of models) {
    const t0 = Date.now();
    try {
      await withTimeout(call(m, prompt), timeoutMs);
      out.push(`${m}: OK ${((Date.now() - t0) / 1000).toFixed(1)} sn`);
    } catch (e) {
      out.push(`${m}: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)} (${((Date.now() - t0) / 1000).toFixed(1)} sn)`);
    }
  }
  return out;
}

/** Anahtarın listesinden bulunan modeller + sabit yedekler. */
export async function textModelChain(apiKey: string): Promise<string[]> {
  const found = await withTimeout(listModelsFn(apiKey)().then(pickTextModels), 15_000).catch(() => [] as string[]);
  return [...found, ...TEXT_MODELS.filter((m) => !found.includes(m))];
}

export const realTextCall = (apiKey: string): TextCall => sdkCall(apiKey);
