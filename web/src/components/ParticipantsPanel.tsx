import { ImagePlus, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { Participant } from '../state/types';
import { Modal } from './Modal';
import { ParticipantCard } from './ParticipantCard';
import { Portrait, PORTRAIT_COUNT } from './Portrait';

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
        <AddPerson
          portrait={participants.length % PORTRAIT_COUNT}
          onClose={() => setAdding(false)}
          onAdd={(p) => { onAdd(p); setAdding(false); }}
        />
      )}
    </section>
  );
}

function AddPerson({ portrait: suggested, onClose, onAdd }: { portrait: number; onClose(): void; onAdd(p: Participant): void }) {
  const [name, setName] = useState('');
  const [portrait, setPortrait] = useState(suggested);
  const [photoUrl, setPhotoUrl] = useState<string>();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (clean) onAdd({ id: crypto.randomUUID(), name: clean, connected: false, portrait, photoUrl });
  };
  return (
    <Modal label="Add a person" className="narrow" onClose={onClose}>
      <form onSubmit={submit} className="add-person">
        <h2>Add a person</h2>
        <div className="add-row">
          <label className="photo-pick">
            <Portrait person={{ portrait, photoUrl }} />
            <span><ImagePlus size={15} aria-hidden="true" /><span className="sr-only">Choose a photo</span></span>
            <input
              type="file" accept="image/*" className="sr-only"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) setPhotoUrl(URL.createObjectURL(f)); }}
            />
          </label>
          <label className="field">
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus required autoComplete="off" />
          </label>
        </div>
        {!photoUrl && (
          <button type="button" className="portrait-next" onClick={() => setPortrait((n) => (n + 1) % PORTRAIT_COUNT)}>
            Try another portrait
          </button>
        )}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!name.trim()}>Add person</button>
        </div>
      </form>
    </Modal>
  );
}
