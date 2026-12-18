import { startMic as realStartMic } from '../audio/mic';
import { createPlayer as realCreatePlayer } from '../audio/player';
import { evaluateTranscript, makeGeminiGenerate, type Generate } from '../assess/evaluate';
import { buildFriendPrompt, buildLessonPrompt, buildPlacementPrompt, HINT_TEXT, KICKOFF_TEXT, SLOW_SPEECH_RULE, WRAP_UP_TEXT } from '../curriculum/prompts';
import { LIVE_MODEL } from '../config';
import { describeKeyCheck, listModelsFn } from '../live/models';
import { defaultConnect, LiveError, LiveSession, type LiveConnectFn } from '../live/session';
import type { LessonController } from '../ui/lesson';
import { addLesson } from '../storage/db';
import { finishLesson, type PreparedFriend, type PreparedLesson } from './runLesson';

export interface ControllerDeps {
  startMic: typeof realStartMic;
  createPlayer: typeof realCreatePlayer;
  connect: LiveConnectFn;
  generate: Generate;
  liveModel?: string;
  /** Seçilen model bulunamayıp varsayılana dönüldüğünde çağrılır (kayıtlı modeli silmek için). */
  onModelFallback?: () => void;
  /** Bağlantı kurulamazsa hatayı açıklamak için anahtarı ayrıca dener. */
  diagnose?: () => Promise<string>;
  /** Ayarlardaki "Daha yavaş konuşsun". */
  slowSpeech?: boolean;
  /** Öğrenci ara verince beklenen sessizlik (ms). */
  silenceMs?: number;
}

export function realDeps(
  apiKey: string, liveModel?: string, onModelFallback?: () => void, slowSpeech = false, silenceMs?: number,
): ControllerDeps {
  return {
    slowSpeech, silenceMs,
    startMic: realStartMic, createPlayer: realCreatePlayer,
    connect: defaultConnect(apiKey), generate: makeGeminiGenerate(apiKey), liveModel, onModelFallback,
    diagnose: () => describeKeyCheck(listModelsFn(apiKey), liveModel ?? LIVE_MODEL),
  };
}

function systemPrompt(p: PreparedLesson | PreparedFriend, now: Date): string {
  if (p.kind === 'placement') return buildPlacementPrompt();
  if (p.kind === 'lesson') return buildLessonPrompt(p);
  return buildFriendPrompt({ level: p.level, now, memoryNotes: p.memoryNotes, recentOpenings: p.recentOpenings });
}

/** Mikrofonu, hoparlörü ve Gemini Live oturumunu bağlar; bitişte dersi kaydedip değerlendirir. */
export async function createLessonController(args: {
  prepared: PreparedLesson | PreparedFriend; apiKey: string; deps?: ControllerDeps;
}): Promise<LessonController> {
  const { prepared } = args;
  const deps = args.deps ?? realDeps(args.apiKey);
  const startedAt = new Date();
  const player = deps.createPlayer();
  const makeSession = (model?: string) => new LiveSession({
    apiKey: args.apiKey,
    systemPrompt: systemPrompt(prepared, startedAt) + (deps.slowSpeech ? `\n\n${SLOW_SPEECH_RULE}` : ''),
    connect: deps.connect, model,
    waitForPlayback: () => player.whenDrained(), silenceMs: deps.silenceMs,
  });
  let session = makeSession(deps.liveModel);
  let mic: { stop(): void } | null = null;
  try {
    mic = await deps.startMic((buf) => session.sendAudio(buf));
    try {
      await session.start();
    } catch (e) {
      if (!(e instanceof LiveError && e.kind === 'model') || !deps.liveModel || deps.liveModel === LIVE_MODEL) throw e;
      deps.onModelFallback?.();
      session = makeSession(LIVE_MODEL);
      await session.start();
    }
  } catch (e) {
    mic?.stop();
    player.close();
    await session.end();
    if (e instanceof LiveError && deps.diagnose) {
      throw new LiveError(e.kind, `${e.message} | ${await deps.diagnose()}`);
    }
    throw e;
  }
  session.sendText(KICKOFF_TEXT);

  let endPromise: Promise<string> | null = null;
  const ctrl: LessonController = {
    onSpeaker: () => {},
    onTurn: () => {},
    onError: () => {},
    pause() {
      session.pause();
      mic?.stop();
      mic = null;
      player.interrupt();
    },
    async resume() {
      if (!session.isPaused) return;
      mic = await deps.startMic((buf) => session.sendAudio(buf));
      try {
        await session.resume();
      } catch (e) {
        mic.stop();
        mic = null;
        throw e;
      }
    },
    hint() {
      session.sendText(HINT_TEXT);
    },
    wrapUp() {
      if (prepared.kind !== 'friend') session.sendText(WRAP_UP_TEXT);
    },
    end() {
      endPromise ??= (async () => {
        mic?.stop();
        const transcript = await session.end();
        player.close();
        let evalError: string | undefined;
        const lesson = await finishLesson({
          kind: prepared.kind,
          level: prepared.kind === 'placement' ? null : prepared.level,
          topic: prepared.kind === 'lesson' ? prepared.topic : undefined,
          warmup: prepared.kind === 'lesson' ? prepared.warmup : [],
          transcript,
          startedAt: startedAt.toISOString(),
          endedAt: new Date().toISOString(),
          evaluate: (t, level, kind) => evaluateTranscript(t, level, kind, deps.generate, undefined, (m) => { evalError = m; }),
        });
        if (lesson.counted && !lesson.evaluation && evalError) await addLesson({ ...lesson, evaluationError: evalError });
        return lesson.id;
      })();
      return endPromise;
    },
  };
  session.onAudio = (buf) => player.play(buf);
  session.onInterrupted = () => player.interrupt();
  session.onSpeaker = (w) => ctrl.onSpeaker(w);
  session.onTurn = (t) => ctrl.onTurn(t);
  session.onError = (e) => ctrl.onError(e);
  return ctrl;
}
