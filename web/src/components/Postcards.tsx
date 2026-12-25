import { Sparkles } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api, messageOf, type Conversation, type Postcard } from '../api';
import { asParticipant } from '../pages/people';
import { CardRenderer } from '../postcard-library/CardRenderer';
import { Missed } from './Missed';
import { Portrait } from './Portrait';
import { StoryWords } from './StoryWords';

/** Everyone's personal postcard. Mine opens first and the faces open the others. */
export function Postcards({ room, onChanged }: { room: Conversation; onChanged(): Promise<unknown> }) {
  const [cards, setCards] = useState<Postcard[]>([]);
  const [chosen, setChosen] = useState('');
  const [early, setEarly] = useState(false);
  const [problem, setProblem] = useState('');
  const latest = useRef('');
  const load = useCallback(() => api.postcards(room.id).then((all) => {
    const text = JSON.stringify(all);
    if (text !== latest.current) { latest.current = text; setCards(all); } // an unchanged card is not drawn again while it plays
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
  const own = card === mine, designing = card.design?.status === 'designing' || !card.design;
  const move = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = order[(order.indexOf(card) + step + order.length) % order.length]!;
    setChosen(next.member_id);
    document.getElementById(`tab-${next.member_id}`)?.focus();
  };
  const remake = async () => {
    try { await api.remakeCard(card.design!.id); await load(); } catch (e) { setProblem(messageOf(e)); }
  };

  return (
    <section className="cards" aria-labelledby="cards-title">
      <h2 id="cards-title">Postcards</h2>
      {cards.length === 1 && <p>Waiting for one more story.</p>}
      <div className="card-tabs" role="tablist" aria-label="Whose postcard" onKeyDown={move}>
        {order.map((c) => {
          const m = room.members.find((x) => x.id === c.member_id);
          return m && (
            <button key={c.member_id} id={`tab-${c.member_id}`} type="button" role="tab" aria-selected={c === card} aria-controls="card-panel" tabIndex={c === card ? 0 : -1} onClick={() => setChosen(c.member_id)}>
              <span className="card-tab-face"><Portrait person={asParticipant(m)} /></span>{c === mine ? 'You' : m.person.name}
            </button>
          );
        })}
      </div>
      <div id="card-panel" role="tabpanel" aria-labelledby={`tab-${card.member_id}`}>
        <CardRenderer key={card.recording_id} openui={card.design?.openui ?? null}
          data={{ owner: asParticipant(member), title: card.title, fullUrl: card.full_url, levels: card.levels, photos: room.photos, points: card.points }} />
        <div className="card-below" aria-live="polite">
          {designing && <p>{card.design?.openui ? 'Making a new design. This takes a moment.' : 'The design is being made. The points and voices already work.'}</p>}
          {own && !designing && (card.design!.remakes_left > 0
            ? <><button type="button" className="btn small" onClick={() => void remake()}><Sparkles size={16} aria-hidden="true" /> Make a new design</button><p>{card.design!.remakes_left} left. Your points and voice stay the same.</p></>
            : <p>You have used all your new designs.</p>)}
          {problem && <p role="alert">{problem}</p>}
        </div>
      </div>
      {cards.length > 1 && <Missed key={`missed-${card.member_id}`} room={room} member={member} />}
      {own && <StoryWords key={card.recording_id} recordingId={card.recording_id} onChanged={onChanged} />}
    </section>
  );
}
