import { createParser } from '@openuidev/lang-core';
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { Conversation, Member, Photo, Postcard } from '../api';
import { Portrait } from '../components/Portrait';
import { VoiceButton } from '../components/VoiceButton';
import { asParticipant } from '../pages/people';
import { postcardLibrary } from '../postcard-library/library';
import { PixelSticker, SceneView } from '../postcard-library/Scene';
import type { Part, PostcardProps, SceneProps } from '../postcard-library/schema.ts';
import type { StickerName } from '../postcard-library/stickers.ts';
import { VoicePatternView } from '../postcard-library/VoicePattern';
import type { BookPoint, NotesPage } from './pages.ts';

export interface Book { room: Conversation; member: Member; card: Postcard; seed: number }
/** What fills a free place on a page: real photos first, then drawings of things that were named, then the voice itself. */
export interface Keepsake { photos: Photo[]; drawings: StickerName[] }
export type Page = { kind: 'cover'; title: string; photo: Photo | null } | ({ kind: 'notes'; title: string; leftKeep: Keepsake | null; rightKeep: Keepsake | null } & NotesPage);

const PAPERS = ['kraft', 'cream', 'moss', 'clay', 'sky', 'linen', 'night'] as const;
export const LOOKS = ['white', 'ruled', 'torn', 'grid', 'butter', 'blush'] as const;
export const pick = <T,>(list: readonly T[], n: number) => list[n % list.length]!;
export const tilt = (n: number, most: number): CSSProperties => ({ '--tilt': `${((((n * 37) % 21) / 10 - 1) * most).toFixed(2)}deg` } as CSSProperties);

/** The words shrink a little before they would ever be cut off. */
function Words({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null), last = useRef('');
  const fit = () => {
    const p = ref.current;
    if (!p) return;
    last.current = `${p.clientWidth} ${p.clientHeight}`;
    delete p.dataset.long; // smaller words are better than broken ones or a scroll bar
    for (const size of [1.6, 1.4, 1.25, 1.12, 1, 0.93, 0.86, 0.8]) {
      p.style.setProperty('--fit', String(size));
      if (p.scrollHeight <= p.clientHeight + 1 && p.scrollWidth <= p.clientWidth + 1) return;
    }
    p.dataset.long = 'true';
  };
  useLayoutEffect(() => {
    const p = ref.current!;
    const watch = new ResizeObserver(fit);
    watch.observe(p);
    fit();
    void document.fonts.ready.then(fit);
    return () => watch.disconnect();
  }, [text]);
  // A new photo can move this note to a smaller place, and the watcher above may hear of it late.
  useLayoutEffect(() => { if (last.current !== `${ref.current!.clientWidth} ${ref.current!.clientHeight}`) fit(); });
  return <p ref={ref} dir="auto">{text}</p>;
}

/** What a note needs to know about the person who said it. */
type Said = Pick<Book, 'member'>;
export function Note({ point, n, book, drawing, mini }: { point: BookPoint; n: number; book: Said; drawing?: StickerName; mini: boolean }) {
  const { name } = book.member.person;
  return (
    <li className="sb-note" data-look={pick(LOOKS, n)} style={tilt(n, 1.8)}>
      <div className="sb-sheet">
        <Words text={point.text} />
        <div className="sb-sign">
          {mini ? <span className="voice" /> : <VoiceButton src={point.clip_url} label={`${name}, ${point.text}`} />}
          <span className="sb-face"><Portrait person={asParticipant(book.member)} /></span><span className="sb-name">{name}</span>
        </div>
      </div>
      <i className="sb-tape" data-tape={n % 4} />
      {drawing && <span className="sb-corner"><PixelSticker name={drawing} /></span>}
    </li>
  );
}

export function Polaroid({ photo, n, children }: { photo?: Photo; n: number; children?: ReactNode }) {
  const shape = photo ? Math.min(1.35, Math.max(0.78, photo.width / photo.height)) : 1.1;
  return (
    <figure className="sb-photo" style={{ ...tilt(n, 4), '--shape': shape } as CSSProperties}>
      {photo ? <img src={photo.small_url} alt={photo.caption || 'A family photo'} loading="lazy" draggable={false} /> : children}
      {photo?.caption && <figcaption dir="auto">{photo.caption}</figcaption>}
      <i className="sb-tape" data-tape={n % 4} />
    </figure>
  );
}

export function Keepsakes({ keep, n, book }: { keep: Keepsake; n: number; book?: Book }) {
  const nothing = !keep.photos.length && !keep.drawings.length;
  return (
    <div className="sb-keep" data-count={keep.photos.length}>
      {keep.photos.map((p, i) => <Polaroid key={p.id} photo={p} n={n + i * 3 + 1} />)}
      {keep.drawings.map((d, i) => <span key={d} className="sb-cut" style={tilt(n + i * 5, 9)}><PixelSticker name={d} /></span>)}
      {nothing && book && <figure className="sb-voice" style={tilt(n, 3)}><VoicePatternView pattern={n % 2 ? 'rangoli' : 'skyline'} levels={book.card.levels} /><figcaption>{book.member.person.name}’s voice, as a pattern</figcaption><i className="sb-tape" data-tape={n % 4} /></figure>}
    </div>
  );
}

const DOODLES = ['M20 4l4.500 10.500L36 16l-8.500 7.500L30 35l-10-6-10 6 2.500-11.500L4 16l11.500-1.500Z', 'M20 34C2 22 6 7 14 7c4 0 6 4 6 6 0-2 2-6 6-6 8 0 12 15-6 27Z',
  'M3 22c4-10 8-10 9 0s6 10 8 0 6-10 8 0 5 8 9-1', 'M20 3v12M20 25v12M3 20h12M25 20h12M9 9l5 5M26 26l5 5M31 9l-5 5M14 26l-5 5', 'M4 30C10 12 22 8 35 11M27 4l8.500 7-7 8.500'];
const SCRAPS = ['--sb-tape-3', '--sb-butter', '--sb-blush', '--sb-rule', '--sb-tape-2'];
export const Doodle = ({ n }: { n: number }) => <svg className="sb-doodle" viewBox="0 0 40 40" style={tilt(n, 12)} aria-hidden="true"><path d={pick(DOODLES, n)} /></svg>;

/** The collage on one half. keep is null when the notes need all the room. */
function Half({ points, keep, n, book, mini, flip }: { points: BookPoint[]; keep: Keepsake | null; n: number; book: Book; mini: boolean; flip: boolean }) {
  const sorted = book.card.scrapbook;
  return (
    <div className="sb-board" data-notes={points.length} data-flip={flip} data-keep={!!keep}>
      <i className="sb-scrap" style={{ ...tilt(n + 1, 4), '--scrap': `var(${pick(SCRAPS, n)})` } as CSSProperties} />
      {points.length > 0 && <ul className="sb-notes">
        {points.map((p, i) => {
          const own = sorted?.[p.ref]?.drawings.find((d) => !keep?.drawings.includes(d));
          return <Note key={p.ref} point={p} n={n + i} book={book} mini={mini} drawing={own} />;
        })}
      </ul>}
      {keep && <Keepsakes keep={keep} n={n + 2} book={book} />}
    </div>
  );
}

const time = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
/** Taped to the page like a shop receipt. Its bars are the loud and soft moments of the real recording. */
function Receipt({ book, title, count }: { book: Book; title: string; count: number }) {
  const { member, card } = book;
  return (
    <div className="sb-receipt" aria-hidden="true">
      <b>Memory</b><span>{title}</span><hr />
      <dl><div><dt>Told by</dt><dd>{member.person.name}</dd></div><div><dt>Notes</dt><dd>{count}</dd></div>
        {member.recording?.duration_sec != null && <div><dt>Story</dt><dd>{time(member.recording.duration_sec)}</dd></div>}</dl><hr />
      <span className="sb-bars">{card.levels.map((l, i) => <i key={i} style={{ flexGrow: 0.4 + l * 2.2 }} data-dark={i % 2 === 0} />)}</span>
      <i className="sb-tape" data-tape="1" />
    </div>
  );
}

/** The picture of a saved OpenUI design, reused on the cover when there is no photo. */
export function readDesign(text: string | null | undefined) {
  let card: PostcardProps | undefined;
  try {
    if (text) card = createParser(postcardLibrary.toJSONSchema() as never, 'Postcard').parse(text).root?.props as unknown as PostcardProps;
  } catch { /* the card is shown without it */ }
  const part = <P,>(name: string) => (card?.parts as Part[] | undefined)?.find((p) => p?.typeName === name) as unknown as Part<P> | undefined;
  return { card, scene: part<SceneProps>('Scene'), title: part<{ words: string }>('CardTitle')?.props.words ?? '' };
}
export function DesignScene({ text, otherwise }: { text: string | null | undefined; otherwise: ReactNode }) {
  const { card, scene } = readDesign(text);
  if (!card || !scene) return otherwise;
  return <div className="sb-keep" data-count="1"><Polaroid n={4}><div className="sb-scene" data-colours={card.colours}><SceneView time={scene.props.time} ground={scene.props.ground} stickers={scene.props.stickers.map((s) => s.props)} canvas="normal" /></div></Polaroid></div>;
}

export const dateOf = (seconds: number, options: Intl.DateTimeFormatOptions) => new Date(seconds * 1000).toLocaleDateString('en-IN', options);

function Cover({ book, photo }: { book: Book; photo: Photo | null }) {
  const { room, member, card } = book, { name } = member.person;
  const others = room.members.filter((m) => m.id !== member.id);
  return (
    <>
      <div className="sb-half" data-side="left">
        <div className="sb-cover">
          <span className="sb-label">Memory postcard</span>
          <h3 dir="auto">{card.title || `${name}’s story`}</h3>
          <p className="sb-by"><span className="sb-face"><Portrait person={asParticipant(member)} /></span><span>Told by <b>{name}</b></span></p>
          {room.question && <p className="sb-question" dir="auto">{room.question}</p>}
          <p className="sb-date">{dateOf(room.created_at, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
      </div>
      <div className="sb-half" data-side="right">
        <div className="sb-cover-picture">{photo ? <div className="sb-keep" data-count="1"><Polaroid photo={photo} n={4} /></div> : <DesignScene text={book.card.design?.openui} otherwise={<Keepsakes keep={{ photos: [], drawings: [] }} n={1} book={book} />} />}</div>
        {others.length > 0 && <div className="sb-people"><span>Together with</span><ul>{others.slice(0, 7).map((m) => <li key={m.id}><span className="sb-face"><Portrait person={asParticipant(m)} /></span>{m.person.name}</li>)}{others.length > 7 && <li>and {others.length - 7} more</li>}</ul></div>}
      </div>
    </>
  );
}

export const paperOf = (seed: number, index: number) => pick(PAPERS, seed + index * (seed % 2 ? 1 : 6));
/** One open page of the book: two halves with a fold between them. mini draws it for the overview, without sound. */
export function Spread({ page, index, book, mini = false }: { page: Page; index: number; book: Book; mini?: boolean }) {
  const paper = paperOf(book.seed, index), n = book.seed % 97 + index * 7;
  return (
    <div className="sb-spread" data-paper={paper} data-kind={page.kind}>
      {page.kind === 'cover' ? <Cover book={book} photo={page.photo} /> : (
        <>
          <div className="sb-half" data-side="left">
            <header><span className="sb-number">{String(index + 1).padStart(2, '0')}</span><h3>{page.title}</h3></header>
            <Doodle n={n} />
            <Receipt book={book} title={page.title} count={page.left.length + page.right.length} />
            <Half points={page.left} keep={page.leftKeep} n={n} book={book} mini={mini} flip={index % 2 === 0} />
          </div>
          <div className="sb-half" data-side="right">
            <header><span className="sb-month">{dateOf(book.room.created_at, { month: 'long', year: 'numeric' })}</span></header>
            <Doodle n={n + 2} />
            <Half points={page.right} keep={page.rightKeep} n={n + 3} book={book} mini={mini} flip={index % 2 === 1} />
          </div>
        </>
      )}
    </div>
  );
}
