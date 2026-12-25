import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api, messageOf, type Board, type BoardNote, type Conversation, type Member, type Postcard } from '../api';
import type { StickerName } from '../postcard-library/stickers';
import '../postcard-library/postcard.css';
import './board.css';
import { Detail } from './Detail';
import { chance, columnsFor, hang, linked, mixed, readerOf, titleColumns } from './layout';
import { Note } from './Note';
import { Pin } from './Pin';
import { Threads } from './Threads';

interface Props { room: Conversation; member: Member; cards: Postcard[]; say(text: string): string }

/** "What I missed": the comparison of one person's story with the others, pinned to a corkboard. */
export function MissedBoard({ room, member, cards, say }: Props) {
  const [found, setFound] = useState<Board>();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState('');
  const [away, setAway] = useState(false);
  const cork = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const mine = member.id === room.me, name = member.person.name;

  const load = useCallback(() => api.board(room.id, member.id).then((b) => {
    setFound((old) => (JSON.stringify(old) === JSON.stringify(b) ? old : b)); // an unchanged board does not move
    setProblem('');
  }, (e: unknown) => setProblem(messageOf(e))), [room.id, member.id]);
  useEffect(() => { void load(); }, [room, load]); // the room refreshes every few seconds
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([box]) => setWidth(box!.contentRect.width));
    watch.observe(cork.current!);
    return () => watch.disconnect();
  }, []);

  const mark = async (note: BoardNote, next: BoardNote['mark']) => {
    try { await api.markNote(room.id, note.key, next); await load(); return ''; } catch (e) { return messageOf(e); }
  };
  const compare = async () => {
    setBusy(true);
    try { await api.compare(room.id); setProblem(''); } catch (e) { setProblem(messageOf(e)); }
    setBusy(false);
  };

  const all = found?.notes ?? [], takenDown = all.filter((n) => n.mark === 'dismissed').length;
  const notes = useMemo(() => mixed(all), [found]), here = (n: BoardNote) => away || n.mark !== 'dismissed';
  // The board is planned from the words that are shown, so a longer translation gets its room.
  const read = notes.map((n) => ({
    note: n, kind: n.kind, text: say(n.text), points: n.points.map((p) => ({ text: readerOf(n, say)(p.text) })),
    between: n.between && { before: { text: say(n.between.before.text) }, after: { text: say(n.between.after.text) } },
  }));
  const columns = columnsFor(width, notes.length), [first, count] = titleColumns(columns);
  /** The drawings of things that these very lines name, from the scrapbook. */
  const drawings = useMemo(() => new Map(cards.flatMap((c) => c.points.map((p) => [p.clip_url, c.scrapbook?.[p.ref]?.drawings[0]] as const))), [cards]);
  const drawingOf = (n: BoardNote): StickerName | undefined => n.points.map((p) => drawings.get(p.clip_url)).find((d) => d);

  const hung = width > 0 ? hang(read, columns) : [], links = linked(notes.filter(here));
  // The family's own photos hang where the cork would stay empty. On a phone there is no such place.
  const photos = columns > 1 ? [...room.photos] : [];

  const waiting = room.members.filter((m) => m.status !== 'ready').map((m) => m.person.name);
  const start = room.is_host && <button type="button" className="mb-button" disabled={busy} onClick={() => void compare()}>{room.comparison === 'failed' ? 'Try again' : 'Compare now'}</button>;
  const open = all.find((n) => n.key === opened);
  const reader = { room, owner: member, mine, say };

  return (
    <section className="mb" aria-labelledby="missed-title">
      <div className="mb-frame">
        <div ref={cork} className="mb-cork" style={{ '--columns': columns } as CSSProperties}>
          <header className="mb-title" style={{ gridColumn: `${first + 1} / span ${count}` }}>
            <Pin tint={0} /><Pin tint={1} />
            <h2 id="missed-title">{mine ? 'What I Missed' : `What ${name} Missed`}</h2>
            <p>Little details, different perspectives, and things worth remembering.</p>
            <div className="mb-state" role="status">
              {room.comparison === 'none' && <><p>{waiting.length ? `Waiting for ${waiting.join(', ')}. ` : ''}The stories are compared when everyone has finished.</p>{start}</>}
              {room.comparison === 'comparing' && <p>Comparing the stories. This takes a moment.</p>}
              {room.comparison === 'failed' && <><p>The newest stories could not be compared{found?.included ? ', so this is the last comparison' : ''}.</p>{start}</>}
              {room.comparison === 'ready' && found && !found.included && <p>{mine ? 'Your' : `${name}’s`} story is not part of the comparison yet.</p>}
              {found?.included && (all.length === 0
                ? <p>We found nothing that others told and {mine ? 'you' : name} did not.</p>
                : notes.some(here) ? <p>Open a note to hear who said it.</p> : <p>Every note is taken down.</p>)}
              {problem && <p role="alert">{problem}</p>}
            </div>
          </header>
          {hung.map((column, i) => (
            <ul key={i} className="mb-column" style={{ gridColumn: i + 1, gridRow: i >= first && i < first + count ? 2 : '1 / span 2', paddingTop: chance(member.id, i, 6, 40) }}>
              {/* A note that is taken down leaves its place, and the others stay where they hang. */}
              {column.notes.filter(({ note }) => here(note)).map(({ note }) => <Note key={note.key} note={note} reader={reader} drawing={drawingOf(note)} onOpen={() => setOpened(note.key)} />)}
              {column.spare > 150 && photos.splice(0, 1).map((p) => (
                <li key={p.id} className="mb-photo" style={{ '--tilt': `${chance(p.id, 1, -45, 45) / 10}deg` } as CSSProperties}>
                  <img src={p.small_url} alt={say(p.caption) || 'A family photo'} loading="lazy" style={{ aspectRatio: Math.min(1.5, Math.max(0.8, p.width / p.height)) }} />
                  {p.caption && <span dir="auto">{say(p.caption)}</span>}
                  <Pin tint={chance(p.id, 2, 0, 3)} />
                </li>
              ))}
            </ul>
          ))}
          <Threads links={links} plan={`${width} ${columns} ${away} ${read.map((r) => r.note.key + r.text.length + r.note.mark).join()}`} />
        </div>
      </div>
      {takenDown > 0 && <p className="mb-below">{takenDown === 1 ? 'One note is' : `${takenDown} notes are`} taken down. <button type="button" className="btn small" aria-pressed={away} onClick={() => setAway(!away)}>{away ? 'Hide them' : 'Show them'}</button></p>}
      {open && <Detail key={open.key} note={open} reader={reader} onMark={(next) => mark(open, next)} onClose={() => setOpened('')} />}
    </section>
  );
}
