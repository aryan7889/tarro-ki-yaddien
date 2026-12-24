import { Check } from 'lucide-react';
import { formatDuration } from '../state/format';
import type { TranscriptSegment } from '../state/types';

interface Props {
  segments: TranscriptSegment[];
  nameOf(speakerId: string): string;
}

/** Shown while paused, so people can check what was written down before going on. */
export function CapturedSoFar({ segments, nameOf }: Props) {
  const last = segments.at(-1);
  if (!last) {
    return (
      <section className="captured" aria-label="Captured so far" data-empty="true">
        <h2>No words captured yet</h2>
        <p>Resume and speak. Your words will show here when you pause.</p>
      </section>
    );
  }
  const words = segments.reduce((n, s) => n + s.text.split(/\s+/).filter(Boolean).length, 0);
  return (
    <section className="captured" aria-label="Captured so far">
      <div className="captured-head">
        <h2>Captured so far</h2>
        <span>{count(segments.length, 'line')}, {count(words, 'word')}</span>
      </div>
      <div className="captured-last">
        <Check size={20} strokeWidth={3} aria-hidden="true" />
        <div>
          <p className="captured-by">Last line, {nameOf(last.speakerId)} at {formatDuration(last.startMs)}</p>
          <p className="captured-text">{last.text}</p>
        </div>
      </div>
    </section>
  );
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
