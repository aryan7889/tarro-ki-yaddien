import { useEffect, useMemo, useReducer } from 'react';
import type { ConversationEngine } from '../engine/types';
import { reducer } from '../state/reducer';
import type { ConversationState, MediaItem, Participant } from '../state/types';

/** Joins an engine to interface state. Components see only what this returns. */
export function useConversation(engine: ConversationEngine, initial: ConversationState) {
  const [state, dispatch] = useReducer(reducer, initial);

  useEffect(() => engine.subscribe((event) => dispatch({ type: 'engine', event })), [engine]);
  useEffect(() => () => engine.stop(), [engine]);
  useEffect(() => engine.setMuted(state.muted), [engine, state.muted]);

  const actions = useMemo(
    () => ({
      start() { dispatch({ type: 'session/start' }); engine.start(); },
      pause() { dispatch({ type: 'session/pause' }); engine.pause(); },
      resume() { dispatch({ type: 'session/resume' }); engine.resume(); },
      end() { dispatch({ type: 'session/end' }); engine.stop(); },
      reset() { engine.stop(); dispatch({ type: 'session/reset', initial }); },
      toggleMute() { dispatch({ type: 'mic/toggle' }); },
      editSegment(id: string, text: string) { dispatch({ type: 'segment/edit', id, text }); },
      addParticipant(participant: Participant) {
        dispatch({ type: 'participant/add', participant });
        engine.addParticipant(participant.id);
      },
      addMedia(items: MediaItem[]) { dispatch({ type: 'media/add', items }); },
      removeMedia(id: string) { dispatch({ type: 'media/remove', id }); },
    }),
    [engine, initial],
  );

  return { state, actions };
}
