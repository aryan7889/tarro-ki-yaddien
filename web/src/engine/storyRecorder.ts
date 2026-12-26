import { api } from '../api.ts';
import { createLiveWords } from './liveWords.ts';
import type { ConversationEngine, EngineEvent } from './types.ts';

const FORMATS = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const TICK_MS = 250;

export interface StoryRecorder extends ConversationEngine {
  /** Ask for the microphone. Call it straight from a tap, and start() after it succeeds. */
  open(): Promise<void>;
  /** The whole recording as one file, once it has stopped. */
  recording(): Promise<Blob>;
}

interface Options {
  conversationId: string;
  /** On a board the words go through its own private endpoint. */
  board: boolean;
  speakerId: string;
  language: string;
  onLiveWords(available: boolean): void;
  /** The phone took the microphone away, for example for a call. What was said so far is kept. */
  onCutOff(): void;
  /** Each second of sound, so it can be kept in case the page closes. */
  onPiece(piece: Blob): void;
}

/**
 * Records one person's story as one file. Pausing and muting do not split it, so its times stay simple.
 * The same sound is sent on for live words, but a problem there never touches the recording.
 */
export function createStoryRecorder(options: Options): StoryRecorder {
  const listeners = new Set<(e: EngineEvent) => void>();
  const emit = (e: EngineEvent) => listeners.forEach((l) => l(e));
  let language = options.language;
  let muted = false;
  let running = false;
  let elapsedBefore = 0;
  let resumedAt = 0;
  const elapsed = () => elapsedBefore + (running ? performance.now() - resumedAt : 0);

  let context: AudioContext | null = null;
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let analyser: AnalyserNode | null = null;
  let samples = new Float32Array(1024);
  let timer: ReturnType<typeof setInterval> | undefined;
  let lock: WakeLockSentinel | null = null;
  let result: Promise<Blob> = Promise.reject(new Error('Nothing was recorded.'));
  result.catch(() => {});
  let attempt = 0;

  const words = createLiveWords({
    speakerId: options.speakerId, emit, elapsed, onAvailable: options.onLiveWords,
    send: (state, sound) => api.live(options.conversationId, options.board, language, state, sound),
  });
  const track = () => stream?.getAudioTracks()[0];
  const listen = () => {
    const on = running && !muted;
    const t = track();
    if (t) t.enabled = on;
    if (on) words.on();
  };

  /** Phones stop sound and screen locks when the page is hidden. */
  async function wake() {
    if (document.hidden || !context) return;
    if (context.state !== 'running') void context.resume();
    if (!lock || lock.released) lock = (await navigator.wakeLock?.request('screen').catch(() => null)) ?? null;
    if (!context) release();
  }
  function release() { void lock?.release(); lock = null; }

  function close() {
    attempt++;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', wake);
    stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    void context?.close();
    context = null;
    stream = null;
    analyser = null;
    release();
  }

  return {
    simulated: false,
    async open() {
      close();
      const mine = attempt;
      if (!navigator.mediaDevices) throw new DOMException('Not a secure page', 'SecurityError');
      // Made before waiting for anything: iPhones only allow sound that starts with the tap.
      const sound = (context = new AudioContext());
      void sound.resume();
      try {
        const opened = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        if (mine !== attempt) { opened.getTracks().forEach((t) => t.stop()); return; }
        stream = opened;
        const source = sound.createMediaStreamSource(opened);
        analyser = sound.createAnalyser();
        samples = new Float32Array(analyser.fftSize = 1024);
        source.connect(analyser);
        try {
          await sound.audioWorklet.addModule('/pcm-worklet.js');
          const pcm = new AudioWorkletNode(sound, 'pcm', { numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
          pcm.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => words.hear(data);
          // The node is silent, but some browsers only run what leads to the speakers.
          source.connect(pcm).connect(sound.destination);
        } catch { options.onLiveWords(false); }
      } catch (error) {
        if (mine === attempt) close();
        throw error;
      }
    },
    start() {
      if (!stream) return;
      const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
      const r = (recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 }));
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) { chunks.push(e.data); options.onPiece(e.data); } };
      result = new Promise((done) => { r.onstop = () => done(new Blob(chunks, { type: r.mimeType })); });
      track()!.onended = () => { if (recorder === r) options.onCutOff(); };
      elapsedBefore = 0;
      resumedAt = performance.now();
      running = true;
      listen();
      // In pieces, so that a phone that runs out of memory or time still has what was said.
      r.start(1000);
      timer = setInterval(() => void words.tick(), TICK_MS);
      document.addEventListener('visibilitychange', wake);
      void wake();
    },
    pause() {
      if (!running) return;
      elapsedBefore = elapsed();
      running = false;
      if (recorder?.state === 'recording') recorder.pause();
      words.pause();
      listen();
    },
    resume() {
      if (running || !recorder) return;
      resumedAt = performance.now();
      running = true;
      listen();
      if (recorder.state === 'paused') recorder.resume();
    },
    stop() {
      if (!recorder) { close(); return; }
      elapsedBefore = elapsed();
      running = false;
      if (recorder.state !== 'inactive') recorder.stop();
      recorder = null;
      words.end();
      close();
    },
    setMuted(value) {
      if (muted === value) return;
      muted = value;
      if (muted && running) words.pause();
      listen();
    },
    setLanguage(value) { language = value; },
    addParticipant() {},
    recording: () => result,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    getLevel() {
      if (!analyser || !running || muted) return 0;
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += s * s;
      // The same curve as the speech engine: it lifts quiet voices.
      return Math.min(1, Math.max(0, Math.sqrt(sum / samples.length) - 0.004) ** 0.6 * 2.6);
    },
  };
}
