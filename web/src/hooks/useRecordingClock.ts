import { useCallback, useLayoutEffect, useRef } from 'react';
import type { SessionStatus } from '../state/types';

/** Recording time that stands still while paused. Read it; it does not re-render. */
export function useRecordingClock(status: SessionStatus) {
  const clock = useRef({ banked: 0, since: null as number | null });

  // Layout effect: the clock must settle before child timers read it.
  useLayoutEffect(() => {
    const c = clock.current;
    if (status === 'ready') c.banked = 0;
    if (status !== 'live') return;
    c.since = performance.now();
    return () => {
      c.banked += performance.now() - (c.since ?? performance.now());
      c.since = null;
    };
  }, [status]);

  return useCallback(() => {
    const { banked, since } = clock.current;
    return banked + (since === null ? 0 : performance.now() - since);
  }, []);
}
