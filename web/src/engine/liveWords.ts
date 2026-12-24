import type { EngineEvent } from './types.ts';
import type { LiveUtterance } from '../state/types.ts';
import { splitStable } from './speechEngine.ts';

export interface HeardWords { id: string; text: string; final: boolean }
export type LiveState = 'on' | 'paused' | 'end';
export type SendSound = (state: LiveState, sound: Uint8Array<ArrayBuffer>) => Promise<{ events: HeardWords[]; available: boolean }>;

interface Options {
  speakerId: string;
  send: SendSound;
  emit(event: EngineEvent): void;
  elapsed(): number;
  /** Live words work, or not. The recording does not depend on them. */
  onAvailable(available: boolean): void;
}

/** Silence is reported now and then too, so the others see that someone is still recording. */
const HEARTBEAT_MS = 4000;
/** 5 seconds. If the connection is slower than speech, old sound is dropped: these words are only for the screen. */
const MAX_WAITING = 160_000;

/** Sends sound in order, one request at a time, and turns the answers into the words on screen. */
export function createLiveWords({ speakerId, send, emit, elapsed, onAvailable }: Options, now = () => performance.now()) {
  let waiting: Uint8Array[] = [];
  let busy = false;
  let state: LiveState = 'end';
  let lastSent = 0;
  let live: LiveUtterance | null = null;
  let previous = '';
  /** Bumped when a stretch of speech ends, so late answers do not reopen it. */
  let stretch = 0;

  const size = () => waiting.reduce((n, w) => n + w.length, 0);
  function take() {
    const all = new Uint8Array(size());
    let at = 0;
    for (const w of waiting) { all.set(w, at); at += w.length; }
    waiting = [];
    return all;
  }

  function show({ id, text, final }: HeardWords) {
    if (!text) return;
    if (live?.id !== id) { previous = ''; emit({ type: 'speaker', speakerId }); }
    const startMs = live?.id === id ? live.startMs : elapsed();
    if (final) {
      live = null;
      previous = '';
      emit({ type: 'final', segment: { id, speakerId, startMs, text } });
      emit({ type: 'speaker', speakerId: null });
      return;
    }
    live = { id, speakerId, startMs, ...splitStable(previous, text) };
    previous = text;
    emit({ type: 'partial', utterance: live });
  }

  async function post(as: LiveState, sound: Uint8Array<ArrayBuffer>) {
    const mine = stretch;
    lastSent = now();
    try {
      const { events, available } = await send(as, sound);
      if (mine !== stretch) return;
      events.forEach(show);
      onAvailable(available);
    } catch {
      if (mine === stretch && as === 'on') onAvailable(false);
    }
  }

  function rest(as: 'paused' | 'end') {
    stretch++;
    waiting = [];
    live = null;
    previous = '';
    if (state !== 'end') void post(as, new Uint8Array());
    state = as;
  }

  return {
    hear(sound: ArrayBuffer) {
      if (state !== 'on') return;
      waiting.push(new Uint8Array(sound));
      while (size() > MAX_WAITING) waiting.shift();
    },
    /** Call a few times a second. */
    async tick() {
      if (busy || state === 'end' || (!waiting.length && now() - lastSent < HEARTBEAT_MS)) return;
      busy = true;
      await post(state, take());
      busy = false;
    },
    on() { state = 'on'; },
    pause() { rest('paused'); },
    end() { rest('end'); },
  };
}
