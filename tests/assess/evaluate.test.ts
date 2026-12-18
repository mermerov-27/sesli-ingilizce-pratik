import { evaluateTranscript, parseEvaluation, buildEvaluationPrompt } from '../../src/assess/evaluate';
import type { TranscriptTurn } from '../../src/types';

const turns: TranscriptTurn[] = [
  { role: 'model', text: 'Hi! What did you do yesterday?', at: 0 },
  { role: 'user', text: 'I go to cinema yesterday.', at: 1 },
];
const valid = {
  scores: { range: 2, accuracy: 1.5, fluency: 2, interaction: 2.5, coherence: 2 },
  estimatedLevel: 'A2',
  mistakes: [{ said: 'I go to cinema yesterday', correct: 'I went to the cinema yesterday', natural: 'I went to the movies yesterday', type: 'tense' }],
  top3: [0], newWords: ['sinema → cinema'], summaryTr: 'İyi gidiyorsun.',
};

test('valid response is parsed', async () => {
  const ev = await evaluateTranscript(turns, 'A2', 'lesson', async () => JSON.stringify(valid));
  expect(ev?.estimatedLevel).toBe('A2');
  expect(ev?.mistakes[0].type).toBe('tense');
});

test('invalid json then valid json → retries once and returns evaluation', async () => {
  const gen = vi.fn().mockResolvedValueOnce('not json').mockResolvedValueOnce(JSON.stringify(valid));
  const ev = await evaluateTranscript(turns, 'A2', 'lesson', gen);
  expect(ev).not.toBeNull();
  expect(gen).toHaveBeenCalledTimes(2);
});

test('invalid twice → returns null', async () => {
  const gen = vi.fn().mockResolvedValue('{"scores":{}}');
  expect(await evaluateTranscript(turns, 'A2', 'lesson', gen)).toBeNull();
  expect(gen).toHaveBeenCalledTimes(2);
});

test('generate throwing twice → returns null', async () => {
  const gen = vi.fn().mockRejectedValue(new Error('quota'));
  expect(await evaluateTranscript(turns, 'A2', 'lesson', gen)).toBeNull();
});

test('score out of range is rejected', () => {
  expect(() => parseEvaluation(JSON.stringify({ ...valid, scores: { ...valid.scores, accuracy: 7 } }))).toThrow();
});

test('top3 index out of range is rejected', () => {
  expect(() => parseEvaluation(JSON.stringify({ ...valid, top3: [3] }))).toThrow();
});

test('unknown mistake type is mapped to other', () => {
  const ev = parseEvaluation(JSON.stringify({ ...valid, mistakes: [{ ...valid.mistakes[0], type: 'spelling' }] }));
  expect(ev.mistakes[0].type).toBe('other');
});

test('buildEvaluationPrompt includes the transcript and level', () => {
  const p = buildEvaluationPrompt(turns, 'A2', 'lesson');
  expect(p).toContain('A2');
  expect(p).toContain('I go to cinema yesterday.');
});

test('friend evaluation prompt asks for memoryNoteEn; lesson prompt does not', () => {
  expect(buildEvaluationPrompt(turns, 'A2', 'friend')).toContain('memoryNoteEn');
  expect(buildEvaluationPrompt(turns, 'A2', 'lesson')).not.toContain('memoryNoteEn');
});

test('memoryNoteEn is kept when present', () => {
  expect(parseEvaluation(JSON.stringify({ ...valid, memoryNoteEn: 'Ömer had lunch.' })).memoryNoteEn).toBe('Ömer had lunch.');
});

test('makeGeminiGenerate falls back to the next text model when one is unavailable', async () => {
  const { makeGeminiGenerate } = await import('../../src/assess/evaluate');
  const tried: string[] = [];
  const call = async (model: string) => {
    tried.push(model);
    if (model === 'a') throw new Error('models/a is not found');
    return '{"ok":1}';
  };
  const gen = makeGeminiGenerate('k', ['a', 'b', 'c'], call, 40_000, async () => []);
  expect(await gen('p')).toBe('{"ok":1}');
  expect(await gen('p')).toBe('{"ok":1}');
  expect(tried).toEqual(['a', 'b', 'b']); // çalışan model hatırlanır
});

test('evaluateTranscript gives up after the overall time budget', async () => {
  vi.useFakeTimers();
  try {
    const p = evaluateTranscript(turns, 'A2', 'lesson', () => new Promise<string>(() => {}), 90_000);
    await vi.advanceTimersByTimeAsync(90_001);
    expect(await p).toBeNull();
  } finally { vi.useRealTimers(); }
});

test('makeGeminiGenerate moves on when a model call hangs', async () => {
  vi.useFakeTimers();
  try {
    const { makeGeminiGenerate } = await import('../../src/assess/evaluate');
    const call = async (model: string) => (model === 'slow' ? new Promise<string>(() => {}) : 'ok');
    const p = makeGeminiGenerate('k', ['slow', 'fast'], call, 30_000, async () => [])('x');
    await vi.advanceTimersByTimeAsync(30_001);
    expect(await p).toBe('ok');
  } finally { vi.useRealTimers(); }
});

test('evaluateTranscript reports why it failed', async () => {
  const errs: string[] = [];
  await evaluateTranscript(turns, 'A2', 'lesson', async () => { throw new Error('models/x is not found'); }, 90_000, (m) => errs.push(m));
  expect(errs.at(-1)).toContain('models/x is not found');
});

test('makeGeminiGenerate tries models found in the key\'s model list first', async () => {
  const { makeGeminiGenerate } = await import('../../src/assess/evaluate');
  const tried: string[] = [];
  const call = async (m: string) => { tried.push(m); if (m !== 'found-1') throw new Error(`${m} gone`); return 'ok'; };
  const gen = makeGeminiGenerate('k', ['static-a'], call, 1000, async () => ['found-1']);
  expect(await gen('p')).toBe('ok');
  expect(tried).toEqual(['found-1']);
});

test('makeGeminiGenerate reports every model\'s error when all fail', async () => {
  const { makeGeminiGenerate } = await import('../../src/assess/evaluate');
  const call = async (m: string) => { throw new Error(`${m} gone`); };
  const gen = makeGeminiGenerate('k', ['a', 'b'], call, 1000, async () => { throw new Error('list failed'); });
  await expect(gen('p')).rejects.toThrow(/a: a gone[\s\S]*b: b gone/);
});

test('Gemini 3+ text models are asked to think briefly (faster evaluation); older ones are left alone', async () => {
  const { textConfigFor } = await import('../../src/assess/evaluate');
  expect(textConfigFor('gemini-3.8-flash').thinkingConfig).toEqual({ thinkingLevel: 'LOW' });
  expect(textConfigFor('gemini-flash-latest').thinkingConfig).toEqual({ thinkingLevel: 'LOW' });
  expect(textConfigFor('gemini-2.5-flash').thinkingConfig).toBeUndefined();
  expect(textConfigFor('gemini-3.8-flash').responseMimeType).toBe('application/json');
});

test('when the overall budget runs out, the reported error keeps the earlier model errors', async () => {
  vi.useFakeTimers();
  try {
    const errs: string[] = [];
    let n = 0;
    const generate = async () => { n++; if (n === 1) throw new Error('m1: timeout after 60000 ms'); return new Promise<string>(() => {}); };
    const p = evaluateTranscript([{ role: 'user', text: 'hi', at: 0 }], 'A2', 'lesson', generate, 1000, (m) => errs.push(m));
    await vi.advanceTimersByTimeAsync(1001);
    expect(await p).toBeNull();
    expect(errs.at(-1)).toMatch(/timeout after 1000 ms[\s\S]*m1: timeout after 60000 ms/);
  } finally { vi.useRealTimers(); }
});

test('probeTextModels reports each model with its time or error', async () => {
  const { probeTextModels } = await import('../../src/assess/evaluate');
  const call = async (m: string) => { if (m === 'bad') throw new Error('404 gone'); return '{}'; };
  const lines = await probeTextModels(['good', 'bad'], call, 1000);
  expect(lines[0]).toMatch(/^good: OK \d+(\.\d)? sn$/);
  expect(lines[1]).toMatch(/^bad: 404 gone/);
});
