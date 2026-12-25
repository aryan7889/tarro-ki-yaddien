import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { Photo } from '../api';
import { nearestPlace, photoAt, placeAfterDrag, reachOf } from '../state/ring';

/** How quickly it settles, in milliseconds. */
const EASE = 130;
const still = matchMedia('(prefers-reduced-motion: reduce)');

interface Props {
  photos: Photo[];
  index: number;
  /** A block with one photo on each side, or a wide stage with up to three. The looks are in pages.css. */
  wide: boolean;
  label(photo: Photo): string;
  onChoose(id: string): void;
  onOpen(): void;
}

/** Photos that turn past: a block on phones, a wide stage on laptops. It works the same for two photos and for two hundred. */
export function PhotoRing({ photos, index, wide, label, onChoose, onOpen }: Props) {
  const count = photos.length;
  const reach = reachOf(count, wide ? 3 : 1);
  const ring = useRef<HTMLUListElement>(null);
  /** Where the block is now, and the place it turns to. Not state: they change on every frame. */
  const now = useRef(index);
  const goal = useRef(index);
  const frame = useRef(0);
  const last = useRef({ id: photos[index]!.id, ids: '' });
  const drag = useRef<{ x: number; id: number; from: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const [middle, setMiddle] = useState(index);

  const place = useCallback(() => {
    for (const face of ring.current?.children ?? []) {
      const { style, dataset } = face as HTMLElement;
      const turn = Number(dataset.place) - now.current;
      style.setProperty('--turn', String(turn));
      style.visibility = Math.abs(turn) < reach + 0.5 ? 'visible' : 'hidden';
      style.zIndex = String(20 - Math.round(Math.abs(turn) * 4));
    }
    setMiddle(Math.round(now.current));
  }, [reach]);
  const spin = useCallback(() => {
    cancelAnimationFrame(frame.current);
    let before = performance.now();
    const step = (time: number) => {
      const left = goal.current - now.current;
      now.current = still.matches || Math.abs(left) < 0.002 ? goal.current : now.current + left * (1 - Math.exp(-Math.min(64, time - before) / EASE));
      before = time;
      place();
      if (now.current !== goal.current) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, [place]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const id = photos[index]!.id;
  const ids = photos.map((p) => p.id).join();
  useLayoutEffect(() => {
    const to = nearestPlace(goal.current, index, count);
    if (last.current.ids !== ids) {
      // Photos came or went. The one in front stays where it is, without a turn.
      now.current = last.current.id === id ? now.current + to - goal.current : to;
      goal.current = to;
      place();
    } else if (to !== goal.current) {
      // A photo far away does not turn past everything in between.
      if (Math.abs(to - now.current) > 3) now.current = to - 2 * Math.sign(to - now.current);
      goal.current = to;
    }
    if (now.current !== goal.current) spin();
    last.current = { id, ids };
    if (ring.current?.contains(document.activeElement)) ring.current.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true });
  }, [id, ids, index, count, place, spin]);
  useLayoutEffect(place, [middle, place]);

  const turnTo = (to: number) => {
    goal.current = to;
    spin();
    onChoose(photos[photoAt(to, count)]!.id);
  };

  const down = (e: PointerEvent) => {
    dragged.current = false;
    if (e.button === 0 && count > 1) drag.current = { x: e.clientX, id: e.pointerId, from: now.current, moved: false };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    if (!d.moved) {
      if (Math.abs(dx) < 8) return;
      d.moved = true;
      cancelAnimationFrame(frame.current);
      ring.current!.setPointerCapture(e.pointerId);
    }
    now.current = d.from - dx / ring.current!.offsetWidth;
    place();
  };
  const up = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    dragged.current = true;
    turnTo(e.type === 'pointercancel' ? goal.current : placeAfterDrag(Math.round(d.from), e.clientX - d.x, ring.current!.offsetWidth));
  };
  const onKey = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (by && count > 1) { e.preventDefault(); turnTo(goal.current + by); }
  };

  const front = nearestPlace(middle, index, count);
  return (
    <ul ref={ring} className="ring" data-wide={wide} style={{ '--reach': reach } as CSSProperties}
      onKeyDown={onKey} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {/* One more on each side waits out of sight, so its picture is ready. */}
      {Array.from({ length: count > 1 ? 2 * reach + 3 : 1 }, (_, i) => {
        const at = count > 1 ? middle + i - reach - 1 : middle;
        const photo = photos[photoAt(at, count)]!;
        const chosen = at === front;
        return (
          <li key={at} data-place={at}>
            <button type="button" tabIndex={chosen ? 0 : -1} aria-current={chosen || undefined} aria-label={chosen ? `Open ${label(photo)}` : label(photo)}
              onClick={() => { if (dragged.current) return; if (chosen) onOpen(); else turnTo(at); }}>
              <img src={photo.small_url} alt="" draggable={false} />
            </button>
            {wide && <img className="ring-mirror" src={photo.small_url} alt="" draggable={false} />}
          </li>
        );
      })}
    </ul>
  );
}
