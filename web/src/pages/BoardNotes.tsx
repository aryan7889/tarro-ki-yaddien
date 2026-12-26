import { Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, messageOf, type BoardLine, type BoardMessage, type Conversation } from '../api';
import { AudioPlayer } from '../components/AudioPlayer';
import { LineSorter } from '../components/LineSorter';
import { SendAll } from '../components/SendAll';
import { Modal } from '../components/Modal';

const when = (seconds: number) => new Date(seconds * 1000).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const lineCount = (n: number) => `${n} ${n === 1 ? 'line' : 'lines'}`;

/** My own notes on a board, newest first. Other people's notes are never mentioned here. */
export function BoardNotes({ room, onAddPerson }: { room: Conversation; onAddPerson(): void }) {
  const [notes, setNotes] = useState<BoardMessage[]>();
  const [problem, setProblem] = useState('');
  const load = () => api.notes(room.id).then((n) => { setNotes(n); setProblem(''); }, (e: unknown) => setProblem(messageOf(e)));
  // A note that was just saved comes into view.
  const heading = useRef<HTMLHeadingElement>(null);
  const known = useRef<number | null>(null);
  useEffect(() => {
    if (!notes) return;
    if (known.current !== null && notes.length > known.current) heading.current?.scrollIntoView({ behavior: 'smooth' });
    known.current = notes.length;
  }, [notes?.length]);
  // The room refreshes every few seconds, and the notes with it.
  useEffect(() => { void load(); }, [room]);

  const work = room.type === 'work';
  if (!notes?.length) return problem ? <p className="form-problem" role="alert">{problem}</p> : null;
  return (
    <section className="cards notes" aria-labelledby="notes-title">
      <h2 id="notes-title" ref={heading}>Your notes</h2>
      <p>Only you can see this. {work && 'Nothing leaves before you check every card and tap Send all. '}Each person gets a private card with only their own lines. Highlighted lines reach nobody until you choose.</p>
      {problem && <p className="form-problem" role="alert">{problem}</p>}
      {notes.map((n, i) => <Note key={n.id} note={n} room={room} open={i === 0} onChanged={load} onAddPerson={onAddPerson} />)}
    </section>
  );
}

function Note({ note, room, open, onChanged, onAddPerson }: {
  note: BoardMessage; room: Conversation; open: boolean; onChanged(): Promise<unknown>; onAddPerson(): void;
}) {
  const [shown, setShown] = useState(open);
  const [lines, setLines] = useState<BoardLine[]>();
  const [deleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState('');
  const { status } = note;
  const load = () => api.lines(note.id).then(setLines);
  const run = async (work: () => Promise<unknown>) => {
    setProblem('');
    try { await work(); } catch (e) { setProblem(messageOf(e)); }
  };
  useEffect(() => { if (shown && status === 'ready') void run(load); }, [shown, status]);

  const people = room.members.filter((m) => m.id !== room.me).map((m) => m.person);
  const waiting = lines?.filter((l) => l.status === 'ready').length ?? 0;
  const work = room.type === 'work';
  const state = status === 'processing' ? 'Sorting your lines' : status === 'failed' ? 'Not sorted'
    : note.held ? `${lineCount(note.held)} waiting for you` : work && note.unsent ? 'Not sent yet' : work ? 'Sent' : 'Every line is sorted';
  return (
    <details className="note" open={shown} onToggle={(e) => setShown(e.currentTarget.open)}>
      <summary><strong>{when(note.created_at)}</strong><span data-held={status === 'ready' && (note.held > 0 || (work && note.unsent > 0))} role="status">{state}</span></summary>
      {status === 'processing' && <p>This takes a minute or two. You can close this page; it continues by itself.</p>}
      {status === 'failed' && <p>{note.error}{note.can_retry && ' Try once more, or delete it and record again.'}</p>}
      {status === 'ready' && lines && (
        <LineSorter waits={work} lines={lines} people={people} onAddPerson={room.is_host ? onAddPerson : undefined}
          onMove={(id, ids) => run(async () => { await api.moveLine(id, ids); await load(); await onChanged(); })} />
      )}
      {work && status === 'ready' && lines && (
        <SendAll lines={lines} people={people} onSend={(cards) => run(async () => {
          try { await api.sendNote(note.id, cards); } finally { await load(); await onChanged(); }
        })} />
      )}
      {!work && waiting > 0 && (
        <div className="note-send">
          <p>{lineCount(waiting)} of this note {waiting === 1 ? 'was' : 'were'} sorted before the app had private cards, so nobody has {waiting === 1 ? 'it' : 'them'} yet.</p>
          <button type="button" className="btn small primary" onClick={() => void run(async () => { await api.sendNote(note.id); await load(); })}>Send now</button>
        </div>
      )}
      {problem && <p className="form-problem" role="alert">{problem}</p>}
      <div className="note-end">
        {note.playable && <div><p>The whole recording. Only you can play it.</p><AudioPlayer src={api.noteUrl(note.id)} label="Your whole note" /></div>}
        {note.can_retry && <button type="button" className="btn small primary" onClick={() => void run(async () => { await api.retryNote(note.id); await onChanged(); })}>Retry</button>}
        <button type="button" className="btn small" onClick={() => setDeleting(true)}><Trash2 size={16} aria-hidden="true" /> Delete note</button>
      </div>
      {deleting && (
        <Modal label="Delete this note?" className="narrow" onClose={() => setDeleting(false)}>
          <h2>Delete this note?</h2>
          <p>The recording and all its lines are deleted, and the cards made from it disappear for everyone. This cannot be undone.</p>
          <div className="modal-actions">
            <button type="button" className="btn" onClick={() => setDeleting(false)}>Keep it</button>
            <button type="button" className="btn danger" onClick={() => { setDeleting(false); void run(async () => { await api.deleteNote(note.id); await onChanged(); }); }}>Delete</button>
          </div>
        </Modal>
      )}
    </details>
  );
}
