import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type TouchEvent } from 'react';
import type { Conversation, Member, Photo, Postcard } from '../api';
import { Portrait } from '../components/Portrait';
import { VoiceButton } from '../components/VoiceButton';
import { asParticipant } from '../pages/people';
import type { StickerName } from '../postcard-library/stickers.ts';
import { notesPages, roomFor, seedOf, type BookPoint, VERY_LONG } from './pages.ts';
import { Spread, type Book, type Keepsake, type Page } from './Spread';
import '../postcard-library/postcard.css';
import './scrapbook.css';

const HALF_TURN = 330; // milliseconds; a page lifts, then lands
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The cover, then the notes. This person's own photos come first, and no photo is shown twice. */
function plan({ room, member, card }: Omit<Book, 'seed'>, wide: boolean): Page[] {
  const photos: Photo[] = [...room.photos.filter((p) => p.added_by === member.id), ...room.photos.filter((p) => p.added_by !== member.id)];
  const cover = photos.shift() ?? null;
  const notes = notesPages(card.points, card.scrapbook, wide);
  const keep = (points: BookPoint[], used: Set<StickerName>): Keepsake => {
    const mine = photos.splice(0, 1);
    const drawings = [...new Set(points.flatMap((p) => card.scrapbook?.[p.ref]?.drawings ?? []))].filter((d) => !used.has(d)).slice(0, mine.length ? 1 : 3);
    drawings.forEach((d) => used.add(d));
    return { photos: mine, drawings };
  };
  return [{ kind: 'cover', title: 'Cover', photo: cover }, ...notes.map((page): Page => {
    const used = new Set<StickerName>(), all = [...page.left, ...page.right];
    // A page's free places: beside one or two notes, and next to three on a wide page.
    const free = (notes: BookPoint[]) => (wide ? notes.length < 4 : notes.length < 2 && !notes.some((p) => roomFor(p.text) > VERY_LONG));
    const [l, r] = [free(page.left), free(page.right)];
    const leftKeep = l ? keep(page.left.length ? page.left : all, used) : null, rightKeep = r ? keep(page.right, used) : null;
    const empty = (k: Keepsake | null) => !!k && !k.photos.length && !k.drawings.length;
    // An empty place shows the voice as a pattern, but once on a page is enough. Then the notes get the room.
    return { kind: 'notes', ...page, leftKeep, rightKeep: empty(leftKeep) && empty(rightKeep) ? null : rightKeep };
  })];
}

/** On a wide page, from lifts up to the fold, then to comes down on the other side. On a phone the whole sheet turns at its
 *  left edge: away when going on, and back again when going back. */
interface Turn { from: number; to: number; landing: boolean }

/** One person's postcard. */
export function Scrapbook({ room, member, card }: { room: Conversation; member: Member; card: Postcard }) {
  const book = useMemo(() => ({ room, member, card, seed: seedOf(card.recording_id + (card.design?.openui ?? '')) }), [room, member, card]);
  const { name } = member.person;
  return (
    <BookFrame title={room.title} name={`${name}’s postcard`} face={<span className="sb-face"><Portrait person={asParticipant(member)} /></span>} pages={(wide) => plan(book, wide)}
      draw={(page, i, _, mini) => <Spread page={page} index={i} book={book} mini={mini} />}>
      <VoiceButton src={card.full_url} label={`${name}’s full story`} text={['Hear the whole story', 'Pause story']} />
    </BookFrame>
  );
}

interface Frame<P> { title: string; name: string; face: ReactNode; pages(wide: boolean, height: number): P[]; draw(page: P, index: number, wide: boolean, mini: boolean): ReactNode; children?: ReactNode }
/** A postcard with pages. Neighbouring pages show at the edges, and turning folds the page over the middle. */
export function BookFrame<P extends { title: string }>({ title, name, face, pages: planned, draw, children }: Frame<P>) {
  const stage = useRef<HTMLDivElement>(null), sheets = useRef<(HTMLDivElement | null)[]>([]), finger = useRef<[number, number] | null>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState(0);
  const [turn, setTurn] = useState<Turn | null>(null);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([e]) => setWidth(Math.round(e!.contentRect.width)));
    watch.observe(stage.current!);
    setWidth(stage.current!.clientWidth);
    return () => watch.disconnect();
  }, []);
  const wide = width >= 760;
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const open = stage.current!.querySelector('.sb-book');
    if (!open) return;
    const watch = new ResizeObserver(([e]) => setHeight(Math.floor(e!.contentRect.height / 20) * 20)); // in steps, so that a phone's address bar turns no page
    watch.observe(open);
    return () => watch.disconnect();
  }, [width > 0]);
  const pages = planned(wide, height);
  const current = Math.min(at, pages.length - 1); // another width can need fewer pages

  useLayoutEffect(() => {
    if (!turn) return;
    const forward = turn.to > turn.from;
    const side = forward !== turn.landing ? 'right' : 'left';
    const sheet = sheets.current[turn.landing ? turn.to : turn.from]?.querySelector<HTMLElement>('.sb-spread');
    const half = wide ? sheet?.querySelector<HTMLElement>(`:scope > [data-side=${side}]`) : sheet;
    if (!half) { setTurn(null); return; }
    const flat = getComputedStyle(half).transform, up = `perspective(1800px) rotateY(${!wide || side === 'right' ? -90 : 90}deg)`;
    const move = half.animate(turn.landing ? [{ transform: up, filter: 'brightness(.62)' }, { transform: flat, filter: 'none' }] : [{ transform: flat, filter: 'none' }, { transform: up, filter: 'brightness(.62)' }],
      { duration: HALF_TURN, easing: turn.landing ? 'cubic-bezier(.2,.7,.3,1)' : 'cubic-bezier(.6,0,.9,.4)', fill: 'forwards' });
    // A clock and not the animation says when it is done: a phone may pause animations to save power.
    const done = setTimeout(() => setTurn(turn.landing || !wide ? null : { ...turn, landing: true }), HALF_TURN);
    return () => { clearTimeout(done); move.cancel(); };
  }, [turn, wide]);

  const go = (to: number) => {
    if (turn || to === current || to < 0 || to >= pages.length) return;
    // A voice belongs to the page it was started on, unless it is the whole story.
    stage.current!.querySelectorAll<HTMLAudioElement>('.sb-book audio').forEach((a) => a.pause());
    setAt(to);
    if (!still()) setTurn({ from: current, to, landing: !wide && to < current });
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (step) { e.preventDefault(); go(current + step); }
  };
  const lift = (e: TouchEvent) => {
    const start = finger.current, end = e.changedTouches[0]!;
    finger.current = null;
    if (!start) return;
    const x = end.clientX - start[0], y = end.clientY - start[1];
    if (Math.abs(x) > 44 && Math.abs(x) > Math.abs(y) * 1.4) go(current + (x < 0 ? 1 : -1));
  };
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => { // only the strip moves, never the page around it
    const row = strip.current, chosen = row?.children[current] as HTMLElement | undefined;
    if (row && chosen) row.scrollTo({ left: chosen.offsetLeft - (row.clientWidth - chosen.offsetWidth) / 2, behavior: still() ? 'auto' : 'smooth' });
  }, [current, pages.length]);

  const top = turn && !turn.landing ? turn.from : current;
  const label = (i: number) => `page ${i + 1}, ${pages[i]!.title}`;
  return (
    <div ref={stage} className="sb" data-wide={wide} style={{ '--stage': `${width}px`, '--mini': wide ? 132 / Math.min(1040, width - 230) : 84 / Math.min(460, width - 52) } as CSSProperties}>
      <div className="sb-top">
        <h3 dir="auto">{title}</h3>
        <p>{face}{name} · {pages.length} pages</p>
      </div>
      {width > 0 && (
        <>
          <section className="sb-book" data-turning={!!turn} aria-label={name} onKeyDown={keys} onTouchStart={(e) => { finger.current = e.touches.length === 1 ? [e.touches[0]!.clientX, e.touches[0]!.clientY] : null; }} onTouchEnd={lift}>
            {pages.map((page, i) => {
              const off = i - current, far = Math.abs(off);
              return (
                <div key={i} ref={(el) => { sheets.current[i] = el; }} className="sb-sheet-place" data-far={Math.min(far, 4)} data-current={!off}
                  style={{ '--off': Math.sign(off) * Math.min(far, 3), '--far': Math.min(far, 3), zIndex: i === top ? 60 : 50 - Math.abs(i - top) } as CSSProperties}>
                  <div className="sb-inside" inert={off !== 0}>{draw(page, i, wide, false)}</div>
                  {off !== 0 && <button type="button" className="sb-pull" tabIndex={-1} aria-hidden="true" onClick={() => go(i)} />}
                </div>
              );
            })}
          </section>
          <div className="sb-controls">
            <button type="button" className="sb-step" aria-disabled={current === 0} onClick={() => go(current - 1)}><ArrowLeft size={20} aria-hidden="true" /> Back</button>
            <span className="sb-where" aria-live="polite">{current + 1} of {pages.length}<span className="sr-only">, {label(current)}</span></span>
            <button type="button" className="sb-step" aria-disabled={current === pages.length - 1} onClick={() => go(current + 1)}>Next page <ArrowRight size={20} aria-hidden="true" /></button>
            {children}
          </div>
          <div ref={strip} className="sb-all" role="group" aria-label="All pages">
            {pages.map((page, i) => (
              <button key={i} type="button" aria-label={`Open ${label(i)}`} aria-current={i === current ? 'page' : undefined} onClick={() => go(i)}>
                <span className="sb-mini" inert>{draw(page, i, wide, true)}</span>
                <span aria-hidden="true">{page.title}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
