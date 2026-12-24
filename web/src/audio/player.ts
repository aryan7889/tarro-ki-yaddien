import type { Clip } from './tape';

export interface PlayerState { positionMs: number; playing: boolean }

/** Plays clips at their places in the recording. Muted stretches pass in silence, so times match the transcript. */
export function createPlayer(clips: Clip[], totalMs: number) {
  const listeners = new Set<() => void>();
  let state: PlayerState = { positionMs: 0, playing: false };
  let current: Clip | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let last = 0;
  const set = (next: Partial<PlayerState>) => { state = { ...state, ...next }; listeners.forEach((l) => l()); };
  const clipAt = (ms: number) => clips.find((c) => ms >= c.startMs && ms < c.startMs + c.durationMs - 20) ?? null;

  function hush() { current?.audio.pause(); current = null; }

  function enter(ms: number) {
    const next = clipAt(ms);
    if (next === current) return;
    hush();
    current = next;
    if (!next) return;
    next.audio.currentTime = (ms - next.startMs) / 1000;
    next.audio.play().catch(() => pause());
  }

  function tick() {
    const now = performance.now(), passed = now - last;
    last = now;
    let ms = state.positionMs + passed;
    if (current) {
      const { audio, startMs, durationMs } = current;
      ms = audio.ended ? startMs + durationMs : startMs + audio.currentTime * 1000;
    }
    if (ms >= totalMs) { pause(); set({ positionMs: totalMs }); return; }
    enter(ms);
    set({ positionMs: ms });
  }

  function pause() {
    clearInterval(timer);
    hush();
    if (state.playing) set({ playing: false });
  }

  return {
    play() {
      if (state.playing) return;
      const from = state.positionMs >= totalMs - 50 ? 0 : state.positionMs;
      set({ playing: true, positionMs: from });
      last = performance.now();
      enter(from);
      timer = setInterval(tick, 50);
    },
    pause,
    seek(ms: number) {
      const to = Math.min(totalMs, Math.max(0, ms));
      hush();
      last = performance.now();
      set({ positionMs: to });
      if (state.playing) enter(to);
    },
    get: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
export type Player = ReturnType<typeof createPlayer>;
