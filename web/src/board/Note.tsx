import { Clock3, Eye, GitCompareArrows, HelpCircle, StickyNote } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { BoardNote, Conversation, Member } from '../api';
import { Portrait } from '../components/Portrait';
import { asParticipant } from '../pages/people';
import { PixelSticker } from '../postcard-library/Scene';
import type { StickerName } from '../postcard-library/stickers';
import { chance, readerOf } from './layout';
import { Pin } from './Pin';
import { ASKS, clock, KINDS } from './words';

const ICONS = { missed: StickyNote, detail: Eye, gap: Clock3, different: GitCompareArrows, open: HelpCircle };
const PAPERS = { missed: ['plain', 'ruled', 'curl'], detail: ['plain', 'curl'], gap: ['ruled', 'plain'], different: ['plain', 'torn'], open: ['grid', 'torn', 'ruled'] };

export interface Reader { room: Conversation; owner: Member; mine: boolean; say(text: string): string }
export const speakerOf = (room: Conversation, id: string) => room.members.find((m) => m.id === id);
export const speakers = (note: BoardNote, room: Conversation) =>
  [...new Set(note.points.map((p) => p.member_id))].flatMap((id) => speakerOf(room, id) ?? []);

export function heading(note: BoardNote, mine: boolean) {
  if (note.ask) return ASKS[note.ask];
  const list = KINDS[note.kind][mine ? 'mine' : 'others'];
  return list[chance(note.key, 5, 0, list.length - 1)]!;
}

export function KindLabel({ note }: { note: BoardNote }) {
  const Icon = ICONS[note.kind];
  return <span className="mb-kind"><Icon size={15} aria-hidden="true" />{KINDS[note.kind].label}</span>;
}

/** Two of the owner's own lines with the missing one between them, on a pencil line. */
export function Between({ note, say }: { note: BoardNote; say(text: string): string }) {
  return (
    <span className="mb-line">
      <span dir="auto">{say(note.between!.before.text)}</span>
      <strong dir="auto">{say(note.text)}</strong>
      <span dir="auto">{say(note.between!.after.text)}</span>
    </span>
  );
}

export function Note({ note, reader, drawing, onOpen }: { note: BoardNote; reader: Reader; drawing?: StickerName; onOpen(): void }) {
  const { room, mine } = reader, say = readerOf(note, reader.say), { key } = note, who = speakers(note, room);
  const look = PAPERS[note.kind][chance(key, 1, 0, PAPERS[note.kind].length - 1)];
  const hang = { '--tilt': `${chance(key, 2, -26, 26) / 10}deg`, '--wide': `${chance(key, 3, 82, 100)}%`, '--drop': `${chance(key, 4, 0, 18)}px` } as CSSProperties;
  return (
    <li className="mb-note" data-kind={note.kind} data-look={look} data-side={['start', 'center', 'end'][chance(key, 6, 0, 2)]} data-mark={note.mark ?? ''} data-note={key} style={hang}>
      <article className="mb-paper">
        <KindLabel note={note} />
        <h3><button type="button" onClick={onOpen} aria-haspopup="dialog">{heading(note, mine)}</button></h3>
        {note.kind === 'different' ? (
          <span className="mb-versions">
            {note.points.map((p) => <span key={p.id} className="mb-version"><b>{speakerOf(room, p.member_id)?.person.name}</b><span dir="auto">{say(p.text)}</span></span>)}
          </span>
        ) : note.between ? <Between note={note} say={say} /> : <p dir="auto">{note.ask ? `“${say(note.text)}”` : say(note.text)}</p>}
        <footer>
          <span className="mb-faces">{who.map((m) => <span key={m.id}><Portrait person={asParticipant(m)} /></span>)}</span>
          <span className="mb-names">{who.map((m) => m.person.name).join(', ')}</span>
          {note.points.length === 1 && <span className="mb-time">{clock(note.points[0]!.start_sec)}</span>}
        </footer>
        {note.important && <span className="mb-star">{who.length} people told this</span>}
      </article>
      <Pin tint={chance(key, 7, 0, 3)} />
      {drawing && !note.mark && <span className="mb-drawing" aria-hidden="true"><PixelSticker name={drawing} /></span>}
      {note.mark && <span className="mb-stamp">{{ remembered: 'Remembered', unclear: 'Needs clarification', dismissed: 'Taken down' }[note.mark]}</span>}
    </li>
  );
}
