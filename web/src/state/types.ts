/** Lifecycle of the recording itself. */
export type SessionStatus = 'ready' | 'live' | 'paused' | 'ended';

/** What the AI host is doing. Drives the avatar. */
export type AssistantState = 'idle' | 'listening' | 'processing' | 'speaking';

/** Reserved speaker id for lines spoken by the AI host. */
export const ASSISTANT_ID = 'assistant';

export interface Participant {
  id: string;
  name: string;
  connected: boolean;
  /** Picks a built-in illustrated portrait when there is no photo. */
  portrait: number;
  photoUrl?: string;
}

export interface TranscriptSegment {
  id: string;
  speakerId: string;
  /** Offset from the start of the recording. */
  startMs: number;
  text: string;
  /** Words the recogniser was unsure about; offered for correction. */
  uncertain?: string[];
  /** What the recogniser produced, kept once a person corrects it. */
  originalText?: string;
}

/** Words still being recognised. `stable` will not change; `tentative` may. */
export interface LiveUtterance {
  id: string;
  speakerId: string;
  startMs: number;
  stable: string;
  tentative: string;
}

export interface MediaItem {
  id: string;
  url: string;
  name: string;
  description?: string;
  /** Recording offset when it was shared; null if shared before the start. */
  addedAtMs: number | null;
  /**
   * The transcript segment this belongs to. Nothing sets it for uploads yet:
   * dispatch `media/link` when the AI association step exists.
   */
  segmentId: string | null;
}

export interface ConversationState {
  title: string;
  status: SessionStatus;
  muted: boolean;
  assistant: AssistantState;
  /** Whoever is being heard right now, or null in a silence. */
  activeSpeakerId: string | null;
  participants: Participant[];
  segments: TranscriptSegment[];
  live: LiveUtterance | null;
  media: MediaItem[];
  /** Why recording stopped by itself, until the next start or resume. */
  problem: string | null;
}
