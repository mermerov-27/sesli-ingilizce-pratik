import { GoogleGenAI } from '@google/genai';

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

/** Live (bidiGenerateContent) destekleyen en yeni yerel ses modelini seçer. */
export function pickLiveModel(models: ModelInfo[]): string | null {
  const live = models
    .filter((m) => m.name && /native-audio/.test(m.name) && m.supportedActions?.includes('bidiGenerateContent'))
    .map((m) => m.name!.replace(/^models\//, ''));
  if (live.length === 0) return null;
  return live.sort((a, b) => cmp(version(b), version(a)) || (a.includes('preview') ? 1 : 0) - (b.includes('preview') ? 1 : 0))[0];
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
    const listed = models.some((m) => m.name?.replace(/^models\//, '') === liveModel);
    return `REST ok (${models.length} models), live model ${liveModel} listed: ${listed ? 'yes' : 'no'}`;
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
