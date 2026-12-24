import type { EngineEvent } from '../engine/types.ts';
import type { ConversationState, MediaItem, Participant } from './types.ts';

export type Action =
  | { type: 'session/start' }
  | { type: 'session/pause' }
  | { type: 'session/resume' }
  | { type: 'session/end' }
  | { type: 'session/reset'; initial: ConversationState }
  | { type: 'mic/toggle' }
  | { type: 'segment/edit'; id: string; text: string }
  | { type: 'participant/add'; participant: Participant }
  | { type: 'media/add'; items: MediaItem[] }
  | { type: 'media/remove'; id: string }
  | { type: 'media/link'; id: string; segmentId: string | null }
  | { type: 'engine'; event: EngineEvent };

const quiet = { activeSpeakerId: null, live: null, assistant: 'idle' } as const;

/** A half-heard line is still the user's words: keep it rather than drop it. */
function commitLive(state: ConversationState): ConversationState {
  const { live } = state;
  if (!live) return state;
  const text = `${live.stable} ${live.tentative}`.trim();
  if (!text) return { ...state, live: null };
  const { id, speakerId, startMs } = live;
  return { ...state, live: null, segments: [...state.segments, { id, speakerId, startMs, text }] };
}

function applyEngineEvent(state: ConversationState, event: EngineEvent): ConversationState {
  if (event.type === 'presence') {
    return {
      ...state,
      participants: state.participants.map((p) =>
        p.id === event.participantId ? { ...p, connected: event.connected } : p,
      ),
    };
  }
  // Late results from a paused or finished recording must not reopen it.
  if (state.status !== 'live') return state;
  switch (event.type) {
    case 'problem':
      return { ...commitLive(state), ...quiet, status: 'paused', problem: event.message };
    case 'partial':
      return { ...state, live: event.utterance };
    case 'final':
      return {
        ...state,
        live: state.live?.id === event.segment.id ? null : state.live,
        segments: [...state.segments, event.segment],
      };
    case 'speaker':
      return { ...state, activeSpeakerId: event.speakerId };
    case 'assistant':
      return { ...state, assistant: event.state };
  }
}

export function reducer(state: ConversationState, action: Action): ConversationState {
  switch (action.type) {
    case 'session/start':
      return state.status === 'ready' ? { ...state, status: 'live', assistant: 'listening', problem: null } : state;
    case 'session/pause':
      return state.status === 'live' ? { ...commitLive(state), ...quiet, status: 'paused' } : state;
    case 'session/resume':
      return state.status === 'paused' ? { ...state, status: 'live', assistant: 'listening', problem: null } : state;
    case 'session/end':
      return state.status === 'live' || state.status === 'paused'
        ? { ...commitLive(state), ...quiet, status: 'ended', problem: null }
        : state;
    case 'session/reset':
      return action.initial;
    case 'mic/toggle': {
      const muted = !state.muted;
      return muted
        ? { ...commitLive(state), activeSpeakerId: null, muted }
        : { ...state, muted };
    }
    case 'segment/edit': {
      const text = action.text.trim();
      return {
        ...state,
        segments: state.segments.map((s) =>
          s.id !== action.id || !text || text === s.text
            ? s
            : { ...s, text, uncertain: undefined, originalText: s.originalText ?? s.text },
        ),
      };
    }
    case 'participant/add':
      return { ...state, participants: [...state.participants, action.participant] };
    case 'media/add':
      return { ...state, media: [...state.media, ...action.items] };
    case 'media/remove':
      return { ...state, media: state.media.filter((m) => m.id !== action.id) };
    case 'media/link':
      return {
        ...state,
        media: state.media.map((m) =>
          m.id === action.id ? { ...m, segmentId: action.segmentId } : m,
        ),
      };
    case 'engine':
      return applyEngineEvent(state, action.event);
  }
}
