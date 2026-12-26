import { useEffect, useState } from 'react';
import type { BoardLine, Person } from '../api';
import { face } from '../pages/people';
import { Portrait } from './Portrait';
import { VoiceButton } from './VoiceButton';

interface Props { lines: BoardLine[]; people: Person[]; onSend(cards: Record<string, string[]>): Promise<unknown> }

/** The manager's check on a work board: every card as its person will get it. Nothing leaves before all are checked and sent. */
export function SendAll({ lines, people, onSend }: Props) {
  const [checked, setChecked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const cards = people.map((person) => {
    const mine = lines.filter((l) => l.people.includes(person.id));
    return { person, lines: mine, fresh: mine.filter((l) => !l.has.includes(person.id)).map((l) => l.id), all: mine.map((l) => l.id).join() };
  });
  const waiting = cards.filter((c) => c.fresh.length > 0);
  // A card that changes after it was checked must be checked again.
  const isChecked = (c: (typeof cards)[number]) => checked[c.person.id] === c.all;
  const left = waiting.filter((c) => !isChecked(c)).length;
  const held = lines.filter((l) => l.status === 'held').length;
  const without = cards.filter((c) => !c.lines.length).map((c) => c.person.name);
  useEffect(() => setBusy(false), [lines]);
  if (!waiting.length) return null;
  return (
    <section className="send-all" aria-labelledby="send-all-title">
      <h3 id="send-all-title">Check every card, then send</h3>
      <p>{lines.some((l) => l.has.length) ? 'These cards have lines that are not sent yet.' : 'Nobody has received any of this yet.'} This is what each person will see and hear.</p>
      <ul className="send-cards">
        {waiting.map((c) => (
          <li key={c.person.id} data-checked={isChecked(c)}>
            <header><span className="picker-face"><Portrait person={face(c.person)} /></span><strong>{c.person.name}</strong></header>
            <ul>
              {c.lines.map((l) => (
                <li key={l.id}><VoiceButton src={l.clip_url} label={`${c.person.name}: ${l.text}`} />
                  <p dir="auto">{l.text}{l.has.includes(c.person.id) && <span> Already sent</span>}</p></li>
              ))}
            </ul>
            <label className="send-check">
              <input type="checkbox" checked={isChecked(c)} onChange={(e) => setChecked((all) => ({ ...all, [c.person.id]: e.target.checked ? c.all : '' }))} />
              I checked {c.person.name}’s card
            </label>
          </li>
        ))}
      </ul>
      {held > 0 && <p className="sorted-lost">{held === 1 ? 'One line is' : `${held} lines are`} held back above. Nobody gets {held === 1 ? 'it' : 'them'} unless you choose who.</p>}
      {without.length > 0 && <p>No card for {without.join(', ')}: this note has no line for them.</p>}
      <div className="send-end">
        <button type="button" className="btn primary" disabled={left > 0 || busy}
          onClick={() => { setBusy(true); void onSend(Object.fromEntries(waiting.map((c) => [c.person.id, c.fresh]))).finally(() => setBusy(false)); }}>Send all</button>
        <p role="status">{left ? `${left} ${left === 1 ? 'card' : 'cards'} left to check` : 'Every card is checked'}</p>
      </div>
    </section>
  );
}
