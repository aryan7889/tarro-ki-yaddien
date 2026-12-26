import type { PrivateCard } from '../api';
import { Portrait } from '../components/Portrait';
import { VoiceButton } from '../components/VoiceButton';
import { face } from './people';

/** A card from a work board: one plain sheet, without pictures or stickers. */
export function PlainCard({ card }: { card: PrivateCard }) {
  const list = (all: boolean) => card.lines.filter((l) => l.to_everyone === all);
  const part = (lines: PrivateCard['lines']) => (
    <ul>{lines.map((l) => <li key={l.id}><VoiceButton src={l.clip_url} label={`${card.sender.name}, ${l.text}`} /><p dir="auto">{l.text}</p></li>)}</ul>
  );
  const mine = list(false), everyones = list(true);
  return (
    <article className="plain-card">
      <header>
        <span className="plain-face"><Portrait person={face(card.sender)} /></span>
        <div>
          <h2>Feedback from {card.sender.name}</h2>
          <p>For {card.receiver.name}, {new Date(card.at * 1000).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
      </header>
      {mine.length > 0 && part(mine)}
      {everyones.length > 0 && <><h3>Said to others too</h3>{part(everyones)}</>}
    </article>
  );
}
