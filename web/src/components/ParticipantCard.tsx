import type { Participant } from '../state/types';
import { AudioWaveform } from './AudioWaveform';
import { Portrait } from './Portrait';

interface Props {
  person: Participant;
  speaking: boolean;
  /** False before the start, while paused and after the end. */
  sessionLive: boolean;
  getLevel(): number;
  /** Whether lines are credited to this person. Undefined when that is automatic. */
  picked?: boolean;
  onPick?(id: string): void;
  /** Their real status, when the server knows it. */
  status?: string;
}

export function ParticipantCard({ person, speaking, sessionLive, getLevel, picked, onPick, status: known }: Props) {
  const status = known ?? (!person.connected ? 'Not connected' : speaking ? 'Speaking' : sessionLive ? 'Listening' : 'Connected');
  return (
    <li className="person" data-speaking={speaking} data-connected={person.connected} data-picked={picked}>
      <span className="person-face"><Portrait person={person} /></span>
      <span className="person-text">
        {picked === undefined
          ? <strong>{person.name}</strong>
          : <button type="button" className="pick" aria-pressed={picked} onClick={() => onPick?.(person.id)}><strong>{person.name}</strong></button>}
        <span className="person-status">{status}</span>
      </span>
      {speaking && <AudioWaveform getLevel={getLevel} active bars={6} className="person-wave" />}
    </li>
  );
}
