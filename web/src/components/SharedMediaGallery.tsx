import { ChevronsDownUp, ChevronsUpDown, ImagePlus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { MediaItem } from '../state/types';

interface Props {
  items: MediaItem[];
  expanded: boolean;
  onToggle(): void;
  onUpload(files: File[]): void;
  onRemove(id: string): void;
  onRestore(item: MediaItem): void;
  onOpen(id: string): void;
}

const COLLAPSED_COUNT = 3;

export function SharedMediaGallery({ items, expanded, onToggle, onUpload, onRemove, onRestore, onOpen }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [note, setNote] = useState<{ text: string; undo?: MediaItem } | null>(null);

  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(null), 7000);
    return () => clearTimeout(id);
  }, [note]);

  const take = (list: FileList | null) => {
    const files = [...(list ?? [])];
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (images.length) onUpload(images);
    if (images.length < files.length) setNote({ text: 'Only images can be added here for now.' });
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    take(e.dataTransfer.files);
  };
  const remove = (item: MediaItem) => {
    onRemove(item.id);
    setNote({ text: `Removed ${item.description ?? item.name}.`, undo: item });
  };

  const shown = expanded ? items : items.slice(-COLLAPSED_COUNT);
  const hidden = items.length - shown.length;
  return (
    <section
      className="media" aria-labelledby="media-title" data-expanded={expanded} data-dragging={dragging}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
      onDrop={onDrop}
    >
      <div className="deck-head">
        <h2 id="media-title">Shared media <span className="count">{items.length}</span></h2>
        <button type="button" className="btn small" onClick={() => input.current!.click()}>
          <ImagePlus size={16} aria-hidden="true" /> Add
        </button>
        {items.length > 0 && (
          <button type="button" className="btn small icon" onClick={onToggle} aria-expanded={expanded} aria-controls="media-items" aria-label={expanded ? 'Collapse gallery' : 'Expand gallery'}>
            {expanded ? <ChevronsDownUp size={17} aria-hidden="true" /> : <ChevronsUpDown size={17} aria-hidden="true" />}
          </button>
        )}
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { take(e.target.files); e.target.value = ''; }} />
      </div>
      {items.length === 0 ? (
        <button type="button" className="media-empty" onClick={() => input.current!.click()}>
          Drop photos here, or choose them from your device.
        </button>
      ) : (
        <ul id="media-items" className="media-items">
          {shown.map((m, i) => {
            const label = m.description ?? m.name;
            const more = !expanded && i === 0 && hidden > 0 ? hidden : 0;
            return (
              <li key={m.id} className="thumb">
                <button type="button" className="thumb-open" onClick={() => (more ? onToggle() : onOpen(m.id))} aria-label={more ? `Show ${more} more` : `Open ${label}`}>
                  <img src={m.url} alt="" loading="lazy" />
                  {more > 0 && <span className="more">+{more}</span>}
                </button>
                <span className="thumb-name" title={m.name}>{label}</span>
                <button type="button" className="thumb-remove" onClick={() => remove(m)} aria-label={`Remove ${label}`}>
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="media-note" role="status">
        {note && (
          <>
            {note.text}
            {note.undo && <button type="button" onClick={() => { onRestore(note.undo!); setNote(null); }}>Undo</button>}
          </>
        )}
      </div>
    </section>
  );
}
