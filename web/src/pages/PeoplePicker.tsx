import { Check, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { api, type SavedPerson } from '../api';
import { AddPersonDialog } from '../components/AddPersonDialog';
import { Portrait, PORTRAIT_COUNT } from '../components/Portrait';
import { face } from './people';

interface Props {
  people: SavedPerson[];
  selectedIds: string[];
  onChange(ids: string[]): void;
  /** Someone new was saved. They are selected as well. */
  onSaved(person: SavedPerson): void;
}

/** Selects any number of saved people, and adds new ones. */
export function PeoplePicker({ people, selectedIds, onChange, onSaved }: Props) {
  const [adding, setAdding] = useState(false);
  const toggle = (id: string) => onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
  return (
    <>
      <ul className="picker">
        {people.map((p) => (
          <li key={p.id}>
            <button type="button" aria-pressed={selectedIds.includes(p.id)} onClick={() => toggle(p.id)}>
              <span className="picker-face"><Portrait person={face(p)} /></span>
              <span className="picker-text"><strong>{p.name}</strong>{p.relation && <span>{p.relation}</span>}</span>
              <span className="picker-mark"><Check size={14} aria-hidden="true" /></span>
            </button>
          </li>
        ))}
        <li><button type="button" className="picker-add" onClick={() => setAdding(true)}><UserPlus size={18} aria-hidden="true" /> Add someone new</button></li>
      </ul>
      {adding && (
        <AddPersonDialog
          withRelation portrait={(people.length + 1) % PORTRAIT_COUNT} onClose={() => setAdding(false)}
          onAdd={async (draft) => { onSaved(await api.addPerson(draft)); setAdding(false); }}
        />
      )}
    </>
  );
}
