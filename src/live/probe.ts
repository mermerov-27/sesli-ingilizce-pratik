/** Live modellerini doğrudan WebSocket ile dener: hangisinin bu anahtarla bağlanabildiğini bulur. */
export const LIVE_CANDIDATES = [
  'gemini-3.8-live',
  'gemini-live-1',
  'gemini-3.1-flash-live-preview',
  'gemini-2.5-flash-native-audio-preview-12-2025',
];

const ENDPOINT = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

export interface ProbeResult { model: string; ok: boolean; detail: string }

async function dataText(d: unknown): Promise<string> {
  if (typeof d === 'string') return d;
  if (d && typeof (d as Blob).text === 'function') return (d as Blob).text();
  if (d instanceof ArrayBuffer) return new TextDecoder().decode(d);
  return String(d);
}

export function probeLiveModel(
  apiKey: string, model: string, WS: typeof WebSocket = WebSocket, timeoutMs = 8000,
): Promise<ProbeResult> {
  return new Promise((resolve) => {
    let done = false;
    let opened = false;
    let ws: WebSocket;
    const finish = (ok: boolean, detail: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { ws.close(); } catch { /* yok */ }
      resolve({ model, ok, detail });
    };
    const timer = setTimeout(() => finish(false, 'timeout'), timeoutMs);
    try {
      ws = new WS(`${ENDPOINT}?key=${encodeURIComponent(apiKey)}`);
    } catch (e) {
      finish(false, `constructor: ${String(e)}`);
      return;
    }
    ws.onopen = () => {
      opened = true;
      ws.send(JSON.stringify({ setup: { model: `models/${model}`, generationConfig: { responseModalities: ['AUDIO'] } } }));
    };
    ws.onmessage = (e: MessageEvent) => {
      void dataText(e.data).then((t) => {
        if (t.includes('setupComplete')) finish(true, 'setupComplete');
      });
    };
    ws.onerror = () => { if (!opened) finish(false, 'handshake error (1006)'); };
    ws.onclose = (e: CloseEvent) => finish(false, `${opened ? '' : 'handshake '}close ${e.code}: ${e.reason || '(no reason)'}`);
  });
}

export async function findWorkingLiveModel(
  apiKey: string, WS: typeof WebSocket = WebSocket, timeoutMs = 8000,
): Promise<{ model: string | null; results: ProbeResult[] }> {
  const results: ProbeResult[] = [];
  for (const m of LIVE_CANDIDATES) {
    const r = await probeLiveModel(apiKey, m, WS, timeoutMs);
    results.push(r);
    if (r.ok) return { model: m, results };
  }
  return { model: null, results };
}
