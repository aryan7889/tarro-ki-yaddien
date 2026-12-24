import type { ConversationEngine, EngineEvent } from './types.ts';
import type { TapeInput } from '../audio/tape.ts';
import type { LiveUtterance } from '../state/types.ts';

/** The parts of the Web Speech API used here; TypeScript does not ship them. */
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(track?: MediaStreamTrack): void;
  abort(): void;
}
interface RecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

/** An open microphone. */
export interface Mic {
  stream?: MediaStream;
  track?: MediaStreamTrack;
  getLevel(): number;
  close(): void;
}

interface Options {
  language: string;
  speakerId: string;
  createRecognition(): Recognition;
  openMic?(): Promise<Mic>;
  /** Records the same microphone, when given one that is switched on. */
  tape?: TapeInput;
  now?(): number;
}

export function browserRecognition(): (new () => Recognition) | undefined {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

async function openBrowserMic(): Promise<Mic> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  return {
    stream,
    track: stream.getAudioTracks()[0],
    getLevel() {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += s * s;
      // Speech sits around 0.02 to 0.2 RMS; the curve lifts quiet voices.
      return Math.min(1, Math.max(0, Math.sqrt(sum / samples.length) - 0.004) ** 0.6 * 2.6);
    },
    close() {
      stream.getTracks().forEach((t) => t.stop());
      void context.close();
    },
  };
}

const PROBLEMS: Record<string, string> = {
  NotAllowedError: 'Microphone access is blocked. Allow it in your browser’s site settings, then resume.',
  NotFoundError: 'No microphone was found. Connect one, then resume.',
  NotReadableError: 'Another app is using the microphone. Close it, then resume.',
  'not-allowed': 'Speech recognition is blocked. Allow the microphone in your browser’s site settings, then resume.',
  'service-not-allowed': 'This browser doesn’t allow speech recognition here. Open the page in Chrome or Edge.',
  network: 'The speech service can’t be reached. Check your connection, or open the page in Chrome or Edge.',
  'audio-capture': 'The microphone stopped working. Check it, then resume.',
  'language-not-supported': 'This language isn’t supported by your browser. Choose another, then resume.',
};
const problemFor = (code: string) => PROBLEMS[code] ?? 'Speech recognition stopped unexpectedly. Resume to try again.';

/** Browsers sometimes never finalise the last words before a silence. */
const SETTLE_MS = 2500;

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

/** Words that match the previous guess have settled; the rest may still change. */
export function splitStable(previous: string, current: string) {
  const a = words(previous), b = words(current);
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  // Always leave the newest word open: recognisers revise it most.
  n = Math.min(n, Math.max(0, b.length - 1));
  return { stable: b.slice(0, n).join(' '), tentative: b.slice(n).join(' ') };
}

/** Real transcription through the browser's own speech recognition. */
export function createSpeechEngine(options: Options): ConversationEngine {
  const { createRecognition, openMic = openBrowserMic, now = () => performance.now() } = options;
  const listeners = new Set<(e: EngineEvent) => void>();
  const emit = (e: EngineEvent) => listeners.forEach((l) => l(e));

  let language = options.language;
  let speakerId = options.speakerId;
  let running = false;
  let muted = false;
  let elapsedBefore = 0;
  let resumedAt = 0;
  let mic: Mic | null = null;
  let recognition: Recognition | null = null;
  /** Bumped on every open and close, so late async results can tell they are stale. */
  let session = 0;
  let live: LiveUtterance | null = null;
  let previous = '';
  let quickEnds = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;

  const elapsed = () => elapsedBefore + (running ? now() - resumedAt : 0);

  function close() {
    session++;
    clearTimeout(retry);
    clearTimeout(settle);
    const r = recognition;
    recognition = null;
    if (r) {
      r.onresult = r.onerror = r.onend = null;
      r.abort();
    }
    options.tape?.detach();
    mic?.close();
    mic = null;
    live = null;
    previous = '';
  }

  function halt() {
    close();
    elapsedBefore = elapsed();
    running = false;
  }

  function fail(code: string) {
    halt();
    emit({ type: 'problem', message: problemFor(code) });
  }

  async function open() {
    const mine = ++session;
    quickEnds = 0;
    try {
      const opened = await openMic();
      if (mine !== session) { opened.close(); return; }
      mic = opened;
      if (opened.stream) options.tape?.attach(opened.stream, elapsed());
      listen(mine);
    } catch (error) {
      if (mine === session) fail(error instanceof Error ? error.name : '');
    }
  }

  function listen(mine: number) {
    const r = createRecognition();
    recognition = r;
    r.lang = language;
    r.continuous = true;
    r.interimResults = true;
    const startedAt = now();

    r.onresult = (e) => {
      quickEnds = 0;
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i]!;
        const text = result[0].transcript.trim();
        if (result.isFinal) finish(text);
        else interim += ` ${text}`;
      }
      interim = interim.trim();
      if (!interim) return;
      // Only new words postpone settling; a repeated guess does not.
      if (interim !== previous) {
        clearTimeout(settle);
        settle = setTimeout(restart, SETTLE_MS);
      }
      const isNew = !live;
      live = {
        ...(live ?? { id: crypto.randomUUID(), speakerId, startMs: elapsed() }),
        ...splitStable(previous, interim),
      };
      previous = interim;
      if (isNew) emit({ type: 'speaker', speakerId });
      emit({ type: 'partial', utterance: live });
    };
    r.onerror = ({ error }) => {
      // Silence is normal, and `aborted` is us; `onend` follows and restarts.
      if (error !== 'no-speech' && error !== 'aborted') fail(error);
    };
    r.onend = () => {
      if (mine !== session) return;
      // Browsers end a session after a silence or about a minute. Keep going,
      // but do not spin if it ends the moment it starts.
      if (live) finish(previous);
      quickEnds = now() - startedAt < 1000 ? quickEnds + 1 : 0;
      if (quickEnds > 5) { fail(''); return; }
      retry = setTimeout(() => listen(mine), quickEnds * 300);
    };
    try {
      if (mic?.track) r.start(mic.track);
      else r.start();
    } catch (error) {
      fail(error instanceof Error ? error.name : '');
    }
  }

  function finish(text: string) {
    clearTimeout(settle);
    const base = live ?? { id: crypto.randomUUID(), speakerId, startMs: elapsed() };
    live = null;
    previous = '';
    if (text) {
      emit({ type: 'final', segment: { id: base.id, speakerId: base.speakerId, startMs: base.startMs, text: text[0]!.toUpperCase() + text.slice(1) } });
    }
    emit({ type: 'speaker', speakerId: null });
  }

  /** Close the current line and listen afresh, on the same microphone. */
  function restart() {
    if (!recognition) return;
    if (live) finish(previous);
    recognition.onresult = recognition.onerror = recognition.onend = null;
    recognition.abort();
    // The aborted session needs a moment to let go of the audio.
    const mine = session;
    clearTimeout(retry);
    retry = setTimeout(() => { if (mine === session) listen(mine); }, 120);
  }

  function begin() {
    resumedAt = now();
    running = true;
    if (!muted) void open();
  }

  return {
    simulated: false,
    start() { elapsedBefore = 0; begin(); },
    pause() { if (running) halt(); },
    resume() { if (!running) begin(); },
    stop() { if (running) halt(); },
    setMuted(value) {
      if (muted === value) return;
      muted = value;
      if (!running) return;
      if (muted) close();
      else void open();
    },
    addParticipant(id) { emit({ type: 'presence', participantId: id, connected: true }); },
    setSpeaker(id) {
      if (id === speakerId) return;
      if (live) restart();
      speakerId = id;
    },
    setLanguage(value) {
      if (value === language) return;
      language = value;
      restart();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getLevel: () => mic?.getLevel() ?? 0,
  };
}
