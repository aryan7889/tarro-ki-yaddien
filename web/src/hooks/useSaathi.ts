import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { createSaathi, type Mood } from '../engine/saathi.ts';
import type { ConversationState } from '../state/types';

/** Saathi's mood and question while someone tells their story. The question is only text: the app never speaks. */
export function useSaathi(conversationId: string, state: ConversationState, getLevel: () => number, on: boolean) {
  const [now, setNow] = useState<{ mood: Mood; question: string | null }>({ mood: 'listening', question: null });
  const latest = useRef(state);
  latest.current = state;
  const recording = on && (state.status === 'live' || state.status === 'paused');
  useEffect(() => {
    if (!recording) return;
    const saathi = createSaathi({
      ask: (said, asked) => api.question(conversationId, said.slice(-4000), asked).then((a) => a.question),
      show: (mood, question) => setNow({ mood, question }),
    });
    const timer = setInterval(() => {
      const { status, muted, segments, live } = latest.current;
      const said = [...segments.map((s) => s.text), live ? `${live.stable} ${live.tentative}` : ''].join(' ').replace(/\s+/g, ' ').trim();
      saathi.tick(status === 'live' && !muted, getLevel(), said);
    }, 250);
    return () => { clearInterval(timer); saathi.reset(); };
  }, [recording, conversationId, getLevel]);
  return { question: recording ? now.question : null, mood: recording && state.status === 'live' ? now.mood : state.assistant };
}
