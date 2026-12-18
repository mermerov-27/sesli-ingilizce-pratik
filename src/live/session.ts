import { EndSensitivity, GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { LIVE_MODEL, MAX_CONSECUTIVE_NUDGES, PAUSE_SILENCE_MS, SILENCE_NUDGE_MS } from '../config';
import { buildResumeContext, RESUME_TEXT, SILENCE_NUDGE_TEXT } from '../curriculum/prompts';
import { arrayBufferToBase64, base64ToArrayBuffer } from '../audio/player';
import type { TranscriptTurn } from '../types';

export type LiveErrorKind = 'quota' | 'network' | 'auth' | 'model' | 'unknown';

export class LiveError extends Error {
  constructor(public kind: LiveErrorKind, message: string = kind) {
    super(message);
    this.name = 'LiveError';
  }
}

export interface LiveConnectParams {
  model: string;
  config: {
    responseModalities: Modality[];
    systemInstruction: string;
    inputAudioTranscription: Record<string, never>;
    outputAudioTranscription: Record<string, never>;
    sessionResumption: { handle?: string };
    contextWindowCompression: { slidingWindow: Record<string, never> };
    realtimeInputConfig: {
      automaticActivityDetection: { endOfSpeechSensitivity: EndSensitivity; silenceDurationMs: number; prefixPaddingMs: number };
    };
  };
  callbacks: {
    onopen?: () => void;
    onmessage: (m: LiveServerMessage) => void;
    onerror?: (e: ErrorEvent) => void;
    onclose?: (e: CloseEvent) => void;
  };
}

export interface LiveConnection {
  sendRealtimeInput(p: { audio?: { data: string; mimeType: string }; text?: string }): void;
  sendClientContent(p: { turns: { role: string; parts: { text: string }[] }[]; turnComplete: boolean }): void;
  close(): void;
}

export type LiveConnectFn = (p: LiveConnectParams) => Promise<LiveConnection>;

export function classifyClose(code: number, reason: string): LiveErrorKind | 'drop' {
  if (/quota|exceeded|billing|resource[_ ]exhausted|rate limit/i.test(reason)) return 'quota';
  if (/api[_ ]?key|permission|unauthori[sz]ed|unauthenticated/i.test(reason)) return 'auth';
  if (/not found|not supported|does not support|unsupported model|invalid model/i.test(reason)) return 'model';
  if (code === 1007 || code === 1008) return 'unknown';
  return 'drop';
}

export function defaultConnect(apiKey: string): LiveConnectFn {
  // Live API yalnızca v1beta'da; SDK'nın varsayılanı (v1) el sıkışmada 404 döner.
  const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
  return (p) => ai.live.connect(p) as unknown as Promise<LiveConnection>;
}

export class LiveSession {
  onAudio: (pcm16_24k: ArrayBuffer) => void = () => {};
  onInterrupted: () => void = () => {};
  onTurn: (t: TranscriptTurn) => void = () => {};
  onError: (e: LiveError) => void = () => {};
  /** Kim konuşuyor: arayüz göstergesi için. */
  onSpeaker: (who: 'user' | 'model' | 'idle') => void = () => {};

  private conn: LiveConnection | null = null;
  private readonly connect: LiveConnectFn;
  private readonly model: string;
  private turns: TranscriptTurn[] = [];
  private userBuf = '';
  private modelBuf = '';
  private handle: string | undefined;
  private gotMessageSinceConnect = false;
  private reconnected = false;
  private ending = false;
  private failed = false;
  private paused = false;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private nudges = 0;
  private turnGen = 0;
  private lastCloseDetail = '';
  private readonly t0 = Date.now();

  constructor(private opts: {
    apiKey: string; systemPrompt: string; connect?: LiveConnectFn; model?: string;
    /** Model sırasının sesi çalınırken bekler; 'idle' ve sessizlik sayacı çalma bitince başlar. */
    waitForPlayback?: () => Promise<void>;
    /** Öğrenci sustuktan sonra sıranın bittiğine karar vermeden önce beklenen sessizlik. */
    silenceMs?: number;
  }) {
    this.connect = opts.connect ?? defaultConnect(opts.apiKey);
    this.model = opts.model ?? LIVE_MODEL;
  }

  async start(): Promise<void> {
    try {
      this.conn = await this.open();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn('[live] connect failed', msg, this.lastCloseDetail);
      const full = this.lastCloseDetail ? `${msg} (${this.lastCloseDetail})` : msg;
      const k = classifyClose(0, full);
      throw new LiveError(k === 'drop' ? 'network' : k, full);
    }
  }

  sendAudio(buf: ArrayBuffer): void {
    if (this.ending || this.failed || this.paused) return;
    this.conn?.sendRealtimeInput({ audio: { data: arrayBufferToBase64(buf), mimeType: 'audio/pcm;rate=16000' } });
  }

  sendText(text: string): void {
    if (this.paused) return;
    this.conn?.sendRealtimeInput({ text });
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** Bağlantıyı kapatır (devam anahtarı saklanır); ses ve sessizlik dürtmesi durur. */
  pause(): void {
    if (this.paused || this.ending || this.failed) return;
    this.paused = true;
    this.clearSilence();
    this.turnGen++; // bekleyen 'idle' bildirimini iptal et
    this.flushUser();
    this.flushModel();
    const c = this.conn;
    this.conn = null; // handleClose bunu beklenen kapanış sayar
    try { c?.close(); } catch { /* zaten kapalı */ }
  }

  /** Aynı konuşmaya geri bağlanır; anahtar reddedilirse son konuşmayla yeni oturum açar. */
  async resume(): Promise<void> {
    if (!this.paused || this.ending || this.failed) return;
    let resumed = false;
    let conn: LiveConnection;
    try {
      if (!this.handle) throw new Error('no handle');
      conn = await this.open();
      resumed = true;
    } catch {
      this.handle = undefined;
      try {
        conn = await this.open();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const k = classifyClose(0, msg);
        throw new LiveError(k === 'drop' ? 'network' : k, msg);
      }
    }
    if (this.ending) { try { conn.close(); } catch { /* yok */ } return; }
    this.conn = conn;
    this.paused = false;
    this.reconnected = false;
    this.nudges = 0;
    this.sendText(resumed ? RESUME_TEXT : buildResumeContext(this.turns));
  }

  async end(): Promise<TranscriptTurn[]> {
    this.ending = true;
    this.clearSilence();
    this.flushUser();
    this.flushModel();
    try { this.conn?.close(); } catch { /* zaten kapalı */ }
    this.conn = null;
    return [...this.turns];
  }

  get transcript(): TranscriptTurn[] {
    return [...this.turns];
  }

  private open(): Promise<LiveConnection> {
    this.gotMessageSinceConnect = false;
    return this.connect({
      model: this.model,
      config: {
        responseModalities: [Modality.AUDIO],
        systemInstruction: this.opts.systemPrompt,
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        sessionResumption: this.handle ? { handle: this.handle } : {},
        contextWindowCompression: { slidingWindow: {} },
        // Öğrenci düşünmek için ara verince hemen araya girilmesin.
        realtimeInputConfig: {
          automaticActivityDetection: {
            endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
            silenceDurationMs: this.opts.silenceMs ?? PAUSE_SILENCE_MS.normal,
            prefixPaddingMs: 300,
          },
        },
      },
      callbacks: {
        onmessage: (m) => this.handleMessage(m),
        onclose: (e) => this.handleClose(e),
      },
    });
  }

  private handleMessage(m: LiveServerMessage): void {
    this.gotMessageSinceConnect = true;
    if (m.sessionResumptionUpdate?.resumable && m.sessionResumptionUpdate.newHandle) {
      this.handle = m.sessionResumptionUpdate.newHandle;
    }
    const sc = m.serverContent;
    if (!sc) return;
    if (sc.inputTranscription?.text) {
      this.flushModel();
      this.clearSilence();
      this.turnGen++;
      this.nudges = 0;
      this.userBuf += sc.inputTranscription.text;
      this.onSpeaker('user');
    }
    const parts = sc.modelTurn?.parts ?? [];
    for (const p of parts) {
      if (p.inlineData?.data) {
        this.flushUser();
        this.clearSilence();
        this.turnGen++;
        this.onAudio(base64ToArrayBuffer(p.inlineData.data));
        this.onSpeaker('model');
      }
    }
    if (sc.outputTranscription?.text) {
      this.flushUser();
      this.modelBuf += sc.outputTranscription.text;
    }
    if (sc.interrupted) {
      this.flushModel();
      this.onInterrupted();
    }
    if (sc.turnComplete) {
      this.flushUser();
      this.flushModel();
      const gen = ++this.turnGen;
      void (this.opts.waitForPlayback?.() ?? Promise.resolve()).then(() => {
        if (gen !== this.turnGen || this.ending || this.failed) return; // bu arada yeni bir sıra başladı
        this.onSpeaker('idle');
        this.armSilence();
      });
    }
  }

  private handleClose(e: CloseEvent): void {
    this.lastCloseDetail = `code ${e.code}: ${e.reason || '(no reason)'}`;
    if (this.ending || this.failed) return;
    if (!this.conn) return; // bağlanırken kapandı: start() hatası bunu taşır
    this.clearSilence();
    const kind = classifyClose(e.code, e.reason ?? '');
    const detail = `code ${e.code}: ${e.reason || '(no reason)'}`;
    console.warn('[live] closed', detail);
    if (kind === 'drop' && this.gotMessageSinceConnect && !this.reconnected) {
      this.reconnected = true;
      void this.open().then((c) => { this.conn = c; }, (err) => this.fail('network', `${detail}; reconnect: ${String(err)}`));
      return;
    }
    this.fail(kind === 'drop' ? 'network' : kind, detail);
  }

  private fail(kind: LiveErrorKind, msg?: string): void {
    if (this.failed) return;
    this.failed = true;
    this.flushUser();
    this.flushModel();
    this.onError(new LiveError(kind, msg));
  }

  private armSilence(): void {
    this.clearSilence();
    if (this.nudges >= MAX_CONSECUTIVE_NUDGES || this.ending) return;
    this.silenceTimer = setTimeout(() => {
      this.silenceTimer = null;
      this.nudges++;
      this.sendText(SILENCE_NUDGE_TEXT);
    }, SILENCE_NUDGE_MS);
  }

  private clearSilence(): void {
    if (this.silenceTimer) clearTimeout(this.silenceTimer);
    this.silenceTimer = null;
  }

  private flushUser(): void {
    const text = this.userBuf.trim();
    this.userBuf = '';
    if (text) this.push({ role: 'user', text, at: Date.now() - this.t0 });
  }

  private flushModel(): void {
    const text = this.modelBuf.trim();
    this.modelBuf = '';
    if (text) this.push({ role: 'model', text, at: Date.now() - this.t0 });
  }

  private push(t: TranscriptTurn): void {
    this.turns.push(t);
    this.onTurn(t);
  }
}
