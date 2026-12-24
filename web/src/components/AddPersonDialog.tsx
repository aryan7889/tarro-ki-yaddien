import { ImagePlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { messageOf, type PersonDraft } from '../api';
import { Modal } from './Modal';
import { Portrait, PORTRAIT_COUNT } from './Portrait';

interface Props {
  portrait: number;
  /** Ask how this person is related to the host. */
  withRelation?: boolean;
  onClose(): void;
  /** May take a while. The dialog shows the problem if it fails. */
  onAdd(person: PersonDraft, photoUrl?: string): void | Promise<void>;
}

/** A face to tap for a photo, with a drawn portrait until there is one. */
export function FacePicker({ portrait, photoUrl, onPhoto }: { portrait: number; photoUrl?: string; onPhoto(file: File): void }) {
  return (
    <label className="photo-pick">
      <Portrait person={{ portrait, photoUrl }} />
      <span><ImagePlus size={15} aria-hidden="true" /><span className="sr-only">Choose a photo</span></span>
      <input
        type="file" accept="image/*" className="sr-only"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f); }}
      />
    </label>
  );
}

export function AddPersonDialog({ portrait: suggested, withRelation, onClose, onAdd }: Props) {
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [portrait, setPortrait] = useState(suggested);
  const [photo, setPhoto] = useState<File>();
  const [photoUrl, setPhotoUrl] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // React passes events on to the page that opened this window, which may be a form too.
    e.stopPropagation();
    const clean = name.trim();
    if (!clean || busy) return;
    setBusy(true);
    setProblem('');
    try {
      await onAdd({ name: clean, relation: relation.trim(), portrait, photo }, photoUrl);
    } catch (error) {
      setProblem(messageOf(error));
      setBusy(false);
    }
  };
  return (
    <Modal label="Add a person" className="narrow" onClose={onClose}>
      <form onSubmit={submit} className="add-person">
        <h2>Add a person</h2>
        <div className="add-row">
          <FacePicker portrait={portrait} photoUrl={photoUrl} onPhoto={(f) => { setPhoto(f); setPhotoUrl(URL.createObjectURL(f)); }} />
          <label className="field">
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} data-autofocus required autoComplete="off" />
          </label>
        </div>
        {!photoUrl && (
          <button type="button" className="portrait-next" onClick={() => setPortrait((n) => (n + 1) % PORTRAIT_COUNT)}>
            Try another portrait
          </button>
        )}
        {withRelation && (
          <label className="field add-relation">
            Relation (optional)
            <input value={relation} onChange={(e) => setRelation(e.target.value)} maxLength={40} autoComplete="off" placeholder="Grandmother, friend, brother" />
          </label>
        )}
        {problem && <p className="form-problem" role="alert">{problem}</p>}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!name.trim() || busy}>Add person</button>
        </div>
      </form>
    </Modal>
  );
}
