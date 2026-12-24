import { ChevronLeft, ChevronRight, MessageSquareQuote, Trash2, X } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { formatDuration } from '../state/format';
import type { MediaItem, TranscriptSegment } from '../state/types';
import { Modal } from './Modal';

interface Props {
  items: MediaItem[];
  openId: string;
  segments: TranscriptSegment[];
  onOpen(id: string): void;
  onClose(): void;
  onRemove(id: string): void;
  onGoToSegment(id: string): void;
}

export function MediaPreviewModal({ items, openId, segments, onOpen, onClose, onRemove, onGoToSegment }: Props) {
  const index = items.findIndex((m) => m.id === openId);
  const item = items[index];
  if (!item) return null;
  const go = (d: number) => onOpen(items[(index + d + items.length) % items.length]!.id);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft') go(-1);
    if (e.key === 'ArrowRight') go(1);
  };
  const segment = segments.find((s) => s.id === item.segmentId);
  const many = items.length > 1;
  return (
    <Modal label={item.description ?? item.name} className="preview" onClose={onClose}>
      <div className="preview-layout" onKeyDown={onKey}>
        <figure>
          <img key={item.id} src={item.url} alt={item.description ?? item.name} />
          {many && <button type="button" className="nav prev" onClick={() => go(-1)} aria-label="Previous"><ChevronLeft aria-hidden="true" /></button>}
          {many && <button type="button" className="nav next" onClick={() => go(1)} aria-label="Next"><ChevronRight aria-hidden="true" /></button>}
        </figure>
        <div className="preview-info">
          <div className="preview-title">
            <h2>{item.description ?? item.name}</h2>
            <p>
              {item.description && <>{item.name}, </>}
              {item.addedAtMs === null ? 'shared before the start' : `shared at ${formatDuration(item.addedAtMs)}`}
              {many && `, ${index + 1} of ${items.length}`}
            </p>
          </div>
          {segment ? (
            <button type="button" className="moment" onClick={() => onGoToSegment(segment.id)}>
              <MessageSquareQuote size={17} aria-hidden="true" />
              <span>{segment.text}</span>
            </button>
          ) : (
            <p className="moment none">Not linked to a moment in the conversation yet.</p>
          )}
          <div className="modal-actions">
            <button type="button" className="btn" onClick={() => { if (many) go(1); else onClose(); onRemove(item.id); }}>
              <Trash2 size={16} aria-hidden="true" /> Remove
            </button>
            <button type="button" className="btn primary" onClick={onClose} autoFocus><X size={16} aria-hidden="true" /> Close</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
