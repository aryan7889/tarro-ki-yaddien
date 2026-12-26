import { Check, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import type { BoardLine, Person } from '../api';
import { face } from '../pages/people';
import { Modal } from './Modal';
import { Portrait } from './Portrait';
import { VoiceButton } from './VoiceButton';

interface Props {
  lines: BoardLine[];
  /** Everyone on the board except the speaker. */
  people: Person[];
  /** An empty list means nobody: the line stays with its speaker. */
  onMove(lineId: string, personIds: string[]): Promise<unknown>;
  /** Left out for anyone who may not add people. */
  onAddPerson?(): void;
  /** On a work board a choice waits for Send all. */
  waits?: boolean;
}

function reason({ why, named }: BoardLine) {
  if (why === 'not_here') return `“${named}” is not on this board. Choose who may hear this.`;
  if (why === 'same_name') return 'Two people here share this name. Choose the right one.';
  if (why === 'not_sorted') return 'The app could not sort this note. Choose who may hear this.';
  return 'It is not clear who may hear this. Please choose.';
}

/** Every line of one note and who it is for. Only the speaker sees this. Held lines wait for them. */
export function LineSorter({ lines, people, onMove, onAddPerson, waits = false }: Props) {
  const [choosing, setChoosing] = useState<BoardLine | null>(null);
  const gets = (line: BoardLine) => people.filter((p) => line.people.includes(p.id));
  return (
    <>
      <ol className="sorted">
        {lines.map((line) => {
          const held = line.status === 'held';
          const chosen = gets(line);
          return (
            <li key={line.id} data-held={held}>
              <VoiceButton src={line.clip_url} label={line.text} />
              <div className="sorted-text">
                <p dir="auto">{line.text}</p>
                {held && <p className="sorted-why">{reason(line)}</p>}
              </div>
              <div className="sorted-who">
                <Receivers held={held} chosen={chosen} all={people.length > 1 && chosen.length === people.length} />
                <button type="button" className={`btn small ${held ? 'primary' : ''}`} aria-label={`${held ? 'Choose' : 'Change'} who gets: ${line.text}`} onClick={() => setChoosing(line)}>
                  {held ? 'Choose' : 'Change'}
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      {choosing && (
        <Chooser waits={waits} line={choosing} people={people} onClose={() => setChoosing(null)}
          onAddPerson={onAddPerson && (() => { setChoosing(null); onAddPerson(); })}
          onSave={async (ids) => { await onMove(choosing.id, ids); setChoosing(null); }} />
      )}
    </>
  );
}

function Receivers({ held, chosen, all }: { held: boolean; chosen: Person[]; all: boolean }) {
  if (held) return <span className="receiver">Held back</span>;
  if (!chosen.length) return <span className="receiver">Nobody has it</span>;
  if (all) return <span className="receiver"><Users size={20} aria-hidden="true" /> Everyone</span>;
  return <>{chosen.map((p) => <span key={p.id} className="receiver"><i><Portrait person={face(p)} /></i> {p.name}</span>)}</>;
}

function Chooser({ waits, line, people, onSave, onClose, onAddPerson }: {
  waits: boolean; line: BoardLine; people: Person[]; onSave(ids: string[]): Promise<unknown>; onClose(): void; onAddPerson?(): void;
}) {
  const [ids, setIds] = useState(line.people);
  const [busy, setBusy] = useState(false);
  const save = async (chosen: string[]) => { setBusy(true); await onSave(chosen); setBusy(false); };
  const everyone = ids.length === people.length;
  const delivered = line.has.length > 0;
  const losing = delivered ? people.filter((p) => line.has.includes(p.id) && !ids.includes(p.id)) : [];
  return (
    <Modal label="Who may hear this?" className="narrow" onClose={onClose}>
      <h2>Who may hear this?</h2>
      <blockquote className="sorted-quote" dir="auto">{line.text}</blockquote>
      <div className="picker">
        {people.length > 1 && (
          <button type="button" aria-pressed={everyone} onClick={() => setIds(everyone ? [] : people.map((p) => p.id))}>
            <span className="picker-face sorted-all"><Users size={22} aria-hidden="true" /></span>
            <span className="picker-text"><strong>Everyone</strong></span>
            <span className="picker-mark"><Check size={14} aria-hidden="true" /></span>
          </button>
        )}
        {people.map((p) => (
          <button key={p.id} type="button" aria-pressed={ids.includes(p.id)} onClick={() => setIds((now) => (now.includes(p.id) ? now.filter((i) => i !== p.id) : [...now, p.id]))}>
            <span className="picker-face"><Portrait person={face(p)} /></span>
            <span className="picker-text"><strong>{p.name}</strong>{p.relation && <span>{p.relation}</span>}</span>
            <span className="picker-mark"><Check size={14} aria-hidden="true" /></span>
          </button>
        ))}
        {onAddPerson && line.why === 'not_here' && (
          <button type="button" className="picker-add" onClick={onAddPerson}><UserPlus size={18} aria-hidden="true" /> Add {line.named} to the board</button>
        )}
      </div>
      {delivered && (losing.length > 0
        ? <p className="sorted-lost" role="status">This disappears from the card of {losing.map((p) => p.name).join(', ')}. They may already have heard it.</p>
        : <p className="sorted-lost">It is on their card now. If you take it back it disappears, but they may already have heard it.</p>)}
      <div className="modal-actions">
        <button type="button" className="btn" disabled={busy} onClick={() => void save([])}>{delivered ? 'Take back' : 'Nobody'}</button>
        <button type="button" className="btn primary" disabled={busy || !ids.length} onClick={() => void save(ids)}>{delivered || waits ? 'Save' : 'Send'}</button>
      </div>
    </Modal>
  );
}
