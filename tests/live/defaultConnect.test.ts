import { defaultConnect } from '../../src/live/session';
import { EndSensitivity, Modality } from '@google/genai';

test('defaultConnect opens the Live socket on the v1beta endpoint (v1 returns 404)', async () => {
  const urls: string[] = [];
  const Orig = globalThis.WebSocket;
  globalThis.WebSocket = class {
    onerror: ((e: unknown) => void) | null = null;
    onclose: ((e: unknown) => void) | null = null;
    onopen: (() => void) | null = null;
    onmessage: (() => void) | null = null;
    constructor(u: string) { urls.push(u); setTimeout(() => { this.onerror?.({}); this.onclose?.({ code: 1006, reason: '' }); }, 0); }
    send() {}
    close() {}
  } as unknown as typeof WebSocket;
  try {
    await defaultConnect('K')({
      model: 'gemini-3.8-live',
      config: {
        responseModalities: [Modality.AUDIO], systemInstruction: 's', inputAudioTranscription: {}, outputAudioTranscription: {},
        sessionResumption: {}, contextWindowCompression: { slidingWindow: {} },
        realtimeInputConfig: { automaticActivityDetection: { endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW, silenceDurationMs: 2500, prefixPaddingMs: 300 } },
      },
      callbacks: { onmessage: () => {} },
    }).catch(() => {});
  } finally {
    globalThis.WebSocket = Orig;
  }
  expect(urls[0]).toContain('generativelanguage.v1beta.GenerativeService.BidiGenerateContent');
});
