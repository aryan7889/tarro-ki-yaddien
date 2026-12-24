import type { AssistantState, LiveUtterance, TranscriptSegment } from '../state/types.ts';

export type EngineEvent =
  | { type: 'partial'; utterance: LiveUtterance }
  | { type: 'final'; segment: TranscriptSegment }
  | { type: 'speaker'; speakerId: string | null }
  | { type: 'assistant'; state: AssistantState }
  | { type: 'presence'; participantId: string; connected: boolean }
  /** The engine had to stop. `message` is shown to the user as it is. */
  | { type: 'problem'; message: string };

/**
 * The seam between the interface and everything that listens or thinks.
 *
 * speechEngine.ts listens to the real microphone; mockEngine.ts plays a script.
 * Speaker identification and AI replies arrive the same way: as events from an
 * engine. No component imports an engine directly.
 */
export interface ConversationEngine {
  /** True when output is scripted. The interface says so to the user. */
  readonly simulated: boolean;
  start(): void;
  pause(): void;
  resume(): void;
  stop(): void;
  setMuted(muted: boolean): void;
  /** Called when a person is added, so the engine can learn to recognise them. */
  addParticipant(id: string): void;
  /** Present when the engine cannot tell voices apart and must be told who is talking. */
  setSpeaker?(id: string): void;
  /** BCP 47 tag, such as en-IN. */
  setLanguage?(language: string): void;
  subscribe(listener: (event: EngineEvent) => void): () => void;
  /**
   * Current loudness, 0 to 1. Polled once per animation frame by the waveform
   * and avatar, so it stays out of React state.
   */
  getLevel(): number;
}
