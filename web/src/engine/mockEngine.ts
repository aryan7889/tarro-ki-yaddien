import type { ConversationEngine, EngineEvent } from './types.ts';
import { ASSISTANT_ID } from '../state/types.ts';

export interface ScriptLine {
  id: string;
  speakerId: string;
  text: string;
  /** First guess that gets revised while the line is still live. */
  misheard?: { word: string; as: string };
  uncertain?: string[];
  /** Silence before the line, ms. */
  gap?: number;
}

const WORD_MS = 270;

/** Loudness of made-up speech at a moment in time, 0 to 1. */
export function speechLevel(ms: number): number {
  const t = ms / 1000;
  const syllables = Math.abs(Math.sin(t * 9.3) * Math.sin(t * 5.1 + 1));
  const phrase = 0.65 + 0.35 * Math.sin(t * 1.9);
  return Math.min(1, 0.16 + syllables * phrase * 0.95);
}

/**
 * Plays a written script as if it were being recognised. It never opens the
 * microphone. Every delay goes through one pausable timer.
 */
export function createMockEngine(script: ScriptLine[], now = () => performance.now()): ConversationEngine {
  const listeners = new Set<(e: EngineEvent) => void>();
  const emit = (e: EngineEvent) => listeners.forEach((l) => l(e));

  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let muted = false;
  let talking = false;
  let line = 0;
  let elapsedBefore = 0;
  let resumedAt = 0;
  const elapsed = () => elapsedBefore + (running ? now() - resumedAt : 0);

  const after = (ms: number, fn: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };

  function nextLine() {
    const current = script[line];
    if (!current) {
      emit({ type: 'assistant', state: 'listening' });
      return;
    }
    const byAssistant = current.speakerId === ASSISTANT_ID;
    if (byAssistant) emit({ type: 'assistant', state: 'processing' });
    after(byAssistant ? 2600 : (current.gap ?? 900), () => speak(byAssistant));
  }

  function speak(byAssistant: boolean) {
    const { id, speakerId, text, misheard, uncertain } = script[line]!;
    const words = text.split(' ');
    const startMs = elapsed();
    let count = 0;
    talking = true;
    emit({ type: 'assistant', state: byAssistant ? 'speaking' : 'listening' });
    emit({ type: 'speaker', speakerId });

    const step = () => {
      count += 1;
      if (count > words.length) {
        talking = false;
        line += 1;
        emit({ type: 'final', segment: { id, speakerId, startMs, text, uncertain } });
        emit({ type: 'speaker', speakerId: null });
        if (byAssistant) emit({ type: 'assistant', state: 'listening' });
        nextLine();
        return;
      }
      const heard = words.slice(0, count);
      const settled = Math.max(0, count - 3);
      const tentative = heard
        .slice(settled)
        .map((w) => (misheard && w === misheard.word ? misheard.as : w));
      emit({
        type: 'partial',
        utterance: {
          id, speakerId, startMs,
          stable: heard.slice(0, settled).join(' '),
          tentative: tentative.join(' '),
        },
      });
      const word = words[count - 1]!;
      const breath = /[.,?!]$/.test(word) ? 260 : 0;
      after(WORD_MS + word.length * 14 + breath, step);
    };
    step();
  }

  function halt() {
    clearTimeout(timer);
    // The interface keeps what was heard so far, so do not say it again.
    if (talking) line += 1;
    talking = false;
  }

  return {
    simulated: true,
    start() {
      line = 0;
      elapsedBefore = 0;
      resumedAt = now();
      running = true;
      if (!muted) nextLine();
    },
    pause() {
      if (!running) return;
      halt();
      elapsedBefore = elapsed();
      running = false;
    },
    resume() {
      if (running) return;
      resumedAt = now();
      running = true;
      if (!muted) nextLine();
    },
    stop() {
      halt();
      running = false;
    },
    setMuted(value) {
      muted = value;
      if (!running) return;
      if (muted) {
        halt();
        emit({ type: 'assistant', state: 'listening' });
      } else nextLine();
    },
    addParticipant(id) {
      setTimeout(() => emit({ type: 'presence', participantId: id, connected: true }), 2400);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getLevel() {
      if (!talking || !running) return 0;
      return speechLevel(now());
    },
  };
}
