import { GoogleGenAI } from '@google/genai';
import { LIVE_MODEL } from '../config';

export interface ModelInfo { name?: string; supportedActions?: string[] }

const version = (name: string): number[] =>
  (name.match(/gemini-(\d+(?:\.\d+)*)/)?.[1] ?? '0').split('.').map(Number);

function cmp(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Live sohbet için modeli seçer: listelenmişse kararlı varsayılan, yoksa en yeni kararlı "live"/"native-audio" modeli. */
export function pickLiveModel(models: ModelInfo[]): string | null {
  const named = models
    .filter((m) => m.name && /(^|[-/])live([-.]|$)|native-audio/.test(m.name) && !/tts/.test(m.name))
    .map((m) => ({ id: m.name!.replace(/^models\//, ''), bidi: !!m.supportedActions?.includes('bidiGenerateContent') }));
  const withBidi = named.filter((m) => m.bidi);
  const pool = (withBidi.length ? withBidi : named).map((m) => m.id);
  if (pool.length === 0) return null;
  if (pool.includes(LIVE_MODEL)) return LIVE_MODEL;
  return pool.sort((a, b) =>
    (a.includes('preview') ? 1 : 0) - (b.includes('preview') ? 1 : 0) || cmp(version(b), version(a)))[0];
}

export async function discoverLiveModel(apiKey: string): Promise<string | null> {
  try {
    const ai = new GoogleGenAI({ apiKey });
    const all: ModelInfo[] = [];
    for await (const m of await ai.models.list()) all.push(m);
    return pickLiveModel(all);
  } catch {
    return null;
  }
}

/** Anahtarı REST ile dener; bağlantı hatalarını teşhis etmek için kısa bir özet döner. */
export async function describeKeyCheck(list: () => Promise<ModelInfo[]>, liveModel: string): Promise<string> {
  try {
    const models = await list();
    const id = (m: ModelInfo) => m.name?.replace(/^models\//, '') ?? '?';
    const listed = models.some((m) => id(m) === liveModel);
    const bidi = models.filter((m) => m.supportedActions?.includes('bidiGenerateContent')).map(id);
    const base = `REST ok (${models.length} models), live model ${liveModel} listed: ${listed ? 'yes' : 'no'}; bidi: ${bidi.join(', ') || 'none'}`;
    return bidi.length ? base : `${base}; all: ${models.map(id).join(', ')}`;
  } catch (e) {
    return `REST failed: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export function listModelsFn(apiKey: string): () => Promise<ModelInfo[]> {
  return async () => {
    const ai = new GoogleGenAI({ apiKey });
    const all: ModelInfo[] = [];
    for await (const m of await ai.models.list()) all.push(m);
    return all;
  };
}

/** Değerlendirme için metin modelleri: generateContent destekleyen kararlı flash modelleri, en yeni önce. */
export function pickTextModels(models: ModelInfo[]): string[] {
  return models
    .filter((m) => m.name && m.supportedActions?.includes('generateContent'))
    .map((m) => m.name!.replace(/^models\//, ''))
    .filter((id) => /^gemini-\d+(\.\d+)*-flash(-lite)?$/.test(id))
    .sort((a, b) => cmp(version(b), version(a)) || (a.endsWith('-lite') ? 1 : 0) - (b.endsWith('-lite') ? 1 : 0));
}
