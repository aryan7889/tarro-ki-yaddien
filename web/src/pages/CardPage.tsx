import { Lock, Sparkles, Users } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, messageOf, type PrivateCard } from '../api';
import { Modal } from '../components/Modal';
import { Link, roomPath } from '../router';
import { PrivateScrapbook } from '../scrapbook/Private';
import { PlainCard } from './PlainCard';
import { ListLink, Message, Page } from './Page';

const REFRESH_MS = 5000;

/** One private card. The server decides who may open it; here it is only drawn. */
export function CardPage({ id }: { id: string }) {
  const [card, setCard] = useState<PrivateCard>();
  const [problem, setProblem] = useState<unknown>(null);
  const [failed, setFailed] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const latest = useRef('');
  const load = useCallback(() => api.card(id).then((c) => {
    const text = JSON.stringify({ ...c, new: false });
    if (text !== latest.current) { latest.current = text; setCard(c); } // an unchanged card is not drawn again while it plays
    setProblem(null);
  }, setProblem), [id]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setFailed('');
    try { await work(); await load(); } catch (e) { setFailed(messageOf(e)); }
    setBusy(false);
  };

  if (problem instanceof ApiError && problem.status === 404) {
    return <Message title="This card can’t be opened here"><p>It may be for someone else, it may be gone, or you need to log in to its work board first.</p><ListLink /></Message>;
  }
  if (!card) return problem ? <Message title="The card could not be loaded"><p>{messageOf(problem)}</p></Message> : <Page><main /></Page>;

  const { design } = card, work = card.type === 'work', group = card.type === 'friends' ? 'friends' : 'family', designing = design?.status === 'designing';
  return (
    <Page title={card.title} action={<ListLink />}>
      <main className="card-page">
        {work ? <PlainCard card={card} /> : <PrivateScrapbook card={card} />}
        <div className="card-share">
          {!card.mine ? <p><Users size={18} aria-hidden="true" /> {card.receiver.name} shared this card with everyone on the board.</p>
            : card.shared ? (
              <>
                <p><Users size={18} aria-hidden="true" /> Everyone on this board can open this card.
                  {card.not_shared > 0 && ` ${card.not_shared === 1 ? 'One line came' : `${card.not_shared} lines came`} after you shared it, so only you can see ${card.not_shared === 1 ? 'that one' : 'those'}.`}</p>
                {card.not_shared > 0 && <button type="button" className="btn small" disabled={busy} onClick={() => setAsking(true)}>Share the new lines too</button>}
                <button type="button" className="btn small" disabled={busy} onClick={() => void run(() => api.shareCard(id, false))}>Stop sharing</button>
              </>
            ) : (
              <>
                <p><Lock size={18} aria-hidden="true" /> Only you can open this card. {card.sender.name} knows what was said to you.</p>
                {!work && <button type="button" className="btn small" disabled={busy} onClick={() => setAsking(true)}>Share with {group}</button>}
              </>
            )}
          {card.mine && design && design.remakes_left > 0 && (
            <button type="button" className="btn small" disabled={busy || designing} onClick={() => void run(() => api.remakeCard(design.id))}>
              <Sparkles size={16} aria-hidden="true" /> {designing ? 'Making the design' : 'Make a new design'}
            </button>
          )}
          <Link className="btn small" href={roomPath(card.conversation_id)}>Open the board</Link>
        </div>
        {failed && <p className="form-problem" role="alert">{failed}</p>}
      </main>
      {asking && (
        <Modal label={`Share with ${group}?`} className="narrow" onClose={() => setAsking(false)}>
          <h2>Share with {group}?</h2>
          <p>Everyone on “{card.title}” can then read this card and hear every line on it. You can stop sharing later, but they may already have heard it.</p>
          <div className="modal-actions">
            <button type="button" className="btn" onClick={() => setAsking(false)}>Keep it private</button>
            <button type="button" className="btn primary" onClick={() => { setAsking(false); void run(() => api.shareCard(id, true)); }}>Share</button>
          </div>
        </Modal>
      )}
    </Page>
  );
}
