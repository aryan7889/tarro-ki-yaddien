import { useCallback, useEffect, useRef } from 'react';

const STEP = 100;

/** Remembers how loud the recording was at each moment, for the skyline and the playback waveform. */
export function useLevels(getLevel: () => number, getElapsed: () => number, live: boolean, fresh: boolean) {
  const heard = useRef<number[]>([]);
  useEffect(() => { if (fresh) heard.current = []; }, [fresh]);
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => {
      const h = heard.current, at = Math.floor(getElapsed() / STEP), level = getLevel();
      // A hidden tab ticks slowly; fill what it skipped with silence.
      while (h.length < at) h.push(0);
      h[at] = Math.max(h[at] ?? 0, level);
    }, STEP / 2);
    return () => clearInterval(id);
  }, [live, getElapsed, getLevel]);

  /** The last `count` moments up to a time in the recording. */
  const levelsUpTo = useCallback((ms: number, count: number) => {
    const end = Math.floor(ms / STEP) + 1;
    return Array.from({ length: count }, (_, i) => heard.current[end - count + i] ?? 0);
  }, []);
  /** The whole recording in `bars` bars, each as loud as its loudest moment. */
  const overview = useCallback((totalMs: number, bars: number) => {
    const n = Math.max(1, totalMs / STEP);
    return Array.from({ length: bars }, (_, i) => Math.max(0, ...heard.current.slice(Math.floor((i * n) / bars), Math.max(Math.floor((i * n) / bars) + 1, Math.floor(((i + 1) * n) / bars)))));
  }, []);
  return { levelsUpTo, overview };
}
