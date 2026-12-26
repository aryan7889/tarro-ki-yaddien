import { ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, type CardSummary } from '../api';
import { Portrait } from '../components/Portrait';
import { cardPath, Link } from '../router';
import { face } from './people';

const REFRESH_MS = 6000;

/** Private cards for me, new ones first, then the cards that others chose to share. It says nothing when there are none. */
export function CardInbox({ boardId, heading, empty, onlyNew = false }: { boardId?: string; heading?: string; empty?: string; onlyNew?: boolean }) {
  const [cards, setCards] = useState<CardSummary[]>();
  useEffect(() => {
    // Without an answer the list stays as it is; the rest of the page reports connection problems.
    const load = () => { if (!document.hidden) void api.inbox().then(setCards, () => {}); };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, []);
  if (!cards) return null;
  const here = cards.filter((c) => (!boardId || c.conversation_id === boardId) && (!onlyNew || c.new));
  const mine = here.filter((c) => c.mine).sort((a, b) => Number(b.new) - Number(a.new) || b.at - a.at);
  const list = [...mine, ...here.filter((c) => !c.mine).sort((a, b) => b.at - a.at)];
  if (!list.length) return empty ? <p className="inbox-empty">{empty}</p> : null;
  return (
    <section className="inbox" data-room={!!heading} aria-label={heading ?? 'Private cards'}>
      {heading && <h2>{heading}</h2>}
      <ul aria-live="polite">
        {list.map((c) => (
          <li key={c.id}>
            <Link href={cardPath(c.id)} data-new={c.new}>
              <span className="inbox-face"><Portrait person={face(c.sender)} /></span>
              <span className="inbox-text">
                <strong>{c.mine ? `${c.sender.name} left something for you` : `${c.receiver.name} shared a card from ${c.sender.name}`}</strong>
                <span>{c.title}</span>
              </span>
              {c.new && <b>New</b>}
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
