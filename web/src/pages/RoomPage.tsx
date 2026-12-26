import { UserPlus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, messageOf, type Conversation, type SavedPerson } from '../api';
import { LoginForm } from '../components/LoginForm';
import { MemoryWall } from '../components/MemoryWall';
import { Modal } from '../components/Modal';
import { ParticipantCard } from '../components/ParticipantCard';
import { Postcards } from '../components/Postcards';
import { BoardNotes } from './BoardNotes';
import { CardInbox } from './CardInbox';
import { Invites } from './Invites';
import { ListLink, Message, Page } from './Page';
import { PeoplePicker } from './PeoplePicker';
import { LogOut, WorkRoom } from './WorkRoom';
import { StoryRoom } from './StoryRoom';
import { asParticipant, memberStatus, rememberLink, typeLabel } from './people';

const REFRESH_MS = 3000;
const silent = () => 0;

/** The conversation room. Who has joined appears by itself. */
export function RoomPage({ id }: { id: string }) {
  const [room, setRoom] = useState<Conversation>();
  const [problem, setProblem] = useState<unknown>(null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => api.conversation(id).then((c) => { setRoom(c); setProblem(null); }, setProblem), [id]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, REFRESH_MS);
    const back = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', back);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', back); };
  }, [load]);

  if (problem instanceof ApiError && problem.status === 404) {
    return <Message title="This conversation can’t be opened here"><p>Open the private link you were sent. If it does not work, ask for a new one.</p></Message>;
  }
  if (problem instanceof ApiError && problem.status === 401) {
    return <Page action={<ListLink />}><LoginForm title="Work board" fresh={false} onLogin={(password) => api.login(id, password).then(load)} /></Page>;
  }
  if (!room) return problem ? <Message title="The conversation could not be loaded"><p>{messageOf(problem)}</p></Message> : <Page><main /></Page>;

  const me = room.members.find((m) => m.id === room.me)!;
  if (room.type === 'work' && !room.is_host) return <WorkRoom room={room} />;
  const joined = room.members.filter((m) => m.joined).length;
  const deck = (
    <>
      <section className="people" aria-labelledby="people-title">
        <div className="deck-head">
          <h2 id="people-title">People <span className="count" aria-live="polite">{joined} of {room.members.length} joined</span></h2>
          {room.is_host && <button type="button" className="btn small" onClick={() => setAdding(true)}><UserPlus size={16} aria-hidden="true" /> Add person</button>}
        </div>
        <ul className="people-list" data-many={room.members.length > 5}>
          {room.members.map((m) => (
            <ParticipantCard key={m.id} person={asParticipant(m)} speaking={false} sessionLive={false} getLevel={silent} status={memberStatus(m, room.type)} />
          ))}
        </ul>
      </section>
      {room.is_host && <Invites conversation={room} />}
    </>
  );
  return (
    <div className="room" data-type={room.type}>
      <div className="studio">
        <Page title={room.title} action={<><span className="room-type">{typeLabel(room.type)}</span>{room.type === 'work' && <LogOut />}<ListLink /></>}>
          <main>
            <StoryRoom key={me.id} room={room} me={me} onChanged={load}>{deck}</StoryRoom>
            {room.type === 'memory' ? (
              <>
                {room.members.some((m) => m.status === 'ready') && <Postcards room={room} onChanged={load} />}
                <MemoryWall room={room} onChanged={load} />
              </>
            ) : (
              <>
                {room.type !== 'work' && <CardInbox key={`cards-${me.id}`} boardId={room.id} heading="For you" />}
                <BoardNotes key={me.id} room={room} onAddPerson={() => setAdding(true)} />
              </>
            )}
          </main>
        </Page>
      </div>
      {adding && <AddToRoom room={room} onClose={() => setAdding(false)} onAdded={() => { setAdding(false); void load(); }} />}
    </div>
  );
}

function AddToRoom({ room, onClose, onAdded }: { room: Conversation; onClose(): void; onAdded(): void }) {
  const [people, setPeople] = useState<SavedPerson[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const here = new Set(room.members.map((m) => m.person.id));
    api.people().then((all) => setPeople(all.filter((p) => !here.has(p.id))), (e: unknown) => setProblem(messageOf(e)));
    // The list is read once, when the window opens.
  }, []);
  const add = async () => {
    setBusy(true);
    try {
      for (const id of selected) rememberLink(await api.addMember(room.id, id));
      onAdded();
    } catch (e) { setProblem(messageOf(e)); setBusy(false); }
  };
  return (
    <Modal label="Add people" className="narrow" onClose={onClose}>
      <h2>Add people</h2>
      <PeoplePicker people={people} selectedIds={selected} onChange={setSelected}
        onSaved={(p) => { setPeople((all) => [...all, p]); setSelected((ids) => [...ids, p.id]); }} />
      {problem && <p className="form-problem" role="alert">{problem}</p>}
      <div className="modal-actions">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn primary" disabled={!selected.length || busy} onClick={() => void add()}>Add to conversation</button>
      </div>
    </Modal>
  );
}
