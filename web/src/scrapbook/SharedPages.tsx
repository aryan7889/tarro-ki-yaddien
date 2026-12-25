import { useLayoutEffect, useRef } from 'react';
import type { Conversation, Photo } from '../api';
import { readerOf } from '../board/layout';
import { Portrait } from '../components/Portrait';
import { VoiceButton } from '../components/VoiceButton';
import { asParticipant } from '../pages/people';
import type { StickerName } from '../postcard-library/stickers.ts';
import type { MomentsPage, Slip } from './moments.ts';
import { dateOf, Doodle, DesignScene, Keepsakes, LOOKS, pick, Polaroid, tilt, type Keepsake } from './Spread';

export interface SharedBook {
  room: Conversation; seed: number; stories: string[]; openui: string | null; say(text: string): string;
  /** The drawings of things that a line names, by its clip. */
  drawings: Map<string, StickerName[]>;
}
export type SharedPage = { kind: 'cover'; title: string; photo: Photo | null } | ({ kind: 'moments'; title: string; leftKeep: Keepsake | null; rightKeep: Keepsake | null } & MomentsPage);

const nameList = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0]);

function Moment({ slip, n, book, mini }: { slip: Slip; n: number; book: SharedBook; mini: boolean }) {
  const who = (id: string) => book.room.members.find((m) => m.id === id), say = readerOf({ kind: slip.different ? 'different' : 'missed', points: slip.points }, book.say);
  const people = new Set(slip.points.map((p) => p.member_id)).size;
  return (
    <li className="sb-note sb-moment" data-look={slip.different ? 'blush' : pick(LOOKS.filter((l) => l !== 'blush'), n)} style={tilt(n, 0.9)}>
      <div className="sb-sheet">
        <span className="sb-kind">{slip.different ? 'Told differently' : people > 1 ? `${people} people remember this` : slip.not_told.length === book.stories.length - 1 ? 'Only one person told this' : `Told by ${who(slip.points[0]!.member_id)?.person.name ?? ''}`}{slip.parts > 1 && ` (${slip.part} of ${slip.parts})`}</span>
        <ul>
          {slip.points.map((p) => {
            const m = who(p.member_id);
            return m && (
              <li key={p.id}>
                {mini ? <span className="voice" /> : <VoiceButton src={p.clip_url} label={`${m.person.name}, ${say(p.text)}`} />}
                <div><p dir="auto">{say(p.text)}</p><span className="sb-who"><span className="sb-face"><Portrait person={asParticipant(m)} /></span>{m.person.name}</span></div>
              </li>
            );
          })}
        </ul>
        {slip.not_told.length > 0 && <p className="sb-absent">Not in the story of {nameList(slip.not_told.flatMap((id) => who(id)?.person.name ?? []))}</p>}
      </div>
      <i className="sb-tape" data-tape={n % 4} />
    </li>
  );
}

function Half({ slips, keep, n, book, mini }: { slips: Slip[]; keep: Keepsake | null; n: number; book: SharedBook; mini: boolean }) {
  const ref = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => { // the words of a half grow or shrink together until they fill it, and are never cut off
    const list = ref.current;
    if (!list) return;
    if (keep) { list.style.setProperty('--fit', '1.05'); return; } // the photo below takes what is left
    const fit = () => {
      for (const size of [1.3, 1.2, 1.1, 1, 0.93, 0.86, 0.8, 0.74]) {
        list.style.setProperty('--fit', String(size));
        if (list.scrollHeight <= list.clientHeight + 1) return;
      }
    };
    const watch = new ResizeObserver(fit);
    watch.observe(list);
    fit();
    void document.fonts.ready.then(fit);
    return () => watch.disconnect();
  }, [slips, book, keep]);
  return (
    <div className="sb-board">
      {slips.length > 0 && <ul ref={ref} className="sb-moments" data-keep={!!keep}>{slips.map((s, i) => <Moment key={`${s.id}-${s.part}`} slip={s} n={n + i} book={book} mini={mini} />)}</ul>}
      {keep && <Keepsakes keep={keep} n={n + 2} />}
    </div>
  );
}

function Cover({ book, photo }: { book: SharedBook; photo: Photo | null }) {
  const { room, stories } = book, tellers = room.members.filter((m) => stories.includes(m.id)), waiting = room.members.filter((m) => !stories.includes(m.id));
  const faces = <div className="sb-everyone">{tellers.slice(0, 9).map((m, i) => <span key={m.id} style={tilt(i + 2, 6)}><Portrait person={asParticipant(m)} /></span>)}</div>;
  return (
    <>
      <div className="sb-half" data-side="left">
        <div className="sb-cover">
          <span className="sb-label">Everyone’s postcard</span>
          <h3 dir="auto">{room.title}</h3>
          {room.question && <p className="sb-question" dir="auto">{room.question}</p>}
          <p className="sb-date">{dateOf(room.created_at, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
      </div>
      <div className="sb-half" data-side="right">
        <div className="sb-cover-picture">{photo ? <div className="sb-keep" data-count="1"><Polaroid photo={photo} n={4} /></div> : <DesignScene text={book.openui} otherwise={faces} />}</div>
        <div className="sb-people"><span>Told by</span><ul>{tellers.slice(0, 7).map((m) => <li key={m.id}><span className="sb-face"><Portrait person={asParticipant(m)} /></span>{m.person.name}</li>)}{tellers.length > 7 && <li>and {tellers.length - 7} more</li>}</ul>
          {waiting.length > 0 && <p>Not in it yet: {waiting.slice(0, 5).map((m) => m.person.name).join(', ')}{waiting.length > 5 && ` and ${waiting.length - 5} more`}</p>}</div>
      </div>
    </>
  );
}

/** One open page of the shared book. A phone shows the moments as one tall sheet. */
export function SharedSpread({ page, index, book, wide, paper, mini = false }: { page: SharedPage; index: number; book: SharedBook; wide: boolean; paper: string; mini?: boolean }) {
  const n = book.seed % 97 + index * 7;
  return (
    <div className="sb-spread" data-paper={paper} data-kind={page.kind}>
      {page.kind === 'cover' ? <Cover book={book} photo={page.photo} /> : (
        <>
          <div className="sb-half" data-side="left">
            <header><span className="sb-number">{String(index + 1).padStart(2, '0')}</span><h3>{page.title}</h3></header>
            <Doodle n={n} />
            <Half slips={page.left} keep={page.leftKeep} n={n} book={book} mini={mini} />
          </div>
          {wide && (
            <div className="sb-half" data-side="right">
              <header><span className="sb-month">{dateOf(book.room.created_at, { month: 'long', year: 'numeric' })}</span></header>
              <Doodle n={n + 2} />
              <Half slips={page.right} keep={page.rightKeep} n={n + 3} book={book} mini={mini} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
