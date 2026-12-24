import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import type { Participant } from '../state/types';
import { AddPersonDialog } from './AddPersonDialog';
import { ParticipantCard } from './ParticipantCard';
import { PORTRAIT_COUNT } from './Portrait';

interface Props {
  participants: Participant[];
  activeSpeakerId: string | null;
  sessionLive: boolean;
  getLevel(): number;
  onAdd(person: Participant): void;
  /** Who the engine is currently crediting. Only used with `onPickTalker`. */
  talkerId: string;
  /** Given when the engine cannot tell voices apart. */
  onPickTalker?(id: string): void;
}

export function ParticipantsPanel({ participants, activeSpeakerId, sessionLive, getLevel, onAdd, talkerId, onPickTalker }: Props) {
  const [adding, setAdding] = useState(false);
  return (
    <section className="people" aria-labelledby="people-title">
      <div className="deck-head">
        <h2 id="people-title">In the room <span className="count">{participants.length}</span></h2>
        {onPickTalker && participants.length > 1 && <span className="hint">Select whoever is talking</span>}
        <button type="button" className="btn small" onClick={() => setAdding(true)}>
          <UserPlus size={16} aria-hidden="true" /> Add person
        </button>
      </div>
      <ul className="people-list" data-many={participants.length > 5}>
        {participants.map((p) => (
          <ParticipantCard key={p.id} person={p} speaking={p.id === activeSpeakerId} sessionLive={sessionLive} getLevel={getLevel}
            picked={onPickTalker && participants.length > 1 ? p.id === talkerId : undefined} onPick={onPickTalker} />
        ))}
      </ul>
      {adding && (
        <AddPersonDialog
          portrait={participants.length % PORTRAIT_COUNT}
          onClose={() => setAdding(false)}
          onAdd={({ name, portrait }, photoUrl) => { onAdd({ id: crypto.randomUUID(), name, connected: false, portrait, photoUrl }); setAdding(false); }}
        />
      )}
    </section>
  );
}
