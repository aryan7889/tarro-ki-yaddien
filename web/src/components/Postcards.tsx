import { Sparkles, Users } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api, messageOf, type Conversation, type Postcard, type SharedCard } from '../api';
import { MissedBoard } from '../board/MissedBoard';
import { asParticipant } from '../pages/people';
import { Scrapbook } from '../scrapbook/Scrapbook';
import { SharedScrapbook } from '../scrapbook/Shared';
import { Portrait } from './Portrait';
import { ReadIn, useReading } from './Reading';
import { StoryWords } from './StoryWords';

const EVERYONE = 'everyone';

/** Everyone's personal postcard, and the shared one. Mine opens first and the faces open the others. */
export function Postcards({ room, onChanged }: { room: Conversation; onChanged(): Promise<unknown> }) {
  const [cards, setCards] = useState<Postcard[]>([]);
  const [shared, setShared] = useState<SharedCard | null>(null);
  const [chosen, setChosen] = useState('');
  const [early, setEarly] = useState(false);
  const [problem, setProblem] = useState('');
  const reading = useReading(room);
  const latest = useRef('');
  const load = useCallback(() => Promise.all([api.postcards(room.id), api.shared(room.id)]).then(([all, everyone]) => {
    const text = JSON.stringify([all, everyone]);
    if (text !== latest.current) { latest.current = text; setCards(all); setShared(everyone); } // an unchanged card is not drawn again while it plays
    setProblem('');
  }, (e: unknown) => setProblem(messageOf(e))), [room.id]);
  // The room itself is refreshed every few seconds, so new cards and designs appear by themselves.
  useEffect(() => { void load(); }, [room, load]);

  if (!cards.length) return problem ? <section className="cards"><p role="alert">{problem}</p></section> : null;
  const mine = cards.find((c) => c.member_id === room.me);
  if (!mine && !early) {
    return (
      <section className="cards" aria-labelledby="cards-title">
        <h2 id="cards-title">Postcards</h2>
        <p>{cards.length === 1 ? 'One postcard is' : `${cards.length} postcards are`} ready. Tell your story first if you can: hearing the others changes what you remember.</p>
        <button type="button" className="btn small" onClick={() => setEarly(true)}>Open them now</button>
      </section>
    );
  }
  const order = mine ? [mine, ...cards.filter((c) => c !== mine)] : cards;
  const card = order.find((c) => c.member_id === chosen) ?? order[0]!;
  const member = room.members.find((m) => m.id === card.member_id);
  if (!member) return null; // the room is a moment behind
  const together = shared && shared.moments.length > 0 ? shared : null, all = chosen === EVERYONE && !!together;
  const tabs = [order[0]!.member_id, ...(together ? [EVERYONE] : []), ...order.slice(1).map((c) => c.member_id)], open = all ? EVERYONE : card.member_id;
  const { say } = reading;
  // The card and its photos in the reader's language. Longer words get more room, because the pages are planned from these.
  const read = {
    room: { ...room, title: say(room.title), question: say(room.question), photos: room.photos.map((p) => ({ ...p, caption: say(p.caption) })) },
    card: { ...card, title: say(card.title), points: card.points.map((p) => ({ ...p, text: say(p.text) })) },
  };
  const own = card === mine, designing = card.design?.status === 'designing' || !card.design;
  const move = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = tabs[(tabs.indexOf(open) + step + tabs.length) % tabs.length]!;
    setChosen(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  const remake = async () => {
    try { await api.remakeCard(card.design!.id); await load(); } catch (e) { setProblem(messageOf(e)); }
  };

  return (
    <section className="cards" aria-labelledby="cards-title">
      <h2 id="cards-title">Postcards</h2>
      <ReadIn reading={reading} />
      {cards.length === 1 && <p>Waiting for one more story.</p>}
      <div className="card-tabs" role="tablist" aria-label="Whose postcard" onKeyDown={move}>
        {tabs.map((id) => {
          const m = room.members.find((x) => x.id === id);
          return (m || id === EVERYONE) && (
            <button key={id} id={`tab-${id}`} type="button" role="tab" aria-selected={id === open} aria-controls="card-panel" tabIndex={id === open ? 0 : -1} onClick={() => setChosen(id)}>
              <span className="card-tab-face">{m ? <Portrait person={asParticipant(m)} /> : <Users size={22} aria-hidden="true" />}</span>{!m ? 'Everyone' : id === mine?.member_id ? 'You' : m.person.name}
            </button>
          );
        })}
      </div>
      <div id="card-panel" role="tabpanel" aria-labelledby={`tab-${open}`}>
        {all ? <SharedScrapbook room={read.room} shared={together} cards={cards} say={say} /> : <Scrapbook key={card.recording_id} room={read.room} member={member} card={read.card} />}
        {!all && <div className="card-below" aria-live="polite">
          {designing && <p>{card.design?.openui ? 'Making a new design. This takes a moment.' : 'The design is being made. The points and voices already work.'}</p>}
          {own && !designing && (card.design!.remakes_left > 0
            ? <><button type="button" className="btn small" onClick={() => void remake()}><Sparkles size={16} aria-hidden="true" /> Make a new design</button><p>{card.design!.remakes_left} left. Your points and voice stay the same.</p></>
            : <p>You have used all your new designs.</p>)}
          {problem && <p role="alert">{problem}</p>}
        </div>}
      </div>
      {!all && cards.length > 1 && <MissedBoard key={`missed-${card.member_id}`} room={room} member={member} cards={cards} say={say} />}
      {!all && own && <StoryWords key={card.recording_id} recordingId={card.recording_id} onChanged={onChanged} />}
    </section>
  );
}
