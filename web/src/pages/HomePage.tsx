import { ArrowRight, LayoutGrid, Plus } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { api, messageOf, type Conversation, type Person } from '../api';
import { Portrait } from '../components/Portrait';
import { StartLink } from '../components/StartLink';
import { PixelScene } from '../pixel/PixelScene';
import { BOARDS, HOME, Link, NEW_BOARD, roomPath } from '../router';
import { Message, Page } from './Page';
import { asParticipant, conversationStatus, face } from './people';

const LandingPage = lazy(() => import('../landing/LandingPage').then((m) => ({ default: m.LandingPage })));

const FACES = 5;
const silent = () => 0;
const dark = (count: number) => Array<number>(count).fill(0);
const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** Home and Boards: the same screen with a different list. Someone new sees the landing page instead. */
export function HomePage({ boards }: { boards: boolean }) {
  const [data, setData] = useState<{ all: Conversation[]; me: Person | null }>();
  const [problem, setProblem] = useState('');
  const [picked, setPicked] = useState<string | null>(null);

  const load = useCallback(() => {
    setProblem('');
    Promise.all([api.conversations(), api.me()]).then(([all, { person }]) => setData({ all, me: person }), (e: unknown) => setProblem(messageOf(e)));
  }, []);
  useEffect(load, [load]);

  if (problem) return <Message title="Your conversations could not be loaded"><p>{problem}</p><button type="button" className="btn primary" onClick={load}>Try again</button></Message>;
  if (!data) return <Page><main /></Page>;
  if (!boards && !data.all.length) return <Suspense><LandingPage /></Suspense>;

  const list = data.all.filter((c) => (c.type !== 'memory') === boards);
  const shown = list.find((c) => c.id === picked);
  const first = data.all[0];
  const me = data.me ?? first?.members.find((m) => m.id === first.me)?.person;
  const people = shown ? shown.members.map(asParticipant) : me ? [{ id: me.id, name: me.name, connected: true, ...face(me) }] : [];

  return (
    <Page>
      <main className="home">
        <div className="home-list">
          <h2>{boards ? 'Boards' : 'Your conversations'}</h2>
          <div className="home-actions">
            {boards
              ? <><Link className="btn primary" href={NEW_BOARD}><Plus size={18} aria-hidden="true" /> New board</Link><Link className="btn" href={HOME}>Conversations</Link></>
              : <><StartLink /><Link className="btn" href={BOARDS}><LayoutGrid size={18} aria-hidden="true" /> Boards</Link></>}
          </div>
          {!list.length && (
            <p className="home-empty">{boards ? 'No boards yet. On a board, one person speaks about many people, and each person privately gets only their own part.' : 'No conversations yet. Start one and invite the people who were there.'}</p>
          )}
          {list.length > 0 && <ul onPointerLeave={() => setPicked(null)}>
            {list.map((c) => (
              <li key={c.id}>
                <Link href={roomPath(c.id)} className="home-row" onPointerEnter={() => setPicked(c.id)} onFocus={() => setPicked(c.id)} onBlur={() => setPicked(null)}>
                  <span className="home-row-text"><strong>{c.title}</strong><span>{day(c.created_at)}</span></span>
                  <span className="faces" role="img" aria-label={c.members.map((m) => m.person.name).join(', ')}>
                    {c.members.slice(0, FACES).map((m) => <span key={m.id}><Portrait person={face(m.person)} /></span>)}
                    {c.members.length > FACES && <b>+{c.members.length - FACES}</b>}
                  </span>
                  <span className="home-status">{conversationStatus(c)}</span>
                  <ArrowRight size={18} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>}
        </div>
        <div className="home-scene">
          {people.length > 0 && <PixelScene state={{ participants: people, activeSpeakerId: null, status: 'ready', muted: false, assistant: 'idle' }} getLevel={silent} getLevels={dark} />}
          <p>{shown ? shown.title : me?.name}</p>
        </div>
      </main>
    </Page>
  );
}
