import { ChevronLeft, ChevronRight, ImagePlus, LayoutGrid, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { api, ApiError, messageOf, type Conversation, type Photo } from '../api';
import { chosenAfter } from '../state/wall';
import { Modal } from './Modal';

/** Cards further away than this are off the screen, so their pictures are not loaded. */
const REACH = 7;
const UNDO_MS = 8000;

interface Upload { key: number; file: File; progress: number; problem?: string; again?: boolean }
interface Props { room: Conversation; onChanged(): Promise<unknown> }

/** Everyone's photos as a slanted deck. The chosen one rises; choosing it again opens it whole. */
export function MemoryWall({ room, onChanged }: Props) {
  const { photos } = room;
  const [chosen, setChosen] = useState<{ id: string | null; ids: string[] }>({ id: null, ids: [] });
  const [view, setView] = useState<'wall' | 'all' | 'photo'>('wall');
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [note, setNote] = useState<{ text: string; undo?: string } | null>(null);
  const [dropping, setDropping] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const deck = useRef<HTMLUListElement>(null);
  const drag = useRef<{ x: number; id: number; moved: boolean } | null>(null);
  const swiped = useRef(false);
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
  const go = (to: number) => { const p = photos[Math.max(0, Math.min(photos.length - 1, to))]; if (p) choose(p.id); };

  useEffect(() => {
    // The arrow keys move the choice, and the keyboard follows it.
    if (deck.current?.contains(document.activeElement)) deck.current.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true });
  }, [id]);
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

  /* ---------- swiping ---------- */
  const step = () => deck.current!.querySelector('li')!.offsetWidth * 0.42;
  const down = (e: PointerEvent) => { swiped.current = false; if (e.button === 0) drag.current = { x: e.clientX, id: e.pointerId, moved: false }; };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 8) return;
    if (!d.moved) { d.moved = true; deck.current!.setPointerCapture(e.pointerId); deck.current!.dataset.dragging = 'true'; }
    deck.current!.style.setProperty('--drag', `${dx}px`);
  };
  const up = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    swiped.current = true;
    delete deck.current!.dataset.dragging;
    deck.current!.style.removeProperty('--drag');
    if (e.type === 'pointercancel') return;
    const dx = e.clientX - d.x;
    go(index - (Math.round(dx / step()) || (Math.abs(dx) > 30 ? Math.sign(dx) : 0)));
  };
  const onKey = (e: KeyboardEvent) => {
    const to = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: photos.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); go(to); }
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDropping(false); take(e.dataTransfer.files); };

  return (
    <section className="wall" aria-labelledby="wall-title" data-dropping={dropping}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false); }} onDrop={onDrop}
    >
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
          <div className="wall-now">
            <p aria-live="polite"><strong>{photo.caption || by(photo)}</strong><span>{photo.caption && `${by(photo)}, `}{index + 1} of {photos.length}</span></p>
            {photos.length > 1 && (
              <div>
                <button type="button" className="btn icon" disabled={index === 0} onClick={() => go(index - 1)} aria-label="Previous photo"><ChevronLeft size={20} aria-hidden="true" /></button>
                <button type="button" className="btn icon" disabled={index === photos.length - 1} onClick={() => go(index + 1)} aria-label="Next photo"><ChevronRight size={20} aria-hidden="true" /></button>
              </div>
            )}
          </div>
          <ul ref={deck} className="wall-deck" onKeyDown={onKey} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
            {photos.map((p, i) => Math.abs(i - index) <= REACH && (
              <li key={p.id} style={{ '--o': i - index, zIndex: photos.length - i } as CSSProperties} data-chosen={i === index}>
                <button type="button" tabIndex={i === index ? 0 : -1} aria-current={i === index || undefined}
                  aria-label={i === index ? `Open ${label(p)}` : label(p)}
                  onClick={() => { if (swiped.current) return; if (i === index) setView('photo'); else choose(p.id); }}>
                  <img src={p.small_url} alt="" draggable={false} />
                </button>
              </li>
            ))}
          </ul>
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
              <li key={p.id}><button type="button" className="thumb-open" aria-label={`Open ${label(p)}`} onClick={() => { choose(p.id); setView('photo'); }}><img src={p.small_url} alt="" loading="lazy" /></button></li>
            ))}
          </ul>
        </Modal>
      )}
      {view === 'photo' && photo && (
        <PhotoView photo={photo} label={label(photo)} by={by(photo)} mine={photo.added_by === room.me} place={`${index + 1} of ${photos.length}`}
          onPrevious={index > 0 ? () => go(index - 1) : undefined} onNext={index < photos.length - 1 ? () => go(index + 1) : undefined}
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
