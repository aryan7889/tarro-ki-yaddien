import { ChevronLeft, ChevronRight, ImagePlus, LayoutGrid, Pause, Play, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { api, ApiError, messageOf, type Conversation, type Photo } from '../api';
import { chosenAfter } from '../state/wall';
import { photoAt } from '../state/ring';
import { Modal } from './Modal';
import { PhotoRing } from './PhotoRing';

/** It turns by itself this often, and waits longer after someone chose a photo. */
const TURN_MS = 1750;
const REST_MS = 5000;
/** Laptops get the wide stage, phones and tablets the block. pages.css uses the same width. */
const laptop = matchMedia('(min-width: 1000px)');
const onLaptop = (changed: () => void) => { laptop.addEventListener('change', changed); return () => laptop.removeEventListener('change', changed); };
/** Up to this many photos get a dot each. */
const DOTS = 7;
const UNDO_MS = 8000;

interface Upload { key: number; file: File; progress: number; problem?: string; again?: boolean }
interface Props { room: Conversation; onChanged(): Promise<unknown> }

/** Everyone's photos on a turning block. Choosing the one in front opens it whole. */
export function MemoryWall({ room, onChanged }: Props) {
  const { photos } = room;
  const wide = useSyncExternalStore(onLaptop, () => laptop.matches);
  const [chosen, setChosen] = useState<{ id: string | null; ids: string[] }>({ id: null, ids: [] });
  const [view, setView] = useState<'wall' | 'all' | 'photo'>('wall');
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [note, setNote] = useState<{ text: string; undo?: string } | null>(null);
  const [dropping, setDropping] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const wall = useRef<HTMLElement>(null);
  const touched = useRef(false);
  const [turning, setTurning] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [busy, setBusy] = useState({ held: false, focus: false, away: true, hidden: document.hidden });
  const nextKey = useRef(0);
  const line = useRef<Promise<void>>(Promise.resolve());

  const ids = photos.map((p) => p.id);
  // Settled while drawing, so that a removed photo never leaves the wall without a chosen one.
  let id = chosen.id;
  if (ids.join() !== chosen.ids.join()) {
    id = chosenAfter(chosen.ids, ids, chosen.id);
    setChosen({ id, ids });
  }
  const index = photos.findIndex((p) => p.id === id);
  const photo = photos[index];
  const names = new Map(room.members.map((m) => [m.id, m.person.name]));
  const by = (p: Photo) => (p.added_by === room.me ? 'Added by you' : `Added by ${names.get(p.added_by)}`);
  const label = (p: Photo) => p.caption || `photo a${by(p).slice(1)}`;
  const choose = (next: string) => setChosen((c) => ({ ...c, id: next }));
  const go = (to: number) => choose(photos[photoAt(to, photos.length)]!.id);
  /** Someone chose for themselves, so the block rests a little longer. */
  const pick = (next: string) => { touched.current = true; choose(next); };
  const step = (by: number) => { touched.current = true; go(index + by); };
  const recording = room.members.find((m) => m.id === room.me)?.status === 'recording';
  const mayTurn = turning && photos.length > 1 && view === 'wall' && !recording && !busy.held && !busy.focus && !busy.away && !busy.hidden;

  useEffect(() => {
    if (!mayTurn) return;
    const timer = setTimeout(() => { touched.current = false; go(index + 1); }, touched.current ? REST_MS : TURN_MS);
    return () => clearTimeout(timer);
    // Not on every drawing: the room refreshes every few seconds, which would restart the wait each time.
  }, [mayTurn, id, photos.length]);
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => setBusy((b) => ({ ...b, away: !e!.isIntersecting })), { threshold: 0.3 });
    seen.observe(wall.current!);
    // Another tab or window in front stops the turning, and coming back starts it again.
    const onHidden = () => setBusy((b) => ({ ...b, hidden: document.hidden }));
    // It also waits while a finger or the mouse button is down, wherever that is let go.
    const onRelease = () => setBusy((b) => (b.held ? { ...b, held: false } : b));
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pointerup', onRelease);
    window.addEventListener('pointercancel', onRelease);
    return () => {
      seen.disconnect();
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pointerup', onRelease);
      window.removeEventListener('pointercancel', onRelease);
    };
  }, []);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [note]);

  const update = (key: number, change: Partial<Upload>) => setUploads((all) => all.map((u) => (u.key === key ? { ...u, ...change } : u)));
  const drop = (key: number) => setUploads((all) => all.filter((u) => u.key !== key));
  /** One after another: phones have little memory, and a photo that fails never stops the next one. The wall moves to the first new photo only. */
  const send = (batch: Upload[]) => {
    let shown = false;
    for (const { key, file } of batch) {
      line.current = line.current.then(async () => {
        try {
          const { id: added } = await api.sendPhoto(room.id, file, (progress) => update(key, { progress }));
          await onChanged();
          if (!shown) { shown = true; choose(added); }
          drop(key);
        } catch (error) {
          const again = !(error instanceof ApiError) || error.status !== 422;
          update(key, { problem: again ? messageOf(error) : 'This photo can’t be used. It may be too large or of an unknown kind.', again });
        }
      });
    }
  };
  const take = (list: FileList | null) => {
    const batch = [...(list ?? [])].map((file) => ({ key: nextKey.current++, file, progress: 0 }));
    setUploads((all) => [...all, ...batch]);
    send(batch);
  };
  const retry = (u: Upload) => { update(u.key, { problem: undefined, progress: 0 }); send([u]); };

  const change = async (work: Promise<unknown>, done?: { text: string; undo?: string }) => {
    try { await work; await onChanged(); setNote(done ?? null); } catch (error) { setNote({ text: messageOf(error) }); }
  };
  const remove = (p: Photo) => {
    setView('wall');
    void change(api.removePhoto(p.id), { text: 'Photo removed for everyone.', undo: p.id });
  };
  const undo = async (removed: string) => { await change(api.restorePhoto(removed)); choose(removed); };

  /** The stage leans a little towards the mouse. A resting mouse never stops the turning: the photo is so large that it nearly always rests there. */
  const onMouse = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse') return;
    if (busy.focus) setBusy((b) => ({ ...b, focus: false })); // back from the keyboard to the mouse
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mouse-x', String((e.clientX - box.left) / box.width - 0.5));
    e.currentTarget.style.setProperty('--mouse-y', String((e.clientY - box.top) / box.height - 0.5));
  };
  const onMouseGone = (e: PointerEvent<HTMLElement>) => {
    e.currentTarget.style.removeProperty('--mouse-x');
    e.currentTarget.style.removeProperty('--mouse-y');
  };
  const near = wide && photos.length ? [...new Set([-1, 0, 1].map((by) => photos[photoAt(index + by, photos.length)]!))] : [];
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDropping(false); take(e.dataTransfer.files); };

  return (
    <section ref={wall} className="wall" aria-labelledby="wall-title" data-dropping={dropping}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false); }} onDrop={onDrop}
      onPointerDown={() => setBusy((b) => ({ ...b, held: true }))} onPointerMove={onMouse} onPointerLeave={onMouseGone}
      onFocus={(e) => { if (e.target.matches(':focus-visible')) setBusy((b) => ({ ...b, focus: true })); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setBusy((b) => ({ ...b, focus: false })); }}
    >
      {near.length > 0 && (
        <div className="wall-light" aria-hidden="true">{near.map((p) => <img key={p.id} src={p.small_url} alt="" data-on={p.id === id} />)}</div>
      )}
      <div className="wall-head">
        <h2 id="wall-title">Memory wall <span className="count">{photos.length}</span></h2>
        {photos.length > 3 && <button type="button" className="btn small" onClick={() => setView('all')}><LayoutGrid size={16} aria-hidden="true" /> See all</button>}
        <button type="button" className="btn small" onClick={() => input.current!.click()}><ImagePlus size={16} aria-hidden="true" /> Add photos</button>
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { take(e.target.files); e.target.value = ''; }} />
      </div>
      {uploads.length > 0 && (
        <ul className="wall-uploads" aria-label="Photos being added">
          {uploads.map((u) => (
            <li key={u.key} data-problem={!!u.problem}>
              <span className="wall-file">{u.file.name}</span>
              {u.problem ? (
                <>
                  <span role="alert">{u.problem}</span>
                  {u.again && <button type="button" className="btn small" onClick={() => retry(u)}>Try again</button>}
                  <button type="button" className="btn small icon" aria-label={`Dismiss ${u.file.name}`} onClick={() => drop(u.key)}><X size={16} aria-hidden="true" /></button>
                </>
              ) : <progress value={u.progress} aria-label={`Adding ${u.file.name}`} />}
            </li>
          ))}
        </ul>
      )}
      <div className="wall-note" role="status">
        {note && <>{note.text} {note.undo && <button type="button" onClick={() => void undo(note.undo!)}>Undo</button>}</>}
      </div>
      {photo ? (
        <>
          <PhotoRing photos={photos} index={index} wide={wide} label={label} onChoose={pick} onOpen={() => setView('photo')} />
          <div className="wall-now">
            {photos.length > 1 && <button type="button" className="btn icon" onClick={() => step(-1)} aria-label="Previous photo"><ChevronLeft size={20} aria-hidden="true" /></button>}
            <p aria-live={mayTurn ? 'off' : 'polite'}><strong>{photo.caption || by(photo)}</strong><span>{photo.caption && `${by(photo)}, `}{index + 1} of {photos.length}</span></p>
            {photos.length > 1 && <button type="button" className="btn icon" onClick={() => step(1)} aria-label="Next photo"><ChevronRight size={20} aria-hidden="true" /></button>}
          </div>
          {photos.length > 1 && (
            <div className="wall-turn">
              {photos.length <= DOTS && <span className="wall-dots" aria-hidden="true">{photos.map((p) => <i key={p.id} data-on={p.id === id} />)}</span>}
              <button type="button" className="btn icon small" onClick={() => setTurning(!turning)} aria-label={turning ? 'Stop turning' : 'Turn by itself'}>
                {turning ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
              </button>
            </div>
          )}
        </>
      ) : (
        <button type="button" className="media-empty" onClick={() => input.current!.click()}>
          No photos yet. Add some from your phone, and everyone here will see them.
        </button>
      )}
      {view === 'all' && (
        <Modal label="All photos" className="wall-all" onClose={() => setView('wall')}>
          <div className="wall-head"><h2>All photos</h2><button type="button" className="btn small icon" aria-label="Close" onClick={() => setView('wall')}><X size={18} aria-hidden="true" /></button></div>
          <ul>
            {photos.map((p) => (
              <li key={p.id}><button type="button" className="thumb-open" aria-label={`Open ${label(p)}`} onClick={() => { pick(p.id); setView('photo'); }}><img src={p.small_url} alt="" loading="lazy" /></button></li>
            ))}
          </ul>
        </Modal>
      )}
      {view === 'photo' && photo && (
        <PhotoView photo={photo} label={label(photo)} by={by(photo)} mine={photo.added_by === room.me} place={`${index + 1} of ${photos.length}`}
          onPrevious={photos.length > 1 ? () => step(-1) : undefined} onNext={photos.length > 1 ? () => step(1) : undefined}
          onCaption={async (caption) => { await api.captionPhoto(photo.id, caption); await onChanged(); }}
          onRemove={() => remove(photo)} onClose={() => setView('wall')} />
      )}
    </section>
  );
}

interface ViewProps {
  photo: Photo; label: string; by: string; place: string; mine: boolean;
  onPrevious?(): void; onNext?(): void; onCaption(caption: string): Promise<void>; onRemove(): void; onClose(): void;
}

/** One photo, whole and uncropped. Whoever added it can caption or remove it. */
function PhotoView({ photo, label, by, place, mine, onPrevious, onNext, onCaption, onRemove, onClose }: ViewProps) {
  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'ArrowLeft') onPrevious?.();
    if (e.key === 'ArrowRight') onNext?.();
  };
  return (
    <Modal label={label} className="preview" onClose={onClose}>
      <div className="preview-layout" onKeyDown={onKey}>
        <figure>
          <img key={photo.id} src={photo.url} alt={label} />
          {onPrevious && <button type="button" className="nav prev" onClick={onPrevious} aria-label="Previous"><ChevronLeft aria-hidden="true" /></button>}
          {onNext && <button type="button" className="nav next" onClick={onNext} aria-label="Next"><ChevronRight aria-hidden="true" /></button>}
        </figure>
        <div className="preview-info wall-info">
          <div className="preview-title">
            {photo.caption && <h2>{photo.caption}</h2>}
            <p>{by}, {place}</p>
          </div>
          {mine ? <Caption key={photo.id} saved={photo.caption} onSave={onCaption} /> : <span />}
          <div className="modal-actions">
            {mine && <button type="button" className="btn" onClick={onRemove}><Trash2 size={16} aria-hidden="true" /> Remove</button>}
            <button type="button" className="btn primary" onClick={onClose} data-autofocus>Close</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function Caption({ saved, onSave }: { saved: string; onSave(caption: string): Promise<void> }) {
  const [text, setText] = useState(saved);
  const [state, setState] = useState<{ busy?: boolean; problem?: string }>({});
  const save = async () => {
    setState({ busy: true });
    try { await onSave(text.trim()); setState({}); } catch (error) { setState({ problem: messageOf(error) }); }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <label className="field">Caption
        <input value={text} maxLength={120} placeholder="What is happening here?" onChange={(e) => setText(e.target.value)} />
      </label>
      <button type="submit" className="btn" disabled={state.busy || text.trim() === saved}>Save</button>
      {state.problem && <p role="alert">{state.problem}</p>}
    </form>
  );
}
