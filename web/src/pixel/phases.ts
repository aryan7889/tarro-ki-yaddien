import type { TapeState } from '../audio/tape.ts';
import type { SessionStatus } from '../state/types.ts';

export type PhaseId = 'preparation' | 'recording' | 'processing' | 'understanding' | 'postcards' | 'completed';
/** off: nothing in the app does this step yet. */
export type PhaseState = 'done' | 'active' | 'upcoming' | 'off' | 'failed';
export interface Phase {
  id: PhaseId;
  label: string;
  state: PhaseState;
  note: string;
  /** 0 to 1. Set only when something really counts it. */
  progress?: number;
}

/** What a step outside this screen reports. Pass one in when the AI steps exist. */
export interface StepReport { state: PhaseState; note: string; progress?: number }

interface Facts {
  status: SessionStatus;
  people: number;
  tape: Pick<TapeState, 'status' | 'saved' | 'total'>;
  understanding?: StepReport;
  postcards?: StepReport;
}

const NOT_CONNECTED: StepReport = { state: 'off', note: 'Not connected yet' };

/** Works out every phase from what is known. Nothing here is estimated. */
export function derivePhases({ status, people, tape, understanding = NOT_CONNECTED, postcards = NOT_CONNECTED }: Facts): Phase[] {
  const ended = status === 'ended';
  const processing: StepReport =
    !ended ? { state: 'upcoming', note: 'After you stop' }
    : tape.status === 'saving' ? { state: 'active', note: `Saving audio, ${tape.saved} of ${tape.total}`, progress: tape.total ? tape.saved / tape.total : undefined }
    : tape.status === 'ready' ? { state: 'done', note: 'Words and audio' }
    : tape.status === 'failed' ? { state: 'failed', note: 'Words only, audio failed' }
    : { state: 'done', note: 'Words only' };
  const complete = ended && [processing, understanding, postcards].every((s) => s.state === 'done');
  return [
    { id: 'preparation', label: 'Preparation', state: status === 'ready' ? 'active' : 'done', note: `${people} in the room` },
    {
      id: 'recording', label: 'Recording',
      state: status === 'ready' ? 'upcoming' : ended ? 'done' : 'active',
      note: status === 'ready' ? 'Not started' : status === 'paused' ? 'Paused' : ended ? 'Recorded' : 'On air',
    },
    { id: 'processing', label: 'Processing', ...processing },
    { id: 'understanding', label: 'Understanding', ...understanding },
    { id: 'postcards', label: 'Postcards', ...postcards },
    { id: 'completed', label: 'Completed', state: complete ? 'done' : 'upcoming', note: complete ? 'Everything is ready' : 'Needs every step' },
  ];
}

/** Which phase's panel to show when nobody has picked one. After the end that is the transcript, to check and play. */
export const homePhase = (status: SessionStatus): PhaseId => (status === 'ready' ? 'preparation' : 'recording');

const SCALES = [1, 2, 5, 10, 15, 30, 45, 60, 90, 120, 180, 240].map((m) => m * 60_000);
/** A live recording has no known end, so its bar is drawn against the next round length of time. */
export const scaleFor = (ms: number) => SCALES.find((s) => ms < s) ?? Math.ceil((ms + 1) / 3_600_000) * 3_600_000;
